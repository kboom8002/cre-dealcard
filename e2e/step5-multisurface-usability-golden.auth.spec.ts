import * as dotenv from 'dotenv';
import * as path from 'path';
dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

import { expect, test, type BrowserContext } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import JSZip from 'jszip';
import * as fs from 'fs';
import { EDITORIAL_EDITION_IDS } from '../src/domain/building/mobile-im/pptx/pptx-theme';
import { auditPptxGeometry } from '../src/domain/building/mobile-im/quality/pptx-geometry-audit';
import { seedSyntheticDealAndPublishedIm } from './helpers/seed-synthetic-im';

const AUTH_FILE = path.resolve(process.cwd(), 'e2e/.auth/user.json');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EVIDENCE_DIR =
  'C:/Users/User/.gemini/antigravity/brain/41084e67-408e-423c-955d-c4217056806a/evidence/step5';
const SYNTHETIC_ISSUE_DATE = '2024-01-03';

async function ensureStatutoryProfile(ctx: BrowserContext, baseUrl: string) {
  const res = await ctx.request.get(`${baseUrl}/api/broker/profile`);
  if (!res.ok()) return;
  const json = await res.json();
  const d = json?.data;
  const regNo = String(d?.broker?.office_reg_number || '').trim();
  const isSampleReg = /(?:^|-)(?:00123|00001|00000)$/.test(regNo);
  if (!d?.statutoryCompleteness?.isComplete || isSampleReg) {
    await ctx.request.put(`${baseUrl}/api/broker/profile`, {
      data: {
        display_name: d?.display_name || '김테스트',
        representative_name: d?.broker?.representative_name || d?.display_name || '김테스트',
        company: d?.company || '크리딜 테스트 공인중개사사무소',
        phone: d?.phone && d.phone !== '010-0000-0000' ? d.phone : '010-2548-2548',
        office_address: d?.broker?.office_address || '서울특별시 영등포구 국제금융로 10',
        office_reg_number: !regNo || isSampleReg ? '11560-2024-00088' : regNo,
      },
    });
  }
}

async function extractPptxInfo(buffer: Buffer): Promise<{
  slideCount: number;
  mediaCount: number;
  fullText: string;
}> {
  const zip = await JSZip.loadAsync(buffer);
  const slideNames = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => parseInt(a.match(/(\d+)/)![1], 10) - parseInt(b.match(/(\d+)/)![1], 10));
  const mediaCount = Object.keys(zip.files).filter((n) => n.startsWith('ppt/media/') && !zip.files[n].dir).length;
  const texts: string[] = [];
  for (const name of slideNames) {
    const xml = await zip.files[name].async('string');
    const slideText = [...xml.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)]
      .map((m) =>
        m[1]
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&apos;/g, "'")
      )
      .join(' ');
    texts.push(slideText);
  }
  return {
    slideCount: slideNames.length,
    mediaCount,
    fullText: texts.join('\n'),
  };
}

test.describe('STEP-05 Golden-Run: Multi-Surface Funnel, Newsletter Order, PC 3-Col, Mobile Keyboard & 6-Edition Multi-Parcel (STEP-05-RUN-15)', () => {
  test.setTimeout(360_000);

  test('verifies DealCard->Newsletter->Inbox->IM/PPTX/PDF funnel, newsletter order & CTA arrival, PC 3-column sync, mobile keyboard-open inquiry/save (기기 에뮬레이션), and 6-edition long-address multi-parcel clipping', async ({
    browser,
    baseURL,
  }) => {
    const effectiveBaseUrl = baseURL || 'http://localhost:3000';
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
    const admin =
      supabaseUrl && serviceRoleKey
        ? createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } })
        : null;

    const brokerCtx = await browser.newContext({
      storageState: AUTH_FILE,
      viewport: { width: 1440, height: 900 },
      locale: 'ko-KR',
      extraHTTPHeaders: { 'x-playwright-test': 'true' },
    });
    const buyerCtx = await browser.newContext({
      storageState: { cookies: [], origins: [] },
      viewport: { width: 1280, height: 900 },
      locale: 'ko-KR',
      extraHTTPHeaders: { 'x-playwright-test': 'true' },
    });
    const mobileBuyerCtx = await browser.newContext({
      storageState: { cookies: [], origins: [] },
      viewport: { width: 390, height: 844 },
      locale: 'ko-KR',
      isMobile: true,
      hasTouch: true,
      extraHTTPHeaders: { 'x-playwright-test': 'true' },
    });
    const mobileBrokerCtx = await browser.newContext({
      storageState: AUTH_FILE,
      viewport: { width: 390, height: 844 },
      locale: 'ko-KR',
      isMobile: true,
      hasTouch: true,
      extraHTTPHeaders: { 'x-playwright-test': 'true' },
    });

    const createdBuildingIds: string[] = [];
    const createdDocIds: string[] = [];
    const createdEditionIds: string[] = [];
    let createdBrokerSlug = '';

    try {
      expect(await buyerCtx.cookies()).toHaveLength(0);
      expect(await mobileBuyerCtx.cookies()).toHaveLength(0);
      await ensureStatutoryProfile(brokerCtx, effectiveBaseUrl);
      const profRes = await brokerCtx.request.get(`${effectiveBaseUrl}/api/broker/profile`);
      expect(profRes.ok()).toBe(true);
      const profJson = await profRes.json();
      const brokerUserId = String(profJson?.data?.id || profJson?.data?.broker?.user_id || '').trim();
      expect(UUID_RE.test(brokerUserId)).toBe(true);

      // ═══════════════════════════════════════════════════════════════════════
      // 1. Seed 2 Synthetic Deals for Newsletter Order & CTA + PC 3-Col Sync
      // ═══════════════════════════════════════════════════════════════════════
      const nl1Headline = '역삼 코너 오피스 선별 매물 1호';
      const nl2Headline = '성수 리테일 근생 선별 매물 2호';

      const nlDeal1 = await seedSyntheticDealAndPublishedIm({
        brokerCtx,
        admin,
        baseUrl: effectiveBaseUrl,
        brokerUserId,
        spec: {
          prefix: 'step5-nl1',
          title: '[합성시험-NL1] 역삼 코너 오피스빌딩 투자설명서',
          buildingName: '[합성시험-NL1] 역삼 코너 오피스빌딩',
          address: '서울특별시 강남구 역삼동 736-1',
          region: '강남구 역삼동',
          use: '업무시설',
          priceBand: '90~100억',
          askingPriceManwon: 920_000,
          gfaSqm: 495,
          landAreaSqm: 230,
          zoning: '일반상업지역',
          floorsAbove: 5,
          floorsBelow: 1,
          completionDate: '2019-06-01',
          card4Headline: nl1Headline,
          card4AreaLabel: '연면적 150평',
          card4Points: ['역삼역 도보권 코너 가시성 확보', '전층 우량 법인 임차 운용 중', '상세 임대차 조건 승인 후 열람'],
          rentRoll: [
            { floor: '1F', tenantName: '선별임차인 1호', use: '근린생활시설', areaSqm: 245, depositManwon: 5000, monthlyRentManwon: 1900, status: 'occupied' },
            { floor: '2F', tenantName: '선별임차인 2호', use: '업무시설', areaSqm: 250, depositManwon: 5000, monthlyRentManwon: 1700, status: 'occupied' },
          ],
        },
      });
      createdBuildingIds.push(nlDeal1.buildingId);
      createdDocIds.push(nlDeal1.docId);
      const nlDeal1Id = nlDeal1.buildingId;

      const nlDeal2 = await seedSyntheticDealAndPublishedIm({
        brokerCtx,
        admin,
        baseUrl: effectiveBaseUrl,
        brokerUserId,
        spec: {
          prefix: 'step5-nl2',
          title: '[합성시험-NL2] 성수 리테일 근생빌딩 투자설명서',
          buildingName: '[합성시험-NL2] 성수 리테일 근생빌딩',
          address: '서울특별시 성동구 성수동2가 315-4',
          region: '성동구 성수동2가',
          use: '근린생활시설',
          priceBand: '60~70억',
          askingPriceManwon: 680_000,
          gfaSqm: 495,
          landAreaSqm: 230,
          zoning: '일반상업지역',
          floorsAbove: 5,
          floorsBelow: 1,
          completionDate: '2019-06-01',
          card4Headline: nl2Headline,
          card4AreaLabel: '연면적 150평',
          card4Points: ['성수역 메인 상권 유동인구 밀집', '1층 플래그십 리테일 입점 완료', '리모델링 후 임대료 상승 여력 보유'],
          rentRoll: [
            { floor: '1F', tenantName: '선별임차인 1호', use: '근린생활시설', areaSqm: 245, depositManwon: 5000, monthlyRentManwon: 1900, status: 'occupied' },
            { floor: '2F', tenantName: '선별임차인 2호', use: '근린생활시설', areaSqm: 250, depositManwon: 5000, monthlyRentManwon: 1400, status: 'occupied' },
          ],
        },
      });
      createdBuildingIds.push(nlDeal2.buildingId);
      createdDocIds.push(nlDeal2.docId);
      const nlDeal2Id = nlDeal2.buildingId;

      // ═══════════════════════════════════════════════════════════════════════
      // 2. STEP-05-A: Publish Newsletter [Deal 1, Deal 2] & Verify Order + CTA Arrival
      // ═══════════════════════════════════════════════════════════════════════
      const nlPubRes = await brokerCtx.request.post(`${effectiveBaseUrl}/api/magazine/issues`, {
        data: {
          editionType: 'special',
          createDistinctIfPublished: true,
          issueDate: SYNTHETIC_ISSUE_DATE,
          status: 'published',
          headline: '[합성시험-STEP05] 강남·성수 핵심 수익형 매물 선별 브리프',
          briefingBody:
            '금주 강남 역삼 오피스 권역과 성수 핵심 리테일 상권의 임대차 수요 흐름을 점검하고 공적장부 검증을 마친 선별 매물 2건을 순서대로 안내드립니다.',
          featuredDealIds: [nlDeal1Id, nlDeal2Id],
          featuredDeals: [
            {
              id: nlDeal1Id,
              headline: nl1Headline,
              areaSignal: '강남구 역삼동',
              mainPurpose: '업무시설',
              priceBand: '90~100억',
              grossFloorAreaM2: 495,
              hasIm: true,
            },
            {
              id: nlDeal2Id,
              headline: nl2Headline,
              areaSignal: '성동구 성수동2가',
              mainPurpose: '근린생활시설',
              priceBand: '60~70억',
              grossFloorAreaM2: 495,
              hasIm: true,
            },
          ],
          sections: [
            { id: 'ai_briefing', enabled: true },
            { id: 'featured_deals', enabled: true },
            { id: 'broker_profile', enabled: true },
          ],
          targetSegment: 'all',
        },
        timeout: 60_000,
      });
      expect(nlPubRes.ok()).toBe(true);
      const nlPubJson = await nlPubRes.json();
      expect(nlPubJson.ok).toBe(true);
      const nlEditionId = String(nlPubJson.editionId || nlPubJson.id || '');
      createdBrokerSlug = String(nlPubJson.brokerSlug || '');
      if (nlEditionId) createdEditionIds.push(nlEditionId);
      const nlPublicUrl = String(nlPubJson.publicUrl || '');
      expect(nlPublicUrl).toContain(`/magazine/${encodeURIComponent(createdBrokerSlug)}/${SYNTHETIC_ISSUE_DATE}`);

      // Cookie-zero buyer opens the published Newsletter and verifies exact deal order & CTA arrival!
      const buyerNlPage = await buyerCtx.newPage();
      await buyerNlPage.goto(nlPublicUrl, { waitUntil: 'domcontentloaded' });
      const dealThumbs = buyerNlPage.getByTestId('newsletter-dealcard-thumb');
      await expect(dealThumbs).toHaveCount(2, { timeout: 20_000 });

      const thumb0Id = await dealThumbs.nth(0).getAttribute('data-track-listing-id');
      const thumb1Id = await dealThumbs.nth(1).getAttribute('data-track-listing-id');
      const thumb0Href = await dealThumbs.nth(0).getAttribute('href');
      const thumb1Href = await dealThumbs.nth(1).getAttribute('href');
      const thumb0Text = (await dealThumbs.nth(0).innerText()) || '';
      const thumb1Text = (await dealThumbs.nth(1).innerText()) || '';

      expect(thumb0Id).toBe(nlDeal1Id);
      expect(thumb1Id).toBe(nlDeal2Id);
      expect(thumb0Href).toBe(`/dc/${nlDeal1Id}`);
      expect(thumb1Href).toBe(`/dc/${nlDeal2Id}`);
      expect(thumb0Text).toContain(nl1Headline);
      expect(thumb1Text).toContain(nl2Headline);

      const fullNlHtmlText = (await buyerNlPage.locator('body').innerText()) || '';
      expect(fullNlHtmlText.indexOf(nl1Headline)).toBeGreaterThan(-1);
      expect(fullNlHtmlText.indexOf(nl2Headline)).toBeGreaterThan(fullNlHtmlText.indexOf(nl1Headline));

      await buyerNlPage.screenshot({
        path: path.join(EVIDENCE_DIR, '01-buyer-newsletter-ordered-deals.png'),
        fullPage: true,
      });

      // Click CTA 1 (opens new tab or navigate href) -> must arrive at Deal 1 (/dc/<nlDeal1Id>)
      const [cta1Popup] = await Promise.all([
        buyerCtx.waitForEvent('page'),
        dealThumbs.nth(0).click(),
      ]);
      await cta1Popup.waitForLoadState('domcontentloaded');
      expect(cta1Popup.url()).toContain(`/dc/${nlDeal1Id}`);
      await expect(cta1Popup.locator('body')).toContainText(nl1Headline, { timeout: 15_000 });
      const cta1Body = await cta1Popup.locator('body').innerText();
      expect(cta1Body).not.toContain(nl2Headline);
      await cta1Popup.close();

      // Click CTA 2 -> must arrive at Deal 2 (/dc/<nlDeal2Id>)
      const [cta2Popup] = await Promise.all([
        buyerCtx.waitForEvent('page'),
        dealThumbs.nth(1).click(),
      ]);
      await cta2Popup.waitForLoadState('domcontentloaded');
      expect(cta2Popup.url()).toContain(`/dc/${nlDeal2Id}`);
      await expect(cta2Popup.locator('body')).toContainText(nl2Headline, { timeout: 15_000 });
      const cta2Body = await cta2Popup.locator('body').innerText();
      expect(cta2Body).not.toContain(nl1Headline);
      await cta2Popup.close();
      await buyerNlPage.close();

      // ═══════════════════════════════════════════════════════════════════════
      // 3. STEP-05-B: PC 3-Column Alignment (1440×900) Across All 4 Workspaces & Deal Sync
      // ═══════════════════════════════════════════════════════════════════════
      const brokerPcPage = await brokerCtx.newPage();

      for (const wsRoute of [
        `/broker/w/dealcards?buildingId=${nlDeal1Id}`,
        `/broker/w/im?buildingId=${nlDeal1Id}`,
        `/broker/w/newsletter`,
        `/broker/w/inbox`,
      ]) {
        await brokerPcPage.goto(`${effectiveBaseUrl}${wsRoute}`, { waitUntil: 'domcontentloaded' });
        await expect(brokerPcPage.getByTestId('workspace-col-list')).toBeVisible({ timeout: 20_000 });
        await expect(brokerPcPage.getByTestId('workspace-col-editor')).toBeVisible({ timeout: 20_000 });
        await expect(brokerPcPage.getByTestId('workspace-col-preview')).toBeVisible({ timeout: 20_000 });

        const listBox = await brokerPcPage.getByTestId('workspace-col-list').boundingBox();
        const editorBox = await brokerPcPage.getByTestId('workspace-col-editor').boundingBox();
        const previewBox = await brokerPcPage.getByTestId('workspace-col-preview').boundingBox();
        expect(listBox).toBeTruthy();
        expect(editorBox).toBeTruthy();
        expect(previewBox).toBeTruthy();
        expect(listBox!.width).toBeGreaterThanOrEqual(200);
        expect(editorBox!.width).toBeGreaterThanOrEqual(380);
        expect(previewBox!.width).toBeGreaterThanOrEqual(280);
        expect(listBox!.x).toBeLessThan(editorBox!.x);
        expect(editorBox!.x).toBeLessThan(previewBox!.x);
      }

      // Verify List + Editor + Preview point to the EXACT SAME Deal & Version on /broker/w/dealcards
      await brokerPcPage.goto(`${effectiveBaseUrl}/broker/w/dealcards?buildingId=${nlDeal1Id}`, {
        waitUntil: 'domcontentloaded',
      });
      await expect(brokerPcPage.getByTestId(`dealcard-item-${nlDeal1Id}`)).toBeVisible({ timeout: 20_000 });
      await expect(brokerPcPage.getByTestId(`dealcard-item-${nlDeal1Id}`)).toContainText(nl1Headline);
      await expect(brokerPcPage.getByTestId('card4-region-input')).toHaveValue('강남구 역삼동');
      await expect(brokerPcPage.getByTestId('card4-headline-input')).toHaveValue(nl1Headline);
      await expect(brokerPcPage.getByTestId('workspace-col-editor')).toContainText(`/dc/${nlDeal1.dcCanonicalId}`);
      await expect(brokerPcPage.getByTestId('workspace-col-preview')).toContainText(nl1Headline);
      await expect(brokerPcPage.getByTestId('preview-causality-bar')).toHaveAttribute(
        'data-lifecycle',
        'published_clean'
      );
      await expect(brokerPcPage.getByTestId('preview-causality-bar')).toContainText('고객 화면과 일치');
      await expect(brokerPcPage.getByTestId('workspace-col-editor')).not.toContainText(
        '보낸 딜카드에 아직 반영되지 않은 수정 내용이 있습니다'
      );

      // Switch to Deal 2 in Column 1 -> List, Editor, and Preview MUST all switch to Deal 2!
      await brokerPcPage.getByTestId(`dealcard-item-${nlDeal2Id}`).click();
      await expect
        .poll(() => brokerPcPage.url(), { timeout: 10_000 })
        .toContain(`buildingId=${nlDeal2Id}`);
      await expect(brokerPcPage.getByTestId('card4-region-input')).toHaveValue('성동구 성수동2가');
      await expect(brokerPcPage.getByTestId('card4-headline-input')).toHaveValue(nl2Headline);
      await expect(brokerPcPage.getByTestId('workspace-col-editor')).toContainText(`/dc/${nlDeal2.dcCanonicalId}`);
      await expect(brokerPcPage.getByTestId('workspace-col-preview')).toContainText(nl2Headline);
      await expect(brokerPcPage.getByTestId('preview-causality-bar')).toHaveAttribute(
        'data-lifecycle',
        'published_clean'
      );
      await brokerPcPage.screenshot({
        path: path.join(EVIDENCE_DIR, '02-pc-3col-dealcards-sync.png'),
        fullPage: false,
      });
      await brokerPcPage.close();

      // ═══════════════════════════════════════════════════════════════════════
      // 4. STEP-05-C: Mobile Keyboard-Open (390×460) Inquiry & Broker Save (기기 에뮬레이션)
      // ═══════════════════════════════════════════════════════════════════════
      const mobileBuyerPage = await mobileBuyerCtx.newPage();
      await mobileBuyerPage.goto(`${effectiveBaseUrl}/dc/${nlDeal1Id}`, { waitUntil: 'domcontentloaded' });
      await expect(mobileBuyerPage.getByTestId('public-dealcard-im-request-btn')).toBeVisible({
        timeout: 20_000,
      });
      await mobileBuyerPage.getByTestId('public-dealcard-im-request-btn').click();
      await expect(mobileBuyerPage.getByTestId('contact-gate-modal')).toBeVisible({ timeout: 10_000 });

      // Focus input and shrink viewport height from 844 -> 460 to emulate open virtual keyboard!
      await mobileBuyerPage.getByTestId('contact-gate-name').focus();
      await mobileBuyerPage.setViewportSize({ width: 390, height: 460 });
      await mobileBuyerPage.waitForTimeout(250);

      const buyerMobileOverflow = await mobileBuyerPage.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      );
      expect(buyerMobileOverflow).toBeLessThanOrEqual(1);

      await mobileBuyerPage.getByTestId('contact-gate-name').fill('모바일문의자_검증');
      await mobileBuyerPage.getByTestId('contact-gate-phone').fill('010-0000-9105');
      await mobileBuyerPage.getByTestId('contact-gate-email').fill('step5-mobile@example.invalid');
      await mobileBuyerPage.getByTestId('contact-gate-privacy-consent').scrollIntoViewIfNeeded();
      await mobileBuyerPage.getByTestId('contact-gate-privacy-consent').check();
      await mobileBuyerPage.getByTestId('contact-gate-submit-btn').scrollIntoViewIfNeeded();

      const mobileGateRespPromise = mobileBuyerPage.waitForResponse(
        (r) => r.url().includes('/api/gate-requests') && r.request().method() === 'POST',
        { timeout: 20_000 }
      );
      await mobileBuyerPage.getByTestId('contact-gate-submit-btn').click();
      const mobileGateResp = await mobileGateRespPromise;
      expect(mobileGateResp.ok()).toBe(true);
      const mobileGateJson = await mobileGateResp.json();
      const mobileInquiryId = String(mobileGateJson?.data?.gateRequestId || mobileGateJson?.gateRequestId || '');
      expect(mobileInquiryId.length).toBeGreaterThan(5);
      await expect(mobileBuyerPage.getByTestId('contact-gate-submitted')).toBeVisible({ timeout: 10_000 });

      await mobileBuyerPage.screenshot({
        path: path.join(EVIDENCE_DIR, '03-mobile-keyboard-open-buyer-inquiry.png'),
        fullPage: false,
      });
      await mobileBuyerPage.close();

      // Approve that mobile inquiry via Broker Inbox API -> verify end-to-end funnel receipt!
      const approveMobileInqRes = await brokerCtx.request.post(`${effectiveBaseUrl}/api/broker/inbox/actions`, {
        data: {
          action: 'approve_gate',
          buildingId: nlDeal1Id,
          threadId: `gate_${mobileInquiryId}`,
          gateRequestId: mobileInquiryId,
          recipientEmail: 'step5-mobile@example.invalid',
          recipientName: '모바일문의자_검증',
          ttlDays: 7,
        },
      });
      expect(approveMobileInqRes.ok()).toBe(true);
      const approveMobileInqJson = await approveMobileInqRes.json();
      expect(String(approveMobileInqJson?.shareToken || '')).toMatch(/^slk\./);

      // Mobile Broker keyboard-open (390×460) edit & save verification (기기 에뮬레이션)
      const mobileBrokerPage = await mobileBrokerCtx.newPage();
      await mobileBrokerPage.goto(
        `${effectiveBaseUrl}/broker/w/dealcards?buildingId=${nlDeal1Id}&tab=editor`,
        { waitUntil: 'domcontentloaded' }
      );
      await expect(mobileBrokerPage.getByTestId('workspace-col-editor')).toBeVisible({ timeout: 20_000 });
      const pointInput0 = mobileBrokerPage.getByTestId('card4-point-input-0');
      await expect(pointInput0).toBeVisible({ timeout: 20_000 });
      await mobileBrokerPage.setViewportSize({ width: 390, height: 460 });
      await mobileBrokerPage.waitForTimeout(250);

      const brokerMobileOverflow = await mobileBrokerPage.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      );
      expect(brokerMobileOverflow).toBeLessThanOrEqual(1);

      await pointInput0.scrollIntoViewIfNeeded();
      await pointInput0.focus();
      const patchSavePromise = mobileBrokerPage.waitForResponse(
        (r) => r.url().includes('/api/broker/workspace/summary') && r.request().method() === 'PATCH',
        { timeout: 15_000 }
      );
      await pointInput0.fill('역세권 코너 모바일 저장 검증 완료');
      await patchSavePromise.then(( patchSaveRes ) => expect(patchSaveRes.ok()).toBe(true));
      await expect(mobileBrokerPage.getByTestId('workspace-save-status')).toHaveAttribute(
        'data-save-state',
        'saved',
        { timeout: 12_000 }
      );

      await mobileBrokerPage.screenshot({
        path: path.join(EVIDENCE_DIR, '04-mobile-keyboard-open-broker-save.png'),
        fullPage: false,
      });
      await mobileBrokerPage.close();

      // ═══════════════════════════════════════════════════════════════════════
      // 5. STEP-05-D: 6 SOTA Editorial Designs × Long Korean Address + Multi-Parcel (3 Parcels)
      // ═══════════════════════════════════════════════════════════════════════
      const longKoreanAddress =
        '서울특별시 영등포구 선유로52길 18-4 (양평동4가 117 외 2필지 복합업무빌딩)';
      const multiParcelBuildingName =
        '[합성시험-다필지] 서울특별시 영등포구 양평동4가 117 외 2필지 선유로 복합업무시설';
      const multiParcelPnus = [
        '1156012800101170000',
        '1156012800101180000',
        '1156012800101190000',
      ];
      const multiParcels = [
        { pnu: '1156012800101170000', jibun: '양평동4가 117', areaSqm: 180, landCategory: '대', zoning: '준공업지역' },
        { pnu: '1156012800101180000', jibun: '양평동4가 118', areaSqm: 140, landCategory: '대', zoning: '준공업지역' },
        { pnu: '1156012800101190000', jibun: '양평동4가 119', areaSqm: 110, landCategory: '대', zoning: '준공업지역' },
      ];
      const eightFloorRentRoll = [
        { floor: 'B1', tenantName: '선유 스튜디오 앤 아카이브', use: '근린생활시설', areaSqm: 140, depositManwon: 3000, monthlyRentManwon: 450, status: 'occupied' },
        { floor: '1F', tenantName: '양평 로스터리 플래그십 카페', use: '근린생활시설', areaSqm: 165, depositManwon: 8000, monthlyRentManwon: 950, status: 'occupied' },
        { floor: '2F', tenantName: '메디컬 내과·피부과 의원', use: '근린생활시설', areaSqm: 180, depositManwon: 7000, monthlyRentManwon: 780, status: 'occupied' },
        { floor: '3F', tenantName: '선유 세무회계 합동사무소', use: '업무시설', areaSqm: 180, depositManwon: 5000, monthlyRentManwon: 620, status: 'occupied' },
        { floor: '4F', tenantName: '크리에이티브 건축설계법인', use: '업무시설', areaSqm: 180, depositManwon: 5000, monthlyRentManwon: 620, status: 'occupied' },
        { floor: '5F', tenantName: '핀테크 데이터랩 본사', use: '업무시설', areaSqm: 180, depositManwon: 5000, monthlyRentManwon: 620, status: 'occupied' },
        { floor: '6F', tenantName: '법무법인 한강 서부지사', use: '업무시설', areaSqm: 160, depositManwon: 5000, monthlyRentManwon: 580, status: 'occupied' },
        { floor: '7F', tenantName: '공실 (즉시 입주 · 사옥 전환 가능)', use: '업무시설', areaSqm: 135, depositManwon: 0, monthlyRentManwon: 0, status: 'vacant' },
      ];
      const realHttpPhotos = [
        {
          url: '/vibe-bg/cc_01.png',
          caption: '선유로 전면 코너 외관 전경',
          category: 'exterior',
          type: 'exterior',
          role: 'cover',
          isHero: true,
        },
        {
          url: '/vibe-bg/cc_02.png',
          caption: '1층 주출입구 및 보행 동선',
          category: 'entrance',
          type: 'entrance',
          role: 'exterior',
        },
        {
          url: '/vibe-bg/cc_03.png',
          caption: '기준층 전용 오피스 공간',
          category: 'interior',
          type: 'interior',
          role: 'general',
        },
      ];

      const mpSeeded = await seedSyntheticDealAndPublishedIm({
        brokerCtx,
        admin,
        baseUrl: effectiveBaseUrl,
        brokerUserId,
        spec: {
          prefix: 'step5-mp',
          title: multiParcelBuildingName,
          buildingName: multiParcelBuildingName,
          address: longKoreanAddress,
          roadAddress: '서울특별시 영등포구 선유로52길 18-4',
          jibunAddress: '서울특별시 영등포구 양평동4가 117 외 2필지',
          region: '영등포구 양평동4가',
          use: '업무시설',
          priceBand: '120~140억',
          askingPriceManwon: 1_350_000,
          gfaSqm: 1320,
          landAreaSqm: 430,
          zoning: '준공업지역',
          floorsAbove: 7,
          floorsBelow: 1,
          completionDate: '2020-05-15',
          pnu: multiParcelPnus[0],
          pnus: multiParcelPnus,
          parcels: multiParcels,
          coordinates: { lat: 37.5364, lng: 126.8942 },
          photos: realHttpPhotos,
          rentRoll: eightFloorRentRoll as any,
          card4Headline: '양평동 다필지 선유로 복합업무 안내',
          card4AreaLabel: '연면적 399평',
          card4Points: ['3필지 통합 정방형 토지 구성', '전층 근생·오피스 우량 임차', '승인 후 상세 다필지 공부 열람'],
        },
      });
      const mpBuildingId = mpSeeded.buildingId;
      createdBuildingIds.push(mpBuildingId);
      createdDocIds.push(mpSeeded.docId);

      const mpTokenRes = await brokerCtx.request.post(`${effectiveBaseUrl}/api/broker/inbox/actions`, {
        data: {
          action: 'approve_gate',
          buildingId: mpBuildingId,
          threadId: `custom_step5_mp_${Date.now()}`,
          recipientId: 'step5-mp-buyer',
          ttlDays: 7,
        },
      });
      expect(mpTokenRes.ok()).toBe(true);
      const mpShareToken = String((await mpTokenRes.json())?.shareToken || '');
      expect(mpShareToken.startsWith('slk.')).toBe(true);

      // Verify Mobile IM + Printable HTML/PDF on long Korean address + 3 parcels + 8-row rent roll + photos
      const buyerMpPage = await buyerCtx.newPage();
      await buyerMpPage.goto(
        `${effectiveBaseUrl}/im-lite/${mpBuildingId}?token=${encodeURIComponent(mpShareToken)}`,
        { waitUntil: 'domcontentloaded' }
      );
      await expect(buyerMpPage.getByTestId('mobile-im-viewer')).toBeVisible({ timeout: 20_000 });
      const mpMobileOverflow = await buyerMpPage.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      );
      expect(mpMobileOverflow).toBeLessThanOrEqual(2);
      const mpViewerText = await buyerMpPage.getByTestId('mobile-im-viewer').innerText();
      expect(mpViewerText).toContain('양평동4가 117');
      expect(mpViewerText).toContain('135억');
      await buyerMpPage.screenshot({
        path: path.join(EVIDENCE_DIR, '05-buyer-mobile-im-multiparcel.png'),
        fullPage: false,
      });

      await buyerMpPage.goto(
        `${effectiveBaseUrl}/api/public/im-lite/${mpBuildingId}/export?token=${encodeURIComponent(mpShareToken)}`,
        { waitUntil: 'domcontentloaded' }
      );
      const mpExportOverflow = await buyerMpPage.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth
      );
      expect(mpExportOverflow).toBeLessThanOrEqual(2);
      const mpPdfBuf = await buyerMpPage.pdf({ format: 'A4', printBackground: true });
      expect(mpPdfBuf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
      fs.writeFileSync(path.join(EVIDENCE_DIR, 'step5-multiparcel-printable.pdf'), mpPdfBuf);
      await buyerMpPage.close();

      // Verify Studio Preview + Exported .pptx Binary Geometry across ALL 6 SOTA Editorial Design Editions!
      const studioPage = await brokerCtx.newPage();
      for (const editionId of EDITORIAL_EDITION_IDS) {
        await studioPage.goto(
          `${effectiveBaseUrl}/broker/basic-im-studio/${mpBuildingId}?editorialEdition=${encodeURIComponent(editionId)}`,
          { waitUntil: 'domcontentloaded' }
        );
        await expect(studioPage.getByTestId('studio-slide-navigator')).toBeVisible({ timeout: 30_000 });

        // Inspect key slides in Studio Preview (Cover 0, Overview 2, Land/Cadastral 4, RentRoll 5, Gallery) for clipping
        const navButtons = studioPage
          .getByTestId('studio-slide-navigator')
          .locator('button:has(span.font-mono)');
        await expect
          .poll(() => navButtons.count(), { timeout: 20_000 })
          .toBeGreaterThanOrEqual(8);
        const navCount = await navButtons.count();

        for (const slideIdx of [0, 2, 4, 5, Math.min(navCount - 2, 7)]) {
          await navButtons.nth(slideIdx).click();
          await studioPage.waitForTimeout(150);
          const studioDocOverflow = await studioPage.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth
          );
          expect(
            studioDocOverflow,
            `Studio horizontal overflow on edition=${editionId} slideIdx=${slideIdx}`
          ).toBeLessThanOrEqual(2);
        }

        // Capture screenshot on Land/Multi-Parcel or RentRoll slide for each edition
        await navButtons.nth(4).click();
        await studioPage.waitForTimeout(200);
        await studioPage.screenshot({
          path: path.join(EVIDENCE_DIR, `06-studio-multiparcel-${editionId}.png`),
          fullPage: false,
        });

        // Export real .pptx for this Editorial Edition via buyer share token & run XML geometry/clipping audit!
        const pptxRes = await buyerCtx.request.get(
          `${effectiveBaseUrl}/api/public/im-lite/${mpBuildingId}/pptx?direct=1&editorialEdition=${encodeURIComponent(editionId)}&token=${encodeURIComponent(mpShareToken)}`,
          { timeout: 120_000 }
        );
        expect(pptxRes.status(), `PPTX HTTP status for edition=${editionId}`).toBe(200);
        const pptxBuf = Buffer.from(await pptxRes.body());
        expect(pptxBuf.subarray(0, 2).toString('ascii')).toBe('PK');
        fs.writeFileSync(path.join(EVIDENCE_DIR, `pptx-${editionId}.pptx`), pptxBuf);

        const geometryViolations = await auditPptxGeometry(pptxBuf);
        const outOfBoundsErrors = geometryViolations.filter((v) => v.severity === 'error');
        expect(
          outOfBoundsErrors,
          `PPTX OUT_OF_BOUNDS clipping errors in edition=${editionId}: ${JSON.stringify(outOfBoundsErrors)}`
        ).toEqual([]);

        const pptxInfo = await extractPptxInfo(pptxBuf);
        expect(pptxInfo.slideCount).toBeGreaterThanOrEqual(8);
        expect(pptxInfo.mediaCount).toBeGreaterThanOrEqual(1); // map/cadastral/photos embedded
        expect(pptxInfo.fullText).toContain('양평동4가 117');
        expect(pptxInfo.fullText).toMatch(/외\s*2필지|3필지|118/);
        expect(pptxInfo.fullText).toContain('양평 로스터리');
      }
      await studioPage.close();
    } finally {
      if (admin) {
        for (const edId of createdEditionIds) {
          await admin.from('magazine_editions').delete().eq('id', edId);
        }
        if (createdBrokerSlug) {
          await admin
            .from('magazine_issues')
            .delete()
            .eq('broker_id', createdBrokerSlug)
            .eq('issue_date', SYNTHETIC_ISSUE_DATE);
        }
        for (const docId of createdDocIds) {
          if (UUID_RE.test(docId)) {
            await admin.from('document_objects').delete().eq('id', docId);
          }
        }
        for (const bId of createdBuildingIds) {
          if (UUID_RE.test(bId)) {
            await admin.from('gate_requests').delete().eq('building_id', bId);
            await admin.from('workspace_items').delete().eq('building_id', bId);
            await admin.from('activity_events').delete().eq('building_id', bId);
            await admin.from('document_objects').delete().eq('building_id', bId);
            await admin.from('building_ssot_lite').delete().eq('id', bId);
          }
        }
      }
      await brokerCtx.close();
      await buyerCtx.close();
      await mobileBuyerCtx.close();
      await mobileBrokerCtx.close();
    }
  });
});
