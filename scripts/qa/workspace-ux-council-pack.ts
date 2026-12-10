/**
 * @file scripts/qa/workspace-ux-council-pack.ts
 * @description Phase 2 Multimodal Evidence Pack Extractor:
 *   - Pack v1 (`npm run qa:ux:council-pack`): System Home (`/broker`) & 4-Door Workspaces
 *   - Pack v2 (`npm run qa:ux:council-pack:v2` / `--gen=2`): Upgraded R1 Real Telemetry
 *     (WCAG contrast, clipped buttons, console/HTTP errors, `.sr-only`-clean visible copy, chrome vs list actions)
 *     + 6 Interactive / Accessibility Edge / Buyer In-App Recipient Surfaces (`WORKSPACE_UX_V2_SURFACES_6`).
 */

import { execSync, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as dotenv from 'dotenv';
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test';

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
  WORKSPACE_UX_V2_SURFACES_6,
  buildSyntheticWorkspaceUxGroundingCatalog,
  buildSyntheticWorkspaceUxV2GroundingCatalog,
  buildWorkspaceUxEvidenceBundleMarkdown,
  buildWorkspaceUxSpecialistPrompt,
  computeWorkspaceSurfacePpgtSummary,
  sanitizeViewportTelemetryForEgress,
  scrubCouncilTextPreservingDates,
  type WorkspaceSurfaceGroundingEntry,
  type WorkspaceUxSurfaceSpec,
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
  gen: 1 | 2;
}

function parseArgs(argv: string[]): CliArgs {
  let skipCapture = false;
  let baseUrl: string | null = null;
  let port = 3279;
  let gen: 1 | 2 = 1;
  for (const a of argv) {
    if (a === '--skip-capture') skipCapture = true;
    else if (a === '--gen=2' || a === '--v2') gen = 2;
    else if (a.startsWith('--base-url=')) baseUrl = a.slice('--base-url='.length).trim();
    else if (a.startsWith('--port=')) port = Number(a.slice('--port='.length)) || 3279;
  }
  return { skipCapture, baseUrl, port, gen };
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

interface PageRuntimeErrorTracker {
  reset: () => void;
  snapshot: () => { consoleErrorCount: number; httpErrorCount: number };
}

function attachRuntimeErrorTracker(page: Page): PageRuntimeErrorTracker {
  let consoleErrorCount = 0;
  let httpErrorCount = 0;
  page.on('pageerror', () => {
    consoleErrorCount += 1;
  });
  page.on('response', (res) => {
    const url = res.url();
    const status = res.status();
    if (status >= 400 && (/\/api\//.test(url) || /\/rest\/v1\//.test(url))) {
      httpErrorCount += 1;
    }
  });
  return {
    reset: () => {
      consoleErrorCount = 0;
      httpErrorCount = 0;
    },
    snapshot: () => ({ consoleErrorCount, httpErrorCount }),
  };
}

async function waitWorkspaceHydrated(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle', { timeout: 6_000 }).catch(() => {});
  await page
    .waitForFunction(
      `!document.body.innerText.includes('작업 공간 로딩 중') && !document.body.innerText.includes('편집실을 불러오는 중') && !document.body.innerText.includes('이전 부동산뉴스를 불러오는 중')`,
      undefined,
      { timeout: 8_000 },
    )
    .catch(() => {});
  await page.waitForTimeout(550);
}

async function probeWorkspaceViewport(
  page: Page,
  viewportLabel: 'desktop_1440x900' | 'mobile_390x844' | 'mobile_375x660',
  scrubFn: (s: string) => string,
  runtimeErrors?: { consoleErrorCount: number; httpErrorCount: number },
  opts?: { expectUnauthBuyer?: boolean },
): Promise<WorkspaceViewportTelemetry> {
  const raw = (await page.evaluate(`(() => {
    const vpW = window.innerWidth;
    const vpH = window.innerHeight;
    const isHiddenA11y = (el) =>
      Boolean(el && el.closest('.sr-only, [hidden], [aria-hidden="true"], script, style, noscript'));
    const isHiddenInTree = (el) => {
      let cur = el;
      while (cur && cur !== document.documentElement) {
        const st = window.getComputedStyle(cur);
        if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) {
          return true;
        }
        const p = cur.parentElement;
        if (p && p.tagName === 'DETAILS' && !p.hasAttribute('open') && cur.tagName !== 'SUMMARY') {
          return true;
        }
        cur = p;
      }
      return false;
    };
    const isVis = (el) => {
      if (!el || isHiddenA11y(el) || isHiddenInTree(el)) return false;
      const r = el.getBoundingClientRect();
      return r.width > 2 && r.height > 2;
    };

    const getCleanVisibleText = (root) => {
      if (!root) return '';
      const parts = [];
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          const p = node.parentElement;
          if (!p || isHiddenA11y(p) || isHiddenInTree(p)) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        },
      });
      let n;
      while ((n = walker.nextNode())) {
        const t = (n.nodeValue || '').replace(/\\s+/g, ' ').trim();
        if (t) parts.push(t);
      }
      return parts.join(' ').replace(/\\s+/g, ' ').trim();
    };

    const parseRgb = (cssColor) => {
      if (!cssColor) return null;
      const m = cssColor.match(/rgba?\\(\\s*(\\d+)\\s*,\\s*(\\d+)\\s*,\\s*(\\d+)(?:\\s*,\\s*([0-9.]+))?\\s*\\)/);
      if (!m) return null;
      const a = m[4] !== undefined ? parseFloat(m[4]) : 1;
      if (a < 0.15) return null;
      return [Number(m[1]), Number(m[2]), Number(m[3]), a];
    };
    const relLum = (rgb) => {
      const chan = (c) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * chan(rgb[0]) + 0.7152 * chan(rgb[1]) + 0.0722 * chan(rgb[2]);
    };
    const resolveEffectiveBg = (el) => {
      let cur = el;
      while (cur && cur !== document.documentElement) {
        if (cur.getAttribute && cur.getAttribute('data-theme-lock') === 'dark') {
          return [15, 23, 42, 1];
        }
        const st = window.getComputedStyle(cur);
        const parsed = parseRgb(st.backgroundColor);
        if (parsed && parsed[3] >= 0.65) return parsed;
        const bgImg = st.backgroundImage || '';
        if (bgImg && bgImg !== 'none') {
          const gradMatch = bgImg.match(/rgba?\\(\\s*\\d+\\s*,\\s*\\d+\\s*,\\s*\\d+(?:\\s*,\\s*[0-9.]+)?\\s*\\)/);
          if (gradMatch) {
            const gParsed = parseRgb(gradMatch[0]);
            if (gParsed && gParsed[3] >= 0.65) return gParsed;
          }
        }
        cur = cur.parentElement;
      }
      return [248, 250, 252, 1];
    };
    const calcContrast = (fg, bg) => {
      const l1 = relLum(fg);
      const l2 = relLum(bg);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    const headings = Array.from(document.querySelectorAll('h1, h2, h3'))
      .filter(isVis)
      .map((el) => getCleanVisibleText(el))
      .filter((t) => t.length >= 2 && t.length <= 64)
      .slice(0, 14);

    const interactiveEls = Array.from(
      document.querySelectorAll('button, a[href], [role="tab"], [role="button"], summary')
    )
      .filter(isVis)
      .filter((el) => {
        const aria = el.getAttribute('aria-label') || '';
        const role = el.getAttribute('role') || '';
        return role !== 'separator' && !/패널 너비 조절/.test(aria);
      });

    const editorColEl = document.querySelector('[data-testid="workspace-col-editor"]');
    const resolveActionChunk = (el) => {
      const dialog = el.closest('[role="dialog"], [data-testid="presend-confirmation-sheet"]');
      if (dialog) return dialog;
      const topbar = el.closest('[data-testid="workspace-topbar"]');
      if (topbar) return topbar;
      const bottomNav = el.closest('[data-testid="workspace-bottom-nav"]');
      if (bottomNav) return bottomNav;
      const listCol = el.closest('[data-testid="workspace-col-list"]');
      if (listCol) return listCol;
      const primaryBar = el.closest(
        '[data-testid="im-bottom-action-bar"], [data-testid="public-dealcard-sticky-cta"]'
      );
      if (primaryBar) return primaryBar;
      const previewCol = el.closest(
        '[data-testid="workspace-col-preview"], [data-testid$="-preview-slot"]'
      );
      if (previewCol) return previewCol;
      const tablist = el.closest('[role="tablist"]');
      if (tablist && (!el.closest('section') || !editorColEl)) return tablist;
      if (editorColEl && editorColEl.contains(el)) {
        let topSection = null;
        let cur = el;
        while (cur && cur !== editorColEl) {
          if (cur.tagName === 'SECTION' || cur.getAttribute('role') === 'alert') {
            topSection = cur;
          }
          cur = cur.parentElement;
        }
        if (topSection) return topSection;
        return editorColEl;
      }
      return (
        el.closest('section, header, footer, nav, [role="group"], [role="radiogroup"], details') ||
        el
      );
    };

    let aboveFoldActionCount = 0;
    let chromeActionCount = 0;
    const actionGroupEls = new Set();
    const primaryCtaLabels = [];
    const labelFreq = new Map();
    const sub44ButtonLabels = [];
    let sub44ButtonsCount = 0;
    const zeroCountChips = [];
    const clippedButtonLabels = [];
    let clippedButtonsCount = 0;
    const lowContrastSamples = [];
    let lowContrastCount = 0;
    const interactiveControls = [];

    const isRepeatableListRow = (el) => {
      const tid = el.getAttribute('data-testid') || '';
      if (/^(dealcard-item-|im-list-item-|inbox-thread-|edition-item-|magazine-edition-item-)/.test(tid)) {
        return true;
      }
      const inListCol = Boolean(
        el.closest('[data-testid="workspace-col-list"], [data-testid="ws-date-grouped-list"]')
      );
      if (inListCol && el.tagName === 'BUTTON' && el.getAttribute('aria-current') !== null) {
        return true;
      }
      if (inListCol && el.closest('[data-testid^="ws-date-group-"]')) {
        return true;
      }
      return false;
    };

    for (const el of interactiveEls) {
      const r = el.getBoundingClientRect();
      const visibleTxt = getCleanVisibleText(el);
      const rawLabel = (
        visibleTxt ||
        el.getAttribute('aria-label') ||
        el.getAttribute('title') ||
        ''
      ).replace(/\\s+/g, ' ').trim();
      const label = rawLabel.slice(0, 48);
      if (!label) continue;

      if (r.top >= 0 && r.top < vpH && r.left >= 0 && r.left < vpW) {
        aboveFoldActionCount += 1;
        const isListRow = isRepeatableListRow(el);
        if (!isListRow) {
          chromeActionCount += 1;
          actionGroupEls.add(resolveActionChunk(el));
        }
        labelFreq.set(label, (labelFreq.get(label) || 0) + 1);

        const st = window.getComputedStyle(el);
        const bg = st.backgroundColor || '';
        const isStarterMemoPrimary =
          el.getAttribute('data-testid') === 'dealcard-generate-from-memo-btn';
        const isNavOrToggle =
          (!isStarterMemoPrimary &&
            (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true')) ||
          el.getAttribute('data-pastel-pill') === 'true' ||
          el.getAttribute('role') === 'switch' ||
          el.getAttribute('role') === 'tab' ||
          el.tagName === 'SUMMARY' ||
          Boolean(el.closest('[data-testid="workspace-topbar"], [data-testid="workspace-bottom-nav"]'));
        const isHighEmphasis =
          !isNavOrToggle &&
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

        // Clipped button/tab probe (checks direct overflow AND [role="tab"] truncated child labels)
        const roleAttr = el.getAttribute('role') || '';
        const truncChild = roleAttr === 'tab' ? el.querySelector('.truncate') : null;
        const isTabTruncated = Boolean(
          truncChild && truncChild.scrollWidth > truncChild.clientWidth + 3
        );
        if (
          !isListRow &&
          !el.hasAttribute('disabled') &&
          (isTabTruncated ||
            (st.textOverflow !== 'ellipsis' &&
              !el.querySelector('.truncate') &&
              (st.overflowX === 'hidden' || st.overflow === 'hidden') &&
              el.scrollWidth > el.clientWidth + 5))
        ) {
          clippedButtonsCount += 1;
          if (clippedButtonLabels.length < 6) {
            clippedButtonLabels.push(label);
          }
        }

        // WCAG contrast probe on non-disabled buttons/tabs with opaque backgrounds
        if (!el.hasAttribute('disabled') && el.getAttribute('aria-disabled') !== 'true') {
          const fgRgb = parseRgb(st.color);
          const bgRgb = resolveEffectiveBg(el);
          if (fgRgb && bgRgb) {
            const ratio = calcContrast(fgRgb, bgRgb);
            if (ratio < 3.1) {
              lowContrastCount += 1;
              if (lowContrastSamples.length < 5) {
                lowContrastSamples.push(label + '(' + ratio.toFixed(1) + ':1)');
              }
            }
          }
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
        interactiveControls.push({ label, roleOrHref: href });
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
        const txt = getCleanVisibleText(el);
        if (txt.length < 2 || txt.length > 22) return false;
        const st = window.getComputedStyle(el);
        const br = parseFloat(st.borderRadius || '0');
        const bg = st.backgroundColor || '';
        return br >= 8 && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent' && !bg.includes('255, 255, 255');
      });

    const badges = [];
    for (const b of badgeCandidates) {
      const t = getCleanVisibleText(b);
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

    const bodyText = getCleanVisibleText(document.body);
    const hasSaveOrSafetySignal = /저장|자동|블라인드|비공개|보호|연결|실시간|등록번호|공인중개사/.test(bodyText);
    const onLoginPath = window.location.pathname.startsWith('/login');

    return {
      aboveFoldActionCount,
      chromeActionCount,
      aboveFoldActionGroups: Math.max(1, Math.min(14, actionGroupEls.size || 1)),
      primaryCtaCount: primaryCtaLabels.length,
      primaryCtaLabels,
      duplicateCtaLabels,
      decorativeBadgeCount: badges.length,
      overflowPx,
      sub44ButtonsCount,
      sub44ButtonLabels,
      sub16InputsCount,
      zeroCountChips,
      clippedButtonsCount,
      clippedButtonLabels,
      lowContrastCount,
      lowContrastSamples,
      onLoginPath,
      col3PreviewTopYPx,
      hasSaveOrSafetySignal,
      headings,
      interactiveControls,
      badges,
      visibleCopyExcerpt: bodyText.slice(0, 1400),
    };
  })()`)) as Omit<
    WorkspaceViewportTelemetry,
    'viewportLabel' | 'consoleErrorCount' | 'httpErrorCount' | 'blockingModalOrLoginWallDetected'
  > & { onLoginPath: boolean };

  return sanitizeViewportTelemetryForEgress({
    viewportLabel,
    ...raw,
    consoleErrorCount: runtimeErrors?.consoleErrorCount ?? 0,
    httpErrorCount: runtimeErrors?.httpErrorCount ?? 0,
    blockingModalOrLoginWallDetected: Boolean(opts?.expectUnauthBuyer && raw.onLoginPath),
    primaryCtaLabels: raw.primaryCtaLabels.map(scrubFn),
    duplicateCtaLabels: raw.duplicateCtaLabels.map(scrubFn),
    sub44ButtonLabels: raw.sub44ButtonLabels.map(scrubFn),
    zeroCountChips: raw.zeroCountChips.map(scrubFn),
    clippedButtonLabels: (raw.clippedButtonLabels ?? []).map(scrubFn),
    lowContrastSamples: (raw.lowContrastSamples ?? []).map(scrubFn),
    headings: raw.headings.map(scrubFn),
    interactiveControls: raw.interactiveControls.map((c) => ({
      label: scrubFn(c.label),
      roleOrHref: scrubFn(c.roleOrHref).slice(0, 120),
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
  const imgFit = isDesktop ? 'cover' : 'contain';
  const imgBg = isDesktop ? '#F8FAFC' : '#0F172A';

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
        <img src="data:image/png;base64,${b64}" style="width:${cardW}px;height:${imgH}px;object-fit:${imgFit};display:block;background:${imgBg};" />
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

async function discoverPublishedDealCardPaths(page: Page, activeBaseUrl: string): Promise<string[]> {
  try {
    const paths = await page.evaluate(async () => {
      const res = await fetch('/api/broker/workspace/summary', { credentials: 'include' });
      if (!res.ok) return [];
      const data = (await res.json()) as {
        dealcards?: Array<{ id?: string; buildingId?: string; status?: string; shareUrl?: string }>;
        imList?: Array<{ id?: string; buildingId?: string; status?: string }>;
      };
      const candidates: string[] = [];
      for (const dc of data.dealcards ?? []) {
        if (dc.shareUrl && dc.shareUrl.startsWith('/dc/')) {
          candidates.push(dc.shareUrl);
        } else if (dc.status === 'sent' || dc.status === 'published') {
          const bid = dc.buildingId || dc.id;
          if (bid) candidates.push(`/dc/${encodeURIComponent(bid)}`);
        }
      }
      for (const im of data.imList ?? []) {
        if (im.status === 'published') {
          const bid = im.buildingId || im.id;
          if (bid) candidates.push(`/dc/${encodeURIComponent(bid)}`);
        }
      }
      return Array.from(new Set(candidates)).slice(0, 6);
    });
    if (paths.length > 0) return paths;
  } catch {
    // fallback below
  }
  return [`${new URL(activeBaseUrl).pathname.replace(/\/$/, '')}/qa-showcase`];
}

async function captureV2SurfacePair(params: {
  spec: WorkspaceUxSurfaceSpec;
  activeBaseUrl: string;
  browser: Browser;
  adaptedStorageState: ReturnType<typeof buildHostAdaptedStorageState>;
  shotsDir: string;
  scrubFn: (s: string) => string;
  publishedBuyerPaths: string[];
}): Promise<{ desktopTel: WorkspaceViewportTelemetry; mobileTel: WorkspaceViewportTelemetry; deskPng: string; mobPng: string }> {
  const { spec, activeBaseUrl, browser, adaptedStorageState, shotsDir, scrubFn, publishedBuyerPaths } = params;
  const sid = spec.surfaceId;
  const deskPng = path.join(shotsDir, `${sid}_desktop.png`);
  const mobPng = path.join(shotsDir, `${sid}_mobile.png`);

  if (sid === 'V2-BUYER-RECIPIENT') {
    const deskCtx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      locale: 'ko-KR',
    });
    const mobCtx = await browser.newContext({
      viewport: { width: 375, height: 660 },
      isMobile: true,
      hasTouch: true,
      locale: 'ko-KR',
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.6.0',
    });
    await installZeroWriteAndAssetMaskRoutes(deskCtx);
    await installZeroWriteAndAssetMaskRoutes(mobCtx);

    try {
      const deskPage = await deskCtx.newPage();
      const mobPage = await mobCtx.newPage();
      const deskErr = attachRuntimeErrorTracker(deskPage);
      const mobErr = attachRuntimeErrorTracker(mobPage);

      let chosenUrl = `${activeBaseUrl}${publishedBuyerPaths[0] ?? '/qa-showcase'}`;
      for (const rel of publishedBuyerPaths) {
        const tryUrl = `${activeBaseUrl}${rel}`;
        deskErr.reset();
        const resp = await deskPage.goto(tryUrl, { waitUntil: 'domcontentloaded', timeout: 35_000 }).catch(() => null);
        await deskPage.waitForTimeout(600);
        const bodyTxt = await deskPage.evaluate(() => document.body?.innerText || '').catch(() => '');
        if (resp && resp.status() < 400 && !/페이지를 찾을 수 없|404|존재하지 않는/.test(bodyTxt)) {
          chosenUrl = tryUrl;
          break;
        }
      }

      await deskPage.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
      await maskLiveDomPiiInPlace(deskPage);
      const desktopTel = await probeWorkspaceViewport(
        deskPage,
        'desktop_1440x900',
        scrubFn,
        deskErr.snapshot(),
        { expectUnauthBuyer: true },
      );
      await deskPage.screenshot({ path: deskPng, fullPage: false });

      mobErr.reset();
      await mobPage.goto(chosenUrl, { waitUntil: 'domcontentloaded', timeout: 35_000 });
      await mobPage.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
      await mobPage.waitForTimeout(600);
      await maskLiveDomPiiInPlace(mobPage);
      const mobileTel = await probeWorkspaceViewport(
        mobPage,
        'mobile_375x660',
        scrubFn,
        mobErr.snapshot(),
        { expectUnauthBuyer: true },
      );
      await mobPage.screenshot({ path: mobPng, fullPage: false });

      return { desktopTel, mobileTel, deskPng, mobPng };
    } finally {
      await deskCtx.close();
      await mobCtx.close();
    }
  }

  const configureContext = async (ctx: BrowserContext) => {
    await installZeroWriteAndAssetMaskRoutes(ctx);
    if (sid === 'V2-EDGE-ZERO') {
      await ctx.addInitScript(`(() => {
        try {
          for (const k of Object.keys(window.localStorage)) {
            if (/dealcard|workspace|memo|draft/i.test(k)) {
              window.localStorage.removeItem(k);
            }
          }
        } catch {}
      })()`);
      await ctx.route('**/api/broker/inbox/pending-count*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, count: 0 }),
        });
      });
      await ctx.route('**/api/broker/workspace/summary*', async (route) => {
        if (route.request().method() === 'GET') {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              ok: true,
              dealcards: [],
              imList: [],
              memos: [],
              inboxCount: 0,
              pendingGateCount: 0,
            }),
          });
          return;
        }
        await route.continue();
      });
    } else if (sid === 'V2-EDGE-XLARGE') {
      await ctx.addInitScript(`(() => {
        try {
          window.localStorage.setItem('credeal-workspace-font-scale-v1', 'xlarge');
          window.localStorage.setItem('cre-font-scale', 'xlarge');
          document.documentElement.dataset.fontScale = 'xlarge';
        } catch {}
      })()`);
    }
  };

  const runChoreography = async (page: Page, mode: 'desktop' | 'mobile') => {
    if (sid === 'V2-EDGE-ZERO') {
      await page.goto(`${activeBaseUrl}/broker/w/dealcards`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
      await waitWorkspaceHydrated(page);
    } else if (sid === 'V2-EDGE-XLARGE') {
      await page.goto(`${activeBaseUrl}/broker/w/im`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
      await waitWorkspaceHydrated(page);
      if (mode === 'mobile') {
        await page
          .locator('[data-testid^="im-list-item-"], button:has-text("발행됨")')
          .first()
          .click({ timeout: 3_000 })
          .catch(() => {});
        await page.waitForTimeout(350);
      }
      await page.evaluate(() => {
        document.documentElement.dataset.fontScale = 'xlarge';
        window.dispatchEvent(new CustomEvent('credeal:font-scale-change', { detail: 'xlarge' }));
      });
      await page.waitForTimeout(350);
    } else if (sid === 'V2-FLOW-NL-SEND') {
      await page.goto(`${activeBaseUrl}/broker/w/newsletter`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
      await waitWorkspaceHydrated(page);
      const stepLabel = mode === 'desktop' ? '2. 내용' : '3. 보내기';
      await page.locator(`button:has-text("${stepLabel}")`).first().click({ timeout: 3_500 }).catch(() => {});
      await page.waitForTimeout(500);
    } else if (sid === 'V2-FLOW-DC-SHARE') {
      await page.goto(`${activeBaseUrl}/broker/w/dealcards?tab=editor`, {
        waitUntil: 'domcontentloaded',
        timeout: 45_000,
      });
      await waitWorkspaceHydrated(page);
      if (mode === 'desktop') {
        await page
          .locator('[data-testid="dealcard-memo-collapse-btn"]:has-text("접기")')
          .first()
          .click({ timeout: 2_500 })
          .catch(() => {});
        await page.waitForTimeout(250);
      } else {
        await page
          .locator('button:has-text("카톡으로 보내기")')
          .first()
          .click({ timeout: 3_000 })
          .catch(() => {});
        await page.waitForTimeout(500);
      }
    } else if (sid === 'V2-FLOW-IM-DECK') {
      await page.goto(`${activeBaseUrl}/broker/w/im?tab=rentroll-deck`, {
        waitUntil: 'domcontentloaded',
        timeout: 45_000,
      });
      await waitWorkspaceHydrated(page);
      await page.waitForTimeout(650);
    }
  };

  const deskCtx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'ko-KR',
    storageState: adaptedStorageState,
  });
  const mobCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: 'ko-KR',
    storageState: adaptedStorageState,
  });
  await configureContext(deskCtx);
  await configureContext(mobCtx);

  try {
    const deskPage = await deskCtx.newPage();
    const mobPage = await mobCtx.newPage();
    const deskErr = attachRuntimeErrorTracker(deskPage);
    const mobErr = attachRuntimeErrorTracker(mobPage);

    deskErr.reset();
    await runChoreography(deskPage, 'desktop');
    if (new URL(deskPage.url()).pathname.startsWith('/login')) {
      throw new Error(
        `[workspace-ux-pack:v2] Auth redirect to /login detected on ${sid} (${deskPage.url()}).`,
      );
    }
    await maskLiveDomPiiInPlace(deskPage);
    const desktopTel = await probeWorkspaceViewport(
      deskPage,
      'desktop_1440x900',
      scrubFn,
      deskErr.snapshot(),
    );
    await deskPage.screenshot({ path: deskPng, fullPage: false });

    mobErr.reset();
    await runChoreography(mobPage, 'mobile');
    await maskLiveDomPiiInPlace(mobPage);
    const mobileTel = await probeWorkspaceViewport(
      mobPage,
      'mobile_390x844',
      scrubFn,
      mobErr.snapshot(),
    );
    await mobPage.screenshot({ path: mobPng, fullPage: false });

    return { desktopTel, mobileTel, deskPng, mobPng };
  } finally {
    await deskCtx.close();
    await mobCtx.close();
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
  const isV2 = args.gen === 2;
  const packDir = path.join(rootDir, '.data', 'qa-council', isV2 ? 'workspace-ux-pack-v2' : 'workspace-ux-pack');
  const inboxDir = path.join(rootDir, '.data', 'qa-council', isV2 ? 'workspace-ux-inbox-v2' : 'workspace-ux-inbox');
  const shotsDir = path.join(
    rootDir,
    '.data',
    'qa-council',
    'work',
    isV2 ? 'workspace-ux-v2-shots' : 'workspace-ux-shots',
  );

  fs.mkdirSync(packDir, { recursive: true });
  fs.mkdirSync(inboxDir, { recursive: true });
  fs.mkdirSync(shotsDir, { recursive: true });

  const now = new Date();
  const compactIso = now.toISOString().replace(/[-:.TZ]/g, '');
  const packId = `${isV2 ? 'packv2' : 'pack'}-${compactIso.slice(0, 8)}-t${compactIso.slice(8, 14)}`;
  const sha = resolveGitShortSha();
  const buildStamp = isV2 ? `cre-ux-v2-${sha}` : `cre-ux-workspaces-${sha}`;
  const scrubFn = buildNeedleScrubber(rootDir);

  let catalog: WorkspaceSurfaceGroundingEntry[] = [];
  let desktopSheetWritten = false;
  let mobileSheetWritten = false;
  let captureMode: 'live_isolated' | 'synthetic_fallback' = 'synthetic_fallback';

  if (args.skipCapture) {
    catalog = isV2
      ? buildSyntheticWorkspaceUxV2GroundingCatalog()
      : buildSyntheticWorkspaceUxGroundingCatalog();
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

      if (!isV2) {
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
        const deskErr = attachRuntimeErrorTracker(desktopPage);
        const mobErr = attachRuntimeErrorTracker(mobilePage);

        for (const spec of WORKSPACE_UX_SURFACES_6) {
          const targetUrl = `${activeBaseUrl}${spec.routePath}`;

          deskErr.reset();
          await desktopPage.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 });
          await waitWorkspaceHydrated(desktopPage);
          if (new URL(desktopPage.url()).pathname.startsWith('/login')) {
            throw new Error(
              `[workspace-ux-pack] Auth redirect to /login detected while capturing ${spec.routePath} (${desktopPage.url()}). Refresh e2e/.auth/user.json.`,
            );
          }
          await maskLiveDomPiiInPlace(desktopPage);
          const desktopTel = await probeWorkspaceViewport(
            desktopPage,
            'desktop_1440x900',
            scrubFn,
            deskErr.snapshot(),
          );
          const deskPng = path.join(shotsDir, `${spec.surfaceId}_desktop.png`);
          await desktopPage.screenshot({ path: deskPng, fullPage: false });

          mobErr.reset();
          await mobilePage.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 });
          await waitWorkspaceHydrated(mobilePage);
          await maskLiveDomPiiInPlace(mobilePage);
          const mobileTel = await probeWorkspaceViewport(
            mobilePage,
            'mobile_390x844',
            scrubFn,
            mobErr.snapshot(),
          );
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
      } else {
        // Discover published dealcard URL once using authenticated helper context
        const discoveryCtx = await browser.newContext({
          viewport: { width: 1280, height: 800 },
          locale: 'ko-KR',
          storageState: adaptedStorageState,
        });
        await installZeroWriteAndAssetMaskRoutes(discoveryCtx);
        let publishedBuyerPaths: string[] = ['/qa-showcase'];
        try {
          const discPage = await discoveryCtx.newPage();
          await discPage.goto(`${activeBaseUrl}/broker`, { waitUntil: 'domcontentloaded', timeout: 35_000 });
          publishedBuyerPaths = await discoverPublishedDealCardPaths(discPage, activeBaseUrl);
        } finally {
          await discoveryCtx.close();
        }

        for (const spec of WORKSPACE_UX_V2_SURFACES_6) {
          const { desktopTel, mobileTel, deskPng, mobPng } = await captureV2SurfacePair({
            spec,
            activeBaseUrl,
            browser,
            adaptedStorageState,
            shotsDir,
            scrubFn,
            publishedBuyerPaths,
          });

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
            actionCount: desktopTel.chromeActionCount ?? desktopTel.aboveFoldActionCount,
            sub44Count: desktopTel.sub44ButtonsCount,
            pngPath: deskPng,
          });
          mobilePanels.push({
            surfaceId: spec.surfaceId,
            titleKo: spec.titleKo,
            routePath: spec.routePath,
            r2Mean: ppgtSummary.meanR2Overall,
            actionCount: mobileTel.chromeActionCount ?? mobileTel.aboveFoldActionCount,
            sub44Count: mobileTel.sub44ButtonsCount,
            pngPath: mobPng,
          });
        }
      }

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
      generation: args.gen,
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

  console.log(`✅ [workspace-ux-council-pack${isV2 ? ':v2' : ''}] Pack=${packId} (${buildStamp})`);
  console.log(
    `   - Surfaces Audited:  ${catalog.length} (${isV2 ? 'Pack v2 Edge + Flow + Buyer Recipient' : 'UX-HOME + 4 Workspaces'})`,
  );
  console.log(`   - Contact Sheets:    Desktop=${desktopSheetWritten}, Mobile=${mobileSheetWritten}`);
  console.log(`   - CC-05 Egress Gate: PASS (0 PII / 0 Golden Needle leaks)`);
  console.log(`   - Pack Directory:    ${packDir}`);
  console.log(`   - Reply Inbox:       ${inboxDir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
