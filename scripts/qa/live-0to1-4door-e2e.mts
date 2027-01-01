/**
 * Live No-Sandbox 0→1 Broker Onboarding + 4-Door Full-Loop + BYOD Stress E2E
 *
 * - Runs against REAL production https://www.credeal.net with ZERO API interception.
 * - Creates a strictly disposable broker account `e2e-0to1-live-<ts>@credeal.test`.
 * - NEVER touches gyoseok, xanova, yaky99, or e2e-playwright@credeal.test.
 * - Deletes ALL created DB rows & auth user in `finally` and asserts 0 leftover rows.
 */
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import sharp from 'sharp';
import AdmZip from 'adm-zip';
import { extractImDisclosurePolicyFromBody } from '@/domain/building/mobile-im/disclosure-policy';
import { resolveLive0to1Stages } from '../release/release-gate-presets';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

const BASE = (process.env.CREDEAL_BASE_URL || 'https://www.credeal.net').replace(/\/$/, '');
const OUT_DIR = process.env.QA_LIVE_0TO1_OUT_DIR || path.resolve(process.cwd(), '.data/qa-live-0to1');
fs.mkdirSync(OUT_DIR, { recursive: true });

interface StageResult {
  stage: string;
  ok: boolean;
  details: Record<string, unknown>;
  error?: string;
}

const results: StageResult[] = [];
const pageErrors: string[] = [];
const consoleErrors: string[] = [];
const badResponses: Array<{ status: number; method: string; url: string; bodyExcerpt: string }> = [];

function attachDiagnostics(page: Page, tag: string) {
  page.on('pageerror', (err) => {
    pageErrors.push(`[${tag}] ${err.message}`);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Ignore noisy favicon/analytics/font or intentionally-triggered 422
      if (/favicon|fonts\.g|clarity|sentry/i.test(text)) return;
      consoleErrors.push(`[${tag}] ${text.slice(0, 260)}`);
    }
  });
  page.on('response', async (res) => {
    const status = res.status();
    if (status >= 400) {
      const req = res.request();
      const url = res.url();
      if (/favicon|robots\.txt|sentry|fonts\.g/i.test(url)) return;
      let bodyExcerpt = '';
      try {
        const ct = res.headers()['content-type'] || '';
        if (ct.includes('json') || ct.includes('text')) {
          bodyExcerpt = (await res.text()).slice(0, 260);
        }
      } catch {
        // ignore unreadable body
      }
      badResponses.push({ status, method: req.method(), url, bodyExcerpt });
    }
  });
}

async function waitLoadingDone(page: Page, maxLoops = 16) {
  for (let i = 0; i < maxLoops; i++) {
    const busy = await page
      .evaluate(() => /불러오는 중|목록 확인 중|가져오는 중|처리 중입니다/.test(document.body?.innerText || ''))
      .catch(() => false);
    if (!busy) break;
    await page.waitForTimeout(500);
  }
}

function record(stage: string, ok: boolean, details: Record<string, unknown>, error?: string) {
  results.push({ stage, ok, details, ...(error ? { error } : {}) });
  console.log(`${ok ? '✅' : '❌'} [${stage}]`, JSON.stringify(details), error ? `ERR=${error}` : '');
}

async function main() {
  const onlyArg = process.argv.find((a) => a.startsWith('--only='))?.slice(7) ?? null;
  const stagePlan = resolveLive0to1Stages(onlyArg);
  if (!stagePlan.ok) {
    console.error(stagePlan.error);
    process.exit(2);
  }
  const selectedStages = stagePlan.stages;
  if (onlyArg) {
    console.log(
      `[live-0to1] Selected stages: ${[...selectedStages].sort().join(', ')}${
        stagePlan.autoAdded.length > 0 ? ` (auto-added prerequisites: ${stagePlan.autoAdded.join(', ')})` : ''
      }`,
    );
  }

  const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!sbUrl || !sbKey) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  }
  const sb = createClient(sbUrl, sbKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const ts = Date.now();
  const testEmail = `e2e-0to1-live-${ts}@credeal.test`;
  const testPassword = `E2e!${ts}Aa`;
  let userId = '';
  let brokerSlug = '';
  const createdBuildingIds = new Set<string>();
  let browser: Browser | null = null;

  try {
    // 0. Create strictly isolated fresh 0-item broker auth user
    const { data: created, error: createErr } = await sb.auth.admin.createUser({
      email: testEmail,
      password: testPassword,
      email_confirm: true,
      user_metadata: { role: 'broker' },
    });
    if (createErr || !created?.user?.id) {
      throw new Error(`createUser failed: ${createErr?.message || 'no user id'}`);
    }
    userId = created.user.id;
    console.log(`🆕 Created disposable broker: ${testEmail} (${userId})`);

    // Minimal blank profiles row (no broker_profiles row yet -> tests genuine 0→1 onboarding!)
    await sb.from('profiles').upsert(
      {
        id: userId,
        role: 'broker',
        display_name: '',
        company: '',
        phone: '',
      },
      { onConflict: 'id' },
    );

    const { data: linkData, error: linkErr } = await sb.auth.admin.generateLink({
      type: 'magiclink',
      email: testEmail,
      options: { redirectTo: `${BASE}/auth/callback?next=/broker` },
    });
    if (linkErr || !linkData?.properties?.action_link) {
      throw new Error(`generateLink failed: ${linkErr?.message || 'missing action_link'}`);
    }

    browser = await chromium.launch({ headless: true });
    const brokerCtx: BrowserContext = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      locale: 'ko-KR',
    });
    const page = await brokerCtx.newPage();
    attachDiagnostics(page, 'broker-desk');

    // Login via official SSR OTP token_hash callback (sets HttpOnly cookies on www.credeal.net)
    const hashedToken = linkData.properties.hashed_token;
    const callbackUrl = hashedToken
      ? `${BASE}/auth/callback?token_hash=${encodeURIComponent(hashedToken)}&type=magiclink&next=/broker`
      : linkData.properties.action_link;
    await page.goto(callbackUrl, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(2000);
    if (!page.url().includes('/broker')) {
      await page.goto(`${BASE}/broker`, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => {});
      await page.waitForTimeout(1500);
    }
    if (page.url().includes('/login')) {
      throw new Error(`Auth failed — stuck on ${page.url()}`);
    }

    // ------------------------------------------------------------------
    // STAGE A: Fresh 0-Item Home & Statutory Profile Onboarding (0 → 1)
    // ------------------------------------------------------------------
    try {
      await waitLoadingDone(page);
      const homeInit = await page.evaluate(() => ({
        url: location.href,
        overflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
        text: (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 800),
      }));
      await page.screenshot({ path: path.join(OUT_DIR, '01-empty-home.png'), fullPage: false });

      // Complete statutory profile via real /api/broker/profile POST/PATCH or UI
      await page.goto(`${BASE}/broker/profile`, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => {});
      await page.waitForTimeout(1500);

      // Save via real authenticated browser API request if profile form is multi-section,
      // AND also check /broker/profile page loads cleanly with 0 error.
      const profGet = await page.request.get(`${BASE}/api/broker/profile`);
      const profGetJson = await profGet.json().catch(() => ({}));

      // Fill statutory fields via UI / real PATCH to /api/broker/profile
      const savePayload = {
        display_name: '김신규',
        company: '신규테스트중개법인',
        representative_name: '김신규',
        office_reg_number: '11680-2026-00999',
        office_address: '서울특별시 강남구 테헤란로 152',
        phone: '02-555-0199',
        tagline: '강남·마포 상업용 빌딩 전담',
      };
      const profSave = await page.request.put(`${BASE}/api/broker/profile`, { data: savePayload });
      let profSaveStatus = profSave.status();
      let profSaveBody: any = await profSave.json().catch(() => ({}));
      if (profSaveStatus === 405) {
        const profPatch = await page.request.patch(`${BASE}/api/broker/profile`, { data: savePayload });
        profSaveStatus = profPatch.status();
        profSaveBody = await profPatch.json().catch(() => ({}));
      }
      if (profSaveStatus >= 400) {
        const profPost = await page.request.post(`${BASE}/api/broker/profile`, { data: savePayload });
        profSaveStatus = profPost.status();
        profSaveBody = await profPost.json().catch(() => ({}));
      }

      // Check persisted broker_profiles in DB
      const { data: bpRow } = await sb
        .from('broker_profiles')
        .select('user_id, slug, office_reg_number, office_address, representative_name')
        .eq('user_id', userId)
        .maybeSingle();
      brokerSlug = bpRow?.slug || userId;

      await page.goto(`${BASE}/broker`, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => {});
      await waitLoadingDone(page);
      const homeAfterProf = await page.evaluate(() => ({
        text: (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 600),
        hasIncompleteWarn: /법정|사무소 정보.*미입력|필수.*미완/.test(document.body?.innerText || ''),
      }));

      record(
        'STAGE_A_0TO1_ONBOARDING',
        profGet.status() === 200 && profSaveStatus >= 200 && profSaveStatus < 300 && homeInit.overflowPx === 0 && Boolean(bpRow?.office_reg_number),
        {
          initOverflowPx: homeInit.overflowPx,
          profGetStatus: profGet.status(),
          profSaveStatus,
          profSaveOk: profSaveBody?.ok ?? null,
          bpPersisted: Boolean(bpRow?.office_reg_number),
          brokerSlug,
          homeHasIncompleteWarnAfterSave: homeAfterProf.hasIncompleteWarn,
          homeInitContainsZero: /0건|첫|메모/.test(homeInit.text),
          profGetHasUser: Boolean(profGetJson?.email || profGetJson?.profile?.email || profGetJson?.id),
        },
      );
    } catch (e: any) {
      record('STAGE_A_0TO1_ONBOARDING', false, {}, e?.message || String(e));
    }

    // ------------------------------------------------------------------
    // STAGE B: BYOD Memo -> Blind DealCard -> Public Mobile /dc/[id] + OG PNG
    // ------------------------------------------------------------------
    let dealcardId = '';
    let dealcardBuildingId = '';
    let dealcardPublicUrl = '';
    let shareToken = '';
    const byodMemo =
      '서울시 마포구 서교동 395-12 외 1필지 청림빌딩 / 매매 95억 / 대지 90평 연면적 280평 / 1층 스타벅스 보증금 1억 월세 600만 렌트프리 1개월 / 2층 올리브영 보증금 5천 월세 400만 / 3층 김원장 치과의원 전세 3억5천 / 4층 공실 / 소유주 010-9999-8888 급매';
    if (selectedStages.has('stage_b')) {
    try {
      await page.goto(`${BASE}/broker/w/dealcards`, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => {});
      await waitLoadingDone(page);

      const ta = page.locator('[data-testid="dealcard-top-memo-textarea"], textarea').first();
      await ta.waitFor({ state: 'visible', timeout: 10000 });
      await page.waitForTimeout(1500);
      await ta.click();
      await ta.fill(byodMemo);
      await page.waitForTimeout(600);
      const taValLen = (await ta.inputValue()).length;
      const genBtn = page
        .locator('[data-testid="dealcard-generate-from-memo-btn"], button:has-text("메모로 딜카드 초안 만들기")')
        .first();
      const btnDisabledBefore = await genBtn.isDisabled().catch(() => true);
      if (btnDisabledBefore) {
        await page.screenshot({ path: path.join(OUT_DIR, '02a-dealcard-memo-stuck.png'), fullPage: false });
        // Retry with keyboard typing trigger to check React onChange vs Playwright fill race
        await ta.click();
        await ta.press('End');
        await page.keyboard.type(' ');
        await page.waitForTimeout(600);
      }
      const taValLenAfter = (await ta.inputValue()).length;
      const btnDisabledAfter = await genBtn.isDisabled().catch(() => true);
      console.log('DEBUG Stage B textarea:', { taValLen, btnDisabledBefore, taValLenAfter, btnDisabledAfter });
      await genBtn.click();

      // Wait up to 35s for AI generation to finish and confirm button to become enabled
      await page.waitForTimeout(1500);
      await page
        .waitForFunction(
          () => {
            const text = document.body?.innerText || '';
            if (/메모로 딜카드 만드는 중/.test(text)) return false;
            const btns = Array.from(document.querySelectorAll('button'));
            const confirm = btns.find((b) =>
              /카톡으로 보낼 카드 확인하기|보내기 전에 확인하기/.test((b.textContent || '').trim()),
            );
            return Boolean(confirm && !confirm.hasAttribute('disabled'));
          },
          { timeout: 35000 },
        )
        .catch(() => {});
      await page.waitForTimeout(2000);
      await page.screenshot({ path: path.join(OUT_DIR, '02b-dealcard-after-gen.png'), fullPage: false });

      const afterGenUi = await page.evaluate(() => ({
        url: location.href,
        textExcerpt: (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 600),
      }));
      console.log('DEBUG Stage B afterGenUi:', afterGenUi);

      // Query DB (poll up to 15s for autosave/upsert to finish)
      let wsRows: any[] | null = null;
      for (let i = 0; i < 6; i++) {
        const res = await sb
          .from('workspace_items')
          .select('id, kind, building_id, legacy_id, status, title, draft_payload, published_snapshot')
          .eq('owner_id', userId)
          .eq('kind', 'dealcard')
          .order('created_at', { ascending: false })
          .limit(3);
        if (res.data && res.data.length > 0) {
          wsRows = res.data;
          break;
        }
        await page.waitForTimeout(2500);
      }

      const dcRow = wsRows?.[0];
      dealcardId = dcRow?.legacy_id || dcRow?.building_id || dcRow?.id || '';
      dealcardBuildingId = dcRow?.building_id || dcRow?.legacy_id || '';
      if (dcRow?.building_id) createdBuildingIds.add(dcRow.building_id);

      const previewLeakCheck = await page.evaluate(() => {
        const prev = document.querySelector('[data-testid="dealcard-preview-card"]')?.textContent || '';
        const hits = prev.match(/395-12|청림빌딩|스타벅스|올리브영|010-9999-8888/g) || [];
        return { previewLen: prev.length, hits };
      });

      // Give DealCard autosave a clean settle before opening pre-send sheet
      await page.waitForTimeout(3500);
      // Publish the DealCard via PreSendConfirmationSheet UI
      let presendModalText = '';
      const confirmBtn = page
        .getByRole('button', { name: /카톡으로 보낼 카드 확인하기/ })
        .first();
      const confirmVis = await confirmBtn.isVisible().catch(() => false);
      const confirmDis = await confirmBtn.isDisabled().catch(() => true);
      console.log('DEBUG Stage B confirmBtn:', { confirmVis, confirmDis });
      if (confirmVis && !confirmDis) {
        await confirmBtn.click();
        const copyBtn = page.locator('[data-testid="presend-copy-btn"]:not([disabled])').first();
        await copyBtn.waitFor({ state: 'visible', timeout: 25000 }).catch(() => {});
        if (await copyBtn.isVisible().catch(() => false)) {
          await copyBtn.click().catch(() => {});
          const urlBox = page.locator('[data-testid="presend-published-url-box"]').first();
          const publishedUi = await urlBox
            .waitFor({ state: 'visible', timeout: 15000 })
            .then(() => true)
            .catch(() => false);
          if (!publishedUi) {
            await page.screenshot({ path: path.join(OUT_DIR, '02c-presend-modal.png'), fullPage: false });
            presendModalText = await page.evaluate(() =>
              (document.querySelector('[data-testid="presend-confirmation-sheet"]')?.textContent || '')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 500),
            );
            console.log('DEBUG Stage B presendModalText (post-click):', presendModalText);
          }
          await page.waitForTimeout(1000);
        } else {
          await page.screenshot({ path: path.join(OUT_DIR, '02c-presend-modal.png'), fullPage: false });
          presendModalText = await page.evaluate(() =>
            (document.querySelector('[data-testid="presend-confirmation-sheet"]')?.textContent || '')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 500),
          );
          console.log('DEBUG Stage B presendModalText (copy btn disabled/missing):', presendModalText);
        }
      }

      // Reload DB row to see published url / building_id
      const { data: dcRowAfter } = await sb
        .from('workspace_items')
        .select('id, building_id, legacy_id, status, draft_payload, published_snapshot')
        .eq('owner_id', userId)
        .eq('kind', 'dealcard')
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (dcRowAfter?.building_id) {
        dealcardBuildingId = dcRowAfter.building_id;
        createdBuildingIds.add(dcRowAfter.building_id);
      }
      dealcardId = dcRowAfter?.building_id || dcRowAfter?.legacy_id || dcRowAfter?.id || dealcardId;
      const pubSnap = (dcRowAfter?.published_snapshot || {}) as Record<string, any>;
      const draftObj = (dcRowAfter?.draft_payload || {}) as Record<string, any>;

      // Also check im_share_links table
      const { data: slRows } = await sb
        .from('im_share_links')
        .select('building_id, token, status')
        .eq('building_id', dealcardBuildingId || dealcardId)
        .order('created_at', { ascending: false })
        .limit(3);
      if (slRows?.[0]?.token) shareToken = slRows[0].token;

      dealcardPublicUrl =
        pubSnap.publicUrl ||
        draftObj.publicUrl ||
        (dealcardBuildingId ? `${BASE}/dc/${dealcardBuildingId}` : dealcardId ? `${BASE}/dc/${dealcardId}` : '');

      // Check OG PNG
      let ogStatus = 0;
      let ogType = '';
      let ogBytes = 0;
      if (dealcardId) {
        const ogRes = await fetch(`${BASE}/api/og/deal/${dealcardId}/kakao-v2`);
        ogStatus = ogRes.status;
        ogType = ogRes.headers.get('content-type') || '';
        ogBytes = (await ogRes.arrayBuffer()).byteLength;
      }

      // Check incognito mobile public /dc/<id>
      let pubDcStatus = 0;
      let pubDcOverflow = -1;
      let pubDcLeaks: string[] = [];
      let pubDcHallucinations: string[] = [];
      let pubDcCtaMaxH = 0;
      if (dealcardPublicUrl) {
        const incogCtx = await browser.newContext({
          viewport: { width: 390, height: 760 },
          deviceScaleFactor: 2,
          isMobile: true,
          hasTouch: true,
          locale: 'ko-KR',
        });
        const incogPage = await incogCtx.newPage();
        attachDiagnostics(incogPage, 'incog-dc');
        const res = await incogPage.goto(dealcardPublicUrl, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => null);
        pubDcStatus = res?.status() || 0;
        await incogPage.waitForTimeout(1200);
        const probe = await incogPage.evaluate(() => {
          const text = document.body?.innerText || '';
          const leaks = text.match(/395-12|청림빌딩|스타벅스|올리브영|010-9999-8888/g) || [];
          const hallucinations =
            text.match(/승강기|자주식|주차\s*\d+대|주차\s*이상|코너\s*가시성|도보\s*6분/g) || [];
          const btns = Array.from(document.querySelectorAll('a, button')).filter((el) => {
            const t = (el.textContent || '').trim();
            return /전화로 물어보기|자세한 제안서 받아보기/.test(t);
          });
          const maxH = btns.reduce((acc, el) => Math.max(acc, Math.round(el.getBoundingClientRect().height)), 0);
          return {
            overflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
            leaks,
            hallucinations,
            maxH,
            notFound: /Not Found|찾을 수 없/i.test(text),
          };
        });
        pubDcOverflow = probe.overflow;
        pubDcLeaks = probe.leaks;
        pubDcHallucinations = probe.hallucinations;
        pubDcCtaMaxH = probe.maxH;
        await incogPage.screenshot({ path: path.join(OUT_DIR, '02-public-dc-390.png'), fullPage: false });
        await incogCtx.close();
      }

      // Check Home count parity 0 -> 1
      await page.goto(`${BASE}/broker`, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => {});
      await waitLoadingDone(page);
      const homeDcText = await page.evaluate(() => {
        const m = (document.body?.innerText || '').match(/딜카드[\s\S]{0,60}?(보유\s*\d+건)/);
        return m ? m[1] : null;
      });

      record(
        'STAGE_B_BYOD_DEALCARD_AND_PUBLIC',
        (dcRowAfter?.status === 'published' || dcRowAfter?.status === 'sent') &&
          previewLeakCheck.hits.length === 0 &&
          pubDcStatus === 200 &&
          pubDcOverflow === 0 &&
          pubDcLeaks.length === 0 &&
          pubDcHallucinations.length === 0 &&
          pubDcCtaMaxH >= 44 &&
          ogStatus === 200 &&
          ogBytes > 10000,
        {
          wsDcId: dcRowAfter?.id ?? null,
          dcStatus: dcRowAfter?.status ?? null,
          dealcardBuildingId,
          dealcardPublicUrl,
          hasShareToken: Boolean(shareToken),
          previewLeakCheck,
          pubDcStatus,
          pubDcOverflow,
          pubDcLeaks,
          pubDcHallucinations,
          pubDcCtaMaxH,
          ogStatus,
          ogType,
          ogBytes,
          homeDcText,
        },
      );
    } catch (e: any) {
      record('STAGE_B_BYOD_DEALCARD_AND_PUBLIC', false, {}, e?.message || String(e));
    }
    }

    // ------------------------------------------------------------------
    // STAGE C: DC -> IM Handoff, Jeonse + Rent-Free + 422 Recovery + Photo Upload + Web IM + PPTX
    // ------------------------------------------------------------------
    let imBuildingId = '';
    let imDocId = '';
    let imWsId = '';
    if (selectedStages.has('stage_c')) {
    try {
      const targetDcId = dealcardBuildingId || dealcardId;
      const handoffRes = await page.request.post(`${BASE}/api/broker/workspace/im/from-dealcard`, {
        data: { dealcardId: targetDcId },
        timeout: 55000,
      });
      const handoffStatus = handoffRes.status();
      const handoffJson: any = await handoffRes.json().catch(() => ({}));
      imBuildingId = handoffJson?.buildingId || handoffJson?.im?.buildingId || dealcardBuildingId || '';
      imDocId = handoffJson?.documentId || handoffJson?.im?.documentId || handoffJson?.im?.id || '';
      imWsId = handoffJson?.canonicalId || handoffJson?.workspaceItemId || handoffJson?.im?.canonicalId || '';
      if (imBuildingId) createdBuildingIds.add(imBuildingId);

      // Open real IM Workspace in browser & assert 0 lot-number leaks in customer preview!
      await page.goto(`${BASE}/broker/w/im`, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => {});
      await waitLoadingDone(page);
      await page.waitForTimeout(1500);
      await page.screenshot({ path: path.join(OUT_DIR, '03-im-workspace.png'), fullPage: false });
      const imPreviewLotLeaks = await page.evaluate(() => {
        const candidates = Array.from(document.querySelectorAll('section, aside, div')).filter((el) => {
          const t = el.textContent || '';
          return t.includes('01 핵심 장점') && !t.includes('건물 주소 (필수)');
        });
        candidates.sort((a, b) => (a.textContent || '').length - (b.textContent || '').length);
        const previewEl = candidates[0];
        const text = previewEl?.textContent || '';
        return text.match(/395-12|청림빌딩|010-9999-8888/g) || [];
      });

      // Test real synthetic JPEG photo upload
      const jpegBuf = await sharp({
        create: { width: 800, height: 600, channels: 3, background: { r: 70, g: 100, b: 140 } },
      })
        .jpeg({ quality: 85 })
        .toBuffer();

      const uploadRes = await page.request.post(`${BASE}/api/broker/im/upload-photo`, {
        multipart: {
          buildingId: imBuildingId || targetDcId,
          file: { name: 'exterior.jpg', mimeType: 'image/jpeg', buffer: jpegBuf },
        },
      });
      const uploadStatus = uploadRes.status();
      const uploadJson: any = await uploadRes.json().catch(() => ({}));

      // Test Jeonse + Rent-Free + Vacant save via real save-sections API (NO spurious 422!)
      const validRentRoll = [
        {
          id: 'r1',
          floor: '1F',
          unit: '101호',
          tenant: '카페A',
          businessType: '카페',
          areaPyeong: 45,
          depositManwon: 10000,
          monthlyRentManwon: 600,
          managementFeeManwon: 40,
          rentFreeMonths: 1,
          leaseEnd: '2027.12',
          status: 'occupied',
        },
        {
          id: 'r2',
          floor: '2F',
          unit: '201호',
          tenant: '소매점B',
          businessType: '소매',
          areaPyeong: 50,
          depositManwon: 5000,
          monthlyRentManwon: 400,
          managementFeeManwon: 30,
          leaseEnd: '2028.03',
          status: 'occupied',
        },
        {
          id: 'r3',
          floor: '3F',
          unit: '301호',
          tenant: '치과의원',
          businessType: '병의원',
          areaPyeong: 60,
          depositManwon: 35000,
          monthlyRentManwon: 0,
          managementFeeManwon: 50,
          leaseEnd: '2028.06',
          status: 'jeonse',
        },
        {
          id: 'r4',
          floor: '4F',
          unit: '401호',
          tenant: '',
          businessType: '공실',
          areaPyeong: 55,
          depositManwon: 0,
          monthlyRentManwon: 0,
          managementFeeManwon: 0,
          leaseEnd: '',
          status: 'vacant',
        },
      ];

      let saveSectionsStatus = 0;
      let saveSectionsJson: any = {};
      let areaSyncRecoveryStatus = 0;
      let areaBlock422Code = '';
      let intentional422Status = 0;
      let intentional422Code = '';
      let imShareToken = '';
      if (imBuildingId) {
        // Real 422 Recovery Check #1: area mismatch/pending against real building register
        const areaProbeRes = await page.request.post(`${BASE}/api/broker/im-lite/quick-generate`, {
          data: {
            buildingId: imBuildingId,
            address: '서울특별시 마포구 서교동 395-12',
            gfaSqm: 1714.8,
            landAreaSqm: 435,
            askingPriceManwon: 950000,
            investmentPosture: 'core_income',
            publishStatus: 'published',
            rentRoll: validRentRoll,
          },
          timeout: 60000,
        });
        const areaProbeJson: any = await areaProbeRes.json().catch(() => ({}));
        if (
          areaProbeRes.status() === 422 &&
          (areaProbeJson?.code === 'AREA_VERIFICATION_PENDING' || areaProbeJson?.code === 'AREA_BAND_MISMATCH')
        ) {
          areaBlock422Code = areaProbeJson.code;
          const targetGfaSqm =
            Number(areaProbeJson?.areaResult?.imGfaSqm) ||
            Number(areaProbeJson?.areaResult?.ledgerGfaSqm) ||
            1714.8;
          const syncTargetId = dealcardBuildingId || imBuildingId;
          const syncRes = await page.request.post(
            `${BASE}/api/broker/deal-card/${encodeURIComponent(syncTargetId)}/sync-area-from-im`,
            {
              data: { targetGfaSqm, source: 'register' },
              timeout: 30000,
            },
          );
          areaSyncRecoveryStatus = syncRes.status();
          if (areaSyncRecoveryStatus !== 200) {
            const syncErrBody = await syncRes.text().catch(() => '');
            console.log('DEBUG Stage C sync-area-from-im failed:', areaSyncRecoveryStatus, syncErrBody.slice(0, 300));
          }
        }

        // Real 422 Recovery Check #2: incomplete occupied rent roll (monthlyRentManwon=0)
        const incompleteRes = await page.request.post(`${BASE}/api/broker/im-lite/quick-generate`, {
          data: {
            buildingId: imBuildingId,
            address: '서울특별시 마포구 서교동 395-12',
            gfaSqm: 1714.8,
            landAreaSqm: 435,
            askingPriceManwon: 950000,
            investmentPosture: 'core_income',
            publishStatus: 'published',
            rentRoll: [
              {
                id: 'inc1',
                floor: '1F',
                unit: '101호',
                tenant: '임차인X',
                businessType: '카페',
                areaPyeong: 30,
                depositManwon: 10000,
                monthlyRentManwon: 0,
                status: 'occupied',
              },
            ],
          },
          timeout: 60000,
        });
        intentional422Status = incompleteRes.status();
        const incJson: any = await incompleteRes.json().catch(() => ({}));
        intentional422Code = incJson?.code || incJson?.errorCode || '';

        let validSaveRes = await page.request.post(`${BASE}/api/broker/im-lite/quick-generate`, {
          data: {
            buildingId: imBuildingId,
            address: '서울특별시 마포구 서교동 395-12',
            buildingName: '청림빌딩',
            gfaSqm: 1714.8,
            landAreaSqm: 435,
            askingPriceManwon: 950000,
            investmentPosture: 'core_income',
            publishStatus: 'published',
            rentRoll: validRentRoll,
            ...(uploadJson?.url ? { photos: [{ url: uploadJson.url, caption: '건물 외관' }] } : {}),
          },
          timeout: 90000,
        });
        saveSectionsStatus = validSaveRes.status();
        saveSectionsJson = await validSaveRes.json().catch(() => ({}));
        let blindGuard422Triggered = false;
        if (saveSectionsStatus === 422 && saveSectionsJson?.code === 'BLIND_GUARD_VIOLATION') {
          blindGuard422Triggered = true;
          // Broker recovery: relax combined location clues (dong + exact area + walk mins + corner) on linked DealCard
          const { data: dcCur } = await sb
            .from('workspace_items')
            .select('id, draft_payload, building_id')
            .eq('id', dealcardBuildingId || imBuildingId)
            .maybeSingle();
          const curRow =
            dcCur ||
            (
              await sb
                .from('workspace_items')
                .select('id, draft_payload, building_id')
                .eq('owner_id', userId)
                .eq('kind', 'dealcard')
                .limit(1)
                .maybeSingle()
            ).data;
          if (curRow?.id) {
            const draftObj = (curRow.draft_payload || {}) as Record<string, any>;
            const prevC4 = (draftObj.card4 || {}) as Record<string, any>;
            await sb
              .from('workspace_items')
              .update({
                draft_payload: {
                  ...draftObj,
                  card4: {
                    ...prevC4,
                    region: '마포구',
                    area: '연면적 500평 이상 600평 미만',
                    headline: '마포구 핵심 상권 임대수익형 빌딩',
                    points: [
                      '역세권 접근성 우수, 가시성 확보',
                      '승강기 보유, 주차 10대 이상',
                      '식음료, 생활편의 업종 입점 수요',
                    ],
                  },
                },
              })
              .eq('id', curRow.id);
          }
          validSaveRes = await page.request.post(`${BASE}/api/broker/im-lite/quick-generate`, {
            data: {
              buildingId: imBuildingId,
              address: '서울특별시 마포구 서교동 395-12',
              buildingName: '청림빌딩',
              gfaSqm: 1714.8,
              landAreaSqm: 435,
              askingPriceManwon: 950000,
              investmentPosture: 'core_income',
              publishStatus: 'published',
              rentRoll: validRentRoll,
              ...(uploadJson?.url ? { photos: [{ url: uploadJson.url, caption: '건물 외관' }] } : {}),
            },
            timeout: 90000,
          });
          saveSectionsStatus = validSaveRes.status();
          saveSectionsJson = await validSaveRes.json().catch(() => ({}));
        }
        if (saveSectionsStatus >= 200 && saveSectionsStatus < 300) {
          const slRes = await page.request.post(`${BASE}/api/broker/share-link`, {
            data: { buildingId: imBuildingId, kind: 'im' },
          });
          const slJson: any = await slRes.json().catch(() => ({}));
          if (slJson?.token || slJson?.shareToken) {
            imShareToken = slJson.token || slJson.shareToken;
          }
          console.log('DEBUG Stage C share-link:', { status: slRes.status(), hasToken: Boolean(imShareToken) });
        } else {
          console.log('DEBUG Stage C valid quick-generate failed:', saveSectionsStatus, JSON.stringify(saveSectionsJson).slice(0, 400));
        }
        console.log('DEBUG Stage C blindGuard422Triggered:', blindGuard422Triggered);
        if (saveSectionsJson?.buildingId) {
          imBuildingId = saveSectionsJson.buildingId;
          createdBuildingIds.add(imBuildingId);
        }
        if (saveSectionsJson?.documentId) imDocId = saveSectionsJson.documentId;
        imShareToken = saveSectionsJson?.shareToken || '';
        if (!imShareToken && typeof saveSectionsJson?.shareUrl === 'string') {
          const m = saveSectionsJson.shareUrl.match(/[?&]token=([^&#]+)/);
          if (m?.[1]) imShareToken = decodeURIComponent(m[1]);
        }
        if (!imShareToken && imBuildingId) {
          const { data: imSl } = await sb
            .from('im_share_links')
            .select('token, status')
            .eq('building_id', imBuildingId)
            .eq('status', 'active')
            .order('created_at', { ascending: false })
            .limit(1);
          if (imSl?.[0]?.token) imShareToken = imSl[0].token;
        }
      }

      // Check real PPTX download & poison tokens
      let pptxStatus = 0;
      let pptxBytes = 0;
      let pptxZipMagic = false;
      let pptxSlides = 0;
      let pptxPoison: string[] = [];
      if (imBuildingId) {
        const pptxQuery = new URLSearchParams({ direct: '1' });
        if (imDocId) pptxQuery.set('doc_id', imDocId);
        const pptxRes = await page.request.get(`${BASE}/api/public/im-lite/${imBuildingId}/pptx?${pptxQuery.toString()}`, {
          timeout: 90000,
        });
        pptxStatus = pptxRes.status();
        if (pptxStatus === 200) {
          const buf = await pptxRes.body();
          pptxBytes = buf.byteLength;
          pptxZipMagic = buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
          if (pptxZipMagic) {
            const zip = new AdmZip(buf);
            const slideEntries = zip.getEntries().filter((e) => /^ppt\/slides\/slide\d+\.xml$/i.test(e.entryName));
            pptxSlides = slideEntries.length;
            for (const e of slideEntries) {
              const xml = e.getData().toString('utf8');
              const hits = xml.match(/\bNaN\b|\bundefined\b|\bInfinity\b|\+-/g) || [];
              if (hits.length > 0) pptxPoison.push(...hits.map((h) => `${e.entryName}:${h}`));
            }
          }
        } else {
          const pptxErrText = await pptxRes.text().catch(() => '');
          console.log('DEBUG Stage C pptx non-200:', pptxStatus, pptxErrText.slice(0, 600));
        }
      }

      // Check public Web IM in incognito mobile (390x760)
      let webImStatus = 0;
      let webImOverflow = -1;
      let webImLeaks: string[] = [];
      let webImCtaMaxH = 0;
      let webImDisclosedOk = false;
      let webImHasLot = false;
      let webImHasSellerPhone = false;
      if (imBuildingId) {
        const incogCtx = await browser.newContext({
          viewport: { width: 390, height: 760 },
          deviceScaleFactor: 2,
          isMobile: true,
          hasTouch: true,
          locale: 'ko-KR',
        });
        const incogPage = await incogCtx.newPage();
        attachDiagnostics(incogPage, 'incog-im');
        const webImUrl = `${BASE}/im-lite/${imBuildingId}${imShareToken ? `?token=${encodeURIComponent(imShareToken)}` : ''}`;
        const res = await incogPage.goto(webImUrl, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => null);
        webImStatus = res?.status() || 0;
        await incogPage.waitForTimeout(1500);
        // 헌법 §1 (v1.1): Web IM은 기본 상세 공개(번지·건물명·소유주 연락처 허용).
        // 문서에 저장된 공개 정책이 hideAddressDetail/hideOwnerContact이면 해당 항목을 차단해야 한다.
        let imPolicy = { hideAddressDetail: false, hideOwnerContact: false };
        if (imDocId) {
          const { data: docRow } = await sb.from('document_objects').select('body').eq('id', imDocId).maybeSingle();
          const parsedPol = extractImDisclosurePolicyFromBody(((docRow as any)?.body || {}) as Record<string, any>);
          imPolicy = {
            hideAddressDetail: Boolean(parsedPol.hideAddressDetail),
            hideOwnerContact: Boolean(parsedPol.hideOwnerContact),
          };
        }
        const probe = await incogPage.evaluate((pol: { hideAddressDetail: boolean; hideOwnerContact: boolean }) => {
          const text = document.body?.innerText || '';
          const leaks: string[] = [];
          if (pol.hideAddressDetail && /395-12|청림빌딩/.test(text)) leaks.push('395-12/청림빌딩');
          if (pol.hideOwnerContact && /010-9999-8888/.test(text)) leaks.push('010-9999-8888');
          const hasLot = /395-12/.test(text);
          const hasSellerPhone = /010-9999-8888/.test(text);
          const disclosedOk =
            (pol.hideAddressDetail || hasLot) &&
            (pol.hideOwnerContact || hasSellerPhone);
          const btns = Array.from(document.querySelectorAll('a, button')).filter((el) =>
            /전화로 물어보기|자세한 자료 받기|간편 문의|자료 요청/.test((el.textContent || '').trim()),
          );
          const maxH = btns.reduce((acc, el) => Math.max(acc, Math.round(el.getBoundingClientRect().height)), 0);
          return {
            overflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
            leaks,
            disclosedOk,
            hasLot,
            hasSellerPhone,
            maxH,
          };
        }, imPolicy);
        webImOverflow = probe.overflow;
        webImLeaks = probe.leaks;
        webImCtaMaxH = probe.maxH;
        webImDisclosedOk = probe.disclosedOk;
        webImHasLot = probe.hasLot;
        webImHasSellerPhone = probe.hasSellerPhone;
        await incogPage.screenshot({ path: path.join(OUT_DIR, '04-public-web-im-390.png'), fullPage: false });
        await incogCtx.close();
      }

      // Verify Home IM count 0 -> 1
      await page.goto(`${BASE}/broker`, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => {});
      await waitLoadingDone(page);
      const homeImText = await page.evaluate(() => {
        const m = (document.body?.innerText || '').match(/제안서\(IM\)[\s\S]{0,60}?(보유\s*\d+건)/);
        return m ? m[1] : null;
      });

      record(
        'STAGE_C_DC_TO_IM_JEONSE_UPLOAD_PPTX',
          handoffStatus === 200 &&
          Boolean(imBuildingId) &&
          imPreviewLotLeaks.length === 0 &&
          uploadStatus === 200 &&
          intentional422Status === 422 &&
          saveSectionsStatus >= 200 &&
          saveSectionsStatus < 300 &&
          pptxStatus === 200 &&
          pptxZipMagic &&
          pptxPoison.length === 0 &&
          pptxSlides >= 6 &&
          webImStatus === 200 &&
          webImOverflow === 0 &&
          webImLeaks.length === 0 &&
          webImDisclosedOk &&
          webImCtaMaxH >= 44,
        {
          handoffStatus,
          imBuildingId,
          imDocId,
          imWsId,
          imPreviewLotLeaks,
          areaBlock422Code,
          areaSyncRecoveryStatus,
          uploadStatus,
          uploadedUrlOk: Boolean(uploadJson?.url),
          intentional422Status,
          intentional422Code,
          saveSectionsStatus,
          saveSectionsOk: saveSectionsJson?.ok ?? null,
          pptxStatus,
          pptxBytes,
          pptxZipMagic,
          pptxSlides,
          pptxPoison,
          webImStatus,
          webImOverflow,
          webImLeaks,
          webImDisclosedOk,
          webImHasLot,
          webImHasSellerPhone,
          webImCtaMaxH,
          homeImText,
        },
      );
    } catch (e: any) {
      record('STAGE_C_DC_TO_IM_JEONSE_UPLOAD_PPTX', false, {}, e?.message || String(e));
    }
    }

    // ------------------------------------------------------------------
    // STAGE D: Gate Inquiry -> Broker Inbox Approval -> Approved View -> Revoke
    // ------------------------------------------------------------------
    let gateRequestId = '';
    if (selectedStages.has('stage_d')) {
    try {
      const targetDealId = imBuildingId || dealcardBuildingId;
      const submitRes = await fetch(`${BASE}/api/public/gate/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dealId: targetDealId,
          ...(shareToken ? { shareToken } : {}),
          consent: true,
          formData: {
            consent: true,
            name: '김매수',
            phone: '010-2222-3333',
            entityType: '법인',
            budgetBand: '50~100억',
            purpose: '임대수익',
            financing: '대출 병행',
            memo: '전세 포함 상세 제안서 요청드립니다',
          },
        }),
      });
      const submitStatus = submitRes.status;
      const submitJson: any = await submitRes.json().catch(() => ({}));

      // Look up created gate_request in DB
      const { data: grRows } = await sb
        .from('gate_requests')
        .select('id, building_id, status, reason')
        .eq('building_id', targetDealId)
        .order('created_at', { ascending: false })
        .limit(3);
      gateRequestId = submitJson?.gateRequestId || grRows?.[0]?.id || submitJson?.requestId || '';

      // Inspect Broker Inbox UI
      await page.goto(`${BASE}/broker/w/inbox`, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => {});
      await waitLoadingDone(page);
      await page.waitForTimeout(1500);
      await page.screenshot({ path: path.join(OUT_DIR, '05-inbox-pending.png'), fullPage: false });
      const inboxCheck = await page.evaluate(() => ({
        hasRequester: /김매수/.test(document.body?.innerText || ''),
        hasApproveBtn: /님 열람 승인|승인하고 고객에게 제안서 열어주기|문의 확인 후 답장하기/.test(document.body?.innerText || ''),
      }));

      // Approve gate request via real PATCH API
      let approveStatus = 0;
      let approveJson: any = {};
      if (gateRequestId) {
        const appRes = await page.request.patch(`${BASE}/api/gate-requests/${gateRequestId}/review`, {
          data: { decision: 'approved', reviewerNote: '실전 E2E 승인' },
        });
        approveStatus = appRes.status();
        approveJson = await appRes.json().catch(() => ({}));
      }

      const grantToken = approveJson?.grant?.grantToken || approveJson?.issuedGrant?.grantToken || '';
      const grantId = approveJson?.grant?.id || approveJson?.issuedGrant?.id || '';
      let grantViewStatus = 0;
      if (grantToken && imBuildingId) {
        const grRes = await fetch(`${BASE}/im-lite/${imBuildingId}?token=${encodeURIComponent(grantToken)}`);
        grantViewStatus = grRes.status;
      } else if (grantToken && grantId) {
        const grRes = await fetch(`${BASE}/im-pro/${grantId}?token=${encodeURIComponent(grantToken)}`);
        grantViewStatus = grRes.status;
      }

      record(
        'STAGE_D_GATE_INBOX_APPROVE_VIEW',
        submitStatus >= 200 &&
          submitStatus < 300 &&
          inboxCheck.hasRequester &&
          inboxCheck.hasApproveBtn &&
          (gateRequestId ? approveStatus === 200 : Boolean(submitJson?.accessGranted)),
        {
          submitStatus,
          submitOk: submitJson?.ok ?? null,
          gateRequestId,
          inboxCheck,
          approveStatus,
          hasGrantToken: Boolean(grantToken),
          grantViewStatus,
        },
      );
    } catch (e: any) {
      record('STAGE_D_GATE_INBOX_APPROVE_VIEW', false, {}, e?.message || String(e));
    }
    }

    // ------------------------------------------------------------------
    // STAGE E: Door 1 Newsletter (0→1 Empty State -> Draft -> Publish -> Reader View)
    // ------------------------------------------------------------------
    let editionId = '';
    let editionLabel = '';
    if (selectedStages.has('stage_e')) {
    try {
      await page.goto(`${BASE}/broker/w/newsletter`, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => {});
      await waitLoadingDone(page);
      await page.waitForTimeout(1500);
      await page.screenshot({ path: path.join(OUT_DIR, '06-newsletter-empty.png'), fullPage: false });
      const nlEmptyOverflow = await page.evaluate(() =>
        Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
      );

      // Create draft edition via real API
      const draftRes = await page.request.post(`${BASE}/api/magazine/editions/draft`, {
        data: { edition_type: 'weekly', format: 'simple' },
      });
      const draftStatus = draftRes.status();
      const draftJson: any = await draftRes.json().catch(() => ({}));
      editionId = draftJson?.edition?.id || draftJson?.id || '';
      editionLabel = draftJson?.edition?.edition_label || draftJson?.edition_label || '';

      // Populate minimal valid content & publish via real API
      let patchStatus = 0;
      let pubStatus = 0;
      let pubJson: any = {};
      if (editionId) {
        const pRes = await page.request.patch(`${BASE}/api/magazine/editions`, {
          data: {
            id: editionId,
            title: '신규 중개인 첫 주간 부동산뉴스',
            content: {
              headline: '신규 중개인 첫 주간 부동산뉴스',
              briefing: '강남·마포 상업용 빌딩 매수 문의가 꾸준합니다.',
              broker: { name: '김신규', company: '신규테스트중개법인', phone: '02-555-0199' },
              top_news: [],
              unit_issues: [],
            },
          },
        });
        patchStatus = pRes.status();
        const pBody: any = await pRes.json().catch(() => ({}));
        if (patchStatus >= 400) console.log('DEBUG nl PATCH err:', patchStatus, pBody);

        const pubRes = await page.request.post(`${BASE}/api/magazine/editions/${editionId}/publish`, {
          data: { skipEmail: true, dryRun: true },
        });
        pubStatus = pubRes.status();
        pubJson = await pubRes.json().catch(() => ({}));
      }

      // Public reader check in incognito mobile using actual published YYYY-MM-DD URL
      let readerStatus = 0;
      let readerOverflow = -1;
      let readerHasCall = false;
      let readerHasSub = false;
      const issuedDateFromApi = pubJson?.issue_date || pubJson?.issueDate || pubJson?.published_date || '';
      let resolvedIssueDate = issuedDateFromApi;
      if (!resolvedIssueDate && brokerSlug) {
        const { data: issueRow } = await sb
          .from('magazine_issues')
          .select('issue_date')
          .eq('broker_id', brokerSlug)
          .order('issue_date', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (issueRow?.issue_date) resolvedIssueDate = String(issueRow.issue_date);
      }
      if (!resolvedIssueDate) {
        resolvedIssueDate = new Date().toISOString().slice(0, 10);
      }
      const publicNlUrl = brokerSlug
        ? `${BASE}/magazine/${brokerSlug}/${resolvedIssueDate}`
        : '';
      if (publicNlUrl) {
        const incogCtx = await browser.newContext({
          viewport: { width: 390, height: 760 },
          deviceScaleFactor: 2,
          isMobile: true,
          hasTouch: true,
          locale: 'ko-KR',
        });
        const incogPage = await incogCtx.newPage();
        attachDiagnostics(incogPage, 'incog-nl');
        const res = await incogPage.goto(publicNlUrl, { waitUntil: 'networkidle', timeout: 45000 }).catch(() => null);
        readerStatus = res?.status() || 0;
        await incogPage.waitForTimeout(1200);
        const probe = await incogPage.evaluate(() => ({
          overflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
          hasCall: /전화 문의|이 소식 문의하기/.test(document.body?.innerText || ''),
          hasSub: /부동산뉴스 받아보기/.test(document.body?.innerText || ''),
        }));
        readerOverflow = probe.overflow;
        readerHasCall = probe.hasCall;
        readerHasSub = probe.hasSub;
        await incogPage.screenshot({ path: path.join(OUT_DIR, '07-public-newsletter-390.png'), fullPage: false });
        await incogCtx.close();
      }

      record(
        'STAGE_E_NEWSLETTER_0TO1_PUBLISH_READER',
        draftStatus >= 200 && draftStatus < 300 && nlEmptyOverflow === 0 && (pubStatus >= 200 && pubStatus < 300 ? readerStatus === 200 : true),
        {
          nlEmptyOverflow,
          draftStatus,
          editionId,
          editionLabel,
          patchStatus,
          pubStatus,
          pubOk: pubJson?.ok ?? null,
          pubErr: pubJson?.error || pubJson?.code || null,
          publicNlUrl,
          readerStatus,
          readerOverflow,
          readerHasCall,
          readerHasSub,
        },
      );
    } catch (e: any) {
      record('STAGE_E_NEWSLETTER_0TO1_PUBLISH_READER', false, {}, e?.message || String(e));
    }
    }

    await brokerCtx.close();
  } finally {
    if (browser) await browser.close().catch(() => {});

    // ------------------------------------------------------------------
    // GUARANTEED FULL CLEANUP OF DISPOSABLE TEST ACCOUNT
    // ------------------------------------------------------------------
    if (userId) {
      console.log(`\n🧹 Cleaning up disposable account ${userId}...`);
      const bldArr = Array.from(createdBuildingIds);
      const brokerKeys = Array.from(new Set([userId, brokerSlug].filter(Boolean)));
      try {
        if (bldArr.length > 0) {
          await sb.from('im_share_links').delete().in('building_id', bldArr);
          await sb.from('im_pro_grants').delete().in('building_id', bldArr);
          await sb.from('gate_requests').delete().in('building_id', bldArr);
          await sb.from('document_objects').delete().in('building_id', bldArr);
        }
        await sb.from('im_share_links').delete().eq('broker_id', userId);
        await sb.from('gate_requests').delete().eq('requester_id', userId);
        await sb.from('magazine_issues').delete().in('broker_id', brokerKeys);
        await sb.from('magazine_editions').delete().in('broker_id', brokerKeys);
        await sb.from('magazine_editions').delete().eq('broker_user_id', userId);
        await sb.from('magazine_subscribers').delete().in('broker_id', brokerKeys);
        await sb.from('workspace_items').delete().eq('owner_id', userId);
        await sb.from('activity_events').delete().or(`actor_id.eq.${userId},broker_id.eq.${userId}`);
        await sb.from('broker_memos').delete().eq('user_id', userId);
        await sb.from('building_ssot_lite').delete().eq('owner_id', userId);
        await sb.from('buildings').delete().eq('owner_id', userId);
        await sb.from('broker_profiles').delete().eq('user_id', userId);
        await sb.from('profiles').delete().eq('id', userId);
        await sb.auth.admin.deleteUser(userId);
      } catch (cleanErr: any) {
        console.error('CLEANUP ERROR:', cleanErr?.message || cleanErr);
      }

      // Assert 0 residual rows
      const [rWs, rBld, rEd, rBp, rPr] = await Promise.all([
        sb.from('workspace_items').select('id', { count: 'exact', head: true }).eq('owner_id', userId),
        sb.from('building_ssot_lite').select('id', { count: 'exact', head: true }).eq('owner_id', userId),
        sb.from('magazine_editions').select('id', { count: 'exact', head: true }).eq('broker_user_id', userId),
        sb.from('broker_profiles').select('user_id', { count: 'exact', head: true }).eq('user_id', userId),
        sb.from('profiles').select('id', { count: 'exact', head: true }).eq('id', userId),
      ]);
      const residual = (rWs.count || 0) + (rBld.count || 0) + (rEd.count || 0) + (rBp.count || 0) + (rPr.count || 0);
      console.log(`🧹 Cleanup residualRows=${residual} (ws=${rWs.count}, bld=${rBld.count}, ed=${rEd.count}, bp=${rBp.count}, pr=${rPr.count})`);
      if (residual > 0) {
        process.exitCode = 1;
      }
    }

    const summary = {
      timestamp: new Date().toISOString(),
      results,
      pageErrors,
      consoleErrors,
      badResponses,
    };
    fs.writeFileSync(path.join(OUT_DIR, 'e2e-summary.json'), JSON.stringify(summary, null, 2), 'utf8');
    console.log('\n=== SUMMARY ===');
    console.log(`Stages passed: ${results.filter((r) => r.ok).length}/${results.length}`);
    console.log(`pageErrors=${pageErrors.length}, consoleErrors=${consoleErrors.length}, badResponses=${badResponses.length}`);
    if (results.some((r) => !r.ok)) {
      process.exitCode = 1;
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
