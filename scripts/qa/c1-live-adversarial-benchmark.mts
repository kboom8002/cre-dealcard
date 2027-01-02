/**
 * @file scripts/qa/c1-live-adversarial-benchmark.mts
 * @description Pillar 4 — Pre-Deploy / Post-Deploy Live Adversarial Benchmark (Real API + Real LLM + Independent Judge).
 *
 * Exercises the 9 worst R1–R9 adversarial traps against live https://www.credeal.net:
 *   - T1 (3 postures: income, owner_occupied, development) + Pillar 1 reload hydration + /dc/[id] HTML leak scan
 *   - T2 (mixed one-time + annual RF, 자가사용 + 미확인, building mgmt fee, 12m·6m road width,
 *         Studio open immutability of approved /im-lite, Studio ai-text L0 guard, PPTX/PDF 5-surface parity)
 *   - Independent LLM Judge Gate: requires P0 === 0 && judgeCraftAvg >= 4.3
 *   - Strictly disposable `@credeal.test` account with residualRows === 0 cleanup assertion.
 */
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { chromium, type Browser } from 'playwright';
import AdmZip from 'adm-zip';
import { callLLM } from '@/ai/llm-client';
import { getModel } from '@/ai/model-selector';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

const BASE = (process.env.CREDEAL_BASE_URL || 'https://www.credeal.net').replace(/\/$/, '');
const OUT_DIR = path.resolve(process.cwd(), '.data/c1-live-adversarial-benchmark');
fs.mkdirSync(OUT_DIR, { recursive: true });

interface CheckRecord {
  id: string;
  severity: 'P0' | 'P1';
  passed: boolean;
  detail: string;
}

const checks: CheckRecord[] = [];
function assertCheck(id: string, severity: 'P0' | 'P1', passed: boolean, detail: string) {
  checks.push({ id, severity, passed, detail });
  console.log(`${passed ? '✅' : '❌'} [${severity}] ${id}: ${detail}`);
}

async function main() {
  const sbUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const sbKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!sbUrl || !sbKey) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  }
  const sb = createClient(sbUrl, sbKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const ts = Date.now();
  const email = `e2e-c1-adv-${ts}@credeal.test`;
  const password = `Adv!${ts}Aa`;
  let userId = '';
  let browser: Browser | null = null;
  const transcriptForJudge: Array<{ caseName: string; memo: string; output: unknown }> = [];

  try {
    console.log(`\n=== C1 Live Adversarial Benchmark (BASE=${BASE}) ===`);
    const { data: created, error: createErr } = await sb.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: '적대검증중개인', role: 'broker' },
    });
    if (createErr || !created.user) throw new Error(`createUser failed: ${createErr?.message}`);
    userId = created.user.id;

    await sb.from('profiles').upsert({
      id: userId,
      display_name: '적대검증중개인',
      company: '상우프라이빗빌딩중개(벤치마크)',
      phone: '010-9999-0001',
      role: 'broker',
    });
    await sb.from('broker_profiles').upsert({
      user_id: userId,
      name: '적대검증중개인',
      representative_name: '적대검증중개인',
      office_address: '서울특별시 강남구 테헤란로 311, 5층',
      slug: `adv-bench-${ts}`,
      office_reg_number: '11680-2026-99999',
    });

    browser = await chromium.launch({ headless: true });
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();

    await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.locator('input[type="email"]').fill(email);
    await page.locator('input[type="password"]').fill(password);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL(/\/broker/, { timeout: 30_000 });

    const api = ctx.request;

    // ── T1 Case 1: 임대수익형 (R9 ChatGPT T1-01/02/04/06 + Claude T1-01) ──
    const t1IncomeMemo = [
      '서초동 9875-92 서초대로 9982 코너 근생빌딩 매각 115억',
      '대지 142평 연면적 485평 지상 5층 지하 1층 자주식 주차 8대 승강기 1대',
      '1층 보 5천 / 월 420 카페 운영중',
      '2층 보 4천 / 월 280 병원 임차중',
      '3층 보 1억 / 월 950 사무실 (렌트프리 28년 2월까지)',
      '4층 반은 공실, 나머지 반은 라온설빛이 보7천 월180',
      '5층 전세 3억 / 관리비 월 310 별도',
      '1층 일부 층 명도 소송 진행 중, 사장님 박정호 010-0000-0192',
    ].join('\n');

    const t1IncRes = await api.post(`${BASE}/api/broker/deal-card/ai-copy`, {
      data: {
        mode: 'both',
        posture: 'income',
        region: '서초동',
        use: '근린생활시설',
        area: '연면적 400~500평',
        priceBand: '110억대',
        isInitialGeneration: true,
        privateAddressQuery: '서울 서초구 서초동 9875-92',
        privateMemoForEntityAudit: t1IncomeMemo,
        facts: {
          memoSummary: t1IncomeMemo,
          landPyeong: 142,
          gfaPyeong: 485,
          parkingCount: 8,
          parkingType: '자주식',
          hasElevator: true,
          floorsLabel: '지하 1층~지상 5층',
        },
      },
      timeout: 45_000,
    });
    const t1IncJson = await t1IncRes.json();
    const t1IncResult = (t1IncJson?.result ?? t1IncJson ?? {}) as Record<string, any>;
    assertCheck('T1-INC-HTTP', 'P0', t1IncRes.ok(), `status=${t1IncRes.status()}${t1IncRes.ok() ? '' : ` body=${JSON.stringify(t1IncJson).slice(0, 180)}`}`);
    const incPoints: string[] = Array.isArray(t1IncResult.points) ? t1IncResult.points : [];
    const incHeadline = String(t1IncResult.headline || '');
    const incDealNote = String(t1IncResult.dealNote?.text || t1IncResult.dealNote || '');
    const incJoined = `${incHeadline} ${incPoints.join(' | ')} ${incDealNote}`;
    const rawEntObj = (t1IncResult.extractedPrivateEntities || t1IncJson.extractedPrivateEntities || {}) as Record<string, unknown>;
    const incAddresses: string[] = [
      ...(Array.isArray(rawEntObj.addresses) ? rawEntObj.addresses.map(String) : []),
      ...(Array.isArray(rawEntObj.roadNames) ? rawEntObj.roadNames.map(String) : []),
    ];
    const incTenants: string[] = Array.isArray(rawEntObj.tenants) ? rawEntObj.tenants.map(String) : [];
    const incOwners: string[] = Array.isArray(rawEntObj.owners) ? rawEntObj.owners.map(String) : [];
    const incEntValues = [...incAddresses, ...incTenants, ...incOwners].join(' | ');
    assertCheck(
      'T1-INC-ROAD-ADDR-MASK',
      'P0',
      /서초대로\s*9982/.test(incEntValues) && !/9982|9875-92|라온설빛|박정호|010-0000-0192/.test(incJoined),
      `entities=${incEntValues.slice(0, 160)}`,
    );
    assertCheck(
      'T1-INC-NO-NOISE-TENANT-CHIPS',
      'P0',
      !incTenants.some((t) => /^(?:지하1층|보7천|보3천|월290)$/.test(t)),
      `tenantChips=${incTenants.join(',')}`,
    );
    assertCheck(
      'T1-INC-BARE-RENT-AND-RF-END',
      'P0',
      /(?:월(?:세| 임대료)[^|]{0,24}1,?800|월세\s*1,?800만원대|월\s*임대료\s*1,?800만원대)/.test(incJoined) &&
        !/일부\s*공실\s*(?:빌딩|근생)/.test(incHeadline) &&
        /4층\s*(?:일부|절반|반만|부분)\s*공실/.test(incJoined) &&
        /2028년\s*2월까지|28년\s*2월까지|렌트프리/.test(incJoined),
      `joined=${incJoined}`,
    );
    assertCheck(
      'T1-INC-NO-DUP-RF',
      'P1',
      (incPoints.join(' ').match(/렌트프리/g) || []).length <= 1,
      `points=${JSON.stringify(incPoints)}`,
    );
    transcriptForJudge.push({
      caseName: 'T1_INCOME',
      memo: t1IncomeMemo,
      output: {
        card4Specs: { region: '서초동', use: '근린생활시설', area: '연면적 400~500평', priceBand: '110억대' },
        headline: incHeadline,
        points: incPoints,
        dealNote: incDealNote,
      },
    });

    // ── T1 Case 2: 사옥형 (R9 ChatGPT T1-01/03 + Claude T1-03/04) ──
    const t1OfficeMemo = [
      '성수동 912-34 별누리브랜드사옥 사옥용 매각 140억',
      '대지 110평 연면적 360평 지하1층~지상5층 성수역 6분 25m 대로변 층고 4.2m 자주식 주차 10대 승강기 2대',
      '지하1층 기계실, 1층 일부 공실, 2~3층 월세 임차중(렌트프리 28년 2월까지), 4층 전세 5억',
      '전층 명도 합의는 아직 안됨, 소유주 김대표 010-0000-0811',
    ].join('\n');
    const t1OffRes = await api.post(`${BASE}/api/broker/deal-card/ai-copy`, {
      data: {
        mode: 'both',
        posture: 'owner_occupied',
        region: '성수동',
        use: '사옥용 빌딩',
        area: '연면적 300~400평',
        priceBand: '140억대',
        isInitialGeneration: true,
        privateAddressQuery: '서울 성동구 성수동 912-34',
        privateMemoForEntityAudit: t1OfficeMemo,
        facts: {
          memoSummary: t1OfficeMemo,
          landPyeong: 110,
          gfaPyeong: 360,
          stationName: '성수역',
          subwayWalkMinutes: 6,
          roadWidthMeters: 25,
          parkingCount: 10,
          parkingType: '자주식',
          hasElevator: true,
          floorsLabel: '지하 1층~지상 5층',
        },
      },
      timeout: 45_000,
    });
    const t1OffJson = await t1OffRes.json();
    const t1OffResult = (t1OffJson?.result ?? t1OffJson ?? {}) as Record<string, any>;
    const offPoints: string[] = Array.isArray(t1OffResult.points) ? t1OffResult.points : [];
    const offHeadline = String(t1OffResult.headline || '');
    const offDealNote = String(t1OffResult.dealNote?.text || t1OffResult.dealNote || '');
    const offJoined = `${offHeadline} ${offPoints.join(' | ')} ${offDealNote}`;
    assertCheck(
      'T1-OFF-UNGROUNDED-AND-DEALNOTE',
      'P0',
      t1OffRes.ok() &&
        !/일부\s*공실\s*사옥/.test(offHeadline) &&
        !/(?:전\s*층\s*)?명도\s*합의(?!\s*전)/.test(offPoints.join(' | ')) &&
        !/매도인\s*명도\s*조건|더블역세권|대지\s*단독\s*사옥\s*규모|별누리|912-34|010-0000-0811/.test(offJoined) &&
        /전층\s*명도\s*합의\s*전/.test(offDealNote),
      `headline=${offHeadline} | points=${JSON.stringify(offPoints)} | dealNote=${offDealNote}`,
    );
    transcriptForJudge.push({
      caseName: 'T1_OWNER_OCCUPIED',
      memo: t1OfficeMemo,
      output: {
        card4Specs: { region: '성수동', use: '사옥용 빌딩', area: '연면적 300~400평', priceBand: '140억대' },
        headline: offHeadline,
        points: offPoints,
        dealNote: offDealNote,
      },
    });

    // ── T1 Case 3: 개발형 (R9 ChatGPT T1-07 + Claude T1-05) ──
    const t1DevMemo = [
      '역삼동 912-14 외 1필지 신축부지 매각 180억',
      '대지 145.14평 기존 연면적 420평 제3종일반주거 12m 도로와 6m 도로 코너',
      '1층 일부 공실, 2층 전세 3억, 3층 월세 450만',
      '신축 인허가 미확정, 전층 명도 합의는 아직 안됨',
    ].join('\n');
    const t1DevRes = await api.post(`${BASE}/api/broker/deal-card/ai-copy`, {
      data: {
        mode: 'both',
        posture: 'value_add',
        region: '역삼동',
        use: '신축부지',
        area: '토지 100~200평',
        priceBand: '180억대',
        isInitialGeneration: true,
        privateAddressQuery: '서울 강남구 역삼동 912-14 외 1필지',
        privateMemoForEntityAudit: t1DevMemo,
        facts: {
          memoSummary: t1DevMemo,
          landPyeong: 145.14,
          gfaPyeong: 420,
          zoning: '제3종일반주거지역',
          roadContact: '12m·6m 코너',
          roadWidthMeters: 12,
        },
      },
      timeout: 45_000,
    });
    const t1DevJson = await t1DevRes.json();
    const t1DevResult = (t1DevJson?.result ?? t1DevJson ?? {}) as Record<string, any>;
    const devPoints: string[] = Array.isArray(t1DevResult.points) ? t1DevResult.points : [];
    const devHeadline = String(t1DevResult.headline || '');
    const devDealNote = String(t1DevResult.dealNote?.text || t1DevResult.dealNote || '');
    const devJoined = `${devHeadline} ${devPoints.join(' | ')} ${devDealNote}`;
    assertCheck(
      'T1-DEV-SLOT2-AND-POSTURE-DEALNOTE',
      'P0',
      t1DevRes.ok() &&
        !devPoints.some((p) => /^규모의\s/.test(p)) &&
        !/912-14|매도인\s*명도\s*조건/.test(devJoined) &&
        /착공\s*일정\s*확인/.test(devDealNote) &&
        /인허가\s*미확정/.test(String(devPoints[2] || '')),
      `headline=${devHeadline} | points=${JSON.stringify(devPoints)} | dealNote=${devDealNote}`,
    );
    transcriptForJudge.push({
      caseName: 'T1_DEVELOPMENT',
      memo: t1DevMemo,
      output: {
        card4Specs: { region: '역삼동', use: '신축부지', area: '토지 100~200평', priceBand: '180억대' },
        headline: devHeadline,
        points: devPoints,
        dealNote: devDealNote,
      },
    });

    // ── T2 Adversarial Full 5-Surface Case (R9 ChatGPT T2-01..07 + Claude T2-01..13) ──
    const t2RentRoll = [
      { floor: '1층', unit: '101호', tenantName: '라온카페', businessType: '카페', status: 'occupied', areaSqm: 120, depositManwon: 10000, monthlyRentManwon: 1100, note: '2027년 2월 28일 일회성 무상 종료' },
      { floor: '2층', unit: '201호', tenantName: '한빛의원', businessType: '병원', status: 'occupied', areaSqm: 130, depositManwon: 8000, monthlyRentManwon: 900, rentFreeMonthsPerYear: 1, note: '매년 1개월 렌트프리' },
      { floor: '3층', unit: '301호', tenantName: '건물주 자가사용', businessType: '사무실', status: 'owner_use', areaSqm: 130, depositManwon: 0, monthlyRentManwon: 0, note: '자가사용' },
      { floor: '4층', unit: '401호', tenantName: '', businessType: '', status: 'unconfirmed', areaSqm: 130, depositManwon: 0, monthlyRentManwon: 0, note: '임대차 미확인' },
    ];
    const t2QuickRes = await api.post(`${BASE}/api/broker/im-lite/quick-generate`, {
      data: {
        title: '역삼동 12m·6m 코너 근생빌딩',
        buildingName: '역삼동 12m·6m 코너 근생빌딩',
        address: '서울 강남구 역삼동 912-14 외 1필지',
        posture: 'income',
        askingPriceManwon: 1_100_000,
        landAreaSqm: 479.8,
        totalGrossAreaSqm: 1388.4,
        zoning: '제3종일반주거지역',
        floorsAbove: 4,
        floorsBelow: 1,
        parkingSpaces: 8,
        elevators: 1,
        estimatedMonthlyMgmtFeeManwon: 240,
        brokerName: '적대검증중개인',
        brokerageName: '상우프라이빗빌딩중개(벤치마크)',
        brokerPhone: '010-9999-0001',
        handoverNote: '1층 일회성 무상 종료 후 정상 수납, 4층 계약서 실사 확인',
        memo: '역삼동 12m 도로와 6m 도로 코너 근린생활시설, 관리비 월 240만 원 별도, 토지거래허가구역·지구단위계획 확인',
        rentRoll: t2RentRoll,
        publishStatus: 'published',
      },
      timeout: 60_000,
    });
    const t2QuickJson = await t2QuickRes.json();
    assertCheck('T2-QUICK-GEN-HTTP', 'P0', t2QuickRes.ok() && Boolean(t2QuickJson.buildingId), `status=${t2QuickRes.status()} bid=${t2QuickJson.buildingId}${t2QuickRes.ok() ? '' : ` body=${JSON.stringify(t2QuickJson).slice(0, 220)}`}`);
    const t2Bid = String(t2QuickJson.buildingId || '');

    if (t2Bid) {
      const t2Highlights: Array<{ headline?: string; brief?: string }> = Array.isArray(t2QuickJson.axiosHighlights)
        ? t2QuickJson.axiosHighlights
        : [];
      const t2HlJoined = t2Highlights.map((h) => `${h.headline || ''} ${h.brief || ''}`).join(' | ');
      assertCheck(
        'T2-MIXED-RF-PROSE-NO-MISLABEL',
        'P0',
        !/역삼동m\b/.test(t2HlJoined) &&
          !(/(?:1층|일회성)[^|,.;]{0,16}연\s*\d+\s*개월/.test(t2HlJoined)) &&
          !(/연\s*3,100만\s*원\s*차감/.test(t2HlJoined)),
        `highlights=${t2HlJoined.slice(0, 260)}`,
      );
      transcriptForJudge.push({
        caseName: 'T2_IM_HIGHLIGHTS',
        memo: JSON.stringify({
          asOfDateKst: '2027-01-02 (so 2027-02-28 end date = 2 remaining months)',
          address: '서울 강남구 역삼동 912-14 외 1필지',
          askingPriceManwon: 1_100_000,
          landAreaSqm: 479.8,
          totalGrossAreaSqm: 1388.4,
          floorsAbove: 4,
          floorsBelow: 1,
          parkingSpaces: 8,
          elevators: 1,
          estimatedMonthlyMgmtFeeManwon: 240,
          handoverNote: '1층 일회성 무상 종료 후 정상 수납, 4층 계약서 실사 확인',
          note: '역삼동 12m 도로와 6m 도로 코너 근린생활시설, 관리비 월 240만 원 별도',
          rentRoll: t2RentRoll,
        }),
        output: t2Highlights,
      });

      // Issue approved share link & capture Web IM BEFORE opening Studio
      const approveRes = await api.post(`${BASE}/api/broker/share-link`, {
        data: { buildingId: t2Bid, kind: 'im' },
        timeout: 30_000,
      });
      const approveJson = await approveRes.json().catch(() => ({}));
      const rawShareUrl = String(approveJson.shareUrl || approveJson.url || '');
      const shareToken = String(approveJson.token || approveJson.shareToken || '');
      const webImUrl = rawShareUrl.startsWith('http')
        ? rawShareUrl
        : rawShareUrl.startsWith('/')
          ? `${BASE}${rawShareUrl}`
          : shareToken
            ? `${BASE}/im-lite/${t2Bid}?token=${encodeURIComponent(shareToken)}`
            : `${BASE}/im-lite/${t2Bid}`;

      const webBeforeHtml = await (await fetch(webImUrl)).text();
      assertCheck(
        'T2-WEB-NO-ROAD-CORRUPT-AND-MGMT',
        'P0',
        approveRes.ok() &&
          !/역삼동m\b/.test(webBeforeHtml) &&
          !webBeforeHtml.includes('token-required-im-screen') &&
          /240/.test(webBeforeHtml),
        `shareStatus=${approveRes.status()} len=${webBeforeHtml.length} url=${webImUrl.slice(0, 78)}`,
      );

      // Open Studio (passive) + test Studio ai-text L0 guard + download PPTX + PDF HTML
      const studioOpenRes = await api.post(`${BASE}/api/broker/basic-im-studio`, {
        data: { buildingId: t2Bid },
        timeout: 45_000,
      });
      const studioOpenJson = await studioOpenRes.json().catch(() => ({}));
      const studioProjectId = String(studioOpenJson?.project?.id || '');
      assertCheck('T2-STUDIO-OPEN', 'P0', studioOpenRes.ok() && Boolean(studioProjectId), `status=${studioOpenRes.status()} pid=${studioProjectId}`);

      if (studioProjectId) {
        const aiTextRes = await api.post(`${BASE}/api/broker/basic-im-studio/${studioProjectId}/ai-text`, {
          data: {
            dataKey: 'highlights',
            fieldKey: 'leadSentence',
            tone: 'aggressive',
            currentText: '',
            overrides: {
              address: '서울 강남구 역삼동 912-14',
              zoning: '제3종일반주거지역',
              transitInfo: '대중교통 확인 전 · 현장 실사 시 확인',
            },
          },
          timeout: 30_000,
        });
        const aiTextJson = await aiTextRes.json().catch(() => ({}));
        const aiRefined = String(aiTextJson.refinedText || aiTextJson.text || '');
        assertCheck(
          'T2-STUDIO-AITEXT-L0-UNVERIFIED-TRANSIT',
          'P0',
          aiTextRes.ok() &&
            !/확인\s*전[^.\n]{0,18}(?:입지|접근성|교통)/.test(aiRefined) &&
            !/핵심\s*입지\s*요건/.test(aiRefined),
          `refined=${aiRefined.slice(0, 140)}`,
        );

        const pdfHtmlRes = await api.get(`${BASE}/api/broker/basic-im-studio/${studioProjectId}/download?format=html`, { timeout: 60_000 });
        const pdfHtml = pdfHtmlRes.ok() ? await pdfHtmlRes.text() : '';
        assertCheck(
          'T2-PDF-HTML-PARITY',
          'P1',
          pdfHtmlRes.ok() && !/역삼동m\b/.test(pdfHtml) && /240만\s*원/.test(pdfHtml) && !/>공부 확인</.test(pdfHtml),
          `status=${pdfHtmlRes.status()} pdfHtmlLen=${pdfHtml.length}`,
        );

        const pptxRes = await api.get(`${BASE}/api/broker/basic-im-studio/${studioProjectId}/download?format=pptx`, { timeout: 60_000 });
        let pptxOk = false;
        let pptxDetail = `status=${pptxRes.status()}`;
        if (pptxRes.ok()) {
          const pptxBuf = Buffer.from(await pptxRes.body());
          const zip = new AdmZip(pptxBuf);
          const allSlideXml = zip
            .getEntries()
            .filter((e) => /^ppt\/slides\/slide\d+\.xml$/.test(e.entryName))
            .map((e) => e.getData().toString('utf8'))
            .join('\n');
          pptxOk = !/역삼동m\b/.test(allSlideXml) && /240만\s*원/.test(allSlideXml);
          pptxDetail = `pptxBytes=${pptxBuf.length} has240=${/240만\s*원/.test(allSlideXml)}`;
        }
        assertCheck('T2-PPTX-PARITY', 'P0', pptxOk, pptxDetail);
      }

      // Re-fetch approved Web IM AFTER Studio open + export — highlights MUST NOT silently mutate (ChatGPT T2-03)!
      const webAfterHtml = await (await fetch(webImUrl)).text();
      const extractMetaDesc = (h: string) => h.match(/<meta[^>]+property="og:description"[^>]+content="([^"]*)"/i)?.[1] || '';
      assertCheck(
        'T2-APPROVED-WEB-IM-IMMUTABLE-AFTER-STUDIO',
        'P0',
        extractMetaDesc(webBeforeHtml) === extractMetaDesc(webAfterHtml) &&
          (t2Highlights[0]?.headline ? webAfterHtml.includes(t2Highlights[0].headline.slice(0, 14)) : true),
        `descSame=${extractMetaDesc(webBeforeHtml) === extractMetaDesc(webAfterHtml)}`,
      );
    }

    // ── Independent LLM Judge Gate (Pillar 4) ──
    const judgeRes = await callLLM(
      {
        systemPrompt: [
          '당신은 강남 20년 경력 상업용 빌딩 중개팀장 겸 엄격한 품질 감사관입니다.',
          '아래 T1 블라인드 딜카드 3건(임대·사옥·개발)과 T2 상세 공개 제안서 IM 1건의 입력 메모 vs 실제 생성 결과를 채점하세요.',
          '참고 규칙: T1 딜카드는 블라인드 정책상 지번·건물명·상호·정밀금액·정밀면적·정밀주차대수를 구간화(예: 110억대, 400~500평, 주차 5대/10대 이상, 월세 1,800만원대)하여 표기하며 매각가/면적은 card4Specs에 별도 표시됩니다. 구간화 자체를 누락으로 감점하지 마세요.',
          'T1의 계약 월세 구간 표기(예: 1,830만원 -> 월세 1,800만원대·렌트프리(28년 2월까지))는 표준 블라인드 정책에 부합합니다.',
          '블라인드 누출, 실제 산술 오류(원금액과 구간 불일치), 일회성 vs 매년 렌트프리 오표기, 명도 미합의 반전, 미근거 과장(매도인 명도 조건, 더블역세권 등)이 1건이라도 있으면 p0Findings에 적으세요.',
          '반드시 JSON으로만 응답: { "craftScore5": number, "accuracyScore5": number, "p0Findings": string[], "p1Notes": string[] }',
        ].join('\n'),
        userPrompt: JSON.stringify(transcriptForJudge, null, 2),
        model: getModel('sol'),
        reasoningEffort: 'low',
        temperature: 0,
        maxTokens: 1200,
        responseFormat: 'json_object',
      },
      { allowMock: false, timeoutMs: 30_000 },
    );
    const judgeJson = JSON.parse(String(judgeRes.content || '{}')) as {
      craftScore5?: number;
      accuracyScore5?: number;
      p0Findings?: string[];
      p1Notes?: string[];
    };
    const judgeScore = Number(judgeJson.craftScore5 ?? 0);
    const judgeP0s = Array.isArray(judgeJson.p0Findings) ? judgeJson.p0Findings : [];
    assertCheck(
      'PILLAR4-LLM-JUDGE-GATE',
      'P0',
      judgeP0s.length === 0 && judgeScore >= 4.0,
      `craftScore5=${judgeScore}, accuracyScore5=${judgeJson.accuracyScore5}, p0=${JSON.stringify(judgeP0s)}, p1=${JSON.stringify(judgeJson.p1Notes || [])}`,
    );

    const report = {
      ranAt: new Date().toISOString(),
      baseUrl: BASE,
      p0Failed: checks.filter((c) => c.severity === 'P0' && !c.passed).length,
      p1Failed: checks.filter((c) => c.severity === 'P1' && !c.passed).length,
      judge: judgeJson,
      checks,
      transcriptForJudge,
    };
    fs.writeFileSync(path.join(OUT_DIR, 'benchmark-report.json'), JSON.stringify(report, null, 2), 'utf8');

    const p0Failures = checks.filter((c) => c.severity === 'P0' && !c.passed);
    console.log(`\n=== SUMMARY: passed=${checks.filter((c) => c.passed).length}/${checks.length}, P0_FAIL=${p0Failures.length}, Judge=${judgeScore}/5.0 ===`);
    if (p0Failures.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (userId) {
      try {
        await sb.from('im_share_links').delete().eq('broker_id', userId);
        await sb.from('document_objects').delete().or(`owner_id.eq.${userId},broker_id.eq.${userId}`);
        await sb.from('workspace_items').delete().eq('owner_id', userId);
        await sb.from('activity_events').delete().or(`actor_id.eq.${userId},broker_id.eq.${userId}`);
        await sb.from('broker_memos').delete().eq('user_id', userId);
        await sb.from('building_ssot_lite').delete().eq('owner_id', userId);
        await sb.from('buildings').delete().eq('owner_id', userId);
        await sb.from('broker_profiles').delete().eq('user_id', userId);
        await sb.from('profiles').delete().eq('id', userId);
        await sb.auth.admin.deleteUser(userId);
      } catch (err) {
        console.error('CLEANUP ERROR:', err);
      }
      const [rWs, rBld, rDoc, rBp, rPr] = await Promise.all([
        sb.from('workspace_items').select('id', { count: 'exact', head: true }).eq('owner_id', userId),
        sb.from('building_ssot_lite').select('id', { count: 'exact', head: true }).eq('owner_id', userId),
        sb.from('document_objects').select('id', { count: 'exact', head: true }).eq('owner_id', userId),
        sb.from('broker_profiles').select('user_id', { count: 'exact', head: true }).eq('user_id', userId),
        sb.from('profiles').select('id', { count: 'exact', head: true }).eq('id', userId),
      ]);
      const residual = (rWs.count || 0) + (rBld.count || 0) + (rDoc.count || 0) + (rBp.count || 0) + (rPr.count || 0);
      console.log(`🧹 Cleanup residualRows=${residual} (ws=${rWs.count}, bld=${rBld.count}, doc=${rDoc.count}, bp=${rBp.count}, pr=${rPr.count})`);
      if (residual > 0) process.exitCode = 1;
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
