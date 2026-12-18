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
  BASIC_IM_COEVOLUTION_AXES,
  BASIC_IM_COEVOLUTION_DEFECT_CODES,
  BASIC_IM_UAT_2TESTER_CHECK_ITEMS,
  QA_BASIC_IM_UAT_2TESTER_WORKBENCH_ID,
} from '@/lib/testguide/basic-im-uat-2tester-data';

const SSOT_PATH = path.join(
  process.cwd(),
  'credeal/ssot/qa-kits/06-basic-im-2tester-uat-guide-v1.html',
);
const DOCS_PATH = path.join(
  process.cwd(),
  'docs/06-basic-im-2tester-uat-guide-v1.html',
);

describe('Basic IM 2인 베타테스터 UAT HTML 가이드 (공진화 직결)', () => {
  const prevQaKey = process.env.QA_ACCESS_KEY;
  const prevEnforce = process.env.CRE_ENFORCE_QA_GATE;

  beforeEach(() => {
    process.env.QA_ACCESS_KEY = 'unit-test-uat-2tester-key';
    process.env.CRE_ENFORCE_QA_GATE = '1';
  });

  afterEach(() => {
    if (prevQaKey === undefined) delete process.env.QA_ACCESS_KEY;
    else process.env.QA_ACCESS_KEY = prevQaKey;
    if (prevEnforce === undefined) delete process.env.CRE_ENFORCE_QA_GATE;
    else process.env.CRE_ENFORCE_QA_GATE = prevEnforce;
  });

  it('SSOT(credeal/ssot/qa-kits)와 docs HTML 파일이 바이트 단위로 100% 동일하고 JS 구문·필수 공진화 마커를 포함한다', () => {
    expect(fs.existsSync(SSOT_PATH)).toBe(true);
    expect(fs.existsSync(DOCS_PATH)).toBe(true);

    const ssotHtml = fs.readFileSync(SSOT_PATH, 'utf8');
    const docsHtml = fs.readFileSync(DOCS_PATH, 'utf8');
    expect(docsHtml).toBe(ssotHtml);

    // Script syntax check (will throw SyntaxError if broken)
    const scriptMatch = ssotHtml.match(/<script>([\s\S]*?)<\/script>/);
    expect(scriptMatch).not.toBeNull();
    expect(() => new Function(scriptMatch![1])).not.toThrow();

    for (const item of BASIC_IM_UAT_2TESTER_CHECK_ITEMS) {
      expect(ssotHtml).toContain(`id: '${item.id}'`);
    }
    for (const axis of BASIC_IM_COEVOLUTION_AXES) {
      expect(ssotHtml).toContain(axis);
    }
    for (const code of BASIC_IM_COEVOLUTION_DEFECT_CODES) {
      expect(ssotHtml).toContain(code);
    }
    expect(ssotHtml).toContain(QA_BASIC_IM_UAT_2TESTER_WORKBENCH_ID);
    expect(ssotHtml).toContain('zero_hint_telemetry');
    expect(ssotHtml).not.toMatch(/<script\s+src=/i);
  });

  it('testguide-assets/kits/basic-im-uat 라우트는 QA 키 없이 404 차단하고 유효 키로 HTML·다운로드 헤더를 서빙한다', async () => {
    const blockedReq = new NextRequest(
      'http://localhost:3000/api/public/testguide-assets/kits/basic-im-uat',
    );
    const blockedRes = await getTestguideAsset(blockedReq, {
      params: Promise.resolve({ slug: ['kits', 'basic-im-uat'] }),
    });
    expect(blockedRes.status).toBe(404);

    const okReq = new NextRequest(
      'http://localhost:3000/api/public/testguide-assets/kits/basic-im-uat?qaKey=unit-test-uat-2tester-key',
    );
    const okRes = await getTestguideAsset(okReq, {
      params: Promise.resolve({ slug: ['kits', 'basic-im-uat'] }),
    });
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('content-type')).toContain('text/html');
    expect(okRes.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    const bodyText = await okRes.text();
    expect(bodyText).toContain('Basic IM 2인 베타테스터 UAT 안내서');

    const dlReq = new NextRequest(
      'http://localhost:3000/api/public/testguide-assets/kits/im-uat?download=1&qaKey=unit-test-uat-2tester-key',
    );
    const dlRes = await getTestguideAsset(dlReq, {
      params: Promise.resolve({ slug: ['kits', 'im-uat'] }),
    });
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers.get('content-disposition')).toContain('attachment;');
  });

  it('POST /api/public/qa-workbench는 2인 UAT 8개 미션 판정을 정확히 집계하고 testguide/qa-signoff/qa-beta-v4에 진입 링크가 탑재되어 있다', async () => {
    const req = new NextRequest(
      'http://localhost:3000/api/public/qa-workbench?qaKey=unit-test-uat-2tester-key',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          mode: 'submit',
          workbenchId: QA_BASIC_IM_UAT_2TESTER_WORKBENCH_ID,
          sessionId: 'im2u-unit-01',
          testerName: '김중개',
          testerOrg: '2인UAT',
          elapsedSeconds: 420,
          overallComment: '2인 교차 테스트',
          records: {
            A1: { status: 'PASS', elapsedSeconds: 90 },
            A2: { status: 'PASS', elapsedSeconds: 80 },
            A3: { status: 'PASS', elapsedSeconds: 70 },
            A4: { status: 'FAIL', elapsedSeconds: 60 }, // S0 fail
            B1: { status: 'PASS', elapsedSeconds: 40 },
            B2: { status: 'PASS', elapsedSeconds: 30 },
            B3: { status: 'NEEDS_POLISH', elapsedSeconds: 30 },
            B4: { status: 'FAIL', elapsedSeconds: 20 }, // S1 fail
          },
        }),
      },
    );

    const res = await postQaWorkbench(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.summary.completedCount).toBe(8);
    expect(json.summary.passCount).toBe(5);
    expect(json.summary.polishCount).toBe(1);
    expect(json.summary.failCount).toBe(2);
    expect(json.summary.s0FailCount).toBe(1);
    expect(json.summary.verdictLabel).toContain('즉시 출시 중단');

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
    expect(testguideSrc).toContain('/api/public/testguide-assets/kits/basic-im-uat');
    expect(signoffSrc).toContain('/api/public/testguide-assets/kits/basic-im-uat');
    expect(betaV4Src).toContain('/api/public/testguide-assets/kits/basic-im-uat');
  });
});
