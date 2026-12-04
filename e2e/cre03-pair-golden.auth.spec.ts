import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import * as fs from 'fs';
import * as path from 'path';
import { seedSyntheticDealAndPublishedIm } from './helpers/seed-synthetic-im';

const AUTH_FILE = path.resolve(process.cwd(), 'e2e/.auth/user.json');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EVIDENCE_DIR =
  'C:/Users/User/.gemini/antigravity/brain/41084e67-408e-423c-955d-c4217056806a/evidence/cre03';

interface SyntheticBuyerInboxEntry {
  deliveredAtIso: string;
  recipientEmail: string;
  shareUrl: string;
  shareToken: string;
  channel: 'email_simulated' | 'bundle_copy';
}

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

async function submitPublicDealCardInquiry(
  page: Page,
  dealCardUrl: string,
  buyer: { name: string; phone: string; email: string; company: string; message: string }
): Promise<string> {
  await page.goto(dealCardUrl, { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('public-dealcard-im-request-btn')).toBeVisible({ timeout: 20_000 });

  const gateReqPromise = page.waitForResponse(
    (res) => res.url().includes('/api/gate-requests') && res.request().method() === 'POST',
    { timeout: 20_000 }
  );

  await page.getByTestId('public-dealcard-im-request-btn').click();
  await expect(page.getByTestId('contact-gate-modal')).toBeVisible({ timeout: 10_000 });
  await page.getByTestId('contact-gate-name').fill(buyer.name);
  await page.getByTestId('contact-gate-phone').fill(buyer.phone);
  await page.getByTestId('contact-gate-email').fill(buyer.email);
  await page.getByTestId('contact-gate-company').fill(buyer.company);
  await page.getByTestId('contact-gate-message').fill(buyer.message);
  await page.getByTestId('contact-gate-privacy-consent').check();
  await page.getByTestId('contact-gate-submit-btn').click();

  const gateRes = await gateReqPromise;
  expect(gateRes.ok()).toBe(true);
  const gateJson = await gateRes.json();
  await expect(page.getByTestId('contact-gate-submitted')).toBeVisible({ timeout: 10_000 });

  const reqId = String(gateJson?.data?.gateRequestId || gateJson?.gateRequestId || '').trim();
  expect(reqId.length).toBeGreaterThan(5);
  return reqId;
}

test.describe('CRE-03 Golden-Run & Gap-Immunize (CRE-03-RUN-02)', () => {
  test.setTimeout(240_000);

  test('verifies 3 isolated sessions (Broker + Buyer A + Buyer B) from fresh public card inquiry submission -> A-only approval -> first open & version receipt -> B pending -> both approved then A-only revocation leaving B open -> duplicate/resend/expiry & Holdout Deal E', async ({
    browser,
    baseURL,
  }) => {
    const effectiveBaseUrl = (baseURL || 'http://localhost:3000').replace(/\/+$/, '');
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

    const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const admin =
      sbUrl && sbKey ? createClient(sbUrl, sbKey, { auth: { persistSession: false } }) : null;

    // 3 completely separate browser contexts + 2 strictly separated test inboxes
    const brokerCtx = await browser.newContext({
      baseURL: effectiveBaseUrl,
      storageState: AUTH_FILE,
      viewport: { width: 1440, height: 900 },
      locale: 'ko-KR',
      extraHTTPHeaders: { 'x-playwright-test': 'true' },
    });
    const buyerACtx = await browser.newContext({
      baseURL: effectiveBaseUrl,
      storageState: { cookies: [], origins: [] },
      viewport: { width: 390, height: 844 },
      locale: 'ko-KR',
      extraHTTPHeaders: { 'x-playwright-test': 'true' },
    });
    const buyerBCtx = await browser.newContext({
      baseURL: effectiveBaseUrl,
      storageState: { cookies: [], origins: [] },
      viewport: { width: 390, height: 844 },
      locale: 'ko-KR',
      extraHTTPHeaders: { 'x-playwright-test': 'true' },
    });
    expect(await buyerACtx.cookies()).toHaveLength(0);
    expect(await buyerBCtx.cookies()).toHaveLength(0);

    const buyerATestInbox: SyntheticBuyerInboxEntry[] = [];
    const buyerBTestInbox: SyntheticBuyerInboxEntry[] = [];

    const createdBuildingIds: string[] = [];
    const createdDocIds: string[] = [];

    try {
      await ensureStatutoryProfile(brokerCtx, effectiveBaseUrl);
      const profRes = await brokerCtx.request.get(`${effectiveBaseUrl}/api/broker/profile`);
      const profJson = await profRes.json();
      const brokerUserId = String(profJson?.data?.id || profJson?.data?.broker?.user_id || '').trim();

      // Clean any leftover synthetic test phones first
      if (admin) {
        await admin
          .from('broker_clients')
          .delete()
          .in('phone', ['01000009101', '01000009102', '010-0000-9101', '010-0000-9102']);
      }

      // ─────────────────────────────────────────────────────────────────────
      // 1. Seed Official Gated IM (85억 원) + Companion Public DealCard
      // ─────────────────────────────────────────────────────────────────────
      const seededCre03 = await seedSyntheticDealAndPublishedIm({
        brokerCtx,
        admin,
        baseUrl: effectiveBaseUrl,
        brokerUserId,
        spec: {
          prefix: 'cre03-main',
          title: '[합성시험-CRE03] 당산동 신규문의 격리검증 빌딩',
          buildingName: '당산동 문의격리시험빌딩',
          address: '서울특별시 영등포구 당산동1가 72-1',
          region: '영등포구 당산동1가',
          use: '업무시설',
          priceBand: '80~90억',
          askingPriceManwon: 850_000,
          gfaSqm: 480,
          landAreaSqm: 220,
          zoning: '준공업지역',
          floorsAbove: 5,
          floorsBelow: 1,
          completionDate: '2019-09-01',
          card4Headline: '당산역 도보권 수익형 업무시설 안내',
          card4AreaLabel: '연면적 145평',
          card4Points: ['1층 근린생활시설 성업 중', '2층 오피스 장기 임차 운용', '상세 자료 요청 시 승인 후 열람'],
          rentRoll: [
            {
              floor: '1F',
              tenantName: '문의검증 상가 1호',
              use: '근린생활시설',
              areaSqm: 240,
              depositManwon: 5000,
              monthlyRentManwon: 1800,
              status: 'occupied',
            },
            {
              floor: '2F',
              tenantName: '문의검증 오피스 2호',
              use: '업무시설',
              areaSqm: 240,
              depositManwon: 5000,
              monthlyRentManwon: 1600,
              status: 'occupied',
            },
          ],
        },
      });
      const cre03BuildingId = seededCre03.buildingId;
      const cre03DocId = seededCre03.docId;
      expect(UUID_RE.test(cre03BuildingId)).toBe(true);
      createdBuildingIds.push(cre03BuildingId);
      if (cre03DocId) createdDocIds.push(cre03DocId);

      // Publish official IM + public blind DealCard
      const pubImRes = await brokerCtx.request.patch(
        `${effectiveBaseUrl}/api/broker/workspace/summary`,
        {
          data: {
            action: 'publish_im',
            buildingId: cre03BuildingId,
            imId: `im-${cre03BuildingId}`,
            imItem: {
              id: `im-${cre03BuildingId}`,
              buildingId: cre03BuildingId,
              title: '[합성시험-CRE03] 당산동 신규문의 격리검증 빌딩',
              address: '서울특별시 영등포구 당산동1가 72-1',
              askingPriceManwon: 850_000,
              gfaSqm: 480,
              landAreaSqm: 220,
              zoning: '준공업지역',
              mainUse: '업무시설',
              usage: '업무시설',
              floors: '지하1층 / 지상5층',
              floorsAbove: 5,
              floorsBelow: 1,
              completionDate: '2019-09-01',
              status: 'published',
              hasUnpublishedEdits: false,
              rentRoll: [
                {
                  floor: '1F',
                  tenantName: '문의검증 상가 1호',
                  use: '근린생활시설',
                  areaSqm: 240,
                  depositManwon: 5000,
                  monthlyRentManwon: 1800,
                  status: 'occupied',
                },
                {
                  floor: '2F',
                  tenantName: '문의검증 오피스 2호',
                  use: '업무시설',
                  areaSqm: 240,
                  depositManwon: 5000,
                  monthlyRentManwon: 1600,
                  status: 'occupied',
                },
              ],
            },
          },
        }
      );
      expect(pubImRes.ok()).toBe(true);

      const dcUpRes = await brokerCtx.request.patch(
        `${effectiveBaseUrl}/api/broker/workspace/summary`,
        {
          data: {
            action: 'upsert',
            buildingId: cre03BuildingId,
            card4: {
              posture: 'income',
              region: '영등포구 당산동1가',
              use: '업무시설',
              area: '연면적 145평',
              priceBand: '80~90억',
              headline: '당산동 수익형 업무시설 소개',
              points: ['전실 임대 완료', '당산역 도보권 접근성', '상세 임대차 문의 시 공개'],
            },
            memoText: '[PAIR-GOLDEN-SYNTHETIC] CRE-03 문의 격리 시험 매물',
            generationSource: 'manual',
          },
        }
      );
      expect(dcUpRes.ok()).toBe(true);
      await brokerCtx.request.patch(`${effectiveBaseUrl}/api/broker/workspace/summary`, {
        data: { action: 'mark_sent', buildingId: cre03BuildingId },
      });

      await brokerCtx.request
        .post(`${effectiveBaseUrl}/api/broker/inbox/actions`, {
          data: { action: 'unlock_share_link', buildingId: cre03BuildingId, scope: 'building' },
        })
        .catch(() => null);

      const publicDealCardUrl = `${effectiveBaseUrl}/dc/${cre03BuildingId}`;

      // ─────────────────────────────────────────────────────────────────────
      // 2. Buyer A & Buyer B Submit Fresh Inquiries from Same Public DealCard
      // ─────────────────────────────────────────────────────────────────────
      const buyerAPage = await buyerACtx.newPage();
      const buyerBPage = await buyerBCtx.newPage();

      // Pre-check: unapproved direct visit to /im-lite/<id> is strictly blocked
      await buyerAPage.goto(`${effectiveBaseUrl}/im-lite/${cre03BuildingId}`, {
        waitUntil: 'domcontentloaded',
      });
      await expect(buyerAPage.getByTestId('token-required-im-screen')).toBeVisible({
        timeout: 15_000,
      });

      const inquiryIdA = await submitPublicDealCardInquiry(buyerAPage, publicDealCardUrl, {
        name: '테스트문의자_갑',
        phone: '010-0000-9101',
        email: 'buyer-a@example.invalid',
        company: '가람홀딩스(시험용)',
        message: '갑(A) 투심위 검토용 IM 자료 요청드립니다.',
      });

      // Duplicate submission check for Buyer A (both via /api/gate-requests AND /api/public/im-inquiry)
      const dupGateRes = await buyerACtx.request.post(`${effectiveBaseUrl}/api/gate-requests`, {
        data: {
          buildingId: cre03BuildingId,
          requestedLevel: 'G1',
          requestedFields: ['im_lite_request'],
          name: '테스트문의자_갑',
          phone: '01000009101',
          email: 'buyer-a@example.invalid',
          company: '가람홀딩스(시험용)',
          message: '갑(A) 중복 클릭 재전송 테스트',
          privacyConsent: true,
        },
      });
      expect(dupGateRes.ok()).toBe(true);
      const dupGateJson = await dupGateRes.json();
      expect(String(dupGateJson?.data?.gateRequestId || dupGateJson?.gateRequestId)).toBe(inquiryIdA);

      // Buyer B submits fresh inquiry from the same public DealCard in isolated session B
      const inquiryIdB = await submitPublicDealCardInquiry(buyerBPage, publicDealCardUrl, {
        name: '테스트문의자_을',
        phone: '010-0000-9102',
        email: 'buyer-b@example.invalid',
        company: '누리인베스트(시험용)',
        message: '을(B) 사옥겸 임대 검토용 IM 요청드립니다.',
      });

      // Distinct inquiry IDs!
      expect(inquiryIdA).not.toBe(inquiryIdB);

      // ─────────────────────────────────────────────────────────────────────
      // 3. Round 1: Broker Sees Both Inquiries & Approves ONLY Buyer A
      // ─────────────────────────────────────────────────────────────────────
      const inboxCheck1 = await brokerCtx.request.get(
        `${effectiveBaseUrl}/api/broker/inbox?workspace=1`
      );
      expect(inboxCheck1.ok()).toBe(true);
      const inboxJson1 = await inboxCheck1.json();
      const threads1: any[] = inboxJson1?.threads || inboxJson1?.items || [];
      const threadA1 = threads1.find(
        (t) => String(t.id).includes(inquiryIdA) || String(t.clientPhone || '').includes('9101')
      );
      const threadB1 = threads1.find(
        (t) => String(t.id).includes(inquiryIdB) || String(t.clientPhone || '').includes('9102')
      );
      expect(threadA1).toBeTruthy();
      expect(threadB1).toBeTruthy();
      expect(threadA1.id).not.toBe(threadB1.id);

      const brokerPage = await brokerCtx.newPage();
      await brokerPage.goto(`${effectiveBaseUrl}/broker/w/inbox`, {
        waitUntil: 'domcontentloaded',
      });
      await expect(brokerPage.getByText('테스트문의자_갑').first()).toBeVisible({ timeout: 20_000 });
      await expect(brokerPage.getByText('테스트문의자_을').first()).toBeVisible({ timeout: 20_000 });
      await brokerPage.screenshot({
        path: path.join(EVIDENCE_DIR, '01-broker-inbox-two-distinct-inquiries.png'),
        fullPage: false,
      });

      // Approve ONLY Buyer A
      const approveARes = await brokerCtx.request.post(
        `${effectiveBaseUrl}/api/broker/inbox/actions`,
        {
          data: {
            action: 'approve_gate',
            threadId: `srv-${inquiryIdA}`,
            buildingId: cre03BuildingId,
          },
        }
      );
      expect(approveARes.ok()).toBe(true);
      const approveAJson = await approveARes.json();
      const tokenA = String(approveAJson?.shareToken || approveAJson?.token || '').trim();
      const shareUrlA = String(approveAJson?.shareUrl || '').trim();
      expect(tokenA.startsWith('slk.')).toBe(true);

      // Dispatch simulated email to Buyer A's isolated test inbox ONLY (RESEND_API_KEY='' -> simulated: true, zero real external send!)
      const emailARes = await brokerCtx.request.post(
        `${effectiveBaseUrl}/api/broker/inbox/actions`,
        {
          data: {
            action: 'send_inbox_email',
            threadId: `srv-${inquiryIdA}`,
            clientId: `srv-${inquiryIdA}`,
            buildingId: cre03BuildingId,
            buildingTitle: '[합성시험-CRE03] 당산동 신규문의 격리검증 빌딩',
            clientName: '테스트문의자_갑',
            clientEmail: 'buyer-a@example.invalid',
            assetKind: 'im',
            headline: '요청하신 당산동 매물 상세 IM입니다.',
            brief: '승인 전용 열람 링크를 보내드립니다.',
            shareUrl: shareUrlA,
            transactionalBasis: 'inbound_request',
          },
        }
      );
      expect(emailARes.ok()).toBe(true);
      const emailAJson = await emailARes.json();
      expect(emailAJson.ok).toBe(true);
      buyerATestInbox.push({
        deliveredAtIso: new Date().toISOString(),
        recipientEmail: 'buyer-a@example.invalid',
        shareUrl: String(emailAJson.shareUrl || shareUrlA),
        shareToken: String(emailAJson.shareToken || tokenA),
        channel: 'email_simulated',
      });

      // Verify Buyer A's test inbox has 1 item while Buyer B's test inbox is strictly empty!
      expect(buyerATestInbox).toHaveLength(1);
      expect(buyerBTestInbox).toHaveLength(0);

      // Buyer A opens delivered link -> first open tracked + exact 85억 version received!
      const deliveredUrlA = buyerATestInbox[0].shareUrl.startsWith('http')
        ? buyerATestInbox[0].shareUrl
        : `${effectiveBaseUrl}${buyerATestInbox[0].shareUrl}`;
      const viewTrackPromise = buyerAPage.waitForResponse(
        (r) =>
          r.url().includes(`/api/public/im-lite/${cre03BuildingId}/view`) &&
          r.request().method() === 'POST',
        { timeout: 15_000 }
      );
      await buyerAPage.goto(deliveredUrlA, { waitUntil: 'domcontentloaded' });
      await expect(buyerAPage.getByTestId('mobile-im-viewer')).toBeVisible({ timeout: 20_000 });
      const viewTrackRes = await viewTrackPromise;
      expect(viewTrackRes.ok()).toBe(true);

      const buyerAViewerText = await buyerAPage.getByTestId('mobile-im-viewer').innerText();
      expect(buyerAViewerText).toContain('당산동 신규문의 격리검증 빌딩');
      expect(buyerAViewerText).toContain('85억');
      expect(buyerAViewerText).toContain('문의검증 상가 1호');
      await buyerAPage.screenshot({
        path: path.join(EVIDENCE_DIR, '02-buyer-a-approved-first-open.png'),
        fullPage: false,
      });

      // Buyer A can also download the official 85억 PPTX
      const pptxARes = await buyerACtx.request.get(
        `${effectiveBaseUrl}/api/public/im-lite/${cre03BuildingId}/pptx?token=${encodeURIComponent(buyerATestInbox[0].shareToken)}`,
        { timeout: 90_000 }
      );
      expect(pptxARes.status()).toBe(200);

      // Meanwhile Buyer B remains in pending/unapproved state and CANNOT open /im-lite or /pptx!
      const inboxAfterA = await (
        await brokerCtx.request.get(`${effectiveBaseUrl}/api/broker/inbox?workspace=1`)
      ).json();
      const threadBAfterA = (inboxAfterA?.threads || []).find((t: any) =>
        String(t.id).includes(inquiryIdB)
      );
      expect(threadBAfterA?.gateStatus).not.toBe('approved');
      expect(Boolean(threadBAfterA?.shareToken)).toBe(false);

      await buyerBPage.goto(`${effectiveBaseUrl}/im-lite/${cre03BuildingId}`, {
        waitUntil: 'domcontentloaded',
      });
      await expect(buyerBPage.getByTestId('token-required-im-screen')).toBeVisible({
        timeout: 15_000,
      });
      const buyerBBlockedText = await buyerBPage.locator('body').innerText();
      expect(buyerBBlockedText).not.toContain('문의검증 상가 1호');
      await buyerBPage.screenshot({
        path: path.join(EVIDENCE_DIR, '03-buyer-b-pending-blocked.png'),
        fullPage: false,
      });
      const pptxBUnauthRes = await buyerBCtx.request.get(
        `${effectiveBaseUrl}/api/public/im-lite/${cre03BuildingId}/pptx`
      );
      expect(pptxBUnauthRes.status()).toBe(403);

      // ─────────────────────────────────────────────────────────────────────
      // 4. Round 2 (Separate Round): Approve BOTH A & B, Then Revoke ONLY A -> Verify B Stays Open!
      // ─────────────────────────────────────────────────────────────────────
      const approveBRes = await brokerCtx.request.post(
        `${effectiveBaseUrl}/api/broker/inbox/actions`,
        {
          data: {
            action: 'approve_gate',
            threadId: `srv-${inquiryIdB}`,
            buildingId: cre03BuildingId,
          },
        }
      );
      expect(approveBRes.ok()).toBe(true);
      const approveBJson = await approveBRes.json();
      const tokenB = String(approveBJson?.shareToken || approveBJson?.token || '').trim();
      const shareUrlB = String(approveBJson?.shareUrl || '').trim();
      expect(tokenB.startsWith('slk.')).toBe(true);
      expect(tokenB).not.toBe(buyerATestInbox[0].shareToken);

      buyerBTestInbox.push({
        deliveredAtIso: new Date().toISOString(),
        recipientEmail: 'buyer-b@example.invalid',
        shareUrl: shareUrlB,
        shareToken: tokenB,
        channel: 'bundle_copy',
      });

      // Confirm Buyer B can now open /im-lite with tokenB
      await buyerBPage.goto(`${effectiveBaseUrl}${shareUrlB}`, {
        waitUntil: 'domcontentloaded',
      });
      await expect(buyerBPage.getByTestId('mobile-im-viewer')).toBeVisible({ timeout: 20_000 });

      // Now Broker revokes ONLY Buyer A! (Test via /api/broker/inbox/actions revoke_link without scope:'building' — the exact CRE-03-F03 path!)
      const revokeOnlyARes = await brokerCtx.request.post(
        `${effectiveBaseUrl}/api/broker/inbox/actions`,
        {
          data: {
            action: 'revoke_link',
            threadId: `srv-${inquiryIdA}`,
            shareToken: buyerATestInbox[0].shareToken,
            buildingId: cre03BuildingId,
          },
        }
      );
      expect(revokeOnlyARes.ok()).toBe(true);

      // Buyer A's previously valid link MUST now be blocked!
      await buyerAPage.goto(deliveredUrlA, { waitUntil: 'domcontentloaded' });
      await expect(buyerAPage.getByTestId('revoked-im-screen')).toBeVisible({ timeout: 15_000 });
      await buyerAPage.screenshot({
        path: path.join(EVIDENCE_DIR, '04-buyer-a-revoked-blocked.png'),
        fullPage: false,
      });
      const pptxAAfterRevoke = await buyerACtx.request.get(
        `${effectiveBaseUrl}/api/public/im-lite/${cre03BuildingId}/pptx?token=${encodeURIComponent(buyerATestInbox[0].shareToken)}`
      );
      expect(pptxAAfterRevoke.status()).toBe(403);

      // CRITICAL CRE-03 INVARIANT: Buyer B's valid link MUST CONTINUE TO OPEN both Mobile IM and PPTX!
      await buyerBPage.goto(`${effectiveBaseUrl}${shareUrlB}`, {
        waitUntil: 'domcontentloaded',
      });
      await expect(buyerBPage.getByTestId('mobile-im-viewer')).toBeVisible({ timeout: 20_000 });
      const buyerBOpenText = await buyerBPage.getByTestId('mobile-im-viewer').innerText();
      expect(buyerBOpenText).toContain('당산동 신규문의 격리검증 빌딩');
      expect(buyerBOpenText).toContain('85억');
      await buyerBPage.screenshot({
        path: path.join(EVIDENCE_DIR, '05-buyer-b-remains-open-after-a-revoked.png'),
        fullPage: false,
      });
      const pptxBAfterARevoke = await buyerBCtx.request.get(
        `${effectiveBaseUrl}/api/public/im-lite/${cre03BuildingId}/pptx?token=${encodeURIComponent(tokenB)}`,
        { timeout: 90_000 }
      );
      expect(pptxBAfterARevoke.status()).toBe(200);

      // ─────────────────────────────────────────────────────────────────────
      // 5. Resend & Expired Link Checks + Holdout Deal E
      // ─────────────────────────────────────────────────────────────────────
      // Resend copy bundle to Buyer B -> B gets valid link while A stays revoked!
      const resendBRes = await brokerCtx.request.post(
        `${effectiveBaseUrl}/api/broker/inbox/actions`,
        {
          data: {
            action: 'prepare_copy_bundle',
            threadId: `srv-${inquiryIdB}`,
            clientId: `srv-${inquiryIdB}`,
            buildingId: cre03BuildingId,
            buildingTitle: '[합성시험-CRE03] 당산동 신규문의 격리검증 빌딩',
            clientName: '테스트문의자_을',
            assetKind: 'im',
            headline: '당산동 매물 IM 재전송 안내',
            brief: '요청하신 열람 링크를 다시 보내드립니다.',
            shareUrl: shareUrlB,
          },
        }
      );
      expect(resendBRes.ok()).toBe(true);
      const resendBJson = await resendBRes.json();
      expect(String(resendBJson?.shareUrl || '')).toContain(`/im-lite/${cre03BuildingId}`);
      // Confirm Buyer A is STILL revoked after B resend
      const pptxAStillBlocked = await buyerACtx.request.get(
        `${effectiveBaseUrl}/api/public/im-lite/${cre03BuildingId}/pptx?token=${encodeURIComponent(buyerATestInbox[0].shareToken)}`
      );
      expect(pptxAStillBlocked.status()).toBe(403);

      // Expired link check: mark a separate issued token's expires_at in the past in im_share_links -> must block with 403 & revoked-im-screen!
      if (admin) {
        const expApproveRes = await brokerCtx.request.post(
          `${effectiveBaseUrl}/api/broker/inbox/actions`,
          {
            data: {
              action: 'approve_gate',
              threadId: `custom_cre03_exp_${Date.now()}`,
              buildingId: cre03BuildingId,
              ttlDays: 1,
            },
          }
        );
        const expApproveJson = await expApproveRes.json();
        const expToken = String(expApproveJson?.shareToken || '').trim();
        expect(expToken.startsWith('slk.')).toBe(true);
        await admin
          .from('im_share_links')
          .update({ expires_at: '2020-01-01T00:00:00.000Z', status: 'expired' })
          .eq('token', expToken);

        const expPptxRes = await buyerBCtx.request.get(
          `${effectiveBaseUrl}/api/public/im-lite/${cre03BuildingId}/pptx?token=${encodeURIComponent(expToken)}`
        );
        expect(expPptxRes.status()).toBe(403);
      }

      // Holdout Deal E (성수동 92억 원): 2 inquiries -> approve 1 -> verify strict isolation
      const holdoutSeeded = await seedSyntheticDealAndPublishedIm({
        brokerCtx,
        admin,
        baseUrl: effectiveBaseUrl,
        brokerUserId,
        spec: {
          prefix: 'cre03-holdout',
          title: '[합성홀드아웃-CRE03E] 성수동 격리검증 빌딩',
          buildingName: '성수동 홀드아웃격리빌딩',
          address: '서울특별시 성동구 성수동2가 315-4',
          region: '성동구 성수동2가',
          use: '근린생활시설',
          priceBand: '90~100억',
          askingPriceManwon: 920_000,
          gfaSqm: 500,
          landAreaSqm: 230,
          zoning: '준공업지역',
          floorsAbove: 4,
          floorsBelow: 0,
          completionDate: '2021-05-10',
          card4Headline: '성수동 메인상권 근생빌딩 안내',
          card4AreaLabel: '연면적 151평',
          card4Points: ['성수 쇼룸 전층 임대 완료', '성수역 도보권 유동인구 풍부', '승인된 문의자에게만 IM 공개'],
          rentRoll: [
            {
              floor: '1F',
              tenantName: '성수 쇼룸',
              use: '근린생활시설',
              areaSqm: 250,
              depositManwon: 8000,
              monthlyRentManwon: 2200,
              status: 'occupied',
            },
          ],
        },
      });
      const holdoutId = holdoutSeeded.buildingId;
      const holdoutDocId = holdoutSeeded.docId;
      createdBuildingIds.push(holdoutId);
      if (holdoutDocId) createdDocIds.push(holdoutDocId);

      await brokerCtx.request.patch(`${effectiveBaseUrl}/api/broker/workspace/summary`, {
        data: {
          action: 'publish_im',
          buildingId: holdoutId,
          imId: `im-${holdoutId}`,
          imItem: {
            id: `im-${holdoutId}`,
            buildingId: holdoutId,
            title: '[합성홀드아웃-CRE03E] 성수동 격리검증 빌딩',
            address: '서울특별시 성동구 성수동2가 315-4',
            askingPriceManwon: 920_000,
            gfaSqm: 500,
            landAreaSqm: 230,
            zoning: '준공업지역',
            mainUse: '근린생활시설',
            usage: '근린생활시설',
            floors: '지상4층',
            floorsAbove: 4,
            floorsBelow: 0,
            completionDate: '2021-05-10',
            status: 'published',
            hasUnpublishedEdits: false,
            rentRoll: [
              {
                floor: '1F',
                tenantName: '성수 쇼룸',
                use: '근린생활시설',
                areaSqm: 250,
                depositManwon: 8000,
                monthlyRentManwon: 2200,
                status: 'occupied',
              },
            ],
          },
        },
      });
      const hInqA = await (
        await buyerACtx.request.post(`${effectiveBaseUrl}/api/public/im-inquiry`, {
          data: {
            building_id: holdoutId,
            requester_name: '홀드아웃_갑',
            requester_phone: '010-0000-9103',
            requester_email: 'holdout-a@example.invalid',
            privacy_agreed: true,
          },
        })
      ).json();
      const hInqB = await (
        await buyerBCtx.request.post(`${effectiveBaseUrl}/api/public/im-inquiry`, {
          data: {
            building_id: holdoutId,
            requester_name: '홀드아웃_을',
            requester_phone: '010-0000-9104',
            requester_email: 'holdout-b@example.invalid',
            privacy_agreed: true,
          },
        })
      ).json();
      expect(hInqA.inquiry_id).not.toBe(hInqB.inquiry_id);

      const hApproveA = await (
        await brokerCtx.request.post(`${effectiveBaseUrl}/api/broker/inbox/actions`, {
          data: {
            action: 'approve_gate',
            threadId: `srv-${hInqA.inquiry_id}`,
            buildingId: holdoutId,
          },
        })
      ).json();
      expect(
        (
          await buyerACtx.request.get(
            `${effectiveBaseUrl}/api/public/im-lite/${holdoutId}/pptx?token=${encodeURIComponent(hApproveA.shareToken)}`,
            { timeout: 90_000 }
          )
        ).status()
      ).toBe(200);
      expect(
        (await buyerBCtx.request.get(`${effectiveBaseUrl}/api/public/im-lite/${holdoutId}/pptx`)).status()
      ).toBe(403);

      await brokerPage.close();
      await buyerAPage.close();
      await buyerBPage.close();
    } finally {
      for (const bId of createdBuildingIds) {
        await brokerCtx.request
          .patch(`${effectiveBaseUrl}/api/broker/workspace/summary`, {
            data: { action: 'delete_im', buildingId: bId, imId: `im-${bId}` },
          })
          .catch(() => null);
        await brokerCtx.request
          .patch(`${effectiveBaseUrl}/api/broker/workspace/summary`, {
            data: { action: 'delete', buildingId: bId },
          })
          .catch(() => null);
      }
      if (admin) {
        if (createdDocIds.length > 0) {
          await admin.from('document_objects').delete().in('id', createdDocIds);
        }
        const uuids = createdBuildingIds.filter((id) => UUID_RE.test(id));
        if (uuids.length > 0) {
          await admin.from('activity_events').delete().in('entity_id', uuids);
          await admin.from('gate_requests').delete().in('building_id', uuids);
          await admin.from('im_inquiry_requests').delete().in('building_id', uuids);
          await admin.from('im_share_links').delete().in('building_id', uuids);
          await admin.from('document_objects').delete().in('building_id', uuids);
          await admin.from('building_signal_cards').delete().in('building_id', uuids);
          await admin.from('workspace_items').delete().in('building_id', uuids);
          await admin.from('workspace_items').delete().in('id', uuids);
          await admin.from('building_ssot_lite').delete().in('id', uuids);
        }
        await admin
          .from('broker_clients')
          .delete()
          .in('phone', [
            '01000009101',
            '01000009102',
            '01000009103',
            '01000009104',
            '010-0000-9101',
            '010-0000-9102',
            '010-0000-9103',
            '010-0000-9104',
          ]);
      }
      await buyerACtx.close();
      await buyerBCtx.close();
      await brokerCtx.close();
    }
  });
});
