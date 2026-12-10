/**
 * @file scripts/qa/workspace-ux-council-pack.ts
 * @description Phase 2 Multimodal Evidence Pack Extractor for System Home (`/broker`) & 4-Door Workspaces
 *   (`npm run qa:ux:council-pack`).
 *
 * Emits into `.data/qa-council/workspace-ux-pack/`:
 *   - `contact-sheet-workspaces-desktop.png` (3x2 grid of 1440x900 Desktop views)
 *   - `contact-sheet-workspaces-mobile.png`  (3x2 grid of 390x844 Mobile views)
 *   - `workspace-ux-evidence-bundle.md`      (PPGT R1/R2 telemetry + Interactive Control Map + CC-03 Blind Controls)
 *   - `workspace-ux-grounding.json`          (Span-grounding SSOT for `workspace-ux-council-ingest.ts`)
 *   - `prompt-gemini.md`                     (Steve Jobs / Jony Ive Radical Essentialist Lens)
 *   - `prompt-claude.md`                     (Korean Senior CRE Broker UX Microcopy Lens)
 *   - `prompt-chatgpt.md`                    (Don Norman Affordance, Poka-Yoke & 4-Door Flow Lens)
 *   - `pack-manifest.json`
 *
 * Enforces fail-loud `validateBrokerUxPersonas()`, `verifyBrokerUxAntiSycophancyControls()`,
 * `assertTestSessionIsolation()`, zero-write API interception, and `CC-05` zero-PII egress gate.
 */

import { execSync, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as dotenv from 'dotenv';
import { chromium, type Browser, type Page } from '@playwright/test';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://offline-council-pack.supabase.co';
}
if (!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'offline-council-pack-anon-key';
}

import {
  validateBrokerUxPersonas,
  verifyBrokerUxAntiSycophancyControls,
} from '../../src/lib/qa/broker-ux-ppgt-loop';
import {
  FRONTIER_PROVIDERS,
  WORKSPACE_UX_SURFACES_6,
  buildSyntheticWorkspaceUxGroundingCatalog,
  buildWorkspaceUxEvidenceBundleMarkdown,
  buildWorkspaceUxSpecialistPrompt,
  computeWorkspaceSurfacePpgtSummary,
  sanitizeViewportTelemetryForEgress,
  scrubCouncilTextPreservingDates,
  type WorkspaceSurfaceGroundingEntry,
  type WorkspaceViewportTelemetry,
} from '../../src/lib/qa/frontier-council';
import { collectSourceGoldenNeedles } from './council-fixtures/fictionalize-golden';
import { runFinalPackEgressAudit } from './council-pack/egress';
import { buildIsolatedCouncilEnv } from './council-pack/server';
import {
  assertTestSessionIsolation,
  installZeroWriteAndAssetMaskRoutes,
  maskLiveDomPiiInPlace,
} from './council-pack/shared-probe';

interface CliArgs {
  skipCapture: boolean;
  baseUrl: string | null;
  port: number;
}

function parseArgs(argv: string[]): CliArgs {
  let skipCapture = false;
  let baseUrl: string | null = null;
  let port = 3279;
  for (const a of argv) {
    if (a === '--skip-capture') skipCapture = true;
    else if (a.startsWith('--base-url=')) baseUrl = a.slice('--base-url='.length).trim();
    else if (a.startsWith('--port=')) port = Number(a.slice('--port='.length)) || 3279;
  }
  return { skipCapture, baseUrl, port };
}

function resolveGitShortSha(): string {
  try {
    return execSync('git rev-parse --short HEAD', {
      stdio: ['ignore', 'pipe', 'ignore'],
      encoding: 'utf8',
    }).trim();
  } catch {
    return 'local';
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
  throw new Error(`[workspace-ux-pack] Isolated server did not respond at ${url} within ${timeoutMs}ms`);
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
    // ignore cleanup error
  }
}

async function startIsolatedWorkspaceServer(
  rootDir: string,
  port: number,
): Promise<{ baseUrl: string; mode: 'next_start' | 'next_dev'; stop: () => void }> {
  const hasProdBuild = fs.existsSync(path.join(rootDir, '.next', 'BUILD_ID'));
  const nextBin = path.join(rootDir, 'node_modules', 'next', 'dist', 'bin', 'next');
  const baseIsolatedEnv = buildIsolatedCouncilEnv(process.env, port);
  const env: NodeJS.ProcessEnv = {
    ...baseIsolatedEnv,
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
    mode: hasProdBuild ? 'next_start' : 'next_dev',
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

  return {
    cookies: adaptedCookies,
    origins: adaptedOrigins,
  };
}

const PUBLIC_STATION_RE = /^[가-힣0-9]{2,8}역$/;

function buildNeedleScrubber(rootDir: string): (s: string) => string {
  const needles = collectSourceGoldenNeedles(rootDir)
    .map((n) => n.trim())
    .filter((n) => n.length >= 2 && !PUBLIC_STATION_RE.test(n))
    .sort((a, b) => b.length - a.length);

  return (input: string): string => {
    let out = scrubCouncilTextPreservingDates(input, 2200);
    for (const needle of needles) {
      if (out.includes(needle)) {
        const rep = /(?:동\d*가|읍|면|동|리|\d+가)$/.test(needle)
          ? '샘플동'
          : /(?:구|군)$/.test(needle)
            ? '샘플구'
            : /시$/.test(needle)
              ? '샘플시'
              : '샘플매물';
        out = out.split(needle).join(rep);
      }
    }
    return out;
  };
}

async function probeWorkspaceViewport(
  page: Page,
  viewportLabel: 'desktop_1440x900' | 'mobile_390x844',
  scrubFn: (s: string) => string,
): Promise<WorkspaceViewportTelemetry> {
  const raw = (await page.evaluate(`(() => {
    const vpW = window.innerWidth;
    const vpH = window.innerHeight;
    const isVis = (el) => {
      if (!el || el.closest('.sr-only, [hidden], [aria-hidden="true"]')) return false;
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 2 && r.height > 2;
    };

    const headings = Array.from(document.querySelectorAll('h1, h2, h3'))
      .filter(isVis)
      .map((el) => (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim())
      .filter((t) => t.length >= 2 && t.length <= 64)
      .slice(0, 14);

    const interactiveEls = Array.from(
      document.querySelectorAll('button, a[href], [role="tab"], [role="button"], summary')
    ).filter(isVis);

    let aboveFoldActionCount = 0;
    const primaryCtaLabels = [];
    const labelFreq = new Map();
    const sub44ButtonLabels = [];
    let sub44ButtonsCount = 0;
    const zeroCountChips = [];
    const interactiveControls = [];

    for (const el of interactiveEls) {
      const r = el.getBoundingClientRect();
      const rawLabel = (
        el.innerText ||
        el.getAttribute('aria-label') ||
        el.getAttribute('title') ||
        ''
      ).replace(/\\s+/g, ' ').trim();
      const label = rawLabel.slice(0, 48);
      if (!label) continue;

      if (r.top >= 0 && r.top < vpH && r.left >= 0 && r.left < vpW) {
        aboveFoldActionCount += 1;
        labelFreq.set(label, (labelFreq.get(label) || 0) + 1);

        const st = window.getComputedStyle(el);
        const bg = st.backgroundColor || '';
        const isHighEmphasis =
          bg &&
          bg !== 'rgba(0, 0, 0, 0)' &&
          bg !== 'transparent' &&
          !bg.includes('255, 255, 255') &&
          !bg.includes('248, 250, 252') &&
          !bg.includes('245, 245, 247') &&
          !bg.includes('241, 245, 249') &&
          r.width >= 88 &&
          r.height >= 36;
        if (isHighEmphasis && primaryCtaLabels.length < 6 && !primaryCtaLabels.includes(label)) {
          primaryCtaLabels.push(label);
        }
      }

      if (vpW <= 480 && (r.height < 42 || r.width < 42) && r.top >= 0 && r.top < vpH) {
        sub44ButtonsCount += 1;
        if (sub44ButtonLabels.length < 8) {
          sub44ButtonLabels.push(label + '(' + Math.round(r.width) + 'x' + Math.round(r.height) + ')');
        }
      }

      if (/\\(\\s*0\\s*건?\\s*\\)|\\b0건$/.test(label) && zeroCountChips.length < 6) {
        zeroCountChips.push(label);
      }

      if (interactiveControls.length < 28) {
        const href = el.getAttribute('href') || el.getAttribute('role') || el.tagName.toLowerCase();
        interactiveControls.push({ label, roleOrHref: href.slice(0, 72) });
      }
    }

    const duplicateCtaLabels = Array.from(labelFreq.entries())
      .filter(([lbl, cnt]) => cnt >= 2 && lbl.length >= 2)
      .map(([lbl, cnt]) => lbl + 'x' + cnt)
      .slice(0, 6);

    const sub16InputsCount = Array.from(
      document.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), textarea, select')
    )
      .filter(isVis)
      .filter((el) => parseFloat(window.getComputedStyle(el).fontSize || '16') < 15.5)
      .length;

    const badgeCandidates = Array.from(document.querySelectorAll('span, div'))
      .filter(isVis)
      .filter((el) => {
        if (el.children.length > 1) return false;
        if (el.closest('button, a[href], [role="tab"], [role="button"]')) return false;
        const txt = (el.innerText || '').replace(/\\s+/g, ' ').trim();
        if (txt.length < 2 || txt.length > 22) return false;
        const st = window.getComputedStyle(el);
        const br = parseFloat(st.borderRadius || '0');
        const bg = st.backgroundColor || '';
        return br >= 8 && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent' && !bg.includes('255, 255, 255');
      });

    const badges = [];
    for (const b of badgeCandidates) {
      const t = (b.innerText || '').replace(/\\s+/g, ' ').trim();
      if (t && !badges.includes(t) && badges.length < 14) badges.push(t);
    }

    const overflowPx = Math.max(0, Math.round(document.documentElement.scrollWidth - vpW));

    let col3PreviewTopYPx = null;
    if (vpW >= 1280) {
      const previewCands = Array.from(document.querySelectorAll(
        '[data-testid="workspace-col-preview"], [data-testid$="-preview-slot"], aside:last-of-type'
      ));
      const previewCand = previewCands.find((el) => isVis(el));
      if (previewCand) {
        col3PreviewTopYPx = Math.max(0, Math.round(previewCand.getBoundingClientRect().top));
      }
    }

    const bodyText = (document.body.innerText || '').replace(/\\s+/g, ' ').trim();
    const hasSaveOrSafetySignal = /저장|자동|블라인드|비공개|보호|연결|실시간/.test(bodyText);

    return {
      aboveFoldActionCount,
      primaryCtaCount: primaryCtaLabels.length,
      primaryCtaLabels,
      duplicateCtaLabels,
      decorativeBadgeCount: badges.length,
      overflowPx,
      sub44ButtonsCount,
      sub44ButtonLabels,
      sub16InputsCount,
      zeroCountChips,
      col3PreviewTopYPx,
      hasSaveOrSafetySignal,
      headings,
      interactiveControls,
      badges,
      visibleCopyExcerpt: bodyText.slice(0, 1400),
    };
  })()`)) as Omit<WorkspaceViewportTelemetry, 'viewportLabel'>;

  return sanitizeViewportTelemetryForEgress({
    viewportLabel,
    ...raw,
    primaryCtaLabels: raw.primaryCtaLabels.map(scrubFn),
    duplicateCtaLabels: raw.duplicateCtaLabels.map(scrubFn),
    sub44ButtonLabels: raw.sub44ButtonLabels.map(scrubFn),
    zeroCountChips: raw.zeroCountChips.map(scrubFn),
    headings: raw.headings.map(scrubFn),
    interactiveControls: raw.interactiveControls.map((c) => ({
      label: scrubFn(c.label),
      roleOrHref: scrubFn(c.roleOrHref),
    })),
    badges: raw.badges.map(scrubFn),
    visibleCopyExcerpt: scrubFn(raw.visibleCopyExcerpt),
  });
}

function escHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function renderFramedWorkspaceContactSheet(params: {
  browser: Browser;
  outPath: string;
  mode: 'desktop' | 'mobile';
  panels: Array<{
    surfaceId: string;
    titleKo: string;
    routePath: string;
    r2Mean: number;
    actionCount: number;
    sub44Count: number;
    pngPath: string;
  }>;
}): Promise<boolean> {
  const validPanels = params.panels.filter((p) => fs.existsSync(p.pngPath));
  if (validPanels.length === 0) return false;

  const isDesktop = params.mode === 'desktop';
  const cardW = isDesktop ? 740 : 390;
  const imgH = isDesktop ? 462 : 844;
  const boardW = 3 * cardW + 4 * 20;

  const cardsHtml = validPanels
    .map((p) => {
      const b64 = fs.readFileSync(p.pngPath).toString('base64');
      return `<div style="width:${cardW}px;background:#1E293B;border:1px solid #334155;border-radius:14px;overflow:hidden;display:flex;flex-direction:column;">
        <div style="padding:10px 14px;background:#0F172A;border-bottom:1px solid #334155;display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <div style="display:flex;align-items:center;gap:8px;min-width:0;">
            <span style="background:#FDE047;color:#0F172A;font-size:12px;font-weight:900;padding:2px 8px;border-radius:999px;flex-shrink:0;">${escHtml(p.surfaceId)}</span>
            <span style="color:#F8FAFC;font-size:13px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escHtml(p.titleKo)}</span>
          </div>
          <span style="color:#93C5FD;font-size:11.5px;font-weight:800;flex-shrink:0;">R2 ${p.r2Mean.toFixed(2)} · 액션 ${p.actionCount}${!isDesktop ? ` · <44px ${p.sub44Count}` : ''}</span>
        </div>
        <img src="data:image/png;base64,${b64}" style="width:${cardW}px;height:${imgH}px;object-fit:cover;display:block;background:#F8FAFC;" />
      </div>`;
    })
    .join('');

  const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"/>
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; font-family: 'Malgun Gothic', 'Pretendard', sans-serif; }
      body { width: ${boardW}px; background: #0B1120; padding: 20px; }
    </style></head><body>
    <div style="display:grid;grid-template-columns:repeat(3, ${cardW}px);gap:20px;">
      ${cardsHtml}
    </div>
  </body></html>`;

  const ctx = await params.browser.newContext({
    viewport: { width: boardW, height: isDesktop ? 1120 : 1860 },
    deviceScaleFactor: 1,
  });
  try {
    const page = await ctx.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    await page.screenshot({ path: params.outPath, fullPage: true });
    return true;
  } finally {
    await ctx.close();
  }
}

async function main(): Promise<void> {
  const personaCheck = validateBrokerUxPersonas();
  if (!personaCheck.valid) {
    throw new Error(`[workspace-ux-pack] Persona Invariant Violation: ${personaCheck.violations.join(' | ')}`);
  }
  const controlCheck = verifyBrokerUxAntiSycophancyControls();
  if (!controlCheck.passed) {
    throw new Error(`[workspace-ux-pack] Anti-Sycophancy Control Failure: ${controlCheck.failures.join(' | ')}`);
  }

  const rootDir = process.cwd();
  const args = parseArgs(process.argv.slice(2));
  const packDir = path.join(rootDir, '.data', 'qa-council', 'workspace-ux-pack');
  const inboxDir = path.join(rootDir, '.data', 'qa-council', 'workspace-ux-inbox');
  const shotsDir = path.join(rootDir, '.data', 'qa-council', 'work', 'workspace-ux-shots');

  fs.mkdirSync(packDir, { recursive: true });
  fs.mkdirSync(inboxDir, { recursive: true });
  fs.mkdirSync(shotsDir, { recursive: true });

  const now = new Date();
  const compactIso = now.toISOString().replace(/[-:.TZ]/g, '');
  const packId = `pack-${compactIso.slice(0, 8)}-t${compactIso.slice(8, 14)}`;
  const sha = resolveGitShortSha();
  const buildStamp = `cre-ux-workspaces-${sha}`;
  const scrubFn = buildNeedleScrubber(rootDir);

  let catalog: WorkspaceSurfaceGroundingEntry[] = [];
  let desktopSheetWritten = false;
  let mobileSheetWritten = false;
  let captureMode: 'live_isolated' | 'synthetic_fallback' = 'synthetic_fallback';

  if (args.skipCapture) {
    catalog = buildSyntheticWorkspaceUxGroundingCatalog();
  } else {
    const authPath = path.join(rootDir, 'e2e', '.auth', 'user.json');
    const hasAuth = assertTestSessionIsolation(authPath);
    if (!hasAuth) {
      throw new Error(`[workspace-ux-pack] Missing isolated E2E auth state at ${authPath}`);
    }

    let serverStop: (() => void) | null = null;
    let activeBaseUrl = args.baseUrl;
    if (!activeBaseUrl) {
      const srv = await startIsolatedWorkspaceServer(rootDir, args.port);
      activeBaseUrl = srv.baseUrl;
      serverStop = srv.stop;
    }

    const adaptedStorageState = buildHostAdaptedStorageState(authPath, activeBaseUrl);
    const browser = await chromium.launch({ headless: true });
    try {
      const desktopCtx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        locale: 'ko-KR',
        storageState: adaptedStorageState,
      });
      await installZeroWriteAndAssetMaskRoutes(desktopCtx);

      const mobileCtx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        locale: 'ko-KR',
        storageState: adaptedStorageState,
      });
      await installZeroWriteAndAssetMaskRoutes(mobileCtx);

      const desktopPage = await desktopCtx.newPage();
      const mobilePage = await mobileCtx.newPage();

      const desktopPanels: Array<{
        surfaceId: string;
        titleKo: string;
        routePath: string;
        r2Mean: number;
        actionCount: number;
        sub44Count: number;
        pngPath: string;
      }> = [];
      const mobilePanels: typeof desktopPanels = [];

      for (const spec of WORKSPACE_UX_SURFACES_6) {
        const targetUrl = `${activeBaseUrl}${spec.routePath}`;

        // 1) Desktop 1440x900 capture + R1 probe
        await desktopPage.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 });
        await desktopPage.waitForLoadState('networkidle', { timeout: 6_000 }).catch(() => {});
        await desktopPage
          .waitForFunction(
            `!document.body.innerText.includes('작업 공간 로딩 중') && !document.body.innerText.includes('편집실을 불러오는 중') && !document.body.innerText.includes('이전 부동산뉴스를 불러오는 중')`,
            undefined,
            { timeout: 8_000 },
          )
          .catch(() => {});
        await desktopPage.waitForTimeout(550);
        if (new URL(desktopPage.url()).pathname.startsWith('/login')) {
          throw new Error(
            `[workspace-ux-pack] Auth redirect to /login detected while capturing ${spec.routePath} (${desktopPage.url()}). Refresh e2e/.auth/user.json.`,
          );
        }
        await maskLiveDomPiiInPlace(desktopPage);
        const desktopTel = await probeWorkspaceViewport(desktopPage, 'desktop_1440x900', scrubFn);
        const deskPng = path.join(shotsDir, `${spec.surfaceId}_desktop.png`);
        await desktopPage.screenshot({ path: deskPng, fullPage: false });

        // 2) Mobile 390x844 capture + R1 probe
        await mobilePage.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 });
        await mobilePage.waitForLoadState('networkidle', { timeout: 6_000 }).catch(() => {});
        await mobilePage
          .waitForFunction(
            `!document.body.innerText.includes('작업 공간 로딩 중') && !document.body.innerText.includes('편집실을 불러오는 중') && !document.body.innerText.includes('이전 부동산뉴스를 불러오는 중')`,
            undefined,
            { timeout: 8_000 },
          )
          .catch(() => {});
        await mobilePage.waitForTimeout(550);
        await maskLiveDomPiiInPlace(mobilePage);
        const mobileTel = await probeWorkspaceViewport(mobilePage, 'mobile_390x844', scrubFn);
        const mobPng = path.join(shotsDir, `${spec.surfaceId}_mobile.png`);
        await mobilePage.screenshot({ path: mobPng, fullPage: false });

        const ppgtSummary = computeWorkspaceSurfacePpgtSummary({
          spec,
          desktop: desktopTel,
          mobile: mobileTel,
        });

        catalog.push({
          surfaceId: spec.surfaceId,
          routePath: spec.routePath,
          titleKo: spec.titleKo,
          doorRoleKo: spec.doorRoleKo,
          coreTaskGoalKo: spec.coreTaskGoalKo,
          tuningPersonaIds: spec.tuningPersonaIds,
          keyAuditQuestionsKo: spec.keyAuditQuestionsKo,
          desktop: desktopTel,
          mobile: mobileTel,
          ppgtSummary,
        });

        desktopPanels.push({
          surfaceId: spec.surfaceId,
          titleKo: spec.titleKo,
          routePath: spec.routePath,
          r2Mean: ppgtSummary.meanR2Overall,
          actionCount: desktopTel.aboveFoldActionCount,
          sub44Count: desktopTel.sub44ButtonsCount,
          pngPath: deskPng,
        });
        mobilePanels.push({
          surfaceId: spec.surfaceId,
          titleKo: spec.titleKo,
          routePath: spec.routePath,
          r2Mean: ppgtSummary.meanR2Overall,
          actionCount: mobileTel.aboveFoldActionCount,
          sub44Count: mobileTel.sub44ButtonsCount,
          pngPath: mobPng,
        });
      }

      await desktopCtx.close();
      await mobileCtx.close();

      desktopSheetWritten = await renderFramedWorkspaceContactSheet({
        browser,
        outPath: path.join(packDir, 'contact-sheet-workspaces-desktop.png'),
        mode: 'desktop',
        panels: desktopPanels,
      });
      mobileSheetWritten = await renderFramedWorkspaceContactSheet({
        browser,
        outPath: path.join(packDir, 'contact-sheet-workspaces-mobile.png'),
        mode: 'mobile',
        panels: mobilePanels,
      });
      captureMode = 'live_isolated';
    } finally {
      await browser.close();
      if (serverStop) serverStop();
    }
  }

  const generatedAtIso = now.toISOString();
  const bundleMd = buildWorkspaceUxEvidenceBundleMarkdown({
    packId,
    buildStamp,
    generatedAtIso,
    captureMode,
    catalog,
  });
  const catalogJson = JSON.stringify(catalog, null, 2);
  const manifestJson = JSON.stringify(
    {
      schemaVersion: 'cre-workspace-ux-pack-manifest/1.0',
      packId,
      buildStamp,
      generatedAtIso,
      captureMode,
      surfaceCount: catalog.length,
      desktopSheetWritten,
      mobileSheetWritten,
    },
    null,
    2,
  );

  const writtenFiles: Array<{ where: string; absPath: string; text: string }> = [];
  const writeTracked = (relName: string, text: string) => {
    const absPath = path.join(packDir, relName);
    fs.writeFileSync(absPath, text, 'utf8');
    writtenFiles.push({ where: relName, absPath, text });
  };

  writeTracked('workspace-ux-evidence-bundle.md', bundleMd);
  writeTracked('workspace-ux-grounding.json', catalogJson);
  writeTracked('pack-manifest.json', manifestJson);

  for (const prov of FRONTIER_PROVIDERS) {
    const promptMd = buildWorkspaceUxSpecialistPrompt(prov, {
      packId,
      buildStamp,
      catalog,
    });
    writeTracked(`prompt-${prov}.md`, promptMd);
  }

  const egressRes = runFinalPackEgressAudit({
    rootDir,
    packDir,
    writtenFiles,
  });
  if (!egressRes.passed) {
    throw new Error(
      `[workspace-ux-pack] CC-05 Egress Gate BLOCKED (${egressRes.hits.length} hits): ${egressRes.hits
        .slice(0, 5)
        .map((h) => `${h.where}:${h.kind}:${h.sample}`)
        .join(', ')}`,
    );
  }

  console.log(`✅ [workspace-ux-council-pack] Pack=${packId} (${buildStamp})`);
  console.log(`   - Surfaces Audited:  ${catalog.length} (UX-HOME + 4 Workspaces)`);
  console.log(`   - Contact Sheets:    Desktop=${desktopSheetWritten}, Mobile=${mobileSheetWritten}`);
  console.log(`   - CC-05 Egress Gate: PASS (0 PII / 0 Golden Needle leaks)`);
  console.log(`   - Pack Directory:    ${packDir}`);
  console.log(`   - Reply Inbox:       ${inboxDir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
