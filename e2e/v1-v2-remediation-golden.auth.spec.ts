/**
 * @file e2e/v1-v2-remediation-golden.auth.spec.ts
 * @description Tester 이상덕 2026-12-02 v1.pptx (4 RCAs) + v2.pdf (9 RCAs)
 *   Full-Funnel Production-Grade Playwright E2E Golden Suite.
 *
 * Rules Enforced:
 * - Rule 41: Real Next.js server + Real Playwright Chromium + Real Supabase DB + Real APIs
 * - Rule 57: Real parcel number (서울특별시 영등포구 당산동1가 72-1, PNU 1156011700100720001)
 * - Rule 59: Shared harness `e2e/helpers/golden-test-utils.ts` + 4-Fold PPTX Binary Assertions
 * - Rule 60: Zero 0-assertion passes — explicit DOM, HTTP, CSS computed-style, PNG binary & OpenXML assertions
 */
import { test, expect, type Page } from '@playwright/test';
import * as path from 'path';
import * as fs from 'fs';
import * as dotenv from 'dotenv';
import sharp from 'sharp';
import { createClient } from '@supabase/supabase-js';
import {
  ensureDir,
  shot,
  getVisibleText,
  downloadPptx,
  analyzePptxZip,
  assertNoPoisonTokens,
  assertNoDummyData,
  assertNoEvasivePhrases,
  assertNoEvasivePhrasesExtended,
  assertPriceBandBlocked,
  assertPriceReflected,
} from './helpers/golden-test-utils';

dotenv.config({ path: path.resolve(__dirname, '../.env.local') });

const ARTIFACT_DIR =
  process.env.V1_V2_GOLDEN_OUT ||
  'C:/Users/User/.gemini/antigravity/brain/66a653c3-0022-4d60-843e-8a9c6ce46096/e2e_v1_v2_golden';

const RAW_ERROR_REGEX =
  /PGRST|22P02|invalid input syntax|relation .* does not exist|column .* does not exist|\[object Object\]|>NaN<|>undefined<|>null</;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function hideDevOverlay(page: Page) {
  await page
    .addStyleTag({
      content:
        'nextjs-portal,[data-nextjs-toast],[data-nextjs-dev-tools-button]{display:none!important}',
    })
    .catch(() => {});
}

test.describe.serial('Sangdeok 261202 v1+v2 Full-Funnel E2E Golden Guarantee', () => {
  test.setTimeout(300_000);

  const shotCounter = { current: 0 };
  const createdWorkspaceIds: string[] = [];
  const createdBuildingIds: string[] = [];
  const createdDocIds: string[] = [];
  const createdEditionIds: string[] = [];
  let createdDealCanonicalId = '';

  test.afterAll(async () => {
    const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!sbUrl || !sbKey) return;
    const admin = createClient(sbUrl, sbKey, { auth: { persistSession: false } });

    if (createdDocIds.length > 0) {
      await admin.from('document_objects').delete().in('id', createdDocIds);
    }
    if (createdBuildingIds.length > 0) {
      await admin.from('document_objects').delete().in('building_id', createdBuildingIds);
      await admin.from('building_signal_cards').delete().in('building_id', createdBuildingIds);
      await admin.from('workspace_items').delete().in('building_id', createdBuildingIds);
      await admin.from('building_ssot_lite').delete().in('id', createdBuildingIds);
    }
    if (createdWorkspaceIds.length > 0) {
      await admin.from('workspace_items').delete().in('id', createdWorkspaceIds);
    }
    if (createdEditionIds.length > 0) {
      await admin.from('magazine_editions').delete().in('id', createdEditionIds);
    }
  });

  test('[Phase 1 & 2] DealCard Memo Generation (No Empty Batching), AI Headline (Preserves Points & Blind-Safe), Mark-Sent -> Edit (Zero 409 Conflict), List Priority & Kakao OG 1200x630 Safe-Zone + CSP', async ({
    page,
  }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
    await page.setViewportSize({ width: 1440, height: 900 });

    const patchStatuses: Array<{ action: string; status: number }> = [];
    page.on('response', async (res) => {
      if (res.url().includes('/api/broker/workspace/summary') && res.request().method() === 'PATCH') {
        try {
          const postData = JSON.parse(res.request().postData() || '{}');
          patchStatuses.push({ action: String(postData.action || ''), status: res.status() });
        } catch {
          patchStatuses.push({ action: 'unknown', status: res.status() });
        }
      }
    });

    const summaryInit = page
      .waitForResponse((res) => res.url().includes('/api/broker/workspace/summary'), {
        timeout: 25_000,
      })
      .catch(() => null);
    await page.goto('/broker/w/dealcards', { waitUntil: 'load' });
    await summaryInit;
    await hideDevOverlay(page);
    await page.waitForTimeout(400);

    expect(page.url()).not.toContain('/login');

    // 1. Click [+ 새 딜카드] and verify selection updates to new bld- ID and does NOT snap back (v1 Slide 5)
    await page.getByTestId('workspace-new-dealcard-btn').locator('visible=true').first().click();
    await expect(page.getByTestId('preview-causality-bar')).toHaveAttribute(
      'data-lifecycle',
      'pre_generation'
    );
    await expect
      .poll(() => page.url(), { timeout: 5_000 })
      .toContain('buildingId=bld-');
    await page.waitForTimeout(450);
    expect(page.url()).toContain('buildingId=bld-');

    // 2. Paste real parcel memo (Rule 57: 당산동1가 72-1) and generate DealCard from memo (v1 Slides 2,4,7,8,9)
    const realMemo =
      '서울특별시 영등포구 당산동1가 72-1 호산당빌딩 대지 153평 / 연면적 486평, 매매 희망가 115억, 당산역 도보 3분 코너 입지, 전층 우량 임차인 만실 운영 중, 연 수익률 4.3%';
    await page.getByTestId('dealcard-top-memo-textarea').fill(realMemo);

    const genUpsertPromise = page.waitForResponse(
      async (res) => {
        if (!res.url().includes('/api/broker/workspace/summary') || res.request().method() !== 'PATCH') {
          return false;
        }
        const raw = res.request().postData() || '';
        return raw.includes('"action":"upsert"');
      },
      { timeout: 35_000 }
    );

    await page.getByTestId('dealcard-generate-from-memo-btn').click();
    const genUpsertRes = await genUpsertPromise;
    expect(genUpsertRes.status()).toBe(200);

    // Verify outgoing upsert request body had NON-EMPTY card4 fields (React 19 batching fix!)
    const sentUpsertBody = JSON.parse(genUpsertRes.request().postData() || '{}');
    expect(String(sentUpsertBody?.card4?.region || '').trim().length).toBeGreaterThan(0);
    expect(String(sentUpsertBody?.card4?.priceBand || '').trim().length).toBeGreaterThan(0);
    expect(
      Array.isArray(sentUpsertBody?.card4?.points) &&
        sentUpsertBody.card4.points.some((p: string) => String(p || '').trim().length > 0)
    ).toBe(true);

    const genUpsertJson = await genUpsertRes.json();
    const promotedId =
      [genUpsertJson?.canonicalBuildingId, genUpsertJson?.id, genUpsertJson?.buildingId]
        .map((c) => String(c || '').trim())
        .find((c) => UUID_RE.test(c)) || '';
    expect(promotedId).toMatch(UUID_RE);
    createdDealCanonicalId = promotedId;
    createdWorkspaceIds.push(promotedId);

    // Wait for UI promotion to canonical UUID without snapping back!
    await expect
      .poll(() => page.url(), { timeout: 10_000 })
      .toContain(`buildingId=${promotedId}`);

    const point0BeforeAi = await page.locator('#card4-point-input-0').inputValue();
    expect(point0BeforeAi.trim().length).toBeGreaterThan(0);

    // 3. Click AI Headline button and prove points are NOT wiped (v1 Slide 3)
    await page.getByTestId('card4-ai-headline-btn').click();
    await expect(page.getByTestId('card4-ai-headline-btn')).toHaveAttribute('aria-busy', 'false', {
      timeout: 20_000,
    });
    const point0AfterAi = await page.locator('#card4-point-input-0').inputValue();
    expect(point0AfterAi.trim().length).toBeGreaterThan(0);

    // 4. Set exact built-in headline '만실 기반 안정 임대수익 빌딩' that previously triggered false-positive blind guard (v2 Page 9)
    await page.locator('#card4-headline-input').fill('만실 기반 안정 임대수익 빌딩');
    await page.locator('#card4-headline-input').blur();
    // Ensure clean blind fields before send
    await page.locator('#card4-region-input').fill('영등포구 당산동1가');
    await page.locator('#card4-use-input').fill('근린생활시설');
    await page.locator('#card4-area-input').fill('연면적 486평');
    await page.locator('#card4-priceband-input').fill('110~120억');
    await page.locator('#card4-point-input-0').fill('당산역 도보 3분 코너');
    await page.locator('#card4-point-input-1').fill('우량 임차인 전층 만실');
    await page.locator('#card4-point-input-2').fill('연 4.3% 임대수익 구조');

    // Open PreSend sheet -> ZERO blind-guard alert on '만실 기반 안정 임대수익 빌딩'!
    await page.getByTestId('workspace-primary-send-btn').locator('visible=true').first().click();
    await expect(page.getByTestId('presend-confirmation-sheet')).toBeVisible();
    await expect(page.getByTestId('presend-blind-alert')).toHaveCount(0);
    await shot(page, ARTIFACT_DIR, 'dc_01_presend_no_false_blind_alert', shotCounter);

    // 5. Click [링크 복사] -> triggers mark_sent (advances workspace_items.version)
    const markSentPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/broker/workspace/summary') &&
        res.request().method() === 'PATCH' &&
        (res.request().postData() || '').includes('"action":"mark_sent"'),
      { timeout: 25_000 }
    );
    await page.getByTestId('presend-copy-btn').click();
    const markSentRes = await markSentPromise;
    expect(markSentRes.status()).toBe(200);
    const markSentJson = await markSentRes.json();
    expect(typeof markSentJson.version).toBe('number');

    await expect(page.getByTestId('preview-causality-bar')).toHaveAttribute(
      'data-lifecycle',
      'published_clean',
      { timeout: 15_000 }
    );
    await page.getByTestId('presend-close-btn').click();

    // 6. CRITICAL v2 Page 8 Test: Edit the sent DealCard immediately & wait for debounced upsert + resync -> ZERO 409 VERSION_CONFLICT!
    const postSendUpsertPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/broker/workspace/summary') &&
        res.request().method() === 'PATCH' &&
        (res.request().postData() || '').includes('"action":"upsert"'),
      { timeout: 25_000 }
    );
    await page.locator('#card4-point-input-0').fill('당산역 초역세권 코너 입지');
    const postSendUpsertRes = await postSendUpsertPromise;
    expect(postSendUpsertRes.status()).toBe(200);

    await expect(page.getByTestId('preview-causality-bar')).toHaveAttribute(
      'data-lifecycle',
      'published_dirty'
    );
    await page.getByTestId('preview-causality-resync-btn').click();
    await expect(page.getByTestId('preview-causality-bar')).toHaveAttribute(
      'data-lifecycle',
      'published_clean',
      { timeout: 15_000 }
    );

    // Assert ZERO 409 responses occurred anywhere in the entire DealCard lifecycle!
    const conflictResponses = patchStatuses.filter((p) => p.status === 409);
    expect(conflictResponses).toEqual([]);

    // Reload /broker/w/dealcards and verify full persistence (v1 Slides 7,8,9 + v2 Page 6)
    await page.goto(`/broker/w/dealcards?buildingId=${promotedId}`, { waitUntil: 'load' });
    await hideDevOverlay(page);
    await expect(page.locator('#card4-region-input')).toHaveValue('영등포구 당산동1가', {
      timeout: 20_000,
    });
    await expect(page.locator('#card4-headline-input')).toHaveValue('만실 기반 안정 임대수익 빌딩');
    await expect(page.locator('#card4-point-input-0')).toHaveValue('당산역 초역세권 코너 입지');
    await shot(page, ARTIFACT_DIR, 'dc_02_reloaded_persisted_zero_409', shotCounter);

    // 7. Phase 2 — Public /dc/<uuid> CSP form-action + Kakao OG 1200x630 Safe-Zone PNG binary verification (v1 RCA-3 + v2 RCA-05)
    const dcRes = await page.request.get(`/dc/${promotedId}`);
    expect(dcRes.status()).toBe(200);
    const csp = dcRes.headers()['content-security-policy'] || '';
    expect(csp).toContain("form-action 'self' https://sharer.kakao.com");
    const dcHtml = await dcRes.text();
    expect(dcHtml).toContain(`/api/og/deal/${promotedId}/kakao-v2?v=sz2`);

    const ogRes = await page.request.get(`/api/og/deal/${promotedId}/kakao-v2?v=sz2`);
    expect(ogRes.status()).toBe(200);
    const ogBuf = await ogRes.body();
    ensureDir(ARTIFACT_DIR);
    const ogPath = path.join(ARTIFACT_DIR, '03-kakao-og-v2-safezone.png');
    fs.writeFileSync(ogPath, ogBuf);

    const meta = await sharp(ogBuf).metadata();
    expect(meta.width).toBe(1200);
    expect(meta.height).toBe(630);

    // Verify top 24px strip (where Kakao 2:1 smart-cropper trims ±15px; card border starts at y=38) is uniform outer background, never text!
    const topStripBuf = await sharp(ogBuf)
      .extract({ left: 600, top: 0, width: 520, height: 24 })
      .toBuffer();
    const topStripStats = await sharp(topStripBuf).stats();
    expect(topStripStats.channels[0].max).toBeLessThan(35);
    expect(topStripStats.channels[1].max).toBeLessThan(45);
    expect(topStripStats.channels[2].max).toBeLessThan(95);
  });

  test('[Phase 3] Newsletter Building Picker Dedup/UUID Hygiene, Preview Badge Contrast (#FFFFFF on #0055D4), Nested Hover Non-Overlap & Real Publish with Featured Deal', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.route('**/api/broker/magazine/distribute', (r) =>
      r.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, blockedInE2E: true }),
      })
    );

    const bldApiPromise = page.waitForResponse(
      (res) => res.url().includes('/api/broker/buildings') && res.request().method() === 'GET',
      { timeout: 25_000 }
    );
    await page.goto('/broker/w/newsletter', { waitUntil: 'load' });
    const bldApiRes = await bldApiPromise;
    expect(bldApiRes.status()).toBe(200);
    const bldJson = await bldApiRes.json();
    const buildings: Array<{ id: string; building_name?: string }> = bldJson.buildings || [];

    // v2 RCA-02: Zero bld-... non-UUID leaks, zero duplicate IDs, and our Phase 1 canonical DealCard is selectable!
    expect(buildings.some((b) => String(b.id).startsWith('bld-'))).toBe(false);
    const uniqueIds = new Set(buildings.map((b) => b.id));
    expect(uniqueIds.size).toBe(buildings.length);
    if (createdDealCanonicalId) {
      expect(uniqueIds.has(createdDealCanonicalId)).toBe(true);
    }

    await hideDevOverlay(page);
    await page.getByTestId('new-newsletter-btn').click();
    await page.getByTestId('newsletter-preview-pregeneration-card-primary-btn').click();

    const nlHeadline = `2026년 12월 영등포·강남 중소형 빌딩 동향_${Date.now().toString().slice(-4)}`;
    await page.locator('#newsletter-headline-input').fill(nlHeadline);

    // Jump to Step 2 via preview post-it click
    await page.getByTestId('preview-postit-card-0').click();
    await expect(page.locator('#newsletter-panel-content')).toBeVisible();

    await page
      .locator('#newsletter-briefing-body')
      .fill('기준금리 동결 흐름 속에 역세권 중소형 수익형 빌딩 매수 문의가 꾸준히 이어지고 있습니다.');

    // Select our newly created DealCard (or first available building) in DealSlotAssigner
    const targetDealId = createdDealCanonicalId || buildings[0]?.id;
    expect(targetDealId).toBeTruthy();
    const dealCheckbox = page.locator(`#deal-checkbox-${targetDealId}`);
    if (!(await dealCheckbox.isChecked())) {
      await dealCheckbox.check();
    }

    // v2 RCA-08: Click preview-market-briefing-section AND nested deal card to verify '편집 중' badge computed color === rgb(255, 255, 255)!
    const briefingSection = page.getByTestId('preview-market-briefing-section');
    await briefingSection.scrollIntoViewIfNeeded();
    await briefingSection.click();
    await expect(briefingSection).toHaveAttribute('data-preview-active', 'true');

    const dealsSection = page.getByTestId('preview-featured-deals-section');
    await dealsSection.scrollIntoViewIfNeeded();

    // Activate child deal unit & hover it -> verify pure white active badge, header above grid, parent hover badge suppressed (opacity 0), and child badge unclipped!
    const childUnit = page.locator(`[data-preview-unit-id="nl-unit-deal-${targetDealId}"]`).first();
    await childUnit.hover();
    await childUnit.click();
    await expect(childUnit).toHaveAttribute('data-preview-active', 'true');
    await expect(dealsSection).toHaveAttribute('data-preview-active', 'false');

    await childUnit.hover();
    await page.waitForTimeout(200);
    const nestedHoverState = await dealsSection.evaluate(
      (parentEl, tid) => {
        const pBadge = parentEl.querySelector(':scope > span[aria-hidden="true"]') as HTMLElement;
        const header = parentEl.querySelector('h3');
        const grid = parentEl.querySelector('[data-testid^="preview-deal-blind-grid-"]');
        const cEl = parentEl.querySelector(
          `[data-preview-unit-id="nl-unit-deal-${tid}"]`
        ) as HTMLElement;
        const cBadge = cEl?.querySelector(':scope > span[aria-hidden="true"]') as HTMLElement;
        const cStyle = cBadge ? window.getComputedStyle(cBadge) : null;
        const q3Span = grid?.querySelectorAll('span')?.[2] as HTMLElement | undefined;
        const q3Color = q3Span ? window.getComputedStyle(q3Span).color : '';
        return {
          childColor: cStyle?.color || '',
          childBg: cStyle?.backgroundColor || '',
          q3Color,
          headerAboveGrid:
            header && grid
              ? header.getBoundingClientRect().bottom <= grid.getBoundingClientRect().top + 2
              : false,
          parentOpacity: pBadge ? window.getComputedStyle(pBadge).opacity : 'missing',
          childOpacity: cStyle ? cStyle.opacity : 'missing',
          childHasOverflowHidden: cEl ? window.getComputedStyle(cEl).overflow === 'hidden' : true,
        };
      },
      targetDealId
    );
    expect(nestedHoverState.childColor).toBe('rgb(255, 255, 255)');
    expect(nestedHoverState.childBg).toBe('rgb(0, 85, 212)');
    // Verify data-theme-lock="dark" keeps Quadrant 3 ('연면적') bright light slate, never dark #1D1D1F!
    expect(nestedHoverState.q3Color).not.toBe('rgb(29, 29, 31)');
    expect(nestedHoverState.headerAboveGrid).toBe(true);
    expect(nestedHoverState.parentOpacity).toBe('0');
    expect(nestedHoverState.childOpacity).toBe('1');
    expect(nestedHoverState.childHasOverflowHidden).toBe(false);
    await shot(page, ARTIFACT_DIR, 'nl_04_active_white_badge_and_no_double_stack', shotCounter);

    // v2 RCA-03: Step 3 Publish with featured deal -> MUST return 200 OK (no 22P02 failure!)
    await page.getByTestId('step-tab-send').click();
    const publishRespPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/magazine/issues') &&
        res.request().method() === 'POST',
      { timeout: 45_000 }
    );
    await page.getByTestId('copy-link-btn').click();
    const publishResp = await publishRespPromise;
    expect(publishResp.status()).toBe(200);
    const publishJson = await publishResp.json();
    expect(publishJson.ok).toBe(true);
    expect(String(publishJson.publicUrl || '')).toContain('/magazine/');
    const edId = publishJson?.edition?.id || publishJson?.id;
    if (edId) createdEditionIds.push(String(edId));

    await expect(page.getByTestId('preview-causality-bar')).toHaveAttribute(
      'data-lifecycle',
      'published_clean',
      { timeout: 15_000 }
    );
    const visibleNlText = await getVisibleText(page);
    expect(visibleNlText).not.toContain('뉴스레터 발행 저장에 실패했습니다');
    expect(visibleNlText).not.toMatch(RAW_ERROR_REGEX);
  });

  test('[Phase 4] IM Workspace Quick-Generate + Direct PPTX Download (Zero 404), 4-Fold OpenXML Gate & Deleted Building Tombstone Propagation', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/broker/w/im', { waitUntil: 'load' });
    await hideDevOverlay(page);
    await expect(page.getByTestId('im-list-slot')).toBeVisible({ timeout: 25_000 });

    await page.getByTestId('im-create-new-btn').click();
    await page.getByTestId('im-preview-pregeneration-state-primary-btn').click();

    const imTitle = `당산동 호산당 V2검증_${Date.now().toString().slice(-4)}`;
    await page.locator('#im-title-single-line-input').fill(imTitle);
    await page.locator('#im-address-input').fill('서울특별시 영등포구 당산동1가 72-1');
    await page.getByTestId('im-address-lookup-btn').click();
    await page.waitForTimeout(1800);

    await page.locator('#im-price-won-input').fill('11500000000');
    const gfaVal = await page.locator('#im-gfa-input').inputValue();
    if (!gfaVal.trim()) await page.locator('#im-gfa-input').fill('1649.5');
    const landVal = await page.locator('#im-land-area-input').inputValue();
    if (!landVal.trim()) await page.locator('#im-land-area-input').fill('479.3');
    const zoningVal = await page.locator('#im-zoning-input').inputValue();
    if (!zoningVal.trim()) await page.locator('#im-zoning-input').fill('준공업지역');

    // Step 2: Populate Rent Roll
    await page.getByTestId('im-mobile-section-06').click();
    const dep0 = page.locator('input[data-rr-cell="0:depositManwon"]');
    const rent0 = page.locator('input[data-rr-cell="0:monthlyRentManwon"]');
    if ((await dep0.count()) > 0) {
      await dep0.fill('5000');
      await rent0.fill('380');
    }
    const dep1 = page.locator('input[data-rr-cell="1:depositManwon"]');
    const rent1 = page.locator('input[data-rr-cell="1:monthlyRentManwon"]');
    if ((await dep1.count()) > 0) {
      await dep1.fill('3000');
      await rent1.fill('220');
    }

    // Step 3: Highlights
    await page.getByTestId('im-mobile-section-10').click();
    const h0Val = await page.getByTestId('im-axios-point-title-0').inputValue();
    if (!h0Val.trim()) {
      await page.getByTestId('im-axios-point-title-0').fill('당산역 도보 3분 코너 가시성 우수');
      await page.getByTestId('im-axios-point-brief-0').fill('유동인구가 풍부한 영등포 핵심 역세권입니다.');
    }

    // v2 RCA-04 (Page 15): Click [PPTX 받기] directly BEFORE manual [IM 만들기] -> auto-provisions & downloads with ZERO 404!
    ensureDir(path.join(ARTIFACT_DIR, 'scratch'));
    const wsPptxTarget = path.join(ARTIFACT_DIR, 'scratch', `ws_direct_${Date.now()}.pptx`);
    const quickGenPromise = page.waitForResponse(
      (res) =>
        res.url().includes('/api/broker/im-lite/quick-generate') &&
        res.request().method() === 'POST',
      { timeout: 120_000 }
    );
    const wsDownloadPromise = page.waitForEvent('download', { timeout: 180_000 });
    await page.locator('[data-testid="im-download-pptx-btn"]:visible').first().click();

    const quickGenRes = await quickGenPromise;
    expect(quickGenRes.ok()).toBe(true);
    const quickGenJson = await quickGenRes.json();
    const imBuildingId = String(quickGenJson.buildingId || '');
    const imDocId = String(quickGenJson.documentId || '');
    expect(imBuildingId).toMatch(UUID_RE);
    createdBuildingIds.push(imBuildingId);
    if (imDocId) createdDocIds.push(imDocId);

    const wsDownload = await wsDownloadPromise;
    await wsDownload.saveAs(wsPptxTarget);
    expect(fs.existsSync(wsPptxTarget)).toBe(true);
    const visibleImAfterPptx = await getVisibleText(page);
    expect(visibleImAfterPptx).not.toContain('PPTX 파일을 생성하지 못했습니다');
    await shot(page, ARTIFACT_DIR, 'im_05_workspace_direct_pptx_zero_404', shotCounter);

    // Also verify public /im-lite/<buildingId> PPTX download via shared golden harness (Rule 59) + 4-Fold OpenXML Gate!
    const pptxTarget = path.join(ARTIFACT_DIR, 'scratch', `v1v2_golden_${Date.now()}.pptx`);
    const savedPptx = await downloadPptx(page, imBuildingId, imDocId, pptxTarget);
    expect(fs.existsSync(savedPptx)).toBe(true);

    for (const candidatePptx of [wsPptxTarget, savedPptx]) {
      const analysis = analyzePptxZip(candidatePptx);
      expect(analysis.slideCount).toBeGreaterThanOrEqual(8);
      expect(analysis.slideCount).toBeLessThanOrEqual(10);
      assertNoPoisonTokens(analysis.slideEntries);
      assertNoDummyData(analysis.fullPptxText);
      assertNoEvasivePhrases(analysis.fullPptxText);
      assertNoEvasivePhrasesExtended(analysis.fullPptxText);
      assertPriceBandBlocked(analysis.fullPptxText);
      assertPriceReflected(analysis.fullPptxText, 1150000);
      try {
        fs.unlinkSync(candidatePptx);
      } catch {
        // ignore
      }
    }
    await shot(page, ARTIFACT_DIR, 'im_06_public_im_pptx_verified', shotCounter);

    // v2 RCA-02 (Page 12): Delete the IM via workspace lifecycle API and prove it immediately vanishes from /api/broker/buildings!
    const delImRes = await page.request.patch('/api/broker/workspace/summary', {
      data: { action: 'delete_im', buildingId: imBuildingId, imId: `im-${imBuildingId}` },
    });
    expect(delImRes.ok()).toBe(true);
    // Also delete any DealCard sharing imBuildingId if auto-created
    await page.request
      .patch('/api/broker/workspace/summary', {
        data: { action: 'delete', buildingId: imBuildingId },
      })
      .catch(() => null);

    const afterDelBuildingsRes = await page.request.get('/api/broker/buildings');
    expect(afterDelBuildingsRes.status()).toBe(200);
    const afterDelJson = await afterDelBuildingsRes.json();
    const afterDelIds = (afterDelJson.buildings || []).map((b: { id: string }) => b.id);
    expect(afterDelIds).not.toContain(imBuildingId);
  });
});
