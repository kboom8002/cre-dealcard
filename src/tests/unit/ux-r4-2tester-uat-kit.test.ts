import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: vi.fn(() => ({
    from: vi.fn(() => ({
      insert: vi.fn(async () => ({ error: null })),
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          order: vi.fn(() => ({
            limit: vi.fn(async () => ({ data: [], error: null })),
          })),
        })),
      })),
    })),
  })),
}));

vi.mock('@/lib/auth-guard', () => ({
  requireBroker: vi.fn(async () => ({
    error: new Response(JSON.stringify({ ok: false }), { status: 401 }),
  })),
}));

import { GET as getTestguideAsset } from '@/app/api/public/testguide-assets/[...slug]/route';
import { POST as postQaWorkbench } from '@/app/api/public/qa-workbench/route';
import {
  QA_UX_R4_UAT_2TESTER_COHORT,
  QA_UX_R4_UAT_2TESTER_WORKBENCH_ID,
  UX_R4_COEVOLUTION_AXES,
  UX_R4_COEVOLUTION_DEFECT_CODES,
  UX_R4_UAT_2TESTER_CHECK_ITEMS,
} from '@/lib/testguide/ux-r4-uat-2tester-data';

const SSOT_PATH = path.join(
  process.cwd(),
  'credeal/ssot/qa-kits/07-ux-r4-2tester-uat-guide-v1.html',
);
const DOCS_PATH = path.join(
  process.cwd(),
  'docs/07-ux-r4-2tester-uat-guide-v1.html',
);

describe('UI/UX R4 2인 베타테스터(기획자·중개인) UAT HTML 가이드 (공진화 직결)', () => {
  const prevQaKey = process.env.QA_ACCESS_KEY;
  const prevEnforce = process.env.CRE_ENFORCE_QA_GATE;

  beforeEach(() => {
    process.env.QA_ACCESS_KEY = 'unit-test-ux-r4-uat-key';
    process.env.CRE_ENFORCE_QA_GATE = '1';
  });

  afterEach(() => {
    if (prevQaKey === undefined) delete process.env.QA_ACCESS_KEY;
    else process.env.QA_ACCESS_KEY = prevQaKey;
    if (prevEnforce === undefined) delete process.env.CRE_ENFORCE_QA_GATE;
    else process.env.CRE_ENFORCE_QA_GATE = prevEnforce;
  });

  it('SSOT(credeal/ssot/qa-kits)와 docs HTML 파일이 바이트 단위로 동일하고 JS 구문·12대 미션·7대 실기기 관문·공진화 마커를 포함한다', () => {
    expect(fs.existsSync(SSOT_PATH)).toBe(true);
    expect(fs.existsSync(DOCS_PATH)).toBe(true);

    const ssotHtml = fs.readFileSync(SSOT_PATH, 'utf8');
    const docsHtml = fs.readFileSync(DOCS_PATH, 'utf8');
    expect(docsHtml).toBe(ssotHtml);

    const scriptMatch = ssotHtml.match(/<script>([\s\S]*?)<\/script>/);
    expect(scriptMatch).not.toBeNull();
    expect(() => new Function(scriptMatch![1])).not.toThrow();

    expect(UX_R4_UAT_2TESTER_CHECK_ITEMS).toHaveLength(12);
    for (const item of UX_R4_UAT_2TESTER_CHECK_ITEMS) {
      expect(ssotHtml).toContain(`id: '${item.id}'`);
    }
    for (const axis of UX_R4_COEVOLUTION_AXES) {
      expect(ssotHtml).toContain(axis.code);
    }
    for (const code of UX_R4_COEVOLUTION_DEFECT_CODES) {
      expect(ssotHtml).toContain(code);
    }
    for (const gate of ['T05', 'T18', 'T19', 'T25', 'T33', 'T35', 'T36']) {
      expect(ssotHtml).toContain(gate);
    }

    expect(ssotHtml).toContain(QA_UX_R4_UAT_2TESTER_WORKBENCH_ID);
    expect(ssotHtml).toContain(QA_UX_R4_UAT_2TESTER_COHORT);
    expect(ssotHtml).toContain('zero_hint_telemetry');
    expect(ssotHtml).toContain('field.csv');
    expect(ssotHtml).not.toMatch(/<script\s+src=/i);
  });

  it('testguide-assets/kits/ux-r4-uat 및 ux-uat 라우트는 QA 키 없이 404 차단하고 유효 키로 HTML·다운로드 헤더를 서빙한다', async () => {
    const blockedReq = new NextRequest(
      'http://localhost:3000/api/public/testguide-assets/kits/ux-r4-uat',
    );
    const blockedRes = await getTestguideAsset(blockedReq, {
      params: Promise.resolve({ slug: ['kits', 'ux-r4-uat'] }),
    });
    expect(blockedRes.status).toBe(404);

    const okReq = new NextRequest(
      'http://localhost:3000/api/public/testguide-assets/kits/ux-r4-uat?qaKey=unit-test-ux-r4-uat-key',
    );
    const okRes = await getTestguideAsset(okReq, {
      params: Promise.resolve({ slug: ['kits', 'ux-r4-uat'] }),
    });
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('content-type')).toContain('text/html');
    expect(okRes.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    const bodyText = await okRes.text();
    expect(bodyText).toContain(QA_UX_R4_UAT_2TESTER_WORKBENCH_ID);

    const dlReq = new NextRequest(
      'http://localhost:3000/api/public/testguide-assets/kits/ux-uat?download=1&qaKey=unit-test-ux-r4-uat-key',
    );
    const dlRes = await getTestguideAsset(dlReq, {
      params: Promise.resolve({ slug: ['kits', 'ux-uat'] }),
    });
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers.get('content-disposition')).toContain('attachment;');
  });

  it('POST /api/public/qa-workbench는 12개 미션 submit과 zero_hint_telemetry(ux-r4-2tester)를 처리하고 3개 QA 허브에 탑재되어 있다', async () => {
    const records: Record<string, { status: 'PASS' | 'NEEDS_POLISH' | 'FAIL'; elapsedSeconds: number }> = {
      B1: { status: 'PASS', elapsedSeconds: 30 },
      B2: { status: 'FAIL', elapsedSeconds: 65 }, // S0 fail
      B3: { status: 'PASS', elapsedSeconds: 50 },
      B4: { status: 'PASS', elapsedSeconds: 45 },
      B5: { status: 'PASS', elapsedSeconds: 40 },
      B6: { status: 'NEEDS_POLISH', elapsedSeconds: 35 },
      P1: { status: 'PASS', elapsedSeconds: 30 },
      P2: { status: 'PASS', elapsedSeconds: 40 },
      P3: { status: 'PASS', elapsedSeconds: 45 },
      P4: { status: 'PASS', elapsedSeconds: 50 },
      P5: { status: 'PASS', elapsedSeconds: 30 },
      P6: { status: 'PASS', elapsedSeconds: 40 },
    };

    const submitReq = new NextRequest(
      'http://localhost:3000/api/public/qa-workbench?qaKey=unit-test-ux-r4-uat-key',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          mode: 'submit',
          workbenchId: QA_UX_R4_UAT_2TESTER_WORKBENCH_ID,
          sessionId: 'uxr4-unit-01',
          testerName: '이중개',
          testerOrg: 'UXR4-2인UAT',
          elapsedSeconds: 500,
          overallComment: '기획자·중개인 교차 검수',
          records,
        }),
      },
    );

    const submitRes = await postQaWorkbench(submitReq);
    expect(submitRes.status).toBe(200);
    const submitJson = await submitRes.json();
    expect(submitJson.ok).toBe(true);
    expect(submitJson.summary.completedCount).toBe(12);
    expect(submitJson.summary.passCount).toBe(10);
    expect(submitJson.summary.polishCount).toBe(1);
    expect(submitJson.summary.failCount).toBe(1);
    expect(submitJson.summary.s0FailCount).toBe(1);
    expect(submitJson.summary.verdictLabel).toContain('즉시 출시 중단');

    const telemetryReq = new NextRequest(
      'http://localhost:3000/api/public/qa-workbench?qaKey=unit-test-ux-r4-uat-key',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          mode: 'zero_hint_telemetry',
          sessionId: 'uxr4-unit-01',
          actorRole: 'broker',
          guideKind: 'web_testguide',
          cohort: QA_UX_R4_UAT_2TESTER_COHORT,
          viewportBucket: 'mobile-390',
          hintsOpened: ['B2'],
          hesitationCount: 1,
          misclickCount: 0,
          stepVerdicts: {
            B1: 'PASS',
            B2: 'FAIL',
          },
        }),
      },
    );

    const telemetryRes = await postQaWorkbench(telemetryReq);
    expect(telemetryRes.status).toBe(200);
    const telemetryJson = await telemetryRes.json();
    expect(telemetryJson.ok).toBe(true);

    const testguideSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/testguide/page.tsx'),
      'utf8',
    );
    const signoffSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/qa-signoff/page.tsx'),
      'utf8',
    );
    const betaV4Src = fs.readFileSync(
      path.join(process.cwd(), 'src/app/qa-beta-v4/page.tsx'),
      'utf8',
    );
    expect(testguideSrc).toContain('/api/public/testguide-assets/kits/ux-r4-uat');
    expect(signoffSrc).toContain('/api/public/testguide-assets/kits/ux-r4-uat');
    expect(betaV4Src).toContain('/api/public/testguide-assets/kits/ux-r4-uat');
  });
});
