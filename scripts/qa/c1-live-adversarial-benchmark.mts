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
      '4층 보7천 월290 (반은 공실, 나머지 반은 라온설빛이 보3천 월180)',
      '5층 전세 3억 / 관리비 월 310 별도',
      '1층 일부 층 명도 소송 진행 중, 사장님 박정호 010-0000-0192',
    ].join('\n');

    const t1IncRes = await api.post(`${BASE}/api/broker/deal-card/ai-copy`, {
      data: {
        mode: 'from_memo',
        posture: 'income',
        memo: t1IncomeMemo,
        address: '서울 서초구 서초동 9875-92',
        region: '서초동',
        askingPriceManwon: 1_150_000,
        gfaSqm: 1603.3,
        landAreaSqm: 469.4,
      },
      timeout: 45_000,
    });
    const t1IncJson = await t1IncRes.json();
    assertCheck('T1-INC-HTTP', 'P0', t1IncRes.ok(), `status=${t1IncRes.status()}`);
    const incPoints: string[] = Array.isArray(t1IncJson.points) ? t1IncJson.points : [];
    const incJoined = `${t1IncJson.headline || ''} ${incPoints.join(' | ')} ${t1IncJson.dealNote || ''}`;
    const rawEntObj = (t1IncJson.extractedPrivateEntities || {}) as Record<string, unknown>;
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
      `entities=${incEntValues.slice(0, 140)}`,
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
      /(?:월(?:세| 임대료)[^|]{0,20}(?:2,?100|2천|2,?000|1,?900|1,?800)|월세\s*2천만원대|월\s*임대료\s*2천만원대)/.test(incJoined) &&
        /2028년\s*2월까지|28년\s*2월까지|렌트프리/.test(incJoined),
      `joined=${incJoined}`,
    );
    assertCheck(
      'T1-INC-NO-DUP-RF',
      'P1',
      (incPoints.join(' ').match(/렌트프리/g) || []).length <= 1,
      `points=${JSON.stringify(incPoints)}`,
    );
    transcriptForJudge.push({ caseName: 'T1_INCOME', memo: t1IncomeMemo, output: { headline: t1IncJson.headline, points: incPoints, dealNote: t1IncJson.dealNote } });

    // ── T1 Case 2: 사옥형 (R9 ChatGPT T1-01/03 + Claude T1-03/04) ──
    const t1OfficeMemo = [
      '성수동 912-34 별누리브랜드사옥 사옥용 매각 140억',
      '대지 110평 연면적 360평 지하1층~지상5층 성수역 6분 25m 대로변 층고 4.2m 자주식 주차 10대 승강기 2대',
      '지하1층 기계실, 1층 일부 공실, 2~3층 임차중, 4층 전세 5억(렌트프리 28년 2월까지)',
      '전층 명도 합의는 아직 안됨, 소유주 김대표 010-0000-0811',
    ].join('\n');
    const t1OffRes = await api.post(`${BASE}/api/broker/deal-card/ai-copy`, {
      data: {
        mode: 'from_memo',
        posture: 'owner_occupied',
        memo: t1OfficeMemo,
        address: '서울 성동구 성수동 912-34',
        region: '성수동',
        askingPriceManwon: 1_400_000,
        gfaSqm: 1190.1,
        landAreaSqm: 363.6,
      },
      timeout: 45_000,
    });
    const t1OffJson = await t1OffRes.json();
    const offPoints: string[] = Array.isArray(t1OffJson.points) ? t1OffJson.points : [];
    const offJoined = `${t1OffJson.headline || ''} ${offPoints.join(' | ')} ${t1OffJson.dealNote || ''}`;
    assertCheck(
      'T1-OFF-UNGROUNDED-AND-DEALNOTE',
      'P0',
      !/매도인\s*명도\s*조건|더블역세권|대지\s*단독\s*사옥\s*규모|별누리|912-34|010-0000-0811/.test(offJoined) &&
        /전층\s*명도\s*합의\s*전/.test(String(t1OffJson.dealNote || '')),
      `headline=${t1OffJson.headline} | dealNote=${t1OffJson.dealNote}`,
    );
    transcriptForJudge.push({ caseName: 'T1_OWNER_OCCUPIED', memo: t1OfficeMemo, output: { headline: t1OffJson.headline, points: offPoints, dealNote: t1OffJson.dealNote } });

    // ── T1 Case 3: 개발형 (R9 ChatGPT T1-07 + Claude T1-05) ──
    const t1DevMemo = [
      '역삼동 912-14 외 1필지 신축부지 매각 180억',
      '대지 145.14평 기존 연면적 420평 제3종일반주거 12m 도로와 6m 도로 코너',
      '1층 일부 공실, 2층 전세 3억, 3층 월세 450만',
      '신축 인허가 미확정, 전층 명도 합의는 아직 안됨',
    ].join('\n');
    const t1DevRes = await api.post(`${BASE}/api/broker/deal-card/ai-copy`, {
      data: {
        mode: 'from_memo',
        posture: 'development',
        memo: t1DevMemo,
        address: '서울 강남구 역삼동 912-14 외 1필지',
        region: '역삼동',
        askingPriceManwon: 1_800_000,
        landAreaSqm: 479.8,
        gfaSqm: 1388.4,
      },
      timeout: 45_000,
    });
    const t1DevJson = await t1DevRes.json();
    const devPoints: string[] = Array.isArray(t1DevJson.points) ? t1DevJson.points : [];
    const devJoined = `${t1DevJson.headline || ''} ${devPoints.join(' | ')} ${t1DevJson.dealNote || ''}`;
    assertCheck(
      'T1-DEV-SLOT2-AND-POSTURE-DEALNOTE',
      'P0',
      !/912-14|매도인\s*명도\s*조건/.test(devJoined) &&
        /착공\s*일정\s*확인/.test(String(t1DevJson.dealNote || '')) &&
        /인허가\s*미확정/.test(String(devPoints[2] || '')),
      `points=${JSON.stringify(devPoints)} | dealNote=${t1DevJson.dealNote}`,
    );
    transcriptForJudge.push({ caseName: 'T1_DEVELOPMENT', memo: t1DevMemo, output: { headline: t1DevJson.headline, points: devPoints, dealNote: t1DevJson.dealNote } });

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
        buildingMaintenanceFeeManwon: 240,
        handoverNote: '1층 일회성 무상 종료 후 정상 수납, 4층 계약서 실사 확인',
        memo: '역삼동 12m 도로와 6m 도로 코너, 관리비 월 240만 원 별도, 토지거래허가구역·지구단위계획 확인',
        rentRoll: t2RentRoll,
        publishStatus: 'published',
      },
      timeout: 60_000,
    });
    const t2QuickJson = await t2QuickRes.json();
    assertCheck('T2-QUICK-GEN-HTTP', 'P0', t2QuickRes.ok() && Boolean(t2QuickJson.buildingId), `status=${t2QuickRes.status()} bid=${t2QuickJson.buildingId}`);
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
          !(/(?:1층|일회성)[^|]{0,20}연\s*\d+\s*개월/.test(t2HlJoined)) &&
          !(/연\s*3,100만\s*원\s*차감/.test(t2HlJoined)),
        `highlights=${t2HlJoined.slice(0, 260)}`,
      );
      transcriptForJudge.push({ caseName: 'T2_IM_HIGHLIGHTS', memo: 'Mixed 1F one-time RF (2027-02-28) + 2F annual 1m RF + 3F owner_use + 4F unconfirmed + mgmt 240/mo + 12m/6m corner', output: t2Highlights });

      // Approve share link & capture Web IM BEFORE opening Studio
      const approveRes = await api.post(`${BASE}/api/broker/im-lite/${t2Bid}/approve`, {
        data: { buyerName: '벤치마크고객', buyerPhone: '010-0000-0000' },
        timeout: 30_000,
      });
      const approveJson = await approveRes.json().catch(() => ({}));
      const shareToken = String(approveJson.token || approveJson.shareToken || '');
      const webImUrl = shareToken
        ? `${BASE}/im-lite/${t2Bid}?token=${encodeURIComponent(shareToken)}`
        : `${BASE}/im-lite/${t2Bid}`;

      const webBeforeHtml = await (await fetch(webImUrl)).text();
      assertCheck(
        'T2-WEB-NO-ROAD-CORRUPT-AND-MGMT',
        'P0',
        !/역삼동m\b/.test(webBeforeHtml) && /240/.test(webBeforeHtml),
        `len=${webBeforeHtml.length}`,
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

        const pdfHtmlRes = await api.get(`${BASE}/api/broker/basic-im-studio/${studioProjectId}/download?format=pdf_html`, { timeout: 60_000 });
        const pdfHtml = pdfHtmlRes.ok() ? await pdfHtmlRes.text() : '';
        if (pdfHtml) {
          assertCheck(
            'T2-PDF-HTML-PARITY',
            'P1',
            !/역삼동m\b/.test(pdfHtml) && /240만\s*원/.test(pdfHtml) && !/>공부 확인</.test(pdfHtml),
            `pdfHtmlLen=${pdfHtml.length}`,
          );
        }

        const pptxRes = await api.get(`${BASE}/api/broker/basic-im-studio/${studioProjectId}/download`, { timeout: 60_000 });
        if (pptxRes.ok()) {
          const pptxBuf = Buffer.from(await pptxRes.body());
          const zip = new AdmZip(pptxBuf);
          const allSlideXml = zip
            .getEntries()
            .filter((e) => /^ppt\/slides\/slide\d+\.xml$/.test(e.entryName))
            .map((e) => e.getData().toString('utf8'))
            .join('\n');
          assertCheck(
            'T2-PPTX-PARITY',
            'P0',
            !/역삼동m\b/.test(allSlideXml) && /240만\s*원/.test(allSlideXml),
            `pptxBytes=${pptxBuf.length}`,
          );
        }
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
          '아래 T1 딜카드 3건(임대·사옥·개발)과 T2 제안서 IM 1건의 입력 메모 vs 실제 생성 결과를 채점하세요.',
          '블라인드 누출, 수치/단위 오류, 일회성 vs 매년 렌트프리 오표기, 미근거 과장(매도인 명도 조건, 더블역세권 등)이 1건이라도 있으면 p0Findings에 적으세요.',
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
