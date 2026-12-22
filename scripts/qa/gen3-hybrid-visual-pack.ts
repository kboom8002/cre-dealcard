/**
 * @file scripts/qa/gen3-hybrid-visual-pack.ts
 * @description Gen 3 MECE `1-A` Hybrid Multimodal Pack Builder (`npm run qa:gen3:visual-pack`).
 *
 * Generates ONE compact, high-resolution visual evidence pack (`.data/qa-council/gen3-hybrid-pack/`)
 * covering the two visual-heavy MECE domains for external Claude / ChatGPT / Gemini web-app review:
 *   - Domain ① (`D1_4SPACE_CONSTANCY`): 4-Space Design System, State-Transition Spatial Constancy & Figure-Ground Saliency
 *   - Domain ④ (`D4_OUTBOUND_MOBILE_INAPP`): Outbound Recipient Funnel, Mobile Senior (17px / 21px xlarge) & Kakao In-App (390x760)
 *
 * Output Pack Files (upload 4 files once per web app — 3 web apps total):
 *   1. `contact-sheet-1-4space-constancy.png`      (2x2 Desktop 1440x900 across 4 Workspaces)
 *   2. `contact-sheet-2-state-transitions.png`     (2x2 State-Transition, 4-Step Magazine Editor & 15-Min Demo Guide)
 *   3. `contact-sheet-3-mobile-recipient-inapp.png`(2x2 Mobile 390x844 Standard/21px XLarge & Kakao In-App 390x760)
 *   4. `gen3-visual-evidence-bundle.md`            (Measured DOM physics, figure-ground button saliency, causality position, factIds)
 *   + `prompt-claude.md`, `prompt-chatgpt.md`, `prompt-gemini.md`, `HOW_TO_RUN_3_WEBAPPS.md`
 *
 * Enforces `CC-05` (`runFinalPackEgressAudit` + `installZeroWriteAndAssetMaskRoutes` + `maskLiveDomPiiInPlace`).
 */

import { execSync, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as dotenv from 'dotenv';
import { chromium, type Browser, type Page } from '@playwright/test';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import {
  FRONTIER_PROVIDERS,
  assertNoBinaryDataUriInText,
  buildGen3VisualWebAppPrompt,
  scrubCouncilTextPreservingDates,
} from '../../src/lib/qa/frontier-council';
import { UNMASKED_ROAD_BLDG_RE } from '../../src/lib/qa/telemetry-scrubber';
import { collectSourceGoldenNeedles } from './council-fixtures/fictionalize-golden';
import { composeContactSheetPng } from './council-pack/contact-sheet';
import { runFinalPackEgressAudit } from './council-pack/egress';
import { buildIsolatedCouncilEnv } from './council-pack/server';
import {
  assertTestSessionIsolation,
  installZeroWriteAndAssetMaskRoutes,
  maskLiveDomPiiInPlace,
} from './council-pack/shared-probe';

interface CliArgs {
  port: number;
  baseUrl: string | null;
}

function parseArgs(argv: string[]): CliArgs {
  let port = 3289;
  let baseUrl: string | null = null;
  for (const a of argv) {
    if (a.startsWith('--port=')) port = Number(a.slice('--port='.length)) || 3289;
    else if (a.startsWith('--base-url=')) baseUrl = a.slice('--base-url='.length).trim();
  }
  return { port, baseUrl };
}

function resolveGitShortSha(): string {
  try {
    return execSync('git rev-parse --short=8 HEAD', {
      stdio: ['ignore', 'pipe', 'ignore'],
      encoding: 'utf8',
    }).trim();
  } catch {
    return 'local';
  }
}

function killProcessTree(child: ChildProcess): void {
  if (!child.pid) return;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      child.kill('SIGTERM');
    }
  } catch {
    // ignore
  }
}

async function waitForHttpReady(url: string, timeoutMs = 75_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 700));
  }
  throw new Error(`[gen3-visual-pack] Server did not respond at ${url} within ${timeoutMs}ms`);
}

async function startIsolatedServer(rootDir: string, port: number): Promise<{
  baseUrl: string;
  stop: () => void;
}> {
  const hasProdBuild = fs.existsSync(path.join(rootDir, '.next', 'BUILD_ID'));
  const nextBin = path.join(rootDir, 'node_modules', 'next', 'dist', 'bin', 'next');
  const env: NodeJS.ProcessEnv = {
    ...buildIsolatedCouncilEnv(process.env, port),
    NODE_ENV: hasProdBuild ? 'production' : 'development',
  };
  const subcmd = hasProdBuild ? 'start' : 'dev';
  const child = spawn(process.execPath, [nextBin, subcmd, '-p', String(port)], {
    cwd: rootDir,
    env,
    stdio: 'ignore',
  });
  const baseUrl = `http://localhost:${port}`;
  try {
    await waitForHttpReady(`${baseUrl}/login`, hasProdBuild ? 45_000 : 85_000);
  } catch (err) {
    killProcessTree(child);
    throw err;
  }
  return {
    baseUrl,
    stop: () => killProcessTree(child),
  };
}

function buildHostAdaptedStorageState(authPath: string, targetBaseUrl: string) {
  const raw = JSON.parse(fs.readFileSync(authPath, 'utf8')) as {
    cookies?: Array<{
      name: string;
      value: string;
      domain: string;
      path: string;
      expires: number;
      httpOnly: boolean;
      secure: boolean;
      sameSite: 'Strict' | 'Lax' | 'None';
    }>;
    origins?: Array<{ origin: string; localStorage: Array<{ name: string; value: string }> }>;
  };
  const targetUrl = new URL(targetBaseUrl);
  const targetHost = targetUrl.hostname;
  const isHttps = targetUrl.protocol === 'https:';
  const targetOrigin = targetUrl.origin;

  const adaptedCookies = [...(raw.cookies ?? [])];
  for (const c of raw.cookies ?? []) {
    const cleanDom = c.domain.replace(/^\./, '');
    if (cleanDom !== targetHost) {
      adaptedCookies.push({
        ...c,
        domain: targetHost,
        secure: isHttps ? c.secure : false,
        sameSite: isHttps ? c.sameSite : 'Lax',
      });
    }
  }
  const adaptedOrigins = [...(raw.origins ?? [])];
  if (adaptedOrigins.length > 0 && !adaptedOrigins.some((o) => o.origin === targetOrigin)) {
    adaptedOrigins.push({
      origin: targetOrigin,
      localStorage: adaptedOrigins[0]!.localStorage,
    });
  }
  return { cookies: adaptedCookies, origins: adaptedOrigins };
}

async function ensureValidIsolatedTestSession(
  browser: Browser,
  authPath: string,
  baseUrl: string,
): Promise<ReturnType<typeof buildHostAdaptedStorageState>> {
  const hasExisting = assertTestSessionIsolation(authPath);
  if (hasExisting) {
    const candidate = buildHostAdaptedStorageState(authPath, baseUrl);
    const probeCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      storageState: candidate,
    });
    try {
      const probePage = await probeCtx.newPage();
      await probePage.goto(`${baseUrl}/broker`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      await probePage.waitForTimeout(1200);
      if (!new URL(probePage.url()).pathname.startsWith('/login')) {
        return candidate;
      }
    } finally {
      await probeCtx.close();
    }
  }

  // Self-heal expired E2E test session strictly for `e2e-playwright@credeal.test`
  const email = (process.env.E2E_TEST_EMAIL || '').trim();
  const password = (process.env.E2E_TEST_PASSWORD || '').trim();
  if (email !== 'e2e-playwright@credeal.test' || !password) {
    throw new Error(
      `[gen3-visual-pack] E2E session expired and E2E_TEST_EMAIL is "${email}" (must be strictly "e2e-playwright@credeal.test").`,
    );
  }

  console.log('🔐 [gen3-visual-pack] Refreshing expired isolated E2E test session (e2e-playwright@credeal.test)...');
  const loginCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'ko-KR' });
  try {
    const page = await loginCtx.newPage();
    await page.goto(`${baseUrl}/login`, { waitUntil: 'networkidle', timeout: 45_000 });
    await page.locator('#email').waitFor({ state: 'visible', timeout: 30_000 });
    await page.locator('#email').fill(email);
    await page.locator('#password').fill(password);
    await page.getByRole('button', { name: '로그인' }).click();
    await page.waitForURL('**/broker**', { timeout: 45_000 });
    fs.mkdirSync(path.dirname(authPath), { recursive: true });
    await loginCtx.storageState({ path: authPath });
  } finally {
    await loginCtx.close();
  }

  assertTestSessionIsolation(authPath);
  return buildHostAdaptedStorageState(authPath, baseUrl);
}

interface CellProbeTelemetry {
  cellId: string;
  sheetNo: 1 | 2 | 3 | 4;
  titleKo: string;
  routePath: string;
  viewportLabel: string;
  horizontalOverflowPx: number;
  visibleButtonCount: number;
  sub44TouchCount: number;
  primaryBlueCtaCount: number;
  maxPrimaryCtaHeightPx: number;
  aiActionButtonCount: number;
  indigoAiActionCount: number;
  whiteBgAiActionCount: number;
  causalityBarPosition: 'bottom_non_invasive' | 'top_invasive' | 'not_mounted';
  brokerLeakCount?: number;
  headings: string[];
  buttonLabels: string[];
  visibleCopyExcerpt: string;
  pngPath: string;
}

async function probeGen3CellDom(
  page: Page,
  meta: {
    cellId: string;
    sheetNo: 1 | 2 | 3 | 4;
    titleKo: string;
    routePath: string;
    viewportLabel: string;
    isMobile: boolean;
    pngPath: string;
  },
): Promise<CellProbeTelemetry> {
  const raw = await page.evaluate((isMobileViewport: boolean) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const overflowPx = Math.max(0, document.documentElement.scrollWidth - vw);

    const isVisible = (el: Element): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) < 0.05) return false;
      const r = el.getBoundingClientRect();
      return r.width > 2 && r.height > 2 && r.bottom > 0 && r.top < vh * 1.5;
    };

    const headings = Array.from(document.querySelectorAll('h1, h2, h3'))
      .filter(isVisible)
      .map((el) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .slice(0, 10);

    const interactives = Array.from(
      document.querySelectorAll('button, a[href], a[role="button"], [role="tab"]'),
    ).filter(isVisible);

    let sub44TouchCount = 0;
    let primaryBlueCtaCount = 0;
    let maxPrimaryCtaHeightPx = 0;
    let aiActionButtonCount = 0;
    let indigoAiActionCount = 0;
    let whiteBgAiActionCount = 0;
    const buttonLabels: string[] = [];

    const aiKeywordsRe = /(AI|다듬기|다시\s*채우기|다시\s*쓰기|의견\s*추천|초안|음성으로\s*3줄)/i;

    for (const btn of interactives) {
      const r = btn.getBoundingClientRect();
      const st = window.getComputedStyle(btn);
      const label = (btn.innerText || btn.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
      if (label && buttonLabels.length < 22 && !buttonLabels.includes(label)) {
        buttonLabels.push(label.slice(0, 42));
      }

      if (isMobileViewport && r.top >= 0 && r.top <= vh && (r.height < 44 || r.width < 44)) {
        sub44TouchCount += 1;
      }

      const bg = st.backgroundColor || '';
      // Solid Blue CTA check (rgb(29, 78, 216) = #1D4ED8 or rgb(30, 64, 175) = #1E40AF or rgb(37, 99, 235))
      if (/rgb\((29,\s*78,\s*216|30,\s*64,\s*175|37,\s*99,\s*235)\)/.test(bg)) {
        primaryBlueCtaCount += 1;
        if (r.height > maxPrimaryCtaHeightPx) {
          maxPrimaryCtaHeightPx = Math.round(r.height);
        }
      }

      if (label && aiKeywordsRe.test(label)) {
        aiActionButtonCount += 1;
        // Indigo tint #EEF2FF = rgb(238, 242, 255) or #E0E7FF = rgb(224, 231, 255) or border #6366F1 = rgb(99, 102, 241)
        const borderCol = st.borderColor || '';
        if (
          /rgb\((238,\s*242,\s*255|224,\s*231,\s*255|99,\s*102,\s*241|79,\s*70,\s*229)\)/.test(bg) ||
          /rgb\((99,\s*102,\s*241|129,\s*140,\s*248)\)/.test(borderCol)
        ) {
          indigoAiActionCount += 1;
        } else if (/rgb\(255,\s*255,\s*255\)/.test(bg)) {
          whiteBgAiActionCount += 1;
        }
      }
    }

    const causalityEl = document.querySelector(
      '[data-testid="preview-causality-bar"], [data-testid="preview-causality-details"]',
    );
    const previewContainer = document.querySelector(
      '[data-testid="dealcard-preview-card"], [data-testid="im-preview-card"], [data-testid="magazine-preview-frame"]',
    );

    let causalityBarPosition: 'bottom_non_invasive' | 'top_invasive' | 'not_mounted' = 'not_mounted';
    if (causalityEl instanceof HTMLElement && isVisible(causalityEl)) {
      const cr = causalityEl.getBoundingClientRect();
      if (cr.height > 2 && cr.width > 2) {
        if (previewContainer instanceof HTMLElement && isVisible(previewContainer)) {
          const pr = previewContainer.getBoundingClientRect();
          causalityBarPosition = cr.top >= pr.top + 40 ? 'bottom_non_invasive' : 'top_invasive';
        } else {
          causalityBarPosition = cr.top > 280 ? 'bottom_non_invasive' : 'top_invasive';
        }
      }
    }

    const bodyTextFull = (document.body?.innerText || '').replace(/\s+/g, ' ').trim();
    const isCustomerSheet = document.documentElement.dataset.gen3Sheet === '4';
    const leakMatches = isCustomerSheet
      ? bodyTextFull.match(/(?:qa-nl-[a-z0-9-]+|\(R\d+\s*검증\)|\[GT-UAT-[^\]]+\]|딜카드|\(IM\)|복제·삭제)/gi)
      : bodyTextFull.match(/(?:qa-nl-[a-z0-9-]+|\(R\d+\s*검증\)|\[GT-UAT-[^\]]+\])/gi);
    const brokerLeakCount = leakMatches ? leakMatches.length : 0;
    const bodyText = bodyTextFull.slice(0, 750);

    return {
      overflowPx,
      visibleButtonCount: interactives.length,
      sub44TouchCount,
      primaryBlueCtaCount,
      maxPrimaryCtaHeightPx,
      aiActionButtonCount,
      indigoAiActionCount,
      whiteBgAiActionCount,
      causalityBarPosition,
      brokerLeakCount,
      headings,
      buttonLabels,
      bodyText,
    };
  }, meta.isMobile);

  return {
    cellId: meta.cellId,
    sheetNo: meta.sheetNo,
    titleKo: meta.titleKo,
    routePath: meta.routePath,
    viewportLabel: meta.viewportLabel,
    horizontalOverflowPx: raw.overflowPx,
    visibleButtonCount: raw.visibleButtonCount,
    sub44TouchCount: raw.sub44TouchCount,
    primaryBlueCtaCount: raw.primaryBlueCtaCount,
    maxPrimaryCtaHeightPx: raw.maxPrimaryCtaHeightPx,
    aiActionButtonCount: raw.aiActionButtonCount,
    indigoAiActionCount: raw.indigoAiActionCount,
    whiteBgAiActionCount: raw.whiteBgAiActionCount,
    causalityBarPosition: raw.causalityBarPosition,
    brokerLeakCount: raw.brokerLeakCount,
    headings: raw.headings.map((h) => scrubCouncilTextPreservingDates(h, 300)),
    buttonLabels: raw.buttonLabels.map((b) => scrubCouncilTextPreservingDates(b, 200)),
    visibleCopyExcerpt: scrubCouncilTextPreservingDates(raw.bodyText, 1200),
    pngPath: meta.pngPath,
  };
}

async function captureCell(params: {
  page: Page;
  baseUrl: string;
  routePath: string;
  cellId: string;
  sheetNo: 1 | 2 | 3 | 4;
  titleKo: string;
  viewportLabel: string;
  isMobile: boolean;
  shotsDir: string;
  extraNeedles?: string[];
  afterLoadAction?: (page: Page) => Promise<void>;
}): Promise<CellProbeTelemetry> {
  await params.page.goto(`${params.baseUrl}${params.routePath}`, {
    waitUntil: 'domcontentloaded',
    timeout: 45_000,
  });
  await params.page
    .locator('h1, h2, a[href*="/broker/w/"]')
    .first()
    .waitFor({ state: 'visible', timeout: 10_000 })
    .catch(() => {});
  // Wait for transient loading text on workspace screens to settle (up to ~6s)
  if (params.sheetNo !== 4) {
    for (let i = 0; i < 12; i++) {
      const stillLoading = await params.page
        .evaluate(() => /불러오는 중|목록 확인 중|가져오는 중/.test(document.body?.innerText || ''))
        .catch(() => false);
      if (!stillLoading) break;
      await params.page.waitForTimeout(500);
    }
  }
  await params.page.waitForTimeout(1200);
  if (params.afterLoadAction) {
    await params.afterLoadAction(params.page);
    await params.page.waitForTimeout(600);
  }
  await params.page.evaluate((sn: number) => {
    document.documentElement.dataset.gen3Sheet = String(sn);
  }, params.sheetNo);
  await maskLiveDomPiiInPlace(params.page, params.extraNeedles);
  const pngPath = path.join(params.shotsDir, `${params.cellId}.png`);
  await params.page.screenshot({ path: pngPath, fullPage: false });
  return probeGen3CellDom(params.page, {
    cellId: params.cellId,
    sheetNo: params.sheetNo,
    titleKo: params.titleKo,
    routePath: params.routePath.replace(/token=[^&]+/gi, 'token=[REDACTED]'),
    viewportLabel: params.viewportLabel,
    isMobile: params.isMobile,
    pngPath,
  });
}

async function main(): Promise<void> {
  const rootDir = process.cwd();
  const args = parseArgs(process.argv.slice(2));
  const sha = resolveGitShortSha();
  const now = new Date();
  const compactIso = now.toISOString().replace(/[-:.TZ]/g, '');
  const packId = `gen3-1a-${compactIso.slice(0, 8)}-t${compactIso.slice(8, 14)}`;
  const buildStamp = `cre-gen3-1a-${sha}`;

  const packDir = path.join(rootDir, '.data', 'qa-council', 'gen3-hybrid-pack');
  const inboxDir = path.join(rootDir, '.data', 'qa-council', 'gen3-hybrid-inbox');
  const shotsDir = path.join(rootDir, '.data', 'qa-council', 'work', 'gen3-hybrid-shots');
  fs.mkdirSync(packDir, { recursive: true });
  fs.mkdirSync(inboxDir, { recursive: true });
  fs.mkdirSync(shotsDir, { recursive: true });

  const authPath = path.join(rootDir, 'e2e', '.auth', 'user.json');
  let serverStop: (() => void) | null = null;
  let activeBaseUrl = args.baseUrl;
  if (!activeBaseUrl) {
    const srv = await startIsolatedServer(rootDir, args.port);
    activeBaseUrl = srv.baseUrl;
    serverStop = srv.stop;
  }

  const cells: CellProbeTelemetry[] = [];
  const extraSheet4Needles: string[] = [];
  const browser = await chromium.launch({ headless: true });

  try {
    const storageState = await ensureValidIsolatedTestSession(browser, authPath, activeBaseUrl);

    // Desktop 1440x900 Context (Sheets 1 & 2)
    const deskCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1.5,
      locale: 'ko-KR',
      storageState,
    });
    await installZeroWriteAndAssetMaskRoutes(deskCtx);
    const deskPage = await deskCtx.newPage();

    // Sheet 1: 4-Space 2x2 Constancy Matrix
    cells.push(
      await captureCell({
        page: deskPage,
        baseUrl: activeBaseUrl,
        routePath: '/broker/w/newsletter',
        cellId: 'S1-CELL-1-NEWSLETTER',
        sheetNo: 1,
        titleKo: '부동산뉴스 작업실 (데스크톱 1440x900)',
        viewportLabel: '1440x900',
        isMobile: false,
        shotsDir,
      }),
    );
    cells.push(
      await captureCell({
        page: deskPage,
        baseUrl: activeBaseUrl,
        routePath: '/broker/w/dealcards',
        cellId: 'S1-CELL-2-DEALCARDS',
        sheetNo: 1,
        titleKo: '딜카드 작업실 — 메모 상단(order-1) 영구 고정 & 우측 고객 미리보기 우선',
        viewportLabel: '1440x900',
        isMobile: false,
        shotsDir,
      }),
    );
    cells.push(
      await captureCell({
        page: deskPage,
        baseUrl: activeBaseUrl,
        routePath: '/broker/w/im',
        cellId: 'S1-CELL-3-IM',
        sheetNo: 1,
        titleKo: '제안서(IM) 작업실 — 전세 1급 상태 & 하단 비침습 미리보기',
        viewportLabel: '1440x900',
        isMobile: false,
        shotsDir,
      }),
    );
    cells.push(
      await captureCell({
        page: deskPage,
        baseUrl: activeBaseUrl,
        routePath: '/broker/w/inbox',
        cellId: 'S1-CELL-4-INBOX',
        sheetNo: 1,
        titleKo: '고객 소통 작업실 — 56px 솔리드 블루(#1D4ED8) 주행동 CTA 통일',
        viewportLabel: '1440x900',
        isMobile: false,
        shotsDir,
      }),
    );

    // Sheet 2: State Transitions, 4-Step Magazine Editor, Home & 15-Min Demo Guide
    cells.push(
      await captureCell({
        page: deskPage,
        baseUrl: activeBaseUrl,
        routePath: '/broker',
        cellId: 'S2-CELL-1-HOME',
        sheetNo: 2,
        titleKo: '크리딜 홈 (/broker) — 4대 공간 진입 허브 및 건수 정합',
        viewportLabel: '1440x900',
        isMobile: false,
        shotsDir,
      }),
    );
    cells.push(
      await captureCell({
        page: deskPage,
        baseUrl: activeBaseUrl,
        routePath: '/broker/magazine-editor',
        cellId: 'S2-CELL-2-MAG-EDITOR-4STEP',
        sheetNo: 2,
        titleKo: '부동산뉴스 상세 편집기 — 4열 스텝바 통일 & Indigo AI 액션 단추',
        viewportLabel: '1440x900',
        isMobile: false,
        shotsDir,
      }),
    );
    cells.push(
      await captureCell({
        page: deskPage,
        baseUrl: activeBaseUrl,
        routePath: '/broker/w/dealcards',
        cellId: 'S2-CELL-3-DC-STATE-EDIT',
        sheetNo: 2,
        titleKo: '딜카드 상태 전이 — 메모 입력 활성화 후에도 카드 순서 불변 & 하단 인과바 유지',
        viewportLabel: '1440x900',
        isMobile: false,
        shotsDir,
        afterLoadAction: async (p) => {
          let ta = p.locator('[data-testid="dealcard-top-memo-textarea"], textarea').first();
          if (!(await ta.isVisible().catch(() => false))) {
            const expandBtn = p
              .locator('[data-testid="dealcard-memo-collapse-btn"], button:has-text("펼쳐서 수정")')
              .first();
            if (await expandBtn.isVisible().catch(() => false)) {
              await expandBtn.click().catch(() => {});
              await p.waitForTimeout(350);
            } else {
              const newBtn = p.locator('button:has-text("새 딜카드")').first();
              if (await newBtn.isVisible().catch(() => false)) {
                await newBtn.click().catch(() => {});
                await p.waitForTimeout(450);
              }
            }
            ta = p.locator('[data-testid="dealcard-top-memo-textarea"], textarea').first();
          }
          if (await ta.isVisible().catch(() => false)) {
            await ta.fill('샘플역 도보 3분 코너 근생빌딩 / 매매 95억 / 보증금 4억 월세 2,600만');
          }
        },
      }),
    );
    cells.push(
      await captureCell({
        page: deskPage,
        baseUrl: activeBaseUrl,
        routePath: '/uat/credeal-js-15min-demo-guide.html',
        cellId: 'S2-CELL-4-DEMO15-GUIDE',
        sheetNo: 2,
        titleKo: '전체 중개인 15분 라이브 시연 가이드 HTML 실렌더 화면',
        viewportLabel: '1440x900',
        isMobile: false,
        shotsDir,
      }),
    );
    await deskCtx.close();

    // Mobile Standard (390x844) & Kakao In-App (390x760) Contexts (Sheet 3)
    const mobCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      locale: 'ko-KR',
      storageState,
    });
    await installZeroWriteAndAssetMaskRoutes(mobCtx);
    const mobPage = await mobCtx.newPage();

    cells.push(
      await captureCell({
        page: mobPage,
        baseUrl: activeBaseUrl,
        routePath: '/broker',
        cellId: 'S3-CELL-1-MOB-HOME',
        sheetNo: 3,
        titleKo: '모바일 홈 (390x844 표준 17px) — 엄지 영역 및 상단 크롬 밀도',
        viewportLabel: '390x844 (17px)',
        isMobile: true,
        shotsDir,
      }),
    );
    cells.push(
      await captureCell({
        page: mobPage,
        baseUrl: activeBaseUrl,
        routePath: '/broker/w/dealcards',
        cellId: 'S3-CELL-2-MOB-DC-XLARGE21',
        sheetNo: 3,
        titleKo: '모바일 딜카드 (390x844 시니어 아주크게 21px) — 가로 넘침 0px & 줄바꿈 검증',
        viewportLabel: '390x844 (21px xlarge)',
        isMobile: true,
        shotsDir,
        afterLoadAction: async (p) => {
          await p.evaluate(() => {
            document.documentElement.style.fontSize = '21px';
            document.documentElement.dataset.fontScale = 'xlarge';
            try {
              window.localStorage.setItem('credeal-workspace-font-scale-v1', 'xlarge');
              window.dispatchEvent(new CustomEvent('credeal:font-scale-change', { detail: 'xlarge' }));
            } catch {
              // ignore storage restrictions
            }
          });
        },
      }),
    );
    cells.push(
      await captureCell({
        page: mobPage,
        baseUrl: activeBaseUrl,
        routePath: '/broker/w/im',
        cellId: 'S3-CELL-3-MOB-IM',
        sheetNo: 3,
        titleKo: '모바일 제안서 IM (390x844) — 모바일 렌트롤 카드 & 56px 하단 주행동',
        viewportLabel: '390x844',
        isMobile: true,
        shotsDir,
        afterLoadAction: async (p) => {
          await p.evaluate(() => {
            document.documentElement.style.fontSize = '';
          });
        },
      }),
    );
    await mobCtx.close();

    const kakaoCtx = await browser.newContext({
      viewport: { width: 390, height: 760 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      locale: 'ko-KR',
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.5.0',
    });
    await installZeroWriteAndAssetMaskRoutes(kakaoCtx);
    const kakaoPage = await kakaoCtx.newPage();

    cells.push(
      await captureCell({
        page: kakaoPage,
        baseUrl: activeBaseUrl,
        routePath: '/uat/credeal-uat10-intro-guide.html',
        cellId: 'S3-CELL-4-KAKAO-INAPP-390x760',
        sheetNo: 3,
        titleKo: '카카오톡 인앱 웹뷰 (390x760) — 10인 UAT 가이드 스티키바 & 하단 세이프존',
        viewportLabel: '390x760 (KakaoTalk In-App)',
        isMobile: true,
        shotsDir,
      }),
    );

    // Sheet 4: Real published Unauthenticated Customer-Facing Recipient Views (390x760 KakaoTalk In-App) + Real 300x157 OG PNG
    let resolvedDcId = '';
    let customerDcRoute = '';
    let customerImRoute = '';
    let customerNlRoute = '';

    const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const sbServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const checkLiveHtml = async (routePath: string, extraRejectRe?: RegExp): Promise<boolean> => {
      try {
        const res = await fetch(`${activeBaseUrl}${routePath}`, { redirect: 'follow' });
        if (res.status !== 200) return false;
        const html = await res.text();
        if (html.length < 2000 || /\bNot Found\b/i.test(html) || html.includes('__next_error__')) return false;
        if (extraRejectRe && extraRejectRe.test(html)) return false;
        return true;
      } catch {
        return false;
      }
    };

    if (sbUrl && sbServiceKey) {
      const sb = createClient(sbUrl, sbServiceKey);
      const { data: dcRows } = await sb
        .from('workspace_items')
        .select('id, building_id, title, address')
        .eq('kind', 'dealcard')
        .in('status', ['published', 'sent'])
        .is('deleted_at', null)
        .is('revoked_at', null)
        .limit(10);
      for (const r of dcRows ?? []) {
        const candidateId = String(r.building_id || r.id || '').trim();
        if (!candidateId) continue;
        if (await checkLiveHtml(`/dc/${candidateId}`)) {
          resolvedDcId = candidateId;
          customerDcRoute = `/dc/${candidateId}`;
          if (typeof r.address === 'string' && r.address.trim()) extraSheet4Needles.push(r.address.trim());
          if (typeof r.title === 'string' && r.title.trim()) extraSheet4Needles.push(r.title.trim());
          break;
        }
      }

      const { data: imLinks } = await sb
        .from('im_share_links')
        .select('building_id, token')
        .eq('kind', 'im')
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .limit(10);
      for (const l of imLinks ?? []) {
        if (!l.building_id || !l.token) continue;
        const candidate = `/im-lite/${l.building_id}?token=${encodeURIComponent(String(l.token))}`;
        if (await checkLiveHtml(candidate, /token-required-im-screen|im-notfound-screen|준비하고 있어요|준비 중인 매물/)) {
          customerImRoute = candidate;
          const { data: bldgRow } = await sb
            .from('workspace_items')
            .select('title, address')
            .eq('building_id', String(l.building_id))
            .limit(3);
          for (const br of bldgRow ?? []) {
            if (typeof br.title === 'string' && br.title.trim()) extraSheet4Needles.push(br.title.trim());
            if (typeof br.address === 'string' && br.address.trim()) extraSheet4Needles.push(br.address.trim());
          }
          const { data: docRows } = await sb
            .from('document_objects')
            .select('body')
            .eq('building_id', String(l.building_id))
            .limit(2);
          for (const dr of docRows ?? []) {
            const bodyObj = (dr?.body ?? {}) as Record<string, unknown>;
            const rawDocTitle = String(bodyObj.heroTitle ?? bodyObj.title ?? '').trim();
            if (rawDocTitle) extraSheet4Needles.push(rawDocTitle);
            const ssotObj = (bodyObj.ssot_summary ?? {}) as Record<string, unknown>;
            const bldgName = String(ssotObj.building_name ?? ssotObj.name ?? '').trim();
            if (bldgName) extraSheet4Needles.push(bldgName);
          }
          break;
        }
      }

      const { data: nlRows } = await sb
        .from('magazine_editions')
        .select('broker_id, broker_user_id, edition_label, content')
        .in('status', ['published', 'sent'])
        .order('published_at', { ascending: false })
        .limit(15);
      for (const r of nlRows ?? []) {
        if (!r.broker_id || !r.edition_label) continue;
        const candidate = `/magazine/${r.broker_id}/${r.edition_label}`;
        if (await checkLiveHtml(candidate)) {
          customerNlRoute = candidate;
          const uid = r.broker_user_id ? String(r.broker_user_id) : '';
          const bpQuery = uid
            ? sb.from('broker_profiles').select('name, representative_name, card_name').eq('user_id', uid).maybeSingle()
            : sb.from('broker_profiles').select('name, representative_name, card_name').eq('slug', String(r.broker_id)).maybeSingle();
          const { data: bp } = await bpQuery;
          const contentObj = (r.content ?? {}) as Record<string, unknown>;
          const contentBroker = (contentObj.broker ?? {}) as Record<string, unknown>;
          const contentPublisher = (contentObj.publisher ?? {}) as Record<string, unknown>;
          for (const v of [
            bp?.name,
            bp?.representative_name,
            bp?.card_name,
            contentBroker.name,
            contentBroker.company,
            contentBroker.officeName,
            contentBroker.brokerageName,
            contentPublisher.name,
          ]) {
            const s = typeof v === 'string' ? v.trim() : '';
            if (s && s.length >= 2) extraSheet4Needles.push(s);
          }
          break;
        }
      }
    }

    if (!customerDcRoute || !customerImRoute || !customerNlRoute) {
      throw new Error(
        `[gen3-visual-pack] Failed to resolve live HTTP 200 Sheet 4 customer routes (dc=${Boolean(customerDcRoute)}, im=${Boolean(customerImRoute)}, nl=${Boolean(customerNlRoute)}). Refusing 404 fallback!`,
      );
    }

    const assertValidSheet4Cell = (cell: CellProbeTelemetry) => {
      if (/\bNot Found\b/i.test(cell.visibleCopyExcerpt) || cell.visibleCopyExcerpt.trim().length < 20) {
        throw new Error(
          `[gen3-visual-pack] Sheet 4 fail-loud: ${cell.cellId} (${cell.routePath}) rendered Not Found or empty content!`,
        );
      }
    };

    const dcCustCell = await captureCell({
      page: kakaoPage,
      baseUrl: activeBaseUrl,
      routePath: customerDcRoute,
      cellId: 'S4-CELL-1-CUST-DEALCARD',
      sheetNo: 4,
      titleKo: '비로그인 고객 수신 — 블라인드 딜카드 공개 뷰 (390x760 카톡 인앱)',
      viewportLabel: '390x760 (Unauth Kakao In-App)',
      isMobile: true,
      shotsDir,
      extraNeedles: extraSheet4Needles,
    });
    assertValidSheet4Cell(dcCustCell);
    cells.push(dcCustCell);

    const imCustCell = await captureCell({
      page: kakaoPage,
      baseUrl: activeBaseUrl,
      routePath: customerImRoute,
      cellId: 'S4-CELL-2-CUST-WEB-IM',
      sheetNo: 4,
      titleKo: '비로그인 고객 수신 — Web IM 공개 뷰 (390x760 카톡 인앱)',
      viewportLabel: '390x760 (Unauth Kakao In-App)',
      isMobile: true,
      shotsDir,
      extraNeedles: extraSheet4Needles,
    });
    assertValidSheet4Cell(imCustCell);
    cells.push(imCustCell);

    const nlCustCell = await captureCell({
      page: kakaoPage,
      baseUrl: activeBaseUrl,
      routePath: customerNlRoute,
      cellId: 'S4-CELL-3-CUST-NEWSLETTER',
      sheetNo: 4,
      titleKo: '비로그인 고객 수신 — 부동산뉴스 독자 뷰 (390x760 카톡 인앱)',
      viewportLabel: '390x760 (Unauth Kakao In-App)',
      isMobile: true,
      shotsDir,
      extraNeedles: extraSheet4Needles,
    });
    assertValidSheet4Cell(nlCustCell);
    cells.push(nlCustCell);

    // 300x157 KakaoTalk Share OG Thumbnail — fetch real /api/og/deal/{id}/kakao-v2 PNG!
    const ogCropPngPath = path.join(shotsDir, 'S4-CELL-4-KAKAO-OG-300x157.png');
    const ogRes = await fetch(`${activeBaseUrl}/api/og/deal/${resolvedDcId}/kakao-v2`);
    if (ogRes.status !== 200 || !(ogRes.headers.get('content-type') || '').startsWith('image/')) {
      throw new Error(`[gen3-visual-pack] Real Kakao OG endpoint returned ${ogRes.status} (${ogRes.headers.get('content-type')})`);
    }
    const ogBuf = Buffer.from(await ogRes.arrayBuffer());
    await sharp(ogBuf)
      .resize(600, 314, { fit: 'cover', position: 'centre' })
      .png()
      .toFile(ogCropPngPath);
    cells.push({
      cellId: 'S4-CELL-4-KAKAO-OG-300x157',
      sheetNo: 4,
      titleKo: '카카오톡 공유 OG 썸네일 실물 300x157 (2x Retina 600x314)',
      routePath: `/api/og/deal/[id]/kakao-v2`,
      viewportLabel: '300x157 OG PNG (2x)',
      horizontalOverflowPx: 0,
      visibleButtonCount: 0,
      sub44TouchCount: 0,
      primaryBlueCtaCount: 0,
      maxPrimaryCtaHeightPx: 0,
      aiActionButtonCount: 0,
      indigoAiActionCount: 0,
      whiteBgAiActionCount: 0,
      causalityBarPosition: 'not_mounted',
      brokerLeakCount: 0,
      headings: ['300x157 Kakao OG PNG'],
      buttonLabels: [],
      visibleCopyExcerpt:
        'Static 1200x630 -> 600x314 (300x157 @ 2x) KakaoTalk OG PNG verified HTTP 200 image/png',
      pngPath: ogCropPngPath,
    });
    await kakaoCtx.close();
  } finally {
    await browser.close();
    if (serverStop) serverStop();
  }

  // Compose 4 high-resolution contact sheets
  const sheet1Path = path.join(packDir, 'contact-sheet-1-4space-constancy.png');
  const sheet2Path = path.join(packDir, 'contact-sheet-2-state-transitions.png');
  const sheet3Path = path.join(packDir, 'contact-sheet-3-mobile-recipient-inapp.png');
  const sheet4Path = path.join(packDir, 'contact-sheet-4-customer-recipient-inapp.png');

  await composeContactSheetPng({
    cells: cells.filter((c) => c.sheetNo === 1).map((c) => ({ pngPath: c.pngPath })),
    outFile: sheet1Path,
    columns: 2,
    cellWidth: 1120,
    cellHeight: 700,
    gapPx: 18,
  });
  await composeContactSheetPng({
    cells: cells.filter((c) => c.sheetNo === 2).map((c) => ({ pngPath: c.pngPath })),
    outFile: sheet2Path,
    columns: 2,
    cellWidth: 1120,
    cellHeight: 700,
    gapPx: 18,
  });
  await composeContactSheetPng({
    cells: cells.filter((c) => c.sheetNo === 3).map((c) => ({ pngPath: c.pngPath })),
    outFile: sheet3Path,
    columns: 2,
    cellWidth: 520,
    cellHeight: 1120,
    gapPx: 18,
  });
  await composeContactSheetPng({
    cells: cells.filter((c) => c.sheetNo === 4).map((c) => ({ pngPath: c.pngPath })),
    outFile: sheet4Path,
    columns: 2,
    cellWidth: 520,
    cellHeight: 960,
    gapPx: 18,
  });

  // Build registered Fact Table & Evidence Bundle Markdown
  const factMap: Record<string, string | number> = {};
  for (const c of cells) {
    factMap[`FACT-${c.cellId}-OVERFLOW-PX`] = c.horizontalOverflowPx;
    factMap[`FACT-${c.cellId}-SUB44-CNT`] = c.sub44TouchCount;
    factMap[`FACT-${c.cellId}-INDIGO-AI-CNT`] = c.indigoAiActionCount;
    factMap[`FACT-${c.cellId}-WHITE-AI-CNT`] = c.whiteBgAiActionCount;
    factMap[`FACT-${c.cellId}-CTA-MAX-H`] = c.maxPrimaryCtaHeightPx;
    factMap[`FACT-${c.cellId}-BROKER-LEAK-CNT`] = c.brokerLeakCount ?? 0;
  }

  const bundleLines: string[] = [
    `# CRE DealCard Gen 3 (1-A 하이브리드) 시각 증거 번들 — 영역 ① & 영역 ④`,
    `- **Pack ID**: \`${packId}\` · **평가 빌드**: \`${buildStamp}\``,
    `- **포함 인화지 (좌상 → 우상 → 좌하 → 우하 2×2 순서)**:`,
    `  1. \`contact-sheet-1-4space-constancy.png\`: 4대 작업공간 데스크톱(1440×900) 2×2 정합성 대조`,
    `  2. \`contact-sheet-2-state-transitions.png\`: 홈 · 4열 스텝바 뉴스 편집기 · 딜카드 입력 상태 전이 · 15분 시연 가이드`,
    `  3. \`contact-sheet-3-mobile-recipient-inapp.png\`: 모바일 390×844(표준/21px 아주크게/IM) 및 카톡 인앱 390×760`,
    `  4. \`contact-sheet-4-customer-recipient-inapp.png\`: 비로그인 고객 수신 3종(딜카드 공개·Web IM·뉴스 독자뷰) 및 \`300×157\` 카톡 공유 OG 썸네일`,
    '',
    `## [실측 DOM 물리·시인성 사실표 (Fact Table)]`,
    ...Object.entries(factMap).map(([k, v]) => `- \`${k}\`: \`${v}\``),
    '',
    `## [셀별 상세 DOM 관측 텍스트 및 버튼 라벨 (spanQuote 인용 원문)]`,
    ...cells.flatMap((c) => [
      `### [${c.cellId}] ${c.titleKo} (\`${c.routePath}\` · \`${c.viewportLabel}\`)`,
      `- 가로 넘침: \`${c.horizontalOverflowPx}px\` · 가시 버튼 수: \`${c.visibleButtonCount}\` · 44px 미만 협소 타깃: \`${c.sub44TouchCount}\``,
      `- 블루 Primary CTA 수: \`${c.primaryBlueCtaCount}\` (최대 높이 \`${c.maxPrimaryCtaHeightPx}px\`) · 내부/테스트 문구 누출: \`${c.brokerLeakCount ?? 0}\``,
      `- AI 관련 액션 단추: 총 \`${c.aiActionButtonCount}\`개 중 Indigo 시그니처 \`${c.indigoAiActionCount}\`개 / 흰색 저대비 \`${c.whiteBgAiActionCount}\`개`,
      `- 미리보기 변경 인과바 위치: \`${c.causalityBarPosition}\``,
      `- 주요 제목(h1~h3): ${c.headings.length > 0 ? c.headings.map((h) => `"${h}"`).join(' · ') : '(없음)'}`,
      `- 주요 버튼/탭 라벨: ${c.buttonLabels.map((b) => `"${b}"`).join(', ')}`,
      `- 화면 가시 본문 발췌: ${c.visibleCopyExcerpt}`,
      '',
    ]),
  ];

  const goldenNeedles = [...collectSourceGoldenNeedles(rootDir), ...extraSheet4Needles]
    .map((n) => n.trim())
    .filter((n) => n.length >= 2 && !/^[가-힣0-9]{2,8}역$/.test(n))
    .sort((a, b) => b.length - a.length);
  const scrubGoldenNeedles = (input: string): string => {
    let out = input;
    for (const n of goldenNeedles) {
      if (!out.includes(n)) continue;
      const replacement = /(?:동\d*가|읍|면|동|리|\d+가)$/.test(n)
        ? '샘플동'
        : /(?:구|군)$/.test(n)
          ? '샘플구'
          : /시$/.test(n)
            ? '샘플시'
            : '샘플명';
      out = out.split(n).join(replacement);
    }
    return out;
  };

  const bundleText = bundleLines
    .map((ln) =>
      ln.trim().length === 0
        ? ''
        : scrubGoldenNeedles(
            scrubCouncilTextPreservingDates(ln, 4000)
              .replace(/\b\d{19}\b/g, '[SYNTH_PNU_19D]')
              .replace(/\b(?:3[3-8]\.\d{3,7}|12[6-9]\.\d{3,7})\b/g, '[VALID_KR_COORD]')
              .replace(/\b0\d{1,2}-\d{3,4}-\d{4}\b/g, '[SYNTH_PHONE_MASKED]')
              .replace(/([가-힣]+동)\s+\d+(?:-\d+)?(?:번지)?/g, '$1 [LOT_MASKED]')
              .replace(UNMASKED_ROAD_BLDG_RE, '$1[ROAD_NO_MASKED]'),
          ),
    )
    .join('\n');
  assertNoBinaryDataUriInText(bundleText, 'gen3-visual-evidence-bundle.md');

  const bundlePath = path.join(packDir, 'gen3-visual-evidence-bundle.md');
  const manifestPath = path.join(packDir, 'pack-manifest.json');
  const manifestObj = {
    schemaVersion: 'cre-gen3-visual-pack-manifest/1.0',
    packId,
    buildStamp,
    generatedAt: now.toISOString(),
    cellCount: cells.length,
    sheets: [
      'contact-sheet-1-4space-constancy.png',
      'contact-sheet-2-state-transitions.png',
      'contact-sheet-3-mobile-recipient-inapp.png',
      'contact-sheet-4-customer-recipient-inapp.png',
    ],
    factIds: Object.keys(factMap),
  };

  fs.writeFileSync(bundlePath, bundleText, 'utf8');
  fs.writeFileSync(manifestPath, JSON.stringify(manifestObj, null, 2), 'utf8');

  const writtenForEgress: Array<{ where: string; absPath: string; text: string }> = [
    { where: 'evidence-bundle.md', absPath: bundlePath, text: bundleText },
    { where: 'pack-manifest.json', absPath: manifestPath, text: JSON.stringify(manifestObj) },
  ];

  const registeredFactIds = Object.keys(factMap);
  for (const prov of FRONTIER_PROVIDERS) {
    const promptText = buildGen3VisualWebAppPrompt(prov, {
      buildStamp,
      packId,
      registeredFactIds,
    });
    assertNoBinaryDataUriInText(promptText, `prompt-${prov}.md`);
    const pPath = path.join(packDir, `prompt-${prov}.md`);
    fs.writeFileSync(pPath, promptText, 'utf8');
    writtenForEgress.push({ where: `prompt-${prov}.md`, absPath: pPath, text: promptText });
  }

  const howToMd = [
    `# Gen 3 (1-A 하이브리드) 외부 3대 웹앱 업로드 8분 가이드`,
    '',
    `## 1. 업로드할 공통 첨부 파일 5개 (\`.data/qa-council/gen3-hybrid-pack/\`)`,
    `1. \`contact-sheet-1-4space-constancy.png\``,
    `2. \`contact-sheet-2-state-transitions.png\``,
    `3. \`contact-sheet-3-mobile-recipient-inapp.png\``,
    `4. \`contact-sheet-4-customer-recipient-inapp.png\``,
    `5. \`gen3-visual-evidence-bundle.md\``,
    '',
    `## 2. 각 웹앱에 붙여넣을 전용 프롬프트 (총 3번)`,
    `- **Claude 웹앱**: 위 5개 파일 첨부 후 \`prompt-claude.md\` 전문 복사·붙여넣기 → 응답을 \`.data/qa-council/gen3-hybrid-inbox/claude.md\`(또는 \`.json\`)로 저장`,
    `- **ChatGPT 웹앱**: 위 5개 파일 첨부 후 \`prompt-chatgpt.md\` 전문 복사·붙여넣기 → 응답을 \`.data/qa-council/gen3-hybrid-inbox/chatgpt.md\`(또는 \`.json\`)로 저장`,
    `- **Gemini 웹앱**: 위 5개 파일 첨부 후 \`prompt-gemini.md\` 전문 복사·붙여넣기 → 응답을 \`.data/qa-council/gen3-hybrid-inbox/gemini.md\`(또는 \`.json\`)로 저장`,
    '',
    `## 3. 5대 영역 통합 합의 컴파일 (API ②·③·⑤ + 웹앱 ①·④ 자동 병합)`,
    `\`\`\`powershell`,
    `npm run qa:gen3:ingest`,
    `\`\`\``,
  ].join('\n');
  const howToPath = path.join(packDir, 'HOW_TO_RUN_3_WEBAPPS.md');
  fs.writeFileSync(howToPath, howToMd, 'utf8');

  const egress = runFinalPackEgressAudit({
    rootDir,
    packDir,
    writtenFiles: writtenForEgress,
    allowPublicSeoulNewsPlaces: true,
  });

  if (!egress.passed) {
    throw new Error(
      `[CC-05 Egress Audit Failed] ${egress.hits.length} hits detected! Inspect ${path.join(packDir, 'EGRESS_AUDIT.md')}`,
    );
  }

  console.log(`✅ [qa:gen3:visual-pack] Pack=${packId} (${buildStamp}) ready!`);
  console.log(`   - Cells Probed: ${cells.length} (4 Retina Contact Sheets composed)`);
  console.log(`   - CC-05 Egress: PASSED (0 PII/golden leaks)`);
  console.log(`   - Pack Folder:  ${packDir}`);
  console.log(`   - Inbox Folder: ${inboxDir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
