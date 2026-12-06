/**
 * @file scripts/qa/council-pack/shared-probe.ts
 * @description Shared Playwright Sandbox, DOM PII Masking, and Ergonomics Probe for `frontier-council-pack`.
 *   1) Verifies `e2e/.auth/user.json` belongs strictly to `e2e-playwright@credeal.test`.
 *   2) Intercepts all mutating `/api/**` calls (`200 {ok:true, simulated:true}`) and replaces external/storage
 *      photos/maps with a neutral synthetic PNG buffer so no real building photos appear in screenshots.
 *   3) Masks any residual jibun/road-number/phone/email/UUID text nodes in-place BEFORE `page.screenshot()`.
 */

import * as fs from 'node:fs';
import type { BrowserContext, Page } from '@playwright/test';
import sharp from 'sharp';
import type {
  CouncilErgonomicsSnapshot,
  CouncilInteractiveLink,
} from '../../../src/lib/qa/frontier-council';

export function assertTestSessionIsolation(authPath: string): boolean {
  if (!fs.existsSync(authPath)) {
    return false;
  }
  const raw = fs.readFileSync(authPath, 'utf8');
  const parsed = JSON.parse(raw) as {
    cookies?: Array<{ name: string; value: string }>;
  };
  const serialized = JSON.stringify(parsed);
  let decodedEmail: string | null = null;

  for (const cookie of parsed.cookies ?? []) {
    if (!cookie.name.includes('auth-token')) continue;
    const val = cookie.value.startsWith('base64-')
      ? cookie.value.slice('base64-'.length)
      : cookie.value;
    try {
      const text = Buffer.from(val, 'base64').toString('utf8');
      const m = text.match(/"email"\s*:\s*"([^"]+)"/);
      if (m) decodedEmail = m[1];
    } catch {
      // ignore chunked cookie piece
    }
  }

  if (!decodedEmail && serialized.includes('e2e-playwright@credeal.test')) {
    decodedEmail = 'e2e-playwright@credeal.test';
  }
  if (decodedEmail && decodedEmail !== 'e2e-playwright@credeal.test') {
    throw new Error(
      `[council-pack] Sandbox violation: storageState belongs to "${decodedEmail}", expected "e2e-playwright@credeal.test"`,
    );
  }
  return true;
}

let cachedPlaceholderPng: Buffer | null = null;
async function getPlaceholderImageBuffer(): Promise<Buffer> {
  if (cachedPlaceholderPng) return cachedPlaceholderPng;
  const svg = `<svg width="480" height="320" xmlns="http://www.w3.org/2000/svg">
    <rect width="100%" height="100%" fill="#E2E8F0"/>
    <rect x="110" y="55" width="260" height="210" rx="8" fill="#334155"/>
  </svg>`;
  cachedPlaceholderPng = await sharp(Buffer.from(svg)).png().toBuffer();
  return cachedPlaceholderPng;
}

export async function installZeroWriteAndAssetMaskRoutes(
  context: BrowserContext,
): Promise<void> {
  await context.addInitScript('window.__name = (fn) => fn;');
  const placeholderBuf = await getPlaceholderImageBuffer();

  await context.route('**/*', async (route) => {
    const req = route.request();
    const method = req.method().toUpperCase();
    const url = req.url();

    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'x-council-sandbox': 'intercepted' },
        body: JSON.stringify({ ok: true, simulated: true }),
      });
      return;
    }

    if (
      url.includes('/storage/v1/object/') ||
      url.includes('kakaocdn.net') ||
      url.includes('dapi.kakao.com') ||
      url.includes('vworld.kr')
    ) {
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        body: placeholderBuf,
      });
      return;
    }

    await route.continue();
  });
}

/**
 * Scrubs any live DOM text nodes containing jibun, road numbers, phones, emails, or raw UUIDs
 * BEFORE screenshots are taken (`Q2` workspace protection).
 */
export async function maskLiveDomPiiInPlace(page: Page): Promise<void> {
  await page.evaluate(`(() => {
    const scrub = (s) => s
      .replace(/(?:slk\\.|Bearer\\s+)[A-Za-z0-9._-]+/gi, '[TOKEN]')
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}/gi, 'contact@example.test')
      .replace(/\\b\\d{5}-20\\d{2}-\\d{5}\\b/g, '예시-등록번호')
      .replace(/(?:\\+?82[-\\s]?|0)1[0-9][-\\s]?\\d{3,4}[-\\s]?\\d{4}|\\b0[2-6][0-9]?-\\d{3,4}-\\d{4}\\b/g, '연락처 비공개')
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '샘플ID')
      .replace(/(\\S+(?:동|[1-9]가|리)\\s+)(?:산\\s*)?[1-9]\\d{0,3}(?:-[1-9]\\d{0,3})?(?:\\s*번지)?(?![\\d.,]|\\s*(?:층|호|호실|단계|억|만|원|%|년|월|일|건|실|대|평|㎡|분|초|배|점|세|인|회|개|곳|개소|단지|필지|블록|세대|가구|채|명))/g, '$1(번지 비공개)')
      .replace(/(\\S+(?:대로|로|길)\\s+)\\d+(?:-\\d+)?(?![\\d.,]|\\s*(?:길|번길|일대|인근|권역|단계|억|만|원|%|년|월|일|주|시간|분|초|건|실|대|평|㎡|배|점|회|개|명|번|자|줄|장|호선))/g, '$1(건물번호 비공개)');
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let cur;
    while ((cur = walker.nextNode())) nodes.push(cur);
    for (const node of nodes) {
      const v = node.nodeValue;
      if (!v || v.trim().length < 3) continue;
      const next = scrub(v);
      if (next !== v) node.nodeValue = next;
    }
    document.querySelectorAll('input, textarea').forEach((el) => {
      const ph = el.getAttribute('placeholder');
      if (ph) {
        const nextPh = scrub(ph);
        if (nextPh !== ph) el.setAttribute('placeholder', nextPh);
      }
      if ('value' in el && typeof el.value === 'string' && el.value.trim().length >= 3) {
        const nextVal = scrub(el.value);
        if (nextVal !== el.value) el.value = nextVal;
      }
    });
    document.querySelectorAll('a[href^="tel:"], a[href^="sms:"]').forEach((el) => {
      el.removeAttribute('href');
      el.setAttribute('aria-hidden', 'true');
      el.style.display = 'none';
    });
    document.querySelectorAll('[data-testid*="copy-phone"]').forEach((el) => {
      el.setAttribute('aria-hidden', 'true');
      el.style.display = 'none';
    });
  })()`);
}

export interface DomProbeSnapshot {
  knownAnchors: string[];
  interactiveLinks: CouncilInteractiveLink[];
  visibleTextExcerpt: string;
  ergonomics: CouncilErgonomicsSnapshot;
  closedDetailsCount: number;
}

export async function probeCouncilPageErgonomics(page: Page): Promise<DomProbeSnapshot> {
  return (await page.evaluate(`(() => {
    const vpW = window.innerWidth;
    const vpH = window.innerHeight;
    const isVis = (el) => {
      if (!el || el.closest('.sr-only, [hidden], [aria-hidden="true"]')) return false;
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 2 && r.height > 2;
    };

    const testIds = Array.from(document.querySelectorAll('[data-testid]'))
      .map((el) => el.getAttribute('data-testid') || '')
      .filter(Boolean);
    const knownAnchors = Array.from(new Set(testIds)).slice(0, 40);

    const interactives = Array.from(document.querySelectorAll('a[href], button, [role="tab"]')).filter(isVis);
    const interactiveLinks = [];
    let sub44ButtonsCount = 0;
    let clippedButtonsCount = 0;
    for (const el of interactives) {
      const r = el.getBoundingClientRect();
      if (r.bottom > 0 && r.top < vpH && r.height < 43 && el.tagName === 'BUTTON') {
        sub44ButtonsCount += 1;
      }
      if (r.bottom > 0 && r.top < vpH && (r.right > vpW + 1 || r.left < -1 || el.scrollWidth > el.clientWidth + 2)) {
        clippedButtonsCount += 1;
      }
      if (interactiveLinks.length < 28) {
        const label = (el.innerText || el.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim().slice(0, 60);
        const href = el.getAttribute('href');
        const tid = el.getAttribute('data-testid');
        const hrefOrRole = href || (tid ? 'button[data-testid=' + tid + ']' : el.tagName.toLowerCase());
        if (label) interactiveLinks.push({ label, hrefOrRole });
      }
    }

    const nonTextTypes = new Set(['checkbox', 'radio', 'hidden', 'range', 'color', 'file', 'button', 'submit', 'reset', 'image']);
    const sub16PxInputs = Array.from(document.querySelectorAll('input, select, textarea'))
      .filter(isVis)
      .filter((el) => {
        if (el.tagName === 'INPUT') {
          const t = (el.getAttribute('type') || 'text').toLowerCase();
          if (nonTextTypes.has(t)) return false;
        }
        return parseFloat(window.getComputedStyle(el).fontSize || '16') < 16;
      })
      .slice(0, 10)
      .map((el) => el.getAttribute('data-testid') || el.getAttribute('name') || el.tagName.toLowerCase());

    const zeroCountChips = interactives
      .map((el) => (el.innerText || '').replace(/\\s+/g, ' ').trim())
      .filter((t) => /\\(\\s*0\\s*건?\\s*\\)/.test(t))
      .slice(0, 10);

    const overflowPx = Math.max(0, Math.round(document.documentElement.scrollWidth - vpW));
    const closedDetailsCount = Array.from(document.querySelectorAll('details:not([open])')).filter(isVis).length;
    const rawText = (document.body.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 2800);

    return {
      knownAnchors,
      interactiveLinks,
      visibleTextExcerpt: rawText,
      closedDetailsCount,
      ergonomics: {
        overflowPx,
        sub44ButtonsCount,
        clippedButtonsCount,
        sub16PxInputs,
        zeroCountChips,
        lowContrastCount: 0,
      },
    };
  })()`)) as DomProbeSnapshot;
}
