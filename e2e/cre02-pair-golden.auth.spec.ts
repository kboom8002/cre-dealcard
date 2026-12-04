import { expect, test, type BrowserContext } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import JSZip from 'jszip';
import { seedSyntheticDealAndPublishedIm } from './helpers/seed-synthetic-im';

const AUTH_FILE = path.resolve(process.cwd(), 'e2e/.auth/user.json');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EVIDENCE_DIR =
  'C:/Users/User/.gemini/antigravity/brain/41084e67-408e-423c-955d-c4217056806a/evidence/cre02';

function powerShellSha256(filePath: string): string {
  const winPath = path.resolve(filePath);
  const out = execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      `(Get-FileHash -Algorithm SHA256 -LiteralPath '${winPath.replace(/'/g, "''")}').Hash`,
    ],
    { encoding: 'utf8' }
  );
  return out.trim().toUpperCase();
}

async function extractPptxSlideTexts(pptxBuf: Buffer): Promise<{
  slideCount: number;
  fullText: string;
}> {
  const zip = await JSZip.loadAsync(pptxBuf);
  const names = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    .sort((a, b) => parseInt(a.match(/(\d+)/)![1], 10) - parseInt(b.match(/(\d+)/)![1], 10));
  const texts: string[] = [];
  for (const name of names) {
    const xml = await zip.files[name].async('string');
    const clean = xml
      .replace(/<\/a:p>/g, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/[ \t]+/g, ' ')
      .trim();
    texts.push(clean);
  }
  return { slideCount: names.length, fullText: texts.join('\n---\n') };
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

test.describe('CRE-02 Golden-Run & Gap-Immunize (CRE-02-RUN-04)', () => {
  test.setTimeout(240_000);

  test('verifies approved .pptx SHA-256 byte identity (Get-FileHash), 100억 6.0%/4.8% vs 120억 5.0%/4.0% unapproved draft isolation across PPTX/Mobile IM/PDF/DealCard, 0원≠미확인≠비공개, and Holdout Property D', async ({
    browser,
    baseURL,
  }) => {
    const effectiveBaseUrl = (baseURL || 'http://localhost:3000').replace(/\/+$/, '');
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });

    const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const admin =
      sbUrl && sbKey ? createClient(sbUrl, sbKey, { auth: { persistSession: false } }) : null;

    const brokerCtx = await browser.newContext({
      baseURL: effectiveBaseUrl,
      storageState: AUTH_FILE,
      viewport: { width: 1440, height: 900 },
      locale: 'ko-KR',
      extraHTTPHeaders: { 'x-playwright-test': 'true' },
    });
    const buyerCtx = await browser.newContext({
      baseURL: effectiveBaseUrl,
      storageState: { cookies: [], origins: [] },
      viewport: { width: 390, height: 844 },
      locale: 'ko-KR',
      extraHTTPHeaders: { 'x-playwright-test': 'true' },
    });
    expect(await buyerCtx.cookies()).toHaveLength(0);

    const createdBuildingIds: string[] = [];
    const createdDocIds: string[] = [];

    try {
      await ensureStatutoryProfile(brokerCtx, effectiveBaseUrl);
      const profRes = await brokerCtx.request.get(`${effectiveBaseUrl}/api/broker/profile`);
      const profJson = await profRes.json();
      const brokerUserId = String(profJson?.data?.id || profJson?.data?.broker?.user_id || '').trim();

      // ─────────────────────────────────────────────────────────────────────
      // 1. Seed & Approve CRE-02 Official 100억 IM (Gross 6.0%, NOI 4.8억 -> Cap 4.8%, Deposit 0원)
      // ─────────────────────────────────────────────────────────────────────
      const approvedAtIso = '2026-12-04T00:00:00.000Z';
      const asOfDateStr = '2026-12-04';
      const docno = 'IM-CRE02A-V1';

      const seededCre02 = await seedSyntheticDealAndPublishedIm({
        brokerCtx,
        admin,
        baseUrl: effectiveBaseUrl,
        brokerUserId,
        spec: {
          prefix: 'cre02-main',
          title: '[합성시험-CRE02] 동교동 기준빌딩 투자설명서',
          buildingName: '동교동 합성기준빌딩',
          address: '서울특별시 마포구 동교동 189-6',
          region: '마포구 동교동',
          use: '업무시설',
          priceBand: '100~120억',
          askingPriceManwon: 1_000_000,
          noiManwon: 48_000,
          gfaSqm: 520,
          landAreaSqm: 240,
          zoning: '제2종일반주거지역',
          floorsAbove: 5,
          floorsBelow: 1,
          completionDate: '2018-06-15',
          approvedAtIso,
          asOfDate: asOfDateStr,
          docno,
          card4Headline: '동교동 수익형 업무시설 안내',
          card4AreaLabel: '연면적 157평',
          card4Points: ['전실 임대 운용 중', '역세권 도보 접근성 우수', '상세 임대차 내역 문의 시 공개'],
          rentRoll: [
            {
              floor: '1F',
              tenantName: '합성 리테일 A',
              use: '근린생활시설',
              areaSqm: 260,
              depositManwon: 0,
              monthlyRentManwon: 2500,
              status: 'occupied',
            },
            {
              floor: '2F',
              tenantName: '합성 오피스 B',
              use: '업무시설',
              areaSqm: 260,
              depositManwon: 0,
              monthlyRentManwon: 2500,
              status: 'occupied',
            },
          ],
        },
      });
      const cre02BuildingId = seededCre02.buildingId;
      const cre02DocId = seededCre02.docId;
      expect(UUID_RE.test(cre02BuildingId)).toBe(true);
      createdBuildingIds.push(cre02BuildingId);
      if (cre02DocId) createdDocIds.push(cre02DocId);

      // Stamp deterministic approved_at, as_of_date, docno onto document_objects BEFORE publish_im
      if (admin && cre02DocId && UUID_RE.test(cre02DocId)) {
        const { data: docRow } = await admin
          .from('document_objects')
          .select('id, body')
          .eq('id', cre02DocId)
          .maybeSingle();
        if (docRow?.body && typeof docRow.body === 'object') {
          await admin
            .from('document_objects')
            .update({
              status: 'published',
              body: {
                ...(docRow.body as Record<string, unknown>),
                docno,
                approval_version: 'v1.0-approved',
                approved_at: approvedAtIso,
                as_of_date: asOfDateStr,
                ssot_summary: {
                  ...((docRow.body as Record<string, any>).ssot_summary || {}),
                  as_of_date: asOfDateStr,
                },
              },
              updated_at: approvedAtIso,
            })
            .eq('id', cre02DocId);
        }
      }

      // Officially publish via workspace summary action: 'publish_im' WITH explicit noiManwon: 48_000 (4.8억 -> 4.8% Cap Rate, NO post-patch workaround!)
      const pubRes = await brokerCtx.request.patch(`${effectiveBaseUrl}/api/broker/workspace/summary`, {
        data: {
          action: 'publish_im',
          buildingId: cre02BuildingId,
          imId: `im-${cre02BuildingId}`,
          imItem: {
            id: `im-${cre02BuildingId}`,
            buildingId: cre02BuildingId,
            title: '[합성시험-CRE02] 동교동 기준빌딩 투자설명서',
            address: '서울특별시 마포구 동교동 189-6',
            askingPriceManwon: 1_000_000,
            noiManwon: 48_000,
            gfaSqm: 520,
            landAreaSqm: 240,
            zoning: '제2종일반주거지역',
            mainUse: '업무시설',
            usage: '업무시설',
            floors: '지하1층 / 지상5층',
            floorsAbove: 5,
            floorsBelow: 1,
            completionDate: '2018-06-15',
            status: 'published',
            hasUnpublishedEdits: false,
            rentRoll: [
              {
                floor: '1F',
                tenantName: '합성 리테일 A',
                use: '근린생활시설',
                areaSqm: 260,
                depositManwon: 0,
                monthlyRentManwon: 2500,
                status: 'occupied',
              },
              {
                floor: '2F',
                tenantName: '합성 오피스 B',
                use: '업무시설',
                areaSqm: 260,
                depositManwon: 0,
                monthlyRentManwon: 2500,
                status: 'occupied',
              },
            ],
          },
        },
      });
      expect(pubRes.ok()).toBe(true);

      // Publish companion blind DealCard so /dc/<id> can be inspected for blind policy vs exact numbers
      const dcUpRes = await brokerCtx.request.patch(`${effectiveBaseUrl}/api/broker/workspace/summary`, {
        data: {
          action: 'upsert',
          buildingId: cre02BuildingId,
          card4: {
            posture: 'income',
            region: '마포구 동교동',
            use: '업무시설',
            area: '연면적 157평',
            priceBand: '100~120억',
            headline: '동교동 수익형 업무시설 안내',
            points: ['전실 임대 운용 중', '역세권 도보 접근성 우수', '상세 임대차 내역 문의 시 공개'],
          },
          memoText: '[PAIR-GOLDEN-SYNTHETIC] CRE-02 공개 블라인드 딜카드',
          generationSource: 'manual',
        },
      });
      expect(dcUpRes.ok()).toBe(true);
      const dcSentRes = await brokerCtx.request.patch(`${effectiveBaseUrl}/api/broker/workspace/summary`, {
        data: {
          action: 'mark_sent',
          buildingId: cre02BuildingId,
        },
      });
      expect(dcSentRes.ok()).toBe(true);

      // Ensure building share link is unlocked and issue approved recipient share token
      await brokerCtx.request
        .post(`${effectiveBaseUrl}/api/broker/inbox/actions`, {
          data: { action: 'unlock_share_link', buildingId: cre02BuildingId, scope: 'building' },
        })
        .catch(() => null);

      const tokRes = await brokerCtx.request.post(`${effectiveBaseUrl}/api/broker/inbox/actions`, {
        data: {
          action: 'approve_gate',
          buildingId: cre02BuildingId,
          threadId: `custom_cre02_e2e_${Date.now()}`,
          recipientId: 'cre02-e2e-buyer',
          ttlDays: 7,
        },
      });
      expect(tokRes.ok()).toBe(true);
      const tokJson = await tokRes.json();
      const shareToken = String(tokJson?.shareToken || tokJson?.token || '').trim();
      expect(shareToken.startsWith('slk.')).toBe(true);

      // Archive Broker's Official 100억 Reference .pptx BEFORE any 120억 draft edit!
      const brokerRefRes = await brokerCtx.request.get(
        `${effectiveBaseUrl}/api/public/im-lite/${encodeURIComponent(cre02BuildingId)}/pptx?token=${encodeURIComponent(shareToken)}`,
        { timeout: 90_000 }
      );
      expect(brokerRefRes.ok()).toBe(true);
      const brokerRefBuf = Buffer.from(await brokerRefRes.body());
      const brokerRefPath = path.join(EVIDENCE_DIR, 'broker-approved-100b.pptx');
      fs.writeFileSync(brokerRefPath, brokerRefBuf);

      // Wait > 2.1s across ZIP DOS 2-second boundary before Broker edits 120억 draft & Buyer downloads!
      await new Promise((r) => setTimeout(r, 2150));

      // ─────────────────────────────────────────────────────────────────────
      // 2. Broker Saves Unapproved 120억 Draft (5.0% Gross / 4.0% NOI Cap Rate)
      // ─────────────────────────────────────────────────────────────────────
      const draftSaveRes = await brokerCtx.request.patch(`${effectiveBaseUrl}/api/broker/workspace/summary`, {
        data: {
          action: 'upsert_im',
          buildingId: cre02BuildingId,
          imId: `im-${cre02BuildingId}`,
          imItem: {
            id: `im-${cre02BuildingId}`,
            buildingId: cre02BuildingId,
            title: '[합성시험-CRE02] 동교동 기준빌딩 투자설명서',
            address: '서울특별시 마포구 동교동 189-6',
            askingPriceManwon: 1_200_000, // 120억 미승인 초안 (NOI 4.8억은 자동 보존되어 5.0% / 4.0% 산출!)
            gfaSqm: 520,
            landAreaSqm: 240,
            zoning: '제2종일반주거지역',
            mainUse: '업무시설',
            usage: '업무시설',
            floors: '지하1층 / 지상5층',
            floorsAbove: 5,
            floorsBelow: 1,
            completionDate: '2018-06-15',
            status: 'draft',
            hasUnpublishedEdits: true,
            rentRoll: [
              {
                floor: '1F',
                tenantName: '합성 리테일 A',
                use: '근린생활시설',
                areaSqm: 260,
                depositManwon: 0,
                monthlyRentManwon: 2500,
                status: 'occupied',
              },
              {
                floor: '2F',
                tenantName: '합성 오피스 B',
                use: '업무시설',
                areaSqm: 260,
                depositManwon: 0,
                monthlyRentManwon: 2500,
                status: 'occupied',
              },
            ],
          },
        },
      });
      expect(draftSaveRes.ok()).toBe(true);

      // Verify Broker Summary API holds 120억 (5.0% / 4.0%) in draft while published stays 100억
      const sumRes = await brokerCtx.request.get(`${effectiveBaseUrl}/api/broker/workspace/summary`);
      expect(sumRes.ok()).toBe(true);
      const sumJson = await sumRes.json();
      const brokerImRow = (sumJson?.ims || []).find(
        (im: any) => im.buildingId === cre02BuildingId || im.id === `im-${cre02BuildingId}`
      );
      expect(brokerImRow).toBeTruthy();
      expect(brokerImRow.askingPriceManwon).toBe(1_200_000);
      expect(brokerImRow.grossYieldPct).toBe(5.0);
      expect(brokerImRow.capRatePct).toBe(4.0);
      expect(brokerImRow.hasUnpublishedEdits).toBe(true);

      const brokerPage = await brokerCtx.newPage();
      await brokerPage.goto(`${effectiveBaseUrl}/broker/w/im?buildingId=${cre02BuildingId}`, {
        waitUntil: 'domcontentloaded',
      });
      await brokerPage.waitForTimeout(1500);
      await brokerPage.screenshot({
        path: path.join(EVIDENCE_DIR, '01-broker-unapproved-120b-draft.png'),
        fullPage: false,
      });
      await brokerPage.close();

      // ─────────────────────────────────────────────────────────────────────
      // 3. Cookie-less Independent Buyer Downloads PPTX & Verifies Exact SHA-256 + Direct Slide Text
      // ─────────────────────────────────────────────────────────────────────
      const buyerPptxRes = await buyerCtx.request.get(
        `${effectiveBaseUrl}/api/public/im-lite/${encodeURIComponent(cre02BuildingId)}/pptx?token=${encodeURIComponent(shareToken)}`,
        { timeout: 90_000 }
      );
      expect(buyerPptxRes.status()).toBe(200);
      const buyerPptxBuf = Buffer.from(await buyerPptxRes.body());
      const buyerPptxPath = path.join(EVIDENCE_DIR, 'buyer-downloaded-after-120b-draft.pptx');
      fs.writeFileSync(buyerPptxPath, buyerPptxBuf);

      // Real Windows PowerShell Get-FileHash -Algorithm SHA256 byte-for-byte comparison!
      const brokerSha256 = powerShellSha256(brokerRefPath);
      const buyerSha256 = powerShellSha256(buyerPptxPath);
      expect(brokerSha256).toMatch(/^[0-9A-F]{64}$/);
      expect(buyerSha256).toBe(brokerSha256);

      // Directly open the downloaded .pptx and read property name, approved version, as-of date, price, deposit 0원, and both ratios (6.0% & 4.8%)
      const parsedPptx = await extractPptxSlideTexts(buyerPptxBuf);
      expect(parsedPptx.slideCount).toBeGreaterThanOrEqual(8);
      expect(parsedPptx.fullText).toContain('동교동');
      expect(parsedPptx.fullText).toContain(docno);
      expect(parsedPptx.fullText).toContain('2026.12.04');
      expect(parsedPptx.fullText).toMatch(/100(?:\.0)?억/);
      expect(parsedPptx.fullText).toContain('0원');
      expect(parsedPptx.fullText).toMatch(/6\.00?%/);
      expect(parsedPptx.fullText).toMatch(/4\.80?%/);
      // Zero leak of unapproved 120억 draft!
      expect(parsedPptx.fullText).not.toMatch(/120(?:\.0)?억/);
      expect(parsedPptx.fullText).not.toContain('5.00%');
      expect(parsedPptx.fullText).not.toContain('4.00%');

      // ─────────────────────────────────────────────────────────────────────
      // 4. Buyer Opens Mobile IM (/im-lite/<id>?token=...), Printable HTML/PDF, Blind DealCard & Counterexample
      // ─────────────────────────────────────────────────────────────────────
      const buyerPage = await buyerCtx.newPage();
      await buyerPage.goto(
        `${effectiveBaseUrl}/im-lite/${cre02BuildingId}?token=${encodeURIComponent(shareToken)}`,
        { waitUntil: 'domcontentloaded' }
      );
      await expect(buyerPage.getByTestId('mobile-im-viewer')).toBeVisible({ timeout: 20_000 });
      const viewerText = (await buyerPage.getByTestId('mobile-im-viewer').innerText()) || '';
      expect(viewerText).toContain('100억');
      expect(viewerText).not.toContain('120억');
      expect(viewerText).toContain('60,000만 원');
      expect(viewerText).toContain('48,000만 원');
      expect(viewerText).toContain('6.00%');
      expect(viewerText).toContain('4.80%');
      await expect(buyerPage.getByTestId('mobile-im-deposit-summary-row')).toContainText('0원');
      await expect(buyerPage.getByTestId('mobile-im-deposit-summary-row')).not.toContainText('미확인');
      await buyerPage.screenshot({
        path: path.join(EVIDENCE_DIR, '02-buyer-mobile-im-100b.png'),
        fullPage: false,
      });

      // Printable HTML / PDF export check
      await buyerPage.goto(
        `${effectiveBaseUrl}/api/public/im-lite/${cre02BuildingId}/export?token=${encodeURIComponent(shareToken)}`,
        { waitUntil: 'domcontentloaded' }
      );
      const exportHtmlText = (await buyerPage.locator('body').innerText()) || '';
      expect(exportHtmlText).toContain('100억 원');
      expect(exportHtmlText).not.toContain('120억');
      expect(exportHtmlText).not.toContain('120~140억');
      expect(exportHtmlText).toContain('6.0%');
      expect(exportHtmlText).toContain('4.8%');
      expect(exportHtmlText).toContain('0원');
      const pdfPath = path.join(EVIDENCE_DIR, 'buyer-printable-export.pdf');
      const pdfBytes = await buyerPage.pdf({ path: pdfPath, format: 'A4' });
      expect(pdfBytes.subarray(0, 5).toString('ascii')).toBe('%PDF-');
      expect(pdfBytes.length).toBeGreaterThan(10_000);
      await buyerPage.screenshot({
        path: path.join(EVIDENCE_DIR, '03-buyer-printable-html-pdf.png'),
        fullPage: false,
      });

      // Public Blind DealCard (/dc/<id>) — blind policy check (비공개/범위 정책 vs 확정 0원/미확인 구분)
      await buyerPage.goto(`${effectiveBaseUrl}/dc/${cre02BuildingId}`, {
        waitUntil: 'domcontentloaded',
      });
      await buyerPage.waitForTimeout(800);
      const dcText = (await buyerPage.locator('body').innerText()) || '';
      expect(dcText).toContain('동교동 수익형 업무시설 안내');
      expect(dcText).toContain('100~120억');
      expect(dcText).not.toContain('120~140억');
      // Exact tenant names from IM rent roll must remain non-public (비공개) on blind DealCard
      expect(dcText).not.toContain('합성 리테일 A');
      expect(dcText).not.toContain('합성 오피스 B');
      await buyerPage.screenshot({
        path: path.join(EVIDENCE_DIR, '04-buyer-blind-dealcard.png'),
        fullPage: false,
      });

      // Counterexample expired/invalid token link -> revoked-im-screen on viewer + 403 on PPTX API, zero numbers leaked
      const badPptxRes = await buyerCtx.request.get(
        `${effectiveBaseUrl}/api/public/im-lite/${encodeURIComponent(cre02BuildingId)}/pptx?token=slk.expired_counterexample_invalid_token`
      );
      expect(badPptxRes.status()).toBe(403);

      await buyerPage.goto(
        `${effectiveBaseUrl}/im-lite/${cre02BuildingId}?token=slk.expired_counterexample_invalid_token`,
        { waitUntil: 'domcontentloaded' }
      );
      await expect(buyerPage.getByTestId('revoked-im-screen')).toBeVisible();
      const revokedText = (await buyerPage.locator('body').innerText()) || '';
      expect(revokedText).not.toContain('60,000만 원');
      expect(revokedText).not.toContain('48,000만 원');
      await buyerPage.screenshot({
        path: path.join(EVIDENCE_DIR, '05-buyer-revoked-counterexample.png'),
        fullPage: false,
      });

      // ─────────────────────────────────────────────────────────────────────
      // 5. Holdout Property D (Unseen during fix: 서초동 150억, Rent 7,500만=9억/yr 6.0%, NOI 6.75억=4.5%)
      // ─────────────────────────────────────────────────────────────────────
      const seededHoldout = await seedSyntheticDealAndPublishedIm({
        brokerCtx,
        admin,
        baseUrl: effectiveBaseUrl,
        brokerUserId,
        spec: {
          prefix: 'cre02-holdout',
          title: '[합성홀드아웃-CRE02D] 서초동 기준빌딩 투자설명서',
          buildingName: '서초동 홀드아웃빌딩',
          address: '서울특별시 서초구 서초동 1328-11',
          region: '서초구 서초동',
          use: '업무시설',
          priceBand: '150~160억',
          askingPriceManwon: 1_500_000,
          noiManwon: 67_500, // 6.75억 원 -> 4.5% Cap Rate
          gfaSqm: 660,
          landAreaSqm: 300,
          zoning: '일반상업지역',
          floorsAbove: 6,
          floorsBelow: 2,
          completionDate: '2020-03-10',
          approvedAtIso: '2026-12-04T01:00:00.000Z',
          asOfDate: '2026-12-04',
          docno: 'IM-CRE02D-V1',
          card4Headline: '서초동 역세권 수익형 업무시설',
          card4AreaLabel: '연면적 200평',
          card4Points: ['1층 근린생활시설 성업', '2층 오피스 안정 임대', '상세 임대차 문의 시 공개'],
          rentRoll: [
            {
              floor: '1F',
              tenantName: '홀드아웃 클리닉',
              use: '근린생활시설',
              areaSqm: 330,
              depositManwon: 0,
              monthlyRentManwon: 4000,
              status: 'occupied',
            },
            {
              floor: '2F',
              tenantName: '홀드아웃 오피스',
              use: '업무시설',
              areaSqm: 330,
              depositManwon: 0,
              monthlyRentManwon: 3500,
              status: 'occupied',
            },
          ],
        },
      });
      const holdoutId = seededHoldout.buildingId;
      const holdoutDocId = seededHoldout.docId;
      createdBuildingIds.push(holdoutId);
      if (holdoutDocId) createdDocIds.push(holdoutDocId);

      const holdoutTokRes = await brokerCtx.request.post(`${effectiveBaseUrl}/api/broker/inbox/actions`, {
        data: {
          action: 'approve_gate',
          buildingId: holdoutId,
          threadId: `custom_cre02_holdout_${Date.now()}`,
          recipientId: 'cre02-holdout-buyer',
          ttlDays: 7,
        },
      });
      const holdoutTokJson = await holdoutTokRes.json();
      const holdoutToken = String(holdoutTokJson?.shareToken || holdoutTokJson?.token || '').trim();

      const hPptx1 = Buffer.from(
        await (
          await buyerCtx.request.get(
            `${effectiveBaseUrl}/api/public/im-lite/${encodeURIComponent(holdoutId)}/pptx?token=${encodeURIComponent(holdoutToken)}`,
            { timeout: 90_000 }
          )
        ).body()
      );
      await new Promise((r) => setTimeout(r, 2100));
      const hPptx2 = Buffer.from(
        await (
          await buyerCtx.request.get(
            `${effectiveBaseUrl}/api/public/im-lite/${encodeURIComponent(holdoutId)}/pptx?token=${encodeURIComponent(holdoutToken)}`,
            { timeout: 90_000 }
          )
        ).body()
      );
      const hPath1 = path.join(EVIDENCE_DIR, 'holdout-d-1.pptx');
      const hPath2 = path.join(EVIDENCE_DIR, 'holdout-d-2.pptx');
      fs.writeFileSync(hPath1, hPptx1);
      fs.writeFileSync(hPath2, hPptx2);
      expect(powerShellSha256(hPath1)).toBe(powerShellSha256(hPath2));
      const holdoutParsed = await extractPptxSlideTexts(hPptx2);
      expect(holdoutParsed.fullText).toMatch(/150(?:\.0)?억/);
      expect(holdoutParsed.fullText).toMatch(/6\.00?%/);
      expect(holdoutParsed.fullText).toMatch(/4\.50?%/);

      await buyerPage.close();
    } finally {
      // Cleanup all isolated synthetic test fixtures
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
          await admin.from('im_share_links').delete().in('building_id', uuids);
          await admin.from('document_objects').delete().in('building_id', uuids);
          await admin.from('building_signal_cards').delete().in('building_id', uuids);
          await admin.from('workspace_items').delete().in('building_id', uuids);
          await admin.from('workspace_items').delete().in('id', uuids);
          await admin.from('building_ssot_lite').delete().in('id', uuids);
        }
      }
      await buyerCtx.close();
      await brokerCtx.close();
    }
  });
});
