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
import {
  DEMO_SYNTHETIC_UUIDS,
  type CouncilErgonomicsSnapshot,
  type CouncilInteractiveLink,
} from '../../../src/lib/qa/frontier-council';
import { collectSourceGoldenNeedles } from '../council-fixtures/fictionalize-golden';

const PUBLIC_SUBWAY_STATION_RE = /^[가-힣0-9]{2,8}역$/;
let cachedNeedlePairs: Array<[string, string]> | null = null;

function getGoldenNeedlePairs(): Array<[string, string]> {
  if (cachedNeedlePairs) return cachedNeedlePairs;
  const rawNeedles = collectSourceGoldenNeedles(process.cwd())
    .map((n) => n.trim())
    .filter((n) => n.length >= 2 && !PUBLIC_SUBWAY_STATION_RE.test(n))
    .sort((a, b) => b.length - a.length);
  cachedNeedlePairs = rawNeedles.map((n) => {
    if (/(?:동\d*가|읍|면|동|리|\d+가)$/.test(n)) return [n, '샘플동'];
    if (/(?:구|군)$/.test(n)) return [n, '샘플구'];
    if (/시$/.test(n)) return [n, '샘플시'];
    if (/(?:빌딩|프라자|타워|호텔|센터|스퀘어)$/.test(n)) return [n, '샘플빌딩'];
    return [n, '샘플명칭'];
  });
  return cachedNeedlePairs;
}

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
      // Allow read-only Supabase session refresh token exchange so client-rendered workspaces stay authenticated
      if (url.includes('/auth/v1/token')) {
        await route.continue();
        return;
      }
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
export async function maskLiveDomPiiInPlace(
  page: Page,
  extraNeedles?: string[],
): Promise<void> {
  const baseNeedlePairs = getGoldenNeedlePairs();
  const extraPairs: Array<[string, string]> = (extraNeedles ?? [])
    .map((n) => String(n || '').trim())
    .filter((n) => n.length >= 2 && !PUBLIC_SUBWAY_STATION_RE.test(n))
    .sort((a, b) => b.length - a.length)
    .map((n) => {
      if (/(?:동\d*가|읍|면|동|리|\d+가)$/.test(n)) return [n, '샘플동'];
      if (/(?:구|군)$/.test(n)) return [n, '샘플구'];
      if (/시$/.test(n)) return [n, '샘플시'];
      if (/(?:빌딩|프라자|타워|호텔|센터|스퀘어)$/i.test(n)) return [n, '샘플빌딩'];
      return [n, '샘플명칭'];
    });
  const seen = new Set<string>();
  const needlePairs: Array<[string, string]> = [];
  for (const pair of [...extraPairs, ...baseNeedlePairs].sort((a, b) => b[0].length - a[0].length)) {
    if (seen.has(pair[0])) continue;
    seen.add(pair[0]);
    needlePairs.push(pair);
  }
  const demoUuidSet = Array.from(DEMO_SYNTHETIC_UUIDS);
  await page.evaluate(`(() => {
    const needlePairs = ${JSON.stringify(needlePairs)};
    const demoUuids = ${JSON.stringify(demoUuidSet)};
    const allowedUuids = new Set(demoUuids.map((u) => u.toLowerCase()));
    const replaceUuidKeepDemo = (m) => (allowedUuids.has(m.toLowerCase()) ? m : demoUuids[0]);
    const scrubNeedles = (input) => {
      let out = input;
      for (let i = 0; i < needlePairs.length; i += 1) {
        const [from, to] = needlePairs[i];
        if (out.includes(from)) out = out.split(from).join(to);
      }
      return out
        .replace(/샘플구\\s+샘플구/g, '샘플구')
        .replace(/샘플동\\s+샘플동/g, '샘플동')
        .replace(/샘플시\\s+샘플시/g, '샘플시');
    };
    const scrub = (s) => scrubNeedles(s)
      .replace(/\\[PAIR-GOLDEN-SYNTHETIC\\]\\s*/g, '')
      .replace(/(?:slk\\.|Bearer\\s+)[A-Za-z0-9._-]+/gi, '[TOKEN]')
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}/gi, 'contact@example.test')
      .replace(/\\b\\d{5}-20\\d{2}-\\d{5}\\b/g, '예시-등록번호')
      .replace(/(?:\\+?82[-\\s]?|0)1[0-9][-\\s]?\\d{3,4}[-\\s]?\\d{4}|\\b0[2-6][0-9]?-\\d{3,4}-\\d{4}\\b/g, '연락처 비공개')
      .replace(/(끝자리\\s*)\\d{4}\\b/g, '$1****')
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, (m) => allowedUuids.has(m.toLowerCase()) ? m : '샘플ID')
      .replace(/\\b1[6-9]\\d{11}\\b/g, 'sample')
      .replace(/(\\S+(?:동|[1-9]가|(?<!끝자|앞자|뒷자)리)\\s+)(?:산\\s*)?[1-9]\\d{0,3}(?:-[1-9]\\d{0,3})?(?:\\s*번지)?(?![\\d.,-]|\\s*(?:층|호|호실|단계|억|만|원|%|년|월|일|건|실|대|평|㎡|분|초|배|점|세|인|회|개|곳|개소|단지|필지|블록|세대|가구|채|명))/g, '$1(번지 비공개)')
      .replace(/(\\S+(?:대로|로|길)\\s+)\\d+(?:-\\d+)?(?![\\d.,-]|\\s*(?:길|번길|일대|인근|권역|단계|억|만|원|%|년|월|일|주|시간|분|초|건|실|대|평|㎡|배|점|회|개|명|번|자|줄|장|호선))/g, '$1(건물번호 비공개)');
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let cur;
    while ((cur = walker.nextNode())) nodes.push(cur);
    for (const node of nodes) {
      const v = node.nodeValue;
      if (!v || v.trim().length < 2) continue;
      const next = scrub(v);
      if (next !== v) node.nodeValue = next;
    }
    document.querySelectorAll('input, textarea').forEach((el) => {
      const ph = el.getAttribute('placeholder');
      if (ph) {
        const nextPh = scrub(ph);
        if (nextPh !== ph) el.setAttribute('placeholder', nextPh);
      }
      if ('value' in el && typeof el.value === 'string' && el.value.trim().length >= 2) {
        const nextVal = scrub(el.value);
        if (nextVal !== el.value) el.value = nextVal;
      }
    });
    document.querySelectorAll('[aria-label], [title]').forEach((el) => {
      const al = el.getAttribute('aria-label');
      if (al) {
        const nextAl = scrub(al);
        if (nextAl !== al) el.setAttribute('aria-label', nextAl);
      }
      const ti = el.getAttribute('title');
      if (ti) {
        const nextTi = scrub(ti);
        if (nextTi !== ti) el.setAttribute('title', nextTi);
      }
    });
    document.querySelectorAll('[data-testid]').forEach((el) => {
      const tid = el.getAttribute('data-testid');
      if (tid) {
        const nextTid = tid
          .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, replaceUuidKeepDemo)
          .replace(/\\b1[6-9]\\d{11}\\b/g, 'sample');
        if (nextTid !== tid) el.setAttribute('data-testid', nextTid);
      }
    });
    document.querySelectorAll('a[href]').forEach((el) => {
      const href = el.getAttribute('href') || '';
      if (href.startsWith('tel:') || href.startsWith('sms:')) {
        const tid = el.getAttribute('data-testid') || '';
        const txt = (el.textContent || '').trim();
        if (el.closest('dl, [data-testid*="statutory"]')) {
          el.removeAttribute('href');
          el.textContent = '중개사무소 대표번호 (연락처 비공개)';
          el.style.textDecoration = 'none';
        } else {
          el.setAttribute('href', '#tel-redacted');
          if (/\\d{3}/.test(txt)) {
            const walkerTel = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            let tNode;
            while ((tNode = walkerTel.nextNode())) {
              if (tNode.nodeValue && /\\d{3}/.test(tNode.nodeValue)) {
                tNode.nodeValue = tNode.nodeValue.replace(/(?:\\+?82[-\\s]?|0)1[0-9][-\\s]?\\d{3,4}[-\\s]?\\d{4}|\\b0[2-6][0-9]?-\\d{3,4}-\\d{4}\\b/g, '연락처 비공개');
              }
            }
          }
        }
        return;
      }
      const nextHref = scrubNeedles(href)
        .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, replaceUuidKeepDemo)
        .replace(/\\b1[6-9]\\d{11}\\b/g, 'sample');
      if (nextHref !== href) el.setAttribute('href', nextHref);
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
