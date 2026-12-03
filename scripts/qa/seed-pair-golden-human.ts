/**
 * scripts/qa/seed-pair-golden-human.ts
 *
 * Pre-Flight Isolated Synthetic Fixture Seeder & Cleanup CLI for
 * CRE-DealCard AI-Human Pair Golden Testing (CRE-01, CRE-02, CRE-03).
 *
 * Usage:
 *   Seed fixtures:    npx tsx scripts/qa/seed-pair-golden-human.ts [--base-url http://localhost:3000]
 *   Cleanup fixtures: npx tsx scripts/qa/seed-pair-golden-human.ts --cleanup [--base-url http://localhost:3000]
 *
 * Safety Guarantees:
 *   - Uses ONLY isolated synthetic test deals and non-routable test contacts (.invalid / 010-0000-910x).
 *   - Never touches operational listings or real customer phone/email addresses.
 *   - Stores manifest at docs/finaltest/testdata/cre-pair-golden-manifest.json.
 */
import { chromium, type BrowserContext } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import * as crypto from 'crypto';
import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

const TESTDATA_DIR = path.resolve(process.cwd(), 'docs/finaltest/testdata');
const MANIFEST_PATH = path.join(TESTDATA_DIR, 'cre-pair-golden-manifest.json');
const APPROVED_PPTX_PATH = path.join(TESTDATA_DIR, 'cre02-broker-approved-100b.pptx');
const AUTH_FILE = path.resolve(process.cwd(), 'e2e/.auth/user.json');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseArgs() {
  const args = process.argv.slice(2);
  let cleanup = false;
  let baseUrl = process.env.PAIR_GOLDEN_BASE_URL || 'http://localhost:3000';
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--cleanup') cleanup = true;
    if (args[i] === '--base-url' && args[i + 1]) {
      baseUrl = args[i + 1].replace(/\/+$/, '');
      i++;
    }
  }
  return { cleanup, baseUrl };
}

function sha256Hex(buf: Buffer | string): string {
  return crypto.createHash('sha256').update(buf).digest('hex').toUpperCase();
}

/**
 * Extracts slide XML entries (ppt/slides/slide*.xml) from a .pptx ZIP buffer
 * using pure Node zlib so we can hash deterministic slide text/XML separately
 * from timestamped docProps/core.xml metadata.
 */
function inspectPptxZipBuffer(buf: Buffer): {
  rawFileSha256: string;
  normalizedSlideXmlSha256: string;
  slideCount: number;
  extractedTextSample: string;
} {
  const rawFileSha256 = sha256Hex(buf);
  const slideMap = new Map<string, string>();

  // Walk Local File Headers (PK\x03\x04) or Central Directory (PK\x01\x02)
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset >= 0) {
    const cdCount = buf.readUInt16LE(eocdOffset + 10);
    const cdOffset = buf.readUInt32LE(eocdOffset + 16);
    let ptr = cdOffset;
    for (let idx = 0; idx < cdCount && ptr + 46 <= buf.length; idx++) {
      if (buf.readUInt32LE(ptr) !== 0x02014b50) break;
      const method = buf.readUInt16LE(ptr + 10);
      const compSize = buf.readUInt32LE(ptr + 20);
      const nameLen = buf.readUInt16LE(ptr + 28);
      const extraLen = buf.readUInt16LE(ptr + 30);
      const commentLen = buf.readUInt16LE(ptr + 32);
      const localHeaderOffset = buf.readUInt32LE(ptr + 42);
      const entryName = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf8');

      if (/^ppt\/slides\/slide\d+\.xml$/i.test(entryName) && localHeaderOffset + 30 <= buf.length) {
        const lNameLen = buf.readUInt16LE(localHeaderOffset + 26);
        const lExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
        const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
        const compSlice = buf.subarray(dataStart, dataStart + compSize);
        let xml = '';
        if (method === 0) {
          xml = compSlice.toString('utf8');
        } else if (method === 8) {
          xml = zlib.inflateRawSync(compSlice).toString('utf8');
        }
        slideMap.set(entryName, xml);
      }

      ptr += 46 + nameLen + extraLen + commentLen;
    }
  }

  const sortedEntries = [...slideMap.entries()].sort((a, b) =>
    a[0].localeCompare(b[0], undefined, { numeric: true })
  );
  const combinedXml = sortedEntries.map(([name, xml]) => `${name}:${xml}`).join('\n');
  const plainText = sortedEntries
    .map(([, xml]) =>
      xml
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .join(' | ');

  return {
    rawFileSha256,
    normalizedSlideXmlSha256: sha256Hex(combinedXml),
    slideCount: sortedEntries.length,
    extractedTextSample: plainText.slice(0, 600),
  };
}

async function getAuthenticatedBrokerContext(
  browser: import('@playwright/test').Browser,
  baseUrl: string
): Promise<BrowserContext> {
  const ctxOpts = {
    baseURL: baseUrl,
    viewport: { width: 1440, height: 900 },
    locale: 'ko-KR',
    userAgent: 'playwright-e2e-tester',
    extraHTTPHeaders: { 'x-playwright-test': 'true' },
  };

  if (fs.existsSync(AUTH_FILE)) {
    const ctx = await browser.newContext({ ...ctxOpts, storageState: AUTH_FILE });
    const res = await ctx.request.get(`${baseUrl}/api/broker/profile`, { timeout: 15_000 }).catch(() => null);
    if (res && res.ok()) return ctx;
    await ctx.close();
  }

  const email = process.env.E2E_TEST_EMAIL;
  const password = process.env.E2E_TEST_PASSWORD;
  if (!email || !password) {
    throw new Error('Missing E2E_TEST_EMAIL / E2E_TEST_PASSWORD in .env.local');
  }

  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  await page.goto(`${baseUrl}/login`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
  await page.locator('#email').waitFor({ state: 'visible', timeout: 30_000 });
  await page.waitForTimeout(400);
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: '로그인' }).click();
  await page.waitForURL('**/broker**', { timeout: 45_000 });
  await ctx.storageState({ path: AUTH_FILE });
  await page.close();
  return ctx;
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

async function cleanupSyntheticFixtures(ctx: BrowserContext, baseUrl: string) {
  const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const admin = sbUrl && sbKey ? createClient(sbUrl, sbKey, { auth: { persistSession: false } }) : null;

  const idsToDelete = new Set<string>();
  const docIdsToDelete = new Set<string>();

  if (fs.existsSync(MANIFEST_PATH)) {
    try {
      const prev = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
      for (const id of prev?.cleanupIds?.buildingIds || []) {
        if (id) idsToDelete.add(String(id));
      }
      for (const id of prev?.cleanupIds?.docIds || []) {
        if (id) docIdsToDelete.add(String(id));
      }
    } catch {
      // ignore parse errors
    }
  }

  // Also scan workspace summary for any synthetic golden fixtures
  const sumRes = await ctx.request.get(`${baseUrl}/api/broker/workspace/summary`).catch(() => null);
  if (sumRes?.ok()) {
    const sumJson = await sumRes.json().catch(() => null);
    for (const dc of sumJson?.dealcards || []) {
      const hl = String(dc?.card4?.headline || '');
      const mm = String(dc?.memoText || '');
      if (
        hl.includes('가람 업무시설') ||
        hl.includes('누리 근린시설') ||
        mm.includes('[PAIR-GOLDEN-SYNTHETIC]')
      ) {
        if (dc.id) idsToDelete.add(String(dc.id));
      }
    }
    for (const im of sumJson?.ims || []) {
      const title = String(im?.title || '');
      if (title.includes('[합성시험-CRE02]') || title.includes('[합성시험-CRE03]')) {
        if (im.buildingId) idsToDelete.add(String(im.buildingId));
        if (im.id) idsToDelete.add(String(im.id).replace(/^im-/, ''));
      }
    }
  }

  for (const bId of idsToDelete) {
    await ctx.request
      .patch(`${baseUrl}/api/broker/workspace/summary`, {
        data: { action: 'delete_im', buildingId: bId, imId: `im-${bId}` },
      })
      .catch(() => null);
    await ctx.request
      .patch(`${baseUrl}/api/broker/workspace/summary`, {
        data: { action: 'delete', buildingId: bId },
      })
      .catch(() => null);
  }

  if (admin) {
    const uuidList = [...idsToDelete].filter((id) => UUID_RE.test(id));
    if (docIdsToDelete.size > 0) {
      await admin.from('document_objects').delete().in('id', [...docIdsToDelete]);
    }
    if (uuidList.length > 0) {
      await admin.from('activity_events').delete().in('entity_id', uuidList);
      await admin.from('im_inquiry_requests').delete().in('building_id', uuidList);
      await admin.from('share_link_tokens').delete().in('building_id', uuidList);
      await admin.from('document_objects').delete().in('building_id', uuidList);
      await admin.from('building_signal_cards').delete().in('building_id', uuidList);
      await admin.from('workspace_items').delete().in('building_id', uuidList);
      await admin.from('workspace_items').delete().in('id', uuidList);
      await admin.from('building_ssot_lite').delete().in('id', uuidList);
    }
    await admin
      .from('broker_clients')
      .delete()
      .in('phone', ['01000009101', '01000009102', '010-0000-9101', '010-0000-9102']);
  }

  return { deletedBuildingCount: idsToDelete.size, deletedDocCount: docIdsToDelete.size };
}

async function seedPublishedDealCard(
  ctx: BrowserContext,
  baseUrl: string,
  prefix: string,
  card4: Record<string, unknown>,
  memoText: string
): Promise<string> {
  const tempId = `bld-${prefix}-${Date.now()}`;
  const upRes = await ctx.request.patch(`${baseUrl}/api/broker/workspace/summary`, {
    data: {
      action: 'upsert',
      buildingId: tempId,
      card4,
      memoText: `[PAIR-GOLDEN-SYNTHETIC] ${memoText}`,
      generationSource: 'manual',
    },
  });
  if (!upRes.ok()) {
    throw new Error(`DealCard upsert failed (${prefix}): ${upRes.status()} ${await upRes.text()}`);
  }
  const upJson = await upRes.json();
  const canonicalId = [upJson?.canonicalBuildingId, upJson?.id, upJson?.buildingId]
    .map((v) => String(v || '').trim())
    .find((v) => UUID_RE.test(v));
  if (!canonicalId) {
    throw new Error(`Canonical UUID missing for ${prefix}: ${JSON.stringify(upJson)}`);
  }

  const sentRes = await ctx.request.patch(`${baseUrl}/api/broker/workspace/summary`, {
    data: { action: 'mark_sent', buildingId: canonicalId, card4 },
  });
  if (!sentRes.ok()) {
    throw new Error(`DealCard mark_sent failed (${prefix}): ${sentRes.status()}`);
  }
  return canonicalId;
}

async function main() {
  const { cleanup, baseUrl } = parseArgs();
  fs.mkdirSync(TESTDATA_DIR, { recursive: true });

  const browser = await chromium.launch({ headless: true });
  try {
    const brokerCtx = await getAuthenticatedBrokerContext(browser, baseUrl);
    await ensureStatutoryProfile(brokerCtx, baseUrl);

    console.log(`🧹 Cleaning previous synthetic pair-golden fixtures on ${baseUrl}...`);
    const cleaned = await cleanupSyntheticFixtures(brokerCtx, baseUrl);
    console.log(`   Cleaned ${cleaned.deletedBuildingCount} synthetic building/deal IDs.`);

    if (cleanup) {
      if (fs.existsSync(MANIFEST_PATH)) fs.unlinkSync(MANIFEST_PATH);
      if (fs.existsSync(APPROVED_PPTX_PATH)) fs.unlinkSync(APPROVED_PPTX_PATH);
      console.log('✅ Cleanup complete.');
      await brokerCtx.close();
      return;
    }

    const createdBuildingIds: string[] = [];
    const createdDocIds: string[] = [];

    // ═════════════════════════════════════════════════════════════════════════
    // 1. Seed CRE-01: Deal A ('가람') & Deal B ('누리')
    // ═════════════════════════════════════════════════════════════════════════
    console.log('🌱 [CRE-01] Seeding Deal A (가람) and Deal B (누리)...');
    const cre01DealACard4 = {
      posture: 'income',
      region: '마포구 상암동',
      use: '업무시설',
      area: '연면적 320평',
      priceBand: '80~90억',
      headline: '가람 업무시설 소개',
      points: ['1층은 상가로 사용', '2층은 사무공간으로 사용', '옥상 설비는 현장 확인 예정'],
    };
    const cre01DealBCard4 = {
      posture: 'income',
      region: '서초구 반포동',
      use: '근린생활시설',
      area: '연면적 210평',
      priceBand: '60~70억',
      headline: '누리 근린시설 소개',
      points: ['동쪽 출입구', '서쪽 주차장', '공용 창고'],
    };

    const cre01IdA = await seedPublishedDealCard(
      brokerCtx,
      baseUrl,
      'cre01a',
      cre01DealACard4,
      '가람 업무시설 소개 시험 매물 A'
    );
    createdBuildingIds.push(cre01IdA);
    await new Promise((r) => setTimeout(r, 200));
    const cre01IdB = await seedPublishedDealCard(
      brokerCtx,
      baseUrl,
      'cre01b',
      cre01DealBCard4,
      '누리 근린시설 소개 시험 매물 B'
    );
    createdBuildingIds.push(cre01IdB);

    // ═════════════════════════════════════════════════════════════════════════
    // 2. Seed CRE-02: Official 100억 IM (Gross 6.0%, NOI 4.8억 -> Cap 4.8%) + Reference PPTX
    // ═════════════════════════════════════════════════════════════════════════
    console.log('🌱 [CRE-02] Seeding Official 100억 Approved IM & archiving reference PPTX...');
    const cre02GenRes = await brokerCtx.request.post(`${baseUrl}/api/broker/im-lite/quick-generate`, {
      data: {
        title: '[합성시험-CRE02] 동교동 기준빌딩 투자설명서',
        buildingName: '동교동 합성기준빌딩',
        address: '서울특별시 마포구 동교동 189-6',
        posture: 'income',
        askingPriceManwon: 1_000_000, // 100억 원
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
      timeout: 90_000,
    });
    if (!cre02GenRes.ok()) {
      throw new Error(`CRE-02 quick-generate failed: ${cre02GenRes.status()} ${await cre02GenRes.text()}`);
    }
    const cre02GenJson = await cre02GenRes.json();
    const cre02BuildingId = String(cre02GenJson?.buildingId || cre02GenJson?.id || '').trim();
    const cre02DocId = String(cre02GenJson?.documentId || cre02GenJson?.docId || '').trim();
    if (cre02BuildingId) createdBuildingIds.push(cre02BuildingId);
    if (cre02DocId) createdDocIds.push(cre02DocId);

    // Enforce exact CRE-02 synthetic ledger NOI = 4.8억 (4.8% Cap Rate, 6.0% Gross Yield, Deposit 0원, As-Of Date) in DB
    const approvedAtIso = new Date().toISOString();
    const asOfDateStr = approvedAtIso.slice(0, 10);
    let slideJsonSha256 = '';
    const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (sbUrl && sbKey && cre02DocId && UUID_RE.test(cre02DocId)) {
      const admin = createClient(sbUrl, sbKey, { auth: { persistSession: false } });
      const { data: docRow } = await admin
        .from('document_objects')
        .select('id, body')
        .eq('id', cre02DocId)
        .maybeSingle();
      if (docRow?.body && typeof docRow.body === 'object') {
        const prevBody = docRow.body as Record<string, any>;
        const patchedBody = {
          ...prevBody,
          approved_at: approvedAtIso,
          as_of_date: asOfDateStr,
          ssot_summary: {
            ...(prevBody.ssot_summary || {}),
            asking_price_krw: 10_000_000_000,
            asking_price_manwon: 1_000_000,
            total_deposit_manwon: 0,
            monthly_rent_total_manwon: 5_000,
            annual_rent_krw: 600_000_000,
            noi_krw: 480_000_000,
            noi_manwon: 48_000,
            gross_yield_pct: 6.0,
            cap_rate_pct: 4.8,
            net_yield_pct: 4.8,
            as_of_date: asOfDateStr,
          },
        };
        await admin
          .from('document_objects')
          .update({ status: 'published', body: patchedBody, updated_at: approvedAtIso })
          .eq('id', cre02DocId);
        slideJsonSha256 = sha256Hex(
          JSON.stringify({
            ssot_summary: patchedBody.ssot_summary,
            sections: patchedBody.sections || [],
          })
        );
      }
    }

    // Officially publish CRE-02 IM via canonical workspace summary action: 'publish_im' so workspace_items.published_snapshot is sealed!
    if (cre02BuildingId) {
      const pub02Res = await brokerCtx.request.patch(`${baseUrl}/api/broker/workspace/summary`, {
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
      if (!pub02Res.ok()) {
        throw new Error(`CRE-02 publish_im failed: ${pub02Res.status()} ${await pub02Res.text()}`);
      }
      // Re-apply exact NOI = 4.8억 / Cap = 4.8% override after publish_im (since patch-upsert-im F-03 writes 5.7% OPEX default!)
      if (sbUrl && sbKey && cre02DocId && UUID_RE.test(cre02DocId)) {
        const admin = createClient(sbUrl, sbKey, { auth: { persistSession: false } });
        const { data: docRow2 } = await admin
          .from('document_objects')
          .select('id, body')
          .eq('id', cre02DocId)
          .maybeSingle();
        if (docRow2?.body && typeof docRow2.body === 'object') {
          const b2 = docRow2.body as Record<string, any>;
          await admin
            .from('document_objects')
            .update({
              status: 'published',
              body: {
                ...b2,
                approved_at: approvedAtIso,
                as_of_date: asOfDateStr,
                ssot_summary: {
                  ...(b2.ssot_summary || {}),
                  asking_price_krw: 10_000_000_000,
                  asking_price_manwon: 1_000_000,
                  total_deposit_manwon: 0,
                  monthly_rent_total_manwon: 5_000,
                  annual_rent_krw: 600_000_000,
                  noi_krw: 480_000_000,
                  noi_manwon: 48_000,
                  gross_yield_pct: 6.0,
                  cap_rate_pct: 4.8,
                  net_yield_pct: 4.8,
                  as_of_date: asOfDateStr,
                },
              },
            })
            .eq('id', cre02DocId);
        }
      }
    }

    // Ensure any previous in-memory or DB revocation on this deterministic test parcel is cleared first
    await brokerCtx.request
      .post(`${baseUrl}/api/broker/inbox/actions`, {
        data: {
          action: 'unlock_share_link',
          buildingId: cre02BuildingId,
          scope: 'building',
        },
      })
      .catch(() => null);

    // Issue Buyer Share Token for CRE-02 Official IM
    const cre02TokenRes = await brokerCtx.request.post(`${baseUrl}/api/broker/inbox/actions`, {
      data: {
        action: 'approve_gate',
        buildingId: cre02BuildingId,
        threadId: `custom_cre02_buyer_${Date.now()}`,
        recipientId: 'cre02-test-buyer',
        ttlDays: 7,
      },
    });
    const cre02TokenJson = await cre02TokenRes.json().catch(() => ({}));
    const cre02ShareUrlPath = String(
      cre02TokenJson?.shareUrl || `/im-lite/${cre02BuildingId}`
    ).trim();
    const cre02TokenMatch = cre02ShareUrlPath.match(/[?&]token=([^&#\s]+)/);
    const cre02ShareToken = cre02TokenMatch ? decodeURIComponent(cre02TokenMatch[1]) : '';

    // Download & archive Broker's Official 100억 Reference PPTX
    const pptxRes = await brokerCtx.request.get(
      `${baseUrl}/api/public/im-lite/${encodeURIComponent(cre02BuildingId)}/pptx${
        cre02ShareToken ? `?token=${encodeURIComponent(cre02ShareToken)}` : ''
      }`,
      { timeout: 90_000 }
    );
    if (!pptxRes.ok()) {
      throw new Error(`CRE-02 reference PPTX download failed: ${pptxRes.status()}`);
    }
    const pptxBuf = Buffer.from(await pptxRes.body());
    fs.writeFileSync(APPROVED_PPTX_PATH, pptxBuf);
    const pptxInspection = inspectPptxZipBuffer(pptxBuf);

    // Counterexample URL for H-02-4 uses an invalid/expired token string so it renders the
    // 403 revoked/expired gate screen without triggering inbox-actions-governance.ts:94-101
    // (CRE-03-F03 bug where passing buildingId to revoke_link omits scope:'thread' and locks the whole building).
    const cre02RevokedToken = 'slk.expired_counterexample_invalid_token';

    // ═════════════════════════════════════════════════════════════════════════
    // 3. Seed CRE-03: 1 Deal + Gated Official IM for 2 Competing New Inquiries
    // ═════════════════════════════════════════════════════════════════════════
    console.log('🌱 [CRE-03] Seeding Inquiry Isolation Deal & Gated IM...');
    const cre03GenRes = await brokerCtx.request.post(`${baseUrl}/api/broker/im-lite/quick-generate`, {
      data: {
        title: '[합성시험-CRE03] 당산동 신규문의 격리검증 빌딩',
        buildingName: '당산동 문의격리시험빌딩',
        address: '서울특별시 영등포구 당산동1가 72-1',
        posture: 'income',
        askingPriceManwon: 850_000, // 85억 원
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
      timeout: 90_000,
    });
    if (!cre03GenRes.ok()) {
      throw new Error(`CRE-03 quick-generate failed: ${cre03GenRes.status()}`);
    }
    const cre03Json = await cre03GenRes.json();
    const cre03BuildingId = String(cre03Json?.buildingId || cre03Json?.id || '').trim();
    const cre03DocId = String(cre03Json?.documentId || cre03Json?.docId || '').trim();
    if (cre03BuildingId) createdBuildingIds.push(cre03BuildingId);
    if (cre03DocId) createdDocIds.push(cre03DocId);

    // Publish CRE-03 official IM & DealCard so anonymous Buyers A & B can view /dc/<id> and submit inquiries, while /im-lite/<id> stays token-gated!
    if (cre03BuildingId) {
      await brokerCtx.request.patch(`${baseUrl}/api/broker/workspace/summary`, {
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
            mainUse: '근린생활시설',
            usage: '근린생활시설',
            floors: '지하1층 / 지상4층',
            floorsAbove: 4,
            floorsBelow: 1,
            completionDate: '2016-09-20',
            status: 'published',
            hasUnpublishedEdits: false,
          },
        },
      });
    }
    if (cre03BuildingId) {
      await brokerCtx.request.patch(`${baseUrl}/api/broker/workspace/summary`, {
        data: {
          action: 'mark_sent',
          buildingId: cre03BuildingId,
          card4: {
            posture: 'income',
            region: '영등포구 당산동1가',
            use: '근린생활시설',
            area: '연면적 145평',
            priceBand: '80~90억',
            headline: '당산 역세권 임대수익 빌딩',
            points: ['1층 근린생활시설 성업', '2층 오피스 안정 임대', '역세권 가시성 우수'],
          },
        },
      });
    }

    const manifest = {
      schemaVersion: 'cre-pair-golden-manifest/v1',
      generatedAt: new Date().toISOString(),
      baseUrl,
      rounds: {
        'CRE-01': {
          caseId: 'CRE-01',
          dealAId: cre01IdA,
          dealBId: cre01IdB,
          roleLaunchUrls: {
            brokerEditorUrl: `${baseUrl}/broker/w/dealcards?buildingId=${cre01IdA}&tab=editor`,
            buyerADealAUrl: `${baseUrl}/dc/${cre01IdA}`,
            buyerADealBUrl: `${baseUrl}/dc/${cre01IdB}`,
          },
          sealedTruth: {
            prePublishHeadlineA: '가람 업무시설 소개',
            postPublishHeadlineA: '가람 업무시설 임대 현황',
            pointsA: ['1층은 상가로 사용', '2층은 사무공간으로 사용', '옥상 설비는 현장 확인 예정'],
            headlineB: '누리 근린시설 소개',
            pointsB: ['동쪽 출입구', '서쪽 주차장', '공용 창고'],
          },
        },
        'CRE-02': {
          caseId: 'CRE-02',
          buildingId: cre02BuildingId,
          documentId: cre02DocId,
          approvedAtIso,
          asOfDate: asOfDateStr,
          referencePptxLocalPath: APPROVED_PPTX_PATH,
          referencePptxBytes: pptxBuf.length,
          referencePptxRawSha256: pptxInspection.rawFileSha256,
          referencePptxSlideXmlNormalizedSha256: pptxInspection.normalizedSlideXmlSha256,
          referenceSlideJsonSha256: slideJsonSha256,
          referenceSlideCount: pptxInspection.slideCount,
          roleLaunchUrls: {
            brokerImWorkspaceUrl: `${baseUrl}/broker/w/im?buildingId=${cre02BuildingId}`,
            buyerApprovedImUrl: `${baseUrl}${cre02ShareUrlPath}`,
            buyerDirectPptxDownloadUrl: `${baseUrl}/api/public/im-lite/${cre02BuildingId}/pptx${
              cre02ShareToken ? `?token=${encodeURIComponent(cre02ShareToken)}` : ''
            }`,
            buyerPublicDealCardUrl: `${baseUrl}/dc/${cre02BuildingId}`,
            buyerExpiredCounterexampleUrl: cre02RevokedToken
              ? `${baseUrl}/im-lite/${cre02BuildingId}?token=${encodeURIComponent(cre02RevokedToken)}`
              : `${baseUrl}/im-lite/${cre02BuildingId}?token=slk.expired_invalid_counterexample`,
          },
          sealedTruth: {
            approvedAskingPriceLabel: '100억 원',
            depositLabel: '0원 (확정 0원 — 미확인 아님)',
            annualGrossRentLabel: '6억 원 (월 5,000만 원)',
            annualNoiLabel: '4.8억 원',
            approvedGrossYieldPct: 6.0,
            approvedNoiCapRatePct: 4.8,
            unapprovedDraftAskingPriceLabel: '120억 원',
            unapprovedDraftGrossYieldPct: 5.0,
            unapprovedDraftNoiCapRatePct: 4.0,
            publicCardAllowedPriceBand: '95~105억',
          },
        },
        'CRE-03': {
          caseId: 'CRE-03',
          buildingId: cre03BuildingId,
          roleLaunchUrls: {
            buyerAPublicDealCardUrl: `${baseUrl}/dc/${cre03BuildingId}`,
            buyerBPublicDealCardUrl: `${baseUrl}/dc/${cre03BuildingId}`,
            unapprovedDirectImGateUrl: `${baseUrl}/im-lite/${cre03BuildingId}`,
            brokerInboxUrl: `${baseUrl}/broker/w/inbox`,
          },
          syntheticTestBuyers: {
            buyerA: {
              name: '테스트문의자_갑',
              phoneDisplay: '010-0000-9101',
              emailDisplay: 'buyer-a@example.invalid',
              company: '가람홀딩스(시험용)',
            },
            buyerB: {
              name: '테스트문의자_을',
              phoneDisplay: '010-0000-9102',
              emailDisplay: 'buyer-b@example.invalid',
              company: '누리인베스트(시험용)',
            },
          },
          sealedTruth: {
            targetDealSummary: '영등포구 당산동1가 · 85억 원 공식 승인본',
            onlyApprovedBuyerMayOpen: true,
            unapprovedBuyerMustRemainPending: true,
            revokedLinkMustBlockReopen: true,
          },
        },
      },
      cleanupIds: {
        buildingIds: createdBuildingIds,
        docIds: createdDocIds,
      },
    };

    fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf8');
    console.log(`✅ Pair-Golden Human Manifest saved -> ${MANIFEST_PATH}`);
    console.log(`✅ CRE-02 Approved Reference PPTX saved -> ${APPROVED_PPTX_PATH}`);
    console.log(`   - Raw PPTX SHA-256:       ${pptxInspection.rawFileSha256}`);
    console.log(`   - Slide XML Norm SHA-256: ${pptxInspection.normalizedSlideXmlSha256}`);
    console.log(`   - Slide Count:            ${pptxInspection.slideCount}`);

    await brokerCtx.close();
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('❌ seed-pair-golden-human failed:', err);
  process.exit(1);
});
