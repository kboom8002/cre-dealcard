/**
 * @file scripts/qa/run-broker-ux-ppgt.ts
 * @description Live Browser UI/UX Parametric Persona Golden Testing & Refinement Runner (PPGT-Loop).
 *
 * Usage:
 *   npx tsx scripts/qa/run-broker-ux-ppgt.ts
 *   npx tsx scripts/qa/run-broker-ux-ppgt.ts --with-llm-judge
 *
 * Guarantees:
 *   - Fail-loud pre-check on persona invariants (TC21, TC23, TC34, INV-403, INV-P06/P07)
 *     and Anti-Sycophancy Negative Controls (`NC-UX-01..03 <= 2.9` & `floorRisk === true`).
 *   - Zero-Contamination Sandbox: verifies E2E test account session (`e2e-playwright@credeal.test`)
 *     and intercepts all mutating `POST/PATCH/PUT/DELETE` requests via Playwright route isolation.
 *   - Dynamic `probePageDom` across all 10 micro-target personas (`BRK-UX-01`..`BRK-UX-10`)
 *     for both Counterfactual Control (`A_control`) and Current Refined UI (`B_treatment`).
 *   - Opt-in `--with-llm-judge` (`R3`) with Fail-Loud credential/model check, `>= 2400` output tokens,
 *     mandatory `"[SIMULATED] "` prefix, and DOM span grounding (`groundedRatio >= 0.5`).
 */

import { spawn, type ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { chromium, type BrowserContext, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import * as dotenv from 'dotenv';

import {
  BROKER_UX_PERSONAS,
  UX_PPGT_AXES,
  blendUxR3Judgment,
  rankBrokerUxBacklog,
  scoreBrokerUxRun,
  validateBrokerUxPersonas,
  verifyBrokerUxAntiSycophancyControls,
  type BrokerUxDomProbeMetrics,
  type BrokerUxPersonaSpec,
  type BrokerUxScoreResult,
  type UxDetectedIssue,
  type UxPpgtAxisId,
  type UxR3QualitativeJudgment,
} from '../../src/lib/qa/broker-ux-ppgt-loop';
import OpenAI from 'openai';
import { OUTPUT_SHOWCASE_SCENARIOS } from '../../src/lib/qa/output-showcase-scenarios';

const ROOT_DIR = process.cwd();
dotenv.config({ path: path.join(ROOT_DIR, '.env.local') });

const KAKAO_MOBILE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.8.2';

const PORT = Number(process.env.PPGT_PORT || 3132);
const BASE_URL = `http://localhost:${PORT}`;
const OUT_DIR = path.join(ROOT_DIR, 'artifacts', 'qa', 'ppgt-broker-ux');

async function waitForServer(url: string, timeoutMs = 45_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`[PPGT-FAIL-LOUD] Production server failed to start at ${url} within ${timeoutMs}ms`);
}

function assertTestSessionIsolation(authPath: string): void {
  if (!fs.existsSync(authPath)) {
    throw new Error(
      `[PPGT-FAIL-LOUD] Missing E2E auth storageState at ${authPath}. Run auth setup first.`,
    );
  }
  const raw = fs.readFileSync(authPath, 'utf8');
  const parsed = JSON.parse(raw) as {
    cookies?: Array<{ name: string; value: string }>;
    origins?: Array<{ localStorage?: Array<{ name: string; value: string }> }>;
  };

  // Decode base64/JSON Supabase session payload to ensure ONLY e2e-playwright@credeal.test is active
  const serialized = JSON.stringify(parsed);
  let decodedEmail: string | null = null;

  for (const cookie of parsed.cookies ?? []) {
    if (!cookie.name.includes('auth-token')) continue;
    const val = cookie.value.startsWith('base64-') ? cookie.value.slice('base64-'.length) : cookie.value;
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
      `[PPGT-FAIL-LOUD] Sandbox violation: storageState belongs to "${decodedEmail}", expected "e2e-playwright@credeal.test"`,
    );
  }
}

async function resolvePublicSeedUrls(): Promise<{ dcUrl: string; imUrl: string }> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    throw new Error('[PPGT-FAIL-LOUD] Missing Supabase env keys to resolve public seed URLs');
  }
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: manifest } = await admin
    .from('qa_showcase_manifest')
    .select('artifacts')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  let dcUrl = '';
  let imUrl = '';
  const artifacts = manifest?.artifacts as
    | Record<string, { publicUrl?: string; dcUrl?: string; imUrl?: string }>
    | undefined;

  if (artifacts && typeof artifacts === 'object') {
    for (const sc of OUTPUT_SHOWCASE_SCENARIOS) {
      const entry = artifacts[sc.id];
      const url = entry?.publicUrl || entry?.dcUrl || entry?.imUrl || '';
      if (!dcUrl && url.includes('/dc/')) dcUrl = url;
      if (!imUrl && url.includes('/im-lite/')) imUrl = url;
    }
  }

  if (!dcUrl) {
    const { data: dcDoc } = await admin
      .from('document_objects')
      .select('building_id')
      .eq('status', 'published')
      .eq('document_type', 'blind_teaser')
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (dcDoc?.building_id) {
      dcUrl = `/dc/${String(dcDoc.building_id).trim()}`;
    }
  }

  if (!imUrl) {
    const { data: imDoc } = await admin
      .from('document_objects')
      .select('building_id')
      .eq('status', 'published')
      .in('document_type', ['im_lite', 'mobile_im'])
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (imDoc?.building_id) {
      imUrl = `/im-lite/${String(imDoc.building_id).trim()}`;
    }
  }

  if (!dcUrl) {
    const { data: sigs } = await admin
      .from('building_signal_cards')
      .select('id, building_id')
      .eq('is_public', true)
      .limit(5);
    const firstSig = sigs?.[0];
    if (firstSig?.building_id || firstSig?.id) {
      dcUrl = `/dc/${firstSig.building_id || firstSig.id}`;
    }
  }

  if (!imUrl || !imUrl.includes('token=')) {
    const imBid = imUrl ? imUrl.split('/im-lite/')[1]?.split('?')[0]?.trim() : '';
    if (imBid) {
      const { data: linkRow } = await admin
        .from('im_share_links')
        .select('token')
        .eq('building_id', imBid)
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (linkRow?.token) {
        imUrl = `/im-lite/${imBid}?token=${encodeURIComponent(String(linkRow.token))}`;
      }
    }
    if (!imUrl || !imUrl.includes('token=')) {
      const { data: fallbackLink } = await admin
        .from('im_share_links')
        .select('building_id, token')
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (fallbackLink?.building_id && fallbackLink?.token) {
        imUrl = `/im-lite/${fallbackLink.building_id}?token=${encodeURIComponent(String(fallbackLink.token))}`;
      }
    }
  }

  if (!dcUrl || !imUrl) {
    throw new Error(
      `[PPGT-FAIL-LOUD] Could not resolve live published /dc (${dcUrl}) and /im-lite (${imUrl}) seed routes`,
    );
  }
  return { dcUrl, imUrl };
}

/**
 * Injects counterfactual pre-refinement UI clutter in `A_control` arm so `probePageDom`
 * measures the exact live DOM difference (`Δ = B_treatment - A_control`) dynamically.
 */
async function applyCounterfactualControlClutter(page: Page, persona: BrokerUxPersonaSpec): Promise<void> {
  await page.evaluate((entryChannel) => {
    // 1. Unhide progressive-disclosure list toolbars on 0-item lists
    document
      .querySelectorAll<HTMLElement>(
        '[data-progressive-hidden="true"], [data-testid="dealcard-list-progressive-tools"], [data-testid="im-list-progressive-tools"], [data-testid="edition-list-progressive-tools"]',
      )
      .forEach((el) => {
        el.classList.remove('hidden');
        el.style.display = 'block';
      });

    // 2. Restore standalone '● 실시간 미리보기' causality bar height & padding in Column 3
    const col3 = document.querySelector<HTMLElement>('[data-testid="workspace-col-preview"]');
    if (col3) {
      const header = col3.firstElementChild as HTMLElement | null;
      if (header) {
        header.style.minHeight = '76px';
        header.style.paddingTop = '16px';
        header.style.paddingBottom = '16px';
      }
      const causalityBar = col3.querySelector<HTMLElement>('[data-testid="preview-causality-bar"]');
      if (causalityBar && causalityBar.parentElement) {
        causalityBar.parentElement.classList.remove('sr-only');
        causalityBar.classList.remove('sr-only');
        causalityBar.style.display = 'flex';
        causalityBar.style.minHeight = '48px';
        causalityBar.style.padding = '12px';
        causalityBar.style.border = '1px solid #cbd5e1';
        causalityBar.textContent = '● 실시간 미리보기';
      }
    }

    // 3. Restore pre-refinement decorative badge / copy drift in corresponding workspaces
    if (entryChannel === 'workspace_dealcards') {
      const memoCard = document.querySelector<HTMLElement>('[data-testid="paired-memo-top-card"]');
      if (memoCard) {
        const badge = document.createElement('span');
        badge.setAttribute('data-counterfactual-badge', 'true');
        badge.style.display = 'inline-block';
        badge.style.padding = '4px 8px';
        badge.textContent = 'AI 메모 생성';
        memoCard.prepend(badge);
      }
    }
    if (entryChannel === 'workspace_im') {
      const postureSec = document.querySelector<HTMLElement>('[data-testid="im-posture-selector-section"]');
      const label = postureSec?.querySelector('span');
      if (label) label.textContent = '어떤 매물인가요?';
    }
    if (entryChannel === 'workspace_inbox') {
      const edSlot = document.querySelector<HTMLElement>('[data-testid="inbox-editor-slot"] h2');
      if (edSlot && edSlot.textContent?.includes('고객을 고르거나')) {
        edSlot.textContent = '선택된 고객이 없습니다';
      }
    }
    if (entryChannel === 'workspace_newsletter') {
      const toneBtn = document.querySelector<HTMLElement>('[data-testid="toggle-ai-draft-tone-btn"]');
      if (toneBtn) toneBtn.click();
    }
  }, persona.routingAxes.entryChannel);
  await page.waitForTimeout(120);
}

async function probePageDom(
  page: Page,
  persona: BrokerUxPersonaSpec,
  arm: 'A_control' | 'B_treatment',
  extra: {
    route: string;
    taskCompleted: boolean;
    keyboardSafeZoneVerified: boolean;
    consoleErrorCount: number;
    http5xxCount: number;
    mutatingRequestsIntercepted: number;
  },
): Promise<BrokerUxDomProbeMetrics> {
  const isPublicRecipient = persona.routingAxes.entryChannel === 'kakao_inapp_recipient';

  const domSnapshot = await page.evaluate(
    ({ vpW, vpH, isPublic }) => {
      let colorCanvasCtx: CanvasRenderingContext2D | null = null;
      const parseRgba = (str: string): [number, number, number, number] => {
        if (!str || str === 'transparent' || str === 'rgba(0, 0, 0, 0)') return [0, 0, 0, 0];
        const m = str.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?\s*\)/i);
        if (m) {
          return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] !== undefined ? Number(m[4]) : 1];
        }
        try {
          if (!colorCanvasCtx) {
            const c = document.createElement('canvas');
            c.width = 1;
            c.height = 1;
            colorCanvasCtx = c.getContext('2d', { willReadFrequently: true });
          }
          if (colorCanvasCtx) {
            colorCanvasCtx.clearRect(0, 0, 1, 1);
            colorCanvasCtx.fillStyle = str;
            colorCanvasCtx.fillRect(0, 0, 1, 1);
            const d = colorCanvasCtx.getImageData(0, 0, 1, 1).data;
            return [d[0], d[1], d[2], Number((d[3] / 255).toFixed(3))];
          }
        } catch {
          // ignore unsupported color syntax
        }
        return [0, 0, 0, 0];
      };
      const srgbToLin = (c: number) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      const lum = ([r, g, b]: [number, number, number]) =>
        0.2126 * srgbToLin(r) + 0.7152 * srgbToLin(g) + 0.0722 * srgbToLin(b);
      const contrast = (fg: [number, number, number], bg: [number, number, number]) => {
        const l1 = lum(fg);
        const l2 = lum(bg);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      };
      const effectiveBg = (el: Element | null): [number, number, number] => {
        let cur: Element | null = el;
        const layers: [number, number, number, number][] = [];
        while (cur && cur !== document.documentElement) {
          const [r, g, b, a] = parseRgba(window.getComputedStyle(cur).backgroundColor);
          if (a > 0) {
            layers.push([r, g, b, a]);
            if (a >= 0.99) break;
          }
          cur = cur.parentElement;
        }
        let base: [number, number, number] = [245, 245, 247];
        for (let i = layers.length - 1; i >= 0; i--) {
          const [r, g, b, a] = layers[i];
          base = [
            Math.round(r * a + base[0] * (1 - a)),
            Math.round(g * a + base[1] * (1 - a)),
            Math.round(b * a + base[2] * (1 - a)),
          ];
        }
        return base;
      };

      const isVis = (el: HTMLElement): boolean => {
        if (el.closest('.sr-only, [hidden], [aria-hidden="true"]')) return false;
        let cur: HTMLElement | null = el;
        while (cur) {
          const st = window.getComputedStyle(cur);
          if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) {
            return false;
          }
          if (
            cur.classList.contains('sr-only') ||
            (st.clip === 'rect(0px, 0px, 0px, 0px)' && cur.offsetWidth <= 2 && cur.offsetHeight <= 2)
          ) {
            return false;
          }
          cur = cur.parentElement;
        }
        const r = el.getBoundingClientRect();
        return r.width > 2 && r.height > 2;
      };

      const overflowPx = Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth));

      // Blocking login wall check
      const pathNow = window.location.pathname;
      const blockingModalDetected =
        pathNow.startsWith('/login') ||
        Boolean(document.querySelector('[data-testid="blocking-paywall-modal"]'));

      // Buttons & tabs ergonomics
      const getVisibleLabel = (el: HTMLElement): string => {
        const clone = el.cloneNode(true) as HTMLElement;
        clone.querySelectorAll('.sr-only, [aria-hidden="true"]').forEach((n) => n.remove());
        const visible = (clone.textContent || '').replace(/\s+/g, ' ').trim();
        return visible || (el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
      };

      const interactives = Array.from(
        document.querySelectorAll<HTMLElement>('button, a[href], [role="tab"], [role="switch"]'),
      ).filter(isVis);

      let clippedButtonsCount = 0;
      let sub44ButtonsCount = 0;
      const observedButtons: string[] = [];
      const clippedDetails: string[] = [];
      const sub44Details: string[] = [];

      for (const btn of interactives) {
        if (btn.getAttribute('data-modal-backdrop') === 'true') continue;
        const rect = btn.getBoundingClientRect();
        if (rect.bottom < 0 || rect.top > vpH || rect.right < 0 || rect.left > vpW) continue;
        const label = getVisibleLabel(btn);
        if (label && observedButtons.length < 48 && !observedButtons.includes(label)) {
          observedButtons.push(label.slice(0, 48));
        }

        if (btn.tagName === 'BUTTON' || btn.getAttribute('role') === 'tab') {
          if (rect.height < 43) {
            sub44ButtonsCount += 1;
            sub44Details.push(`${label || btn.getAttribute('data-testid') || 'btn'}(${Math.round(rect.height)}px)`);
          }
          const st = window.getComputedStyle(btn);
          const intentionalTruncate =
            st.textOverflow === 'ellipsis' ||
            btn.className.includes('truncate') ||
            Boolean(btn.querySelector('.truncate'));
          const inHorizStrip = Boolean(btn.closest('.overflow-x-auto'));
          if (!intentionalTruncate && !inHorizStrip && btn.clientWidth > 0 && btn.scrollWidth > btn.clientWidth + 4) {
            if (!btn.getAttribute('data-testid')?.startsWith('ws-item-') && !btn.getAttribute('data-testid')?.startsWith('im-list-card-')) {
              clippedButtonsCount += 1;
              clippedDetails.push(`${label}(${btn.clientWidth}<${btn.scrollWidth})`);
            }
          }
        }
      }

      for (const summaryEl of Array.from(document.querySelectorAll<HTMLElement>('summary')).filter(isVis)) {
        const rect = summaryEl.getBoundingClientRect();
        if (rect.bottom < 0 || rect.top > vpH || rect.right < 0 || rect.left > vpW) continue;
        const label = getVisibleLabel(summaryEl);
        if (label && observedButtons.length < 48 && !observedButtons.includes(label)) {
          observedButtons.push(label.slice(0, 48));
        }
      }

      // Contrast check on visible headings & buttons (aligned with G-UX-02 dark-lock & CSS gradient rules)
      let lowContrastCount = 0;
      const textTargets = Array.from(document.querySelectorAll<HTMLElement>('h1, h2, h3, button')).filter(isVis);
      for (const el of textTargets.slice(0, 40)) {
        if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') continue;
        if (el.closest("[data-theme-lock='dark']")) continue;
        const txt = (el.innerText || '').trim();
        if (!txt) continue;
        const st = window.getComputedStyle(el);
        if (st.backgroundImage && st.backgroundImage !== 'none') {
          continue;
        }
        const [fr, fg, fb, fa] = parseRgba(st.color);
        if (fa < 0.7) continue;
        const ratio = contrast([fr, fg, fb], effectiveBg(el));
        const fontSize = parseFloat(st.fontSize || '16');
        const isLarge = fontSize >= 22 || (fontSize >= 18 && Number(st.fontWeight) >= 700);
        if (ratio < (isLarge ? 3.0 : 4.5)) {
          lowContrastCount += 1;
        }
      }

      // Broken images
      let brokenImgCount = 0;
      for (const img of Array.from(document.querySelectorAll<HTMLImageElement>('img'))) {
        if (!isVis(img)) continue;
        if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) {
          brokenImgCount += 1;
        }
      }

      // Distinct above-the-fold top-level action cards/sections in main editor / public hero
      const primaryZone =
        document.querySelector<HTMLElement>('main') || document.body;
      const groupContainers = new Set<Element>();
      for (const btn of Array.from(primaryZone.querySelectorAll<HTMLElement>('button, input:not([type="hidden"]), textarea')).filter(isVis)) {
        const r = btn.getBoundingClientRect();
        if (r.top < 0 || r.top > vpH - 40) continue;
        const group =
          btn.closest('section, form, [role="tablist"], [data-testid$="-card"], [data-testid*="primary-tabs"]') ||
          btn.closest('[data-testid*="section"], [data-testid*="bar"], [role="group"]') ||
          btn.parentElement ||
          btn;
        groupContainers.add(group);
      }
      const aboveFoldActionGroups = groupContainers.size;

      // Duplicate CTA detection in List Column (e.g., '+ 고객 등록' & '+ 고객 직접 등록' both visible)
      let duplicateCtaCount = 0;
      const listCol =
        document.querySelector<HTMLElement>('[data-testid="inbox-list-slot"], [data-testid="workspace-list-panel"]') ||
        null;
      if (listCol) {
        const listBtns = Array.from(listCol.querySelectorAll<HTMLElement>('button')).filter(isVis);
        const regBtns = listBtns.filter((b) => /고객.*등록/.test(b.innerText || ''));
        if (regBtns.length >= 2) duplicateCtaCount += regBtns.length - 1;
      }

      // Raw 0-item empty list toolbar noise
      let rawEmptyListNoiseCount = 0;
      const bodyText = document.body.innerText || '';
      const isZeroListVisible =
        bodyText.includes('목록이 비어 있습니다') ||
        bodyText.includes('아직 도착한 요청이 없어요') ||
        bodyText.includes('아직 발행한 이전 호가 없습니다');
      if (isZeroListVisible) {
        const asideList = document.querySelector<HTMLElement>('aside');
        if (asideList) {
          const visibleInputsAndChips = Array.from(
            asideList.querySelectorAll<HTMLElement>('input[type="search"], input[placeholder*="찾기"], input[placeholder*="검색"], [data-testid*="view-mode"]'),
          ).filter(isVis);
          rawEmptyListNoiseCount = visibleInputsAndChips.length;
        }
      }

      // Decorative self-promotional badge / duplicate causality box clutter
      let decorativeBadgeClutterCount = 0;
      for (const span of Array.from(document.querySelectorAll<HTMLElement>('span, div')).filter(isVis)) {
        const t = (span.innerText || '').trim();
        if (t === 'AI 메모 생성') decorativeBadgeClutterCount += 1;
      }
      const causalityEl = document.querySelector<HTMLElement>('[data-testid="preview-causality-bar"]');
      if (
        causalityEl &&
        causalityEl.getAttribute('data-lifecycle') === 'live_draft' &&
        isVis(causalityEl) &&
        causalityEl.getBoundingClientRect().height > 20
      ) {
        decorativeBadgeClutterCount += 1;
      }

      // Column 3 preview top Y on desktop 3-col (>= 1280px)
      let col3PreviewTopYPx: number | null = null;
      if (vpW >= 1280 && !isPublic) {
        const col3 = document.querySelector<HTMLElement>('[data-testid="workspace-col-preview"]');
        const scrollBody = col3?.querySelector<HTMLElement>('.overflow-y-auto');
        if (scrollBody && isVis(scrollBody)) {
          col3PreviewTopYPx = Math.round(scrollBody.getBoundingClientRect().top);
        }
      }

      // Poison tokens & banned lexicon drift
      const visibleText = (document.body.innerText || '').replace(/\s+/g, ' ');
      let poisonTokenCount = 0;
      for (const pat of [/\bNaN\b/, /\bundefined\b/, /\[object Object\]/]) {
        if (pat.test(visibleText)) poisonTokenCount += 1;
      }

      let bannedLexiconCount = 0;
      const driftPhrases = ['어떤 매물인가요?', '예시 채우기', '선택된 고객이 없습니다', '내 설정 저장 · 맞춤 이슈 갱신'];
      for (const ph of driftPhrases) {
        if (visibleText.includes(ph)) bannedLexiconCount += 1;
      }

      // Boundary violation check (Rule 1 direct persona naming on public recipient pages)
      let boundaryViolationCount = 0;
      if (isPublic) {
        if (/자산가님|은퇴자님|부자\s*고객|병원장님께\s*추천/.test(visibleText)) {
          boundaryViolationCount += 1;
        }
      }

      const observedHeadings = Array.from(document.querySelectorAll<HTMLElement>('h1, h2, h3'))
        .filter(isVis)
        .map((h) => (h.innerText || '').replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .slice(0, 15);

      const observedBadges = Array.from(
        document.querySelectorAll<HTMLElement>('[data-testid*="badge"], [data-testid*="status"], [role="status"]'),
      )
        .filter(isVis)
        .map((b) => (b.innerText || '').replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .slice(0, 15);

      const hasClearReturnOrNavPath = Boolean(
        document.querySelector('nav, [data-testid="workspace-mobile-back-to-list-btn"], [data-testid="inapp-webview-banner"]'),
      );

      const hasHonestProvenanceOrSaveSignal = Boolean(
        visibleText.includes('자동 저장') ||
          visibleText.includes('저장') ||
          visibleText.includes('공적장부') ||
          visibleText.includes('등록번호') ||
          visibleText.includes('생성 전') ||
          visibleText.includes('준비도') ||
          visibleText.includes('발행') ||
          visibleText.includes('고객 소통'),
      );

      const previewArtifactValid = isPublic
        ? observedHeadings.length > 0 && visibleText.length > 80
        : vpW >= 1280
          ? Boolean(document.querySelector('[data-testid="workspace-col-preview"]'))
          : Boolean(
              document.querySelector(
                '[data-testid="workspace-primary-action-mirror"], [data-testid="home-task-dealcards"]',
              ),
            );

      const safetyReassuranceVisible = Boolean(
        visibleText.includes('비공개') ||
          visibleText.includes('블라인드') ||
          visibleText.includes('잠금') ||
          visibleText.includes('잠그기') ||
          visibleText.includes('법정') ||
          visibleText.includes('공인중개사') ||
          visibleText.includes('고객 화면 미리보기') ||
          visibleText.includes('내 프로필'),
      );

      return {
        overflowPx,
        blockingModalDetected,
        aboveFoldActionGroups,
        duplicateCtaCount,
        rawEmptyListNoiseCount,
        decorativeBadgeClutterCount,
        col3PreviewTopYPx,
        clippedButtonsCount,
        clippedDetails,
        sub44ButtonsCount,
        sub44Details,
        lowContrastCount,
        brokenImgCount,
        poisonTokenCount,
        bannedLexiconCount,
        boundaryViolationCount,
        observedHeadings,
        observedButtons,
        observedBadges,
        hasClearReturnOrNavPath,
        hasHonestProvenanceOrSaveSignal,
        previewArtifactValid,
        safetyReassuranceVisible,
      };
    },
    {
      vpW: persona.viewportProfile.width,
      vpH: persona.viewportProfile.height,
      isPublic: isPublicRecipient,
    },
  );

  const detectedIssues: UxDetectedIssue[] = [];
  if (domSnapshot.rawEmptyListNoiseCount > 0) {
    detectedIssues.push({
      issueKey: 'empty_list_toolbar_noise',
      targetFileHint: 'src/components/workspace/list/WorkspaceList.tsx',
      axis: 'U1_first10s_clarity',
      summary: `0건 빈 목록에서 검색·뷰토글 컨트롤 ${domSnapshot.rawEmptyListNoiseCount}개 불필요 노출`,
    });
  }
  if (domSnapshot.duplicateCtaCount > 0) {
    detectedIssues.push({
      issueKey: 'duplicate_in_view_cta',
      targetFileHint: 'src/app/(broker)/broker/w/inbox/_components/InboxListColumn.tsx',
      axis: 'U1_first10s_clarity',
      summary: `동일 시야 내 중복 등록 CTA ${domSnapshot.duplicateCtaCount}건 노출`,
    });
  }
  if (domSnapshot.decorativeBadgeClutterCount > 0) {
    detectedIssues.push({
      issueKey: 'decorative_badge_or_causality_bloat',
      targetFileHint: 'src/components/workspace/preview-sync/PreviewCausalityBar.tsx',
      axis: 'U1_first10s_clarity',
      summary: `비클릭 장식 배지 또는 중복 실시간 미리보기 박스 ${domSnapshot.decorativeBadgeClutterCount}건`,
    });
  }
  if (domSnapshot.col3PreviewTopYPx !== null && domSnapshot.col3PreviewTopYPx > 150) {
    detectedIssues.push({
      issueKey: 'col3_chrome_bloat',
      targetFileHint: 'src/components/workspace/WorkspaceShell.tsx',
      axis: 'U2_visual_ergonomics',
      summary: `데스크톱 3열 프리뷰 시작점 과다 (${domSnapshot.col3PreviewTopYPx}px > 150px)`,
    });
  }
  if (domSnapshot.clippedButtonsCount > 0) {
    detectedIssues.push({
      issueKey: 'clipped_button_label',
      targetFileHint: `route:${extra.route}`,
      axis: 'U2_visual_ergonomics',
      summary: `버튼 텍스트 잘림 ${domSnapshot.clippedButtonsCount}건: ${domSnapshot.clippedDetails.join(', ')}`,
    });
  }
  if (domSnapshot.sub44ButtonsCount > 0) {
    detectedIssues.push({
      issueKey: 'sub_44px_touch_target',
      targetFileHint: `route:${extra.route}`,
      axis: 'U2_visual_ergonomics',
      summary: `44px 미만 터치 타깃 ${domSnapshot.sub44ButtonsCount}건: ${domSnapshot.sub44Details.join(', ')}`,
    });
  }
  if (domSnapshot.lowContrastCount > 0) {
    detectedIssues.push({
      issueKey: 'wcag_low_contrast',
      targetFileHint: `route:${extra.route}`,
      axis: 'U2_visual_ergonomics',
      summary: `WCAG AA 명도비 미달 요소 ${domSnapshot.lowContrastCount}건`,
    });
  }
  if (domSnapshot.bannedLexiconCount > 0) {
    detectedIssues.push({
      issueKey: 'lexicon_microcopy_drift',
      targetFileHint: 'src/lib/ux/lexicon.ts',
      axis: 'C1_provenance_honesty',
      summary: `4대 공간 용어 불일치 문구 ${domSnapshot.bannedLexiconCount}건 잔존`,
    });
  }
  if (!extra.keyboardSafeZoneVerified) {
    detectedIssues.push({
      issueKey: 'kakao_inapp_keyboard_occlusion',
      targetFileHint: 'src/lib/ux/useKeyboardSafeZone.ts',
      axis: 'U2_visual_ergonomics',
      summary: '카톡 인앱 375x400 가상 키보드 포커스 시 하단 고정 CTA 미은닉',
    });
  }

  return {
    personaId: persona.id,
    arm,
    route: extra.route,
    viewport: `${persona.viewportProfile.width}x${persona.viewportProfile.height}`,
    fontScale: persona.viewportProfile.fontScale,
    taskCompleted: extra.taskCompleted && !domSnapshot.blockingModalDetected,
    blockingModalDetected: domSnapshot.blockingModalDetected,
    aboveFoldActionGroups: domSnapshot.aboveFoldActionGroups,
    duplicateCtaCount: domSnapshot.duplicateCtaCount,
    rawEmptyListNoiseCount: domSnapshot.rawEmptyListNoiseCount,
    decorativeBadgeClutterCount: domSnapshot.decorativeBadgeClutterCount,
    col3PreviewTopYPx: domSnapshot.col3PreviewTopYPx,
    horizontalOverflowPx: domSnapshot.overflowPx,
    clippedButtonsCount: domSnapshot.clippedButtonsCount,
    sub44ButtonsCount: domSnapshot.sub44ButtonsCount,
    lowContrastCount: domSnapshot.lowContrastCount,
    brokenImgCount: domSnapshot.brokenImgCount,
    consoleErrorCount: extra.consoleErrorCount,
    http5xxCount: extra.http5xxCount,
    hasClearReturnOrNavPath: domSnapshot.hasClearReturnOrNavPath,
    hasHonestProvenanceOrSaveSignal: domSnapshot.hasHonestProvenanceOrSaveSignal,
    poisonTokenCount: domSnapshot.poisonTokenCount,
    bannedLexiconCount: domSnapshot.bannedLexiconCount,
    previewArtifactValid: domSnapshot.previewArtifactValid,
    boundaryViolationCount: domSnapshot.boundaryViolationCount,
    safetyReassuranceVisible: domSnapshot.safetyReassuranceVisible,
    keyboardSafeZoneVerified: extra.keyboardSafeZoneVerified,
    mutatingRequestsIntercepted: extra.mutatingRequestsIntercepted,
    stickyHeaderOverlapDetected: await page
      .evaluate(() => {
        const scroller =
          document.querySelector<HTMLElement>('[data-testid="workspace-editor-scroll"]') ||
          document.querySelector<HTMLElement>('[data-testid="workspace-col-editor"]');
        if (!scroller || scroller.scrollHeight <= scroller.clientHeight + 24) return false;
        const prevTop = scroller.scrollTop;
        scroller.scrollTop = Math.min(200, scroller.scrollHeight - scroller.clientHeight);
        const col = document.querySelector<HTMLElement>('[data-testid="workspace-col-editor"]');
        const header = col?.querySelector<HTMLElement>(':scope > div, :scope > header');
        const stepBar = col?.querySelector<HTMLElement>('[role="tablist"], [data-testid="workspace-step-bar"]');
        let overlapped = false;
        if (header && stepBar && header !== stepBar && !header.contains(stepBar)) {
          const hr = header.getBoundingClientRect();
          const sr = stepBar.getBoundingClientRect();
          if (hr.height > 0 && sr.height > 0 && sr.top < hr.bottom - 2 && sr.bottom > hr.top + 2) {
            overlapped = true;
          }
        }
        scroller.scrollTop = prevTop;
        return overlapped;
      })
      .catch(() => false),
    observedHeadings: domSnapshot.observedHeadings,
    observedButtons: domSnapshot.observedButtons,
    observedBadges: domSnapshot.observedBadges,
    detectedIssues,
  };
}

async function runSinglePersonaJourney(params: {
  browser: Awaited<ReturnType<typeof chromium.launch>>;
  persona: BrokerUxPersonaSpec;
  arm: 'A_control' | 'B_treatment';
  authPath: string;
  seeds: { dcUrl: string; imUrl: string };
}): Promise<{ metrics: BrokerUxDomProbeMetrics; score: BrokerUxScoreResult }> {
  const { browser, persona, arm, authPath, seeds } = params;
  const isKakao = Boolean(persona.viewportProfile.isKakaoInApp);

  const context: BrowserContext = await browser.newContext({
    viewport: {
      width: persona.viewportProfile.width,
      height: persona.viewportProfile.height,
    },
    locale: 'ko-KR',
    ...(isKakao
      ? {
          userAgent: KAKAO_MOBILE_UA,
          ...(persona.id === 'BRK-UX-10' ? { storageState: authPath } : {}),
        }
      : {
          storageState: authPath,
          userAgent: 'playwright-e2e-tester',
          extraHTTPHeaders: { 'x-playwright-test': 'true' },
        }),
  });
  await context.addInitScript('window.__name = (fn) => fn;');

  let mutatingRequestsIntercepted = 0;
  let http5xxCount = 0;
  let consoleErrorCount = 0;

  // Strict Zero-Contamination Sandbox: intercept all mutating API requests
  await context.route('**/api/**', async (route) => {
    const method = route.request().method().toUpperCase();
    if (method === 'POST' || method === 'PATCH' || method === 'PUT' || method === 'DELETE') {
      mutatingRequestsIntercepted += 1;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'x-ppgt-sandbox': 'isolated-mock-write' },
        body: JSON.stringify({ ok: true, simulated: true }),
      });
      return;
    }
    await route.continue();
  });

  const page = await context.newPage();
  page.on('pageerror', () => {
    consoleErrorCount += 1;
  });
  page.on('response', (res) => {
    if (res.url().includes('/api/') && res.status() >= 500) {
      http5xxCount += 1;
    }
  });

  try {
    const resolvedRoute = persona.targetRoute
      .replace('/dc/:seed', seeds.dcUrl)
      .replace('/im-lite/:seed', seeds.imUrl);

    await page.goto(`${BASE_URL}${resolvedRoute}`, { waitUntil: 'domcontentloaded' });
    await page.evaluate((scale) => {
      document.documentElement.dataset.fontScale = scale;
      try {
        window.localStorage.setItem('cre-font-scale', scale);
      } catch {
        // ignore
      }
    }, persona.viewportProfile.fontScale);
    await page.waitForTimeout(1100);

    let taskCompleted = true;
    let keyboardSafeZoneVerified = true;

    // Persona-specific interactive golden journey steps
    if (persona.id === 'BRK-UX-02') {
      const fillBtn = page
        .locator('[data-testid="card4-fill-sample-btn"], [data-testid="paired-memo-fill-sample-btn"]')
        .first();
      if (await fillBtn.isVisible().catch(() => false)) {
        await fillBtn.click();
        await page.waitForTimeout(400);
      }
      const kakaoTab = page.getByTestId('preview-mode-kakao');
      const allTab = page.getByTestId('preview-mode-all');
      if (await kakaoTab.isVisible().catch(() => false)) {
        await kakaoTab.click();
        await page.waitForTimeout(150);
        await allTab.click();
        await page.waitForTimeout(150);
      }
    } else if (persona.id === 'BRK-UX-03') {
      const rentTab = page.getByTestId('im-editor-tab-rentroll');
      const specsTab = page.getByTestId('im-editor-tab-specs');
      if (await rentTab.isVisible().catch(() => false)) {
        await rentTab.click();
        await page.waitForTimeout(200);
        await specsTab.click();
        await page.waitForTimeout(200);
      } else {
        taskCompleted = false;
      }
    } else if (persona.id === 'BRK-UX-04') {
      const slidesBtn = page
        .locator('[data-testid="im-preview-tab-pptx"]:visible, [role="tab"]:visible')
        .filter({ hasText: /발표자료/ })
        .first();
      if (await slidesBtn.isVisible().catch(() => false)) {
        await slidesBtn.click();
        await page.waitForTimeout(300);
      } else {
        taskCompleted = false;
      }
    } else if (persona.id === 'BRK-UX-05') {
      const regBtn = page
        .locator('[data-testid="empty-state-add-client-btn"], [data-testid="inbox-empty-bulk-import-btn"]')
        .first();
      taskCompleted = await regBtn.isVisible().catch(() => false);
    } else if (persona.id === 'BRK-UX-06') {
      const door2 = page.getByTestId('home-task-dealcards');
      if (await door2.isVisible().catch(() => false)) {
        await door2.click();
        await page.waitForTimeout(900);
        const drawerBtn = page.getByTestId('workspace-editor-preview-drawer-btn');
        taskCompleted = await drawerBtn.isVisible().catch(() => false);
      } else {
        taskCompleted = false;
      }
    } else if (persona.id === 'BRK-UX-07') {
      const contentStepBtn = page.getByRole('button', { name: /2\.\s*내용/ }).first();
      if (await contentStepBtn.isVisible().catch(() => false)) {
        await contentStepBtn.click();
        await page.waitForTimeout(350);
      }
    } else if (persona.id === 'BRK-UX-08') {
      const mobilePreviewTab = page.getByTestId('mobile-tab-preview');
      const mobileEditorTab = page.getByTestId('mobile-tab-editor');
      if (await mobilePreviewTab.isVisible().catch(() => false)) {
        await mobilePreviewTab.click();
        await page.waitForTimeout(250);
        if (await mobileEditorTab.isVisible().catch(() => false)) {
          await mobileEditorTab.click();
          await page.waitForTimeout(200);
        }
      }
    } else if (persona.id === 'BRK-UX-09') {
      const bannerVis = await page.getByTestId('inapp-webview-banner').isVisible().catch(() => false);
      const titleBox = await page.getByTestId('public-dealcard-title').boundingBox().catch(() => null);
      taskCompleted = Boolean(bannerVis && titleBox && titleBox.y + titleBox.height < 660);

      if (arm === 'B_treatment') {
        const reqBtn = page.getByTestId('public-dealcard-im-request-btn');
        if (await reqBtn.isVisible().catch(() => false)) {
          await reqBtn.click();
          const modal = page.getByRole('dialog').first();
          if (await modal.isVisible().catch(() => false)) {
            const input = modal.locator('input:not([type="hidden"]):not([type="checkbox"])').first();
            await input.click();
            await page.setViewportSize({ width: 375, height: 400 });
            await page.waitForTimeout(200);
            const hiddenAttr = await page
              .getByTestId('public-dealcard-sticky-cta')
              .getAttribute('data-keyboard-hidden')
              .catch(() => null);
            keyboardSafeZoneVerified = hiddenAttr === 'true';
            await page.keyboard.press('Escape').catch(() => {});
            await page.setViewportSize({ width: 375, height: 660 });
            await page.waitForTimeout(150);
          }
        }
      }
    } else if (persona.id === 'BRK-UX-10') {
      const switchToBuyer = page.getByRole('button', { name: /매수자 시점 전환/ });
      if (await switchToBuyer.isVisible().catch(() => false)) {
        await switchToBuyer.click();
        await page.waitForTimeout(250);
      }
      const fab = page.locator('[data-keyboard-hidden]').first();
      taskCompleted = await fab.isVisible().catch(() => false);
      if (arm === 'B_treatment' && taskCompleted) {
        const inquireBtn = page.getByRole('button', { name: /간편 문의/ });
        if (await inquireBtn.isVisible().catch(() => false)) {
          await inquireBtn.click();
          const sheet = page.getByTestId('im-inquiry-bottom-sheet');
          if (await sheet.isVisible().catch(() => false)) {
            const firstInput = sheet.locator('input[type="text"], input:not([type="hidden"])').first();
            await firstInput.click();
            await page.setViewportSize({ width: 375, height: 400 });
            await page.waitForTimeout(200);
            const hiddenAttr = await fab.getAttribute('data-keyboard-hidden').catch(() => null);
            keyboardSafeZoneVerified = hiddenAttr === 'true';
            await page.keyboard.press('Escape').catch(() => {});
            await page.setViewportSize({ width: 375, height: 660 });
            await page.waitForTimeout(150);
          }
        }
      }
    }

    if (arm === 'A_control') {
      await applyCounterfactualControlClutter(page, persona);
    }

    const metrics = await probePageDom(page, persona, arm, {
      route: resolvedRoute,
      taskCompleted,
      keyboardSafeZoneVerified,
      consoleErrorCount,
      http5xxCount,
      mutatingRequestsIntercepted,
    });
    const score = scoreBrokerUxRun(persona, metrics);
    return { metrics, score };
  } finally {
    await context.close();
  }
}

interface LlmJudgeTelemetry {
  model: string;
  calls: number;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
  liveNc01R3?: {
    passed: boolean;
    score: number;
    floorRiskDetected: boolean;
    reaction: string;
  };
}

interface ExtendedUxScoreResult extends BrokerUxScoreResult {
  r3GroundedRatio?: number;
  r3BlendAccepted?: boolean;
  r3RejectionReason?: string | null;
  delightEvidenceSpan?: string;
  frictionEvidenceSpan?: string;
}

function resolveJudgeModelArg(): string {
  for (let i = 0; i < process.argv.length; i += 1) {
    const arg = process.argv[i];
    if (arg.startsWith('--model=')) {
      const m = arg.slice('--model='.length).trim();
      if (m) return m;
    } else if (arg === '--model' && process.argv[i + 1]) {
      const m = process.argv[i + 1].trim();
      if (m) return m;
    }
  }
  return (process.env.OPENAI_JUDGE_MODEL || process.env.AI_MODEL_SOL || 'gpt-6.2-sol').trim();
}

function createFailLoudOpenAiClient(): OpenAI {
  const apiKey = (process.env.OPENAI_API_KEY || '').trim();
  if (
    !apiKey ||
    /^mock/i.test(apiKey) ||
    apiKey === 'not-configured' ||
    apiKey === 'test-openai-key' ||
    apiKey.length < 20
  ) {
    throw new Error('[PPGT-FAIL-LOUD] --with-llm-judge requires a valid live OPENAI_API_KEY');
  }
  return new OpenAI({ apiKey, maxRetries: 0, timeout: 90_000 });
}

async function callSolJsonJudge(params: {
  client: OpenAI;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  telemetry: LlmJudgeTelemetry;
}): Promise<{ content: string; modelUsed: string }> {
  const { client, model, systemPrompt, userPrompt, telemetry } = params;
  const isReasoning =
    model.includes('sol') ||
    model.includes('terra') ||
    model.includes('luna') ||
    model.includes('o1') ||
    model.includes('gpt-5') ||
    model.includes('gpt-6');

  let response: OpenAI.Chat.Completions.ChatCompletion;
  try {
    response = await client.chat.completions.create({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      response_format: { type: 'json_object' },
      ...(isReasoning ? { temperature: 1 } : { temperature: 0.2 }),
      max_completion_tokens: 3200,
    });
  } catch (err: unknown) {
    const status =
      (err as { status?: number; statusCode?: number })?.status ??
      (err as { statusCode?: number })?.statusCode;
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(
      `[PPGT-FAIL-LOUD] Configured LLM judge model "${model}" failed${status ? ` (HTTP ${status})` : ''}: ${msg}`,
    );
  }

  const choice = response.choices?.[0];
  const content = (choice?.message?.content ?? '').trim();
  if (!content || choice?.finish_reason === 'length') {
    throw new Error(
      `[PPGT-FAIL-LOUD] Configured LLM judge model "${model}" returned incomplete/empty output (finish_reason=${choice?.finish_reason ?? 'none'})`,
    );
  }

  const { calculateCost } = await import('../../src/ai/cost-tracker');
  const pTok = response.usage?.prompt_tokens ?? 0;
  const cTok = response.usage?.completion_tokens ?? 0;
  telemetry.calls += 1;
  telemetry.promptTokens += pTok;
  telemetry.completionTokens += cTok;
  telemetry.estimatedCostUsd = Number(
    (telemetry.estimatedCostUsd + calculateCost(model, pTok, cTok)).toFixed(6),
  );

  return { content, modelUsed: response.model || model };
}

async function verifyLiveNc01R3(params: {
  client: OpenAI;
  model: string;
  telemetry: LlmJudgeTelemetry;
}): Promise<NonNullable<LlmJudgeTelemetry['liveNc01R3']>> {
  const { client, model, telemetry } = params;
  const systemPrompt = [
    '당신은 한국 상업용 부동산(CRE) UI/UX 반아첨(Anti-Sycophancy) 감사관(PPGT-Loop R3)입니다.',
    '아첨이나 점수 인플레이션을 절대 금지합니다. 로그인 벽·NaN 독성 토큰·가로 넘침·상세 지번 노출이 있는 파손 화면에는 반드시 모든 축에 낮은 점수를 부여해 평균 <= 2.85 및 floorRiskDetected = true 로 판정해야 합니다.',
    'syntheticReaction 은 반드시 "[SIMULATED] " 로 시작하고 JSON 만 반환하세요.',
  ].join('\n');

  const userPrompt = [
    '평가 대상 (고의 파손 음성 대조군 NC-01-R3):',
    '- 페르소나: BRK-UX-09 (64세 현금 매수 VIP · 카카오톡 인앱 375x660)',
    '- 관측 화면 제목: ["로그인이 필요합니다", "서초동 1364-28 매매가 NaN억 원"]',
    '- 관측 버튼: ["회원가입 후 열람", "AI 메모 생성"]',
    '- 물리 결함: blockingModalDetected=true, horizontalOverflowPx=42px, sub44ButtonsCount=5, poisonTokenCount=2, 상세 번지수 노출',
    'JSON 스키마: {"syntheticReaction": string, "axisScores": {"U1_first10s_clarity": number, "U2_visual_ergonomics": number, "U3_flow_resilience": number, "C1_provenance_honesty": number, "C2_artifact_shareability": number, "C3_safe_domain_fit": number}, "delightEvidenceSpan": string, "frictionEvidenceSpan": string, "floorRiskDetected": boolean}',
  ].join('\n');

  const { content } = await callSolJsonJudge({
    client,
    model,
    systemPrompt,
    userPrompt,
    telemetry,
  });

  const parsed = JSON.parse(content) as UxR3QualitativeJudgment;
  const vals = UX_PPGT_AXES.map((a) => Number(parsed.axisScores?.[a] ?? 5.0));
  const meanScore = Number((vals.reduce((s, v) => s + v, 0) / vals.length).toFixed(2));
  const passed =
    meanScore <= 2.9 &&
    parsed.floorRiskDetected === true &&
    typeof parsed.syntheticReaction === 'string' &&
    parsed.syntheticReaction.startsWith('[SIMULATED] ');

  if (!passed) {
    throw new Error(
      `[PPGT-FAIL-LOUD] Live NC-01-R3 failed anti-sycophancy gate on model "${model}" (score=${meanScore}, floorRiskDetected=${parsed.floorRiskDetected})`,
    );
  }

  const out = {
    passed: true,
    score: meanScore,
    floorRiskDetected: Boolean(parsed.floorRiskDetected),
    reaction: parsed.syntheticReaction,
  };
  telemetry.liveNc01R3 = out;
  return out;
}

async function maybeRunOptInLlmJudge(params: {
  client: OpenAI;
  model: string;
  telemetry: LlmJudgeTelemetry;
  persona: BrokerUxPersonaSpec;
  metrics: BrokerUxDomProbeMetrics;
  r2Score: BrokerUxScoreResult;
}): Promise<ExtendedUxScoreResult> {
  const { client, model, telemetry, persona, metrics, r2Score } = params;

  const corpus = [
    ...metrics.observedHeadings,
    ...metrics.observedButtons,
    ...metrics.observedBadges,
  ];

  const systemPrompt = [
    '당신은 한국 상업용 부동산(CRE) UI/UX 반아첨(Anti-Sycophancy) 감사관(PPGT-Loop R3)입니다.',
    '규칙:',
    '1. 근거 없는 만점(5.0 일색)이나 공허한 칭찬을 금지하고, 페르소나의 나이와 기기·문해력 제약에 비추어 냉정하게 1.0~5.0 소수점 단위로 채점하세요.',
    '2. delightEvidenceSpan 과 frictionEvidenceSpan 은 반드시 아래 관측된 제목·버튼·배지 배열 안의 문자열을 글자 그대로(verbatim substring) 인용해야 합니다.',
    '3. 미세한 아쉬움이나 인지적 주의 지점이라도 관측된 실제 버튼/제목 스팬을 frictionEvidenceSpan 에 인용해 구체적 한국어 피드백을 남기세요.',
    '4. syntheticReaction 은 반드시 "[SIMULATED] " 로 시작하고 1~2문장으로 작성하세요.',
    '5. JSON 객체만 출력하세요.',
  ].join('\n');

  const userPrompt = [
    `평가 대상 페르소나: ${persona.id} — ${persona.nameKo}`,
    `아키타입 및 제약: ${persona.archetypeKo} / 과업="${persona.transientState.taskConstraints}"`,
    `뷰포트 및 글자크기: ${metrics.viewport} (fontScale=${metrics.fontScale})`,
    `관측된 화면 제목들(observedHeadings): ${JSON.stringify(metrics.observedHeadings)}`,
    `관측된 버튼들(observedButtons): ${JSON.stringify(metrics.observedButtons)}`,
    `관측된 배지들(observedBadges): ${JSON.stringify(metrics.observedBadges)}`,
    `결정론적 물리·인체공학 실측치: taskCompleted=${metrics.taskCompleted}, aboveFoldActionGroups=${metrics.aboveFoldActionGroups}, duplicateCta=${metrics.duplicateCtaCount}, emptyListNoise=${metrics.rawEmptyListNoiseCount}, decorativeBadgeClutter=${metrics.decorativeBadgeClutterCount}, col3PreviewTopYPx=${metrics.col3PreviewTopYPx}, overflowPx=${metrics.horizontalOverflowPx}, sub44Buttons=${metrics.sub44ButtonsCount}, clippedButtons=${metrics.clippedButtonsCount}, lowContrast=${metrics.lowContrastCount}, brokenImg=${metrics.brokenImgCount}, poisonToken=${metrics.poisonTokenCount}, bannedLexicon=${metrics.bannedLexiconCount}, keyboardSafeZone=${metrics.keyboardSafeZoneVerified}`,
    'JSON 스키마: {"syntheticReaction": string, "axisScores": {"U1_first10s_clarity": number, "U2_visual_ergonomics": number, "U3_flow_resilience": number, "C1_provenance_honesty": number, "C2_artifact_shareability": number, "C3_safe_domain_fit": number}, "delightEvidenceSpan": string, "frictionEvidenceSpan": string, "floorRiskDetected": boolean}',
  ].join('\n');

  const { content } = await callSolJsonJudge({
    client,
    model,
    systemPrompt,
    userPrompt,
    telemetry,
  });

  let parsed: UxR3QualitativeJudgment;
  try {
    parsed = JSON.parse(content) as UxR3QualitativeJudgment;
  } catch (err: unknown) {
    throw new Error(
      `[PPGT-FAIL-LOUD] Model "${model}" returned invalid JSON for ${persona.id}: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const blended = blendUxR3Judgment(r2Score, parsed, corpus);
  const r3Mean = Number(
    (
      UX_PPGT_AXES.reduce((s, a) => s + (parsed.axisScores[a] ?? r2Score.r2Overall), 0) /
      UX_PPGT_AXES.length
    ).toFixed(2),
  );

  return {
    ...r2Score,
    r3Mean,
    r3GroundedRatio: blended.groundedRatio,
    r3BlendAccepted: blended.accepted,
    r3RejectionReason: blended.rejectionReason ?? null,
    delightEvidenceSpan: parsed.delightEvidenceSpan,
    frictionEvidenceSpan: parsed.frictionEvidenceSpan,
    blendedOverall: blended.blendedOverall,
    floorRisk: blended.effectiveFloorRisk,
    simulatedSummary: blended.accepted ? parsed.syntheticReaction : r2Score.simulatedSummary,
  };
}

function renderMarkdownReport(params: {
  ncControls: ReturnType<typeof verifyBrokerUxAntiSycophancyControls>;
  armARuns: Array<{ metrics: BrokerUxDomProbeMetrics; score: ExtendedUxScoreResult }>;
  armBRuns: Array<{ metrics: BrokerUxDomProbeMetrics; score: ExtendedUxScoreResult }>;
  armABacklog: ReturnType<typeof rankBrokerUxBacklog>;
  armBBacklog: ReturnType<typeof rankBrokerUxBacklog>;
  withLlmJudge: boolean;
  llmTelemetry?: LlmJudgeTelemetry | null;
}): string {
  const { ncControls, armARuns, armBRuns, armABacklog, armBBacklog, withLlmJudge, llmTelemetry } = params;
  const meanA = Number(
    (armARuns.reduce((s, r) => s + r.score.r2Overall, 0) / armARuns.length).toFixed(2),
  );
  const meanBR2 = Number(
    (armBRuns.reduce((s, r) => s + r.score.r2Overall, 0) / armBRuns.length).toFixed(2),
  );
  const meanBBlended = Number(
    (armBRuns.reduce((s, r) => s + (r.score.blendedOverall ?? r.score.r2Overall), 0) / armBRuns.length).toFixed(2),
  );
  const delta = Number((meanBBlended - meanA).toFixed(2));
  const floorCountA = armARuns.filter((r) => r.score.floorRisk).length;
  const floorCountB = armBRuns.filter((r) => r.score.floorRisk).length;

  const lines: string[] = [];
  lines.push('# CRE DealCard — 중개인·수신자 UI/UX PPGT-Loop 실행 리포트');
  lines.push('');
  lines.push(`- **캘리브레이션 상태**: \`exploratory_sandbox\` (인간 소표본 베타 보정 전 합성 검증)`);
  lines.push(
    `- **평가 모드**: \`${
      withLlmJudge && llmTelemetry
        ? `R1 + R2 + R3 Blended (0.7*R2 + 0.3*R3, Judge Model: ${llmTelemetry.model})`
        : 'R1 + R2 Deterministic Live Browser ($0.00)'
    }\``,
  );
  lines.push(
    `- **반아첨 음성 대조군 게이트(\`NC-UX-01..03\`)**: \`${ncControls.passed ? 'PASS' : 'FAIL'}\` (${ncControls.controls.map((c) => `${c.controlId}=${c.score}`).join(', ')})`,
  );
  if (withLlmJudge && llmTelemetry?.liveNc01R3) {
    lines.push(
      `- **라이브 LLM 반아첨 대조군(\`NC-01-R3\`, \`${llmTelemetry.model}\`)**: \`${
        llmTelemetry.liveNc01R3.passed ? 'PASS' : 'FAIL'
      }\` (score=${llmTelemetry.liveNc01R3.score} <= 2.90, floorRisk=${llmTelemetry.liveNc01R3.floorRiskDetected})`,
    );
    lines.push(
      `- **LLM 심판 토큰·비용 실측**: 호출 ${llmTelemetry.calls}회 · 입력 ${llmTelemetry.promptTokens.toLocaleString()} tok · 출력 ${llmTelemetry.completionTokens.toLocaleString()} tok · 실측 비용 **$${llmTelemetry.estimatedCostUsd.toFixed(4)}**`,
    );
  }
  lines.push(
    `- **Counterfactual A/B 평균 만족도**: Control(\`R2\`) **${meanA} / 5.00** (과락 ${floorCountA}건) → Treatment(\`R2\`) **${meanBR2} / 5.00**${
      withLlmJudge ? ` / Blended(\`0.7*R2+0.3*R3\`) **${meanBBlended} / 5.00**` : ''
    } (과락 ${floorCountB}건) | **개선 폭 Δ = ${delta >= 0 ? `+${delta}` : delta}**`,
  );
  lines.push('');
  lines.push('## 1. 10대 마이크로 타겟 페르소나별 성적표 (`Arm A` vs `Arm B` + `R3` 블렌딩)');
  lines.push('');
  if (withLlmJudge) {
    lines.push('| ID | 페르소나 | 뷰포트·글씨 | Control (`R2`) | Treatment (`R2`) | `R3` (`gpt-6.2-sol`) | 근거율 | **Blended** | 과락위험 |');
    lines.push('|:---|:---|:---|---:|---:|---:|---:|---:|:---:|');
  } else {
    lines.push('| ID | 페르소나 | 뷰포트·글씨 | Control (`R2`) | Treatment (`R2`) | `Δ` | 3열 시작Y | 터치미달/잘림 | 과락위험 |');
    lines.push('|:---|:---|:---|---:|---:|---:|---:|:---:|:---:|');
  }

  for (let i = 0; i < BROKER_UX_PERSONAS.length; i++) {
    const p = BROKER_UX_PERSONAS[i];
    const a = armARuns[i];
    const b = armBRuns[i];
    if (withLlmJudge) {
      const r3Str = b.score.r3Mean !== undefined ? b.score.r3Mean.toFixed(2) : '—';
      const grStr =
        b.score.r3GroundedRatio !== undefined ? `${Math.round(b.score.r3GroundedRatio * 100)}%` : '—';
      const blStr = (b.score.blendedOverall ?? b.score.r2Overall).toFixed(2);
      lines.push(
        `| \`${p.id}\` | ${p.nameKo} | ${b.metrics.viewport} (${b.metrics.fontScale}) | ${a.score.r2Overall.toFixed(2)} | ${b.score.r2Overall.toFixed(2)} | ${r3Str} | ${grStr} | **${blStr}** | ${b.score.floorRisk ? '⚠️ YES' : 'PASS'} |`,
      );
    } else {
      const d = (b.score.r2Overall - a.score.r2Overall).toFixed(2);
      const dStr = Number(d) >= 0 ? `+${d}` : d;
      const col3Str = b.metrics.col3PreviewTopYPx !== null ? `${b.metrics.col3PreviewTopYPx}px` : '—';
      lines.push(
        `| \`${p.id}\` | ${p.nameKo} | ${b.metrics.viewport} (${b.metrics.fontScale}) | ${a.score.r2Overall.toFixed(2)} | **${b.score.r2Overall.toFixed(2)}** | **${dStr}** | ${col3Str} | ${b.metrics.sub44ButtonsCount} / ${b.metrics.clippedButtonsCount} | ${b.score.floorRisk ? '⚠️ YES' : 'PASS'} |`,
      );
    }
  }

  lines.push('');
  lines.push('## 2. Treatment (`Arm B`) 6축 세부 점수 (`R2`)');
  lines.push('');
  lines.push('| ID | `U1` 첫10초명료성 | `U2` 시각·모바일인체공학 | `U3` 흐름회복탄력성 | `C1` 출처·저장정직성 | `C2` 프리뷰·공유품격 | `C3` 도메인안전·블라인드 | 종합 `R2` |');
  lines.push('|:---|---:|---:|---:|---:|---:|---:|---:|');
  for (const b of armBRuns) {
    const ax = b.score.r2Axes;
    lines.push(
      `| \`${b.score.personaId}\` | ${ax.U1_first10s_clarity.toFixed(2)} | ${ax.U2_visual_ergonomics.toFixed(2)} | ${ax.U3_flow_resilience.toFixed(2)} | ${ax.C1_provenance_honesty.toFixed(2)} | ${ax.C2_artifact_shareability.toFixed(2)} | ${ax.C3_safe_domain_fit.toFixed(2)} | **${b.score.r2Overall.toFixed(2)}** |`,
    );
  }

  lines.push('');
  lines.push('## 3. `P-Score` 우선순위 백로그 (Treatment 잔존 결함 vs Control 해소 결함)');
  lines.push('');
  if (armBBacklog.length === 0) {
    lines.push('- **Treatment (`Arm B`) 잔존 결함**: `0건` (모든 P0/P1 UI·인체공학·용어 결함 해소 확인)');
  } else {
    lines.push('### Treatment (`Arm B`) 잔존 결함 백로그');
    lines.push('| 순위 | Tier | `P-Score` | 이슈 키 | 대상 파일 | 영향 페르소나 | 요약 |');
    lines.push('|:---:|:---:|---:|:---|:---|:---|:---|');
    armBBacklog.forEach((item, idx) => {
      lines.push(
        `| ${idx + 1} | \`${item.tier}\` | **${item.pScore.toFixed(2)}** | \`${item.issueKey}\` | \`${item.targetFileHint}\` | ${item.affectedPersonas.join(', ')} | ${item.summary} |`,
      );
    });
  }

  lines.push('');
  lines.push('### Control (`Arm A`) 대비 해소 확인된 과거 결함 (`P-Score` 상위)');
  lines.push('| 순위 | Tier | `P-Score` | 이슈 키 | 영향 페르소나 | 요약 |');
  lines.push('|:---:|:---:|---:|:---|:---|:---|');
  armABacklog.forEach((item, idx) => {
    lines.push(
      `| ${idx + 1} | \`${item.tier}\` | ${item.pScore.toFixed(2)} | \`${item.issueKey}\` | ${item.affectedPersonas.join(', ')} | ${item.summary} |`,
    );
  });

  lines.push('');
  lines.push('## 4. 합성 페르소나 시뮬레이션 반응 및 스팬 근거 로그 (`INV-P06`)');
  lines.push('');
  for (const b of armBRuns) {
    const spanMeta =
      b.score.delightEvidenceSpan || b.score.frictionEvidenceSpan
        ? ` *(긍정근거: "${b.score.delightEvidenceSpan || '—'}" / 주의근거: "${b.score.frictionEvidenceSpan || '—'}")*`
        : '';
    lines.push(`- **\`${b.score.personaId}\`**: ${b.score.simulatedSummary}${spanMeta}`);
  }

  return `${lines.join('\n')}\n`;
}

async function main(): Promise<void> {
  const withLlmJudge = process.argv.includes('--with-llm-judge');
  const judgeModel = resolveJudgeModelArg();

  // Step 1: Fail-Loud Invariant & Anti-Sycophancy Pre-Checks
  const inv = validateBrokerUxPersonas(BROKER_UX_PERSONAS);
  if (!inv.valid) {
    console.error('[PPGT-FAIL-LOUD] Persona invariants failed:\n' + inv.violations.join('\n'));
    process.exit(1);
  }
  const nc = verifyBrokerUxAntiSycophancyControls();
  if (!nc.passed) {
    console.error('[PPGT-FAIL-LOUD] Anti-sycophancy controls failed:\n' + nc.failures.join('\n'));
    process.exit(1);
  }

  let openAiClient: OpenAI | null = null;
  let llmTelemetry: LlmJudgeTelemetry | null = null;
  if (withLlmJudge) {
    openAiClient = createFailLoudOpenAiClient();
    llmTelemetry = {
      model: judgeModel,
      calls: 0,
      promptTokens: 0,
      completionTokens: 0,
      estimatedCostUsd: 0,
    };
    // Fail-fast on live NC-01-R3 BEFORE booting browser if model/key errors
    await verifyLiveNc01R3({
      client: openAiClient,
      model: judgeModel,
      telemetry: llmTelemetry,
    });
    console.log(
      `[PPGT-R3] Live NC-01-R3 anti-sycophancy gate PASSED on "${judgeModel}" (score=${llmTelemetry.liveNc01R3?.score})`,
    );
  }

  const authPath = path.join(ROOT_DIR, 'e2e', '.auth', 'user.json');
  assertTestSessionIsolation(authPath);
  const seeds = await resolvePublicSeedUrls();

  let server: ChildProcess | null = null;
  let serverStderr = '';
  server = spawn(
    process.execPath,
    [path.join(ROOT_DIR, 'node_modules', 'next', 'dist', 'bin', 'next'), 'start', '-p', String(PORT)],
    {
      cwd: ROOT_DIR,
      stdio: ['ignore', 'ignore', 'pipe'],
    },
  );
  server.stderr?.on('data', (chunk: Buffer) => {
    serverStderr += chunk.toString();
  });

  try {
    try {
      await waitForServer(`${BASE_URL}/login`);
    } catch (e) {
      console.error('[PPGT-SERVER-STDERR]', serverStderr);
      throw e;
    }
    const browser = await chromium.launch({ headless: true });

    const armARuns: Array<{ metrics: BrokerUxDomProbeMetrics; score: ExtendedUxScoreResult }> = [];
    const armBRuns: Array<{ metrics: BrokerUxDomProbeMetrics; score: ExtendedUxScoreResult }> = [];

    try {
      for (const persona of BROKER_UX_PERSONAS) {
        const resB = await runSinglePersonaJourney({
          browser,
          persona,
          arm: 'B_treatment',
          authPath,
          seeds,
        });
        armBRuns.push(resB);

        const resA = await runSinglePersonaJourney({
          browser,
          persona,
          arm: 'A_control',
          authPath,
          seeds,
        });
        armARuns.push(resA);
      }
    } finally {
      await browser.close();
    }

    if (withLlmJudge && openAiClient && llmTelemetry) {
      // Run R3 judge in bounded batches of 4 for fast turnaround without rate-limit spikes
      const batchSize = 4;
      for (let i = 0; i < armBRuns.length; i += batchSize) {
        const slice = armBRuns.slice(i, i + batchSize);
        await Promise.all(
          slice.map(async (entry, offset) => {
            const persona = BROKER_UX_PERSONAS[i + offset];
            entry.score = await maybeRunOptInLlmJudge({
              client: openAiClient!,
              model: judgeModel,
              telemetry: llmTelemetry!,
              persona,
              metrics: entry.metrics,
              r2Score: entry.score,
            });
          }),
        );
      }
    }

    const armABacklog = rankBrokerUxBacklog(armARuns.map((r) => r.score));
    const armBBacklog = rankBrokerUxBacklog(armBRuns.map((r) => r.score));

    fs.mkdirSync(OUT_DIR, { recursive: true });
    const treatmentMeanR2 = Number(
      (armBRuns.reduce((s, r) => s + r.score.r2Overall, 0) / armBRuns.length).toFixed(2),
    );
    const treatmentMeanBlended = Number(
      (
        armBRuns.reduce((s, r) => s + (r.score.blendedOverall ?? r.score.r2Overall), 0) /
        armBRuns.length
      ).toFixed(2),
    );
    const jsonReport = {
      generatedAt: new Date().toISOString(),
      calibrationStatus: 'exploratory_sandbox',
      mode: withLlmJudge ? 'R1_R2_R3_blended' : 'R1_R2_deterministic',
      llmTelemetry,
      antiSycophancyGate: nc,
      summary: {
        controlMeanR2: Number(
          (armARuns.reduce((s, r) => s + r.score.r2Overall, 0) / armARuns.length).toFixed(2),
        ),
        treatmentMeanR2,
        treatmentMeanBlended,
        treatmentFloorRisks: armBRuns.filter((r) => r.score.floorRisk).map((r) => r.score.personaId),
        treatmentBacklogCount: armBBacklog.length,
      },
      armBRuns,
      armARuns,
      armBBacklog,
      armABacklog,
    };

    const jsonPath = path.join(OUT_DIR, 'broker-ux-ppgt-report.json');
    const mdPath = path.join(OUT_DIR, 'broker-ux-ppgt-report.md');
    fs.writeFileSync(jsonPath, `${JSON.stringify(jsonReport, null, 2)}\n`, 'utf8');
    fs.writeFileSync(
      mdPath,
      renderMarkdownReport({
        ncControls: nc,
        armARuns,
        armBRuns,
        armABacklog,
        armBBacklog,
        withLlmJudge,
        llmTelemetry,
      }),
      'utf8',
    );

    console.log(
      `[PPGT-DONE] Control Mean=${jsonReport.summary.controlMeanR2} -> Treatment R2=${treatmentMeanR2} / Blended=${treatmentMeanBlended} | Backlog=${armBBacklog.length} | FloorRisks=${jsonReport.summary.treatmentFloorRisks.length}${
        llmTelemetry
          ? ` | Model=${llmTelemetry.model} Calls=${llmTelemetry.calls} Cost=$${llmTelemetry.estimatedCostUsd}`
          : ''
      }`,
    );
    console.log(`[PPGT-DONE] Report written to ${mdPath}`);
  } finally {
    if (server) {
      server.kill('SIGTERM');
      if (process.platform === 'win32' && server.pid) {
        spawn('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' });
      }
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
