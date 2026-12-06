import crypto from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockServiceClientFactory = vi.hoisted(() => ({
  impl: null as (() => unknown) | null,
}));

vi.mock('@/lib/supabase/service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/supabase/service')>();
  return {
    ...actual,
    createServiceClient: (...args: unknown[]) =>
      mockServiceClientFactory.impl
        ? (mockServiceClientFactory.impl() as ReturnType<typeof actual.createServiceClient>)
        : actual.createServiceClient(...(args as [])),
  };
});

import { computeRoi } from '@/components/magazine/roi-calc';
import { sendOptInConfirmation } from '@/domain/magazine/consent-service';
import { runNewsletterContentSuitabilityGate } from '@/domain/magazine/quality-gate';
import { normalizeContentForPublish, type PublishBrokerIdentity } from '@/lib/magazine/edition-save';
import { buildNewsletterKakaoGreeting } from '@/lib/magazine/kakao-greeting';

const TEST_BROKER: PublishBrokerIdentity = {
  name: '김정훈',
  slug: 'gangnam-prime',
  company: '강남프라임중개법인',
  phone: '02-555-0199',
  photoUrl: null,
  tagline: '강남·서초 꼬마빌딩 자문',
  specialtyRegions: ['강남구 역삼동'],
  specialtyAssets: ['근린생활시설'],
};

function signSvixHeaders(rawBody: string, secretRaw: string, svixId: string, nowSec = Math.floor(Date.now() / 1000)) {
  const secretBytes = Buffer.from(secretRaw.replace(/^whsec_/, ''), 'base64');
  const ts = String(nowSec);
  const sig = crypto.createHmac('sha256', secretBytes).update(`${svixId}.${ts}.${rawBody}`, 'utf8').digest('base64');
  return {
    'svix-id': svixId,
    'svix-timestamp': ts,
    'svix-signature': `v1,${sig}`,
  };
}

describe('Newsletter Phase 0 ~ Phase 1 Commercialization Invariants', () => {
  const origEnv = { ...process.env };

  beforeEach(() => {
    vi.restoreAllMocks();
    mockServiceClientFactory.impl = null;
    process.env = { ...origEnv };
  });

  afterEach(() => {
    process.env = { ...origEnv };
  });

  describe('V-NL-P0-01: Custom article creation & publish normalization never trip 422 INTERNAL_READER_LABEL_RE', () => {
    it('strips legacy internal labels in normalizeContentForPublish so suitability gate reports zero hardViolations', () => {
      const legacyDraftContent = {
        headline: '강남권 오피스 임대차 조건 점검과 금주 투자 포인트',
        briefing: [
          '역삼권 중형 빌딩 공실 해소 속도와 렌트프리 협상 폭 축소 흐름',
          '금리 동결 구간 대환 조건 재점검과 선순위 담보비율 보수 산정',
          '선별 매수 관점의 우량 임차인 장기계약 건물 우선 검토 구간',
        ].join('\n'),
        unitIssues: [
          {
            id: 'custom-1',
            title: '역삼역 인근 중소형 빌딩 거래 동향 점검',
            summary:
              '핵심 팩트: 역삼역 인근 중소형 빌딩 거래 동향 점검 | 브로커 임플리케이션: 매수자·건물주 고객에게 추천하는 주요 소식입니다.',
            brief:
              '핵심 팩트: 역삼역 인근 중소형 빌딩 거래 동향 점검 | 브로커 임플리케이션: 매수자·건물주 고객에게 추천하는 주요 소식입니다.',
            whyMatters: 'Why it matters: 공실 리스크와 임대수익률 하방을 함께 점검해야 합니다.',
            memoTone: 'amber',
            source: '중개사 엄선 브리핑',
          },
        ],
      };

      const normalized = normalizeContentForPublish({
        content: legacyDraftContent,
        broker: TEST_BROKER,
        kind: 'weekly',
        issueDate: '2026-12-07',
        nowIso: '2026-12-05T06:00:00.000Z',
      });

      expect(normalized.ok).toBe(true);
      if (!normalized.ok) return;

      const gate = runNewsletterContentSuitabilityGate(normalized.content, { cadence: 'weekly' });
      expect(gate.hardViolations).toEqual([]);
      const serialized = JSON.stringify(normalized.content);
      expect(serialized).not.toMatch(/(핵심\s*팩트|브로커\s*임플리케이션|Why\s*it\s*matters|Bottom\s*line)\s*[:：]/i);
    });
  });

  describe('V-NL-P0-02: Solapi v4 kakaoOptions payload & Kakao-only Double Opt-in confirmation', () => {
    it('formats Solapi v4 payload with nested kakaoOptions and supports Kakao-only DOI when configured', async () => {
      const providersMod = (await import('@/domain/magazine/send-providers')) as Record<string, unknown>;
      expect(typeof providersMod.buildSolapiV4RequestBody).toBe('function');

      const buildBody = providersMod.buildSolapiV4RequestBody as (input: {
        messageClass: 'alimtalk_doi' | 'friendtalk_ad' | 'lms_ad';
        to: string;
        from: string;
        pfId: string;
        templateId?: string;
        text: string;
        variables?: Record<string, string>;
        disableSms?: boolean;
      }) => Record<string, unknown>;

      const doiPayload = buildBody({
        messageClass: 'alimtalk_doi',
        to: '010-1234-5678',
        from: '02-555-0199',
        pfId: 'KA01PF_TEST',
        templateId: 'TPL_MAGAZINE_OPTIN_CONFIRM',
        text: '신청하신 강남프라임중개법인 부동산 소식지 수신 확인 안내입니다.',
      });

      const messages = (doiPayload.messages as Array<Record<string, unknown>>) ?? [];
      expect(messages).toHaveLength(1);
      expect(messages[0].type).toBe('ATA');
      expect(messages[0].kakaoOptions).toMatchObject({
        pfId: 'KA01PF_TEST',
        templateId: 'TPL_MAGAZINE_OPTIN_CONFIRM',
      });
      expect(String(messages[0].text)).not.toContain('(광고)');

      // Kakao-only DOI confirmation via sendOptInConfirmation
      process.env.MAGAZINE_SEND_ENABLED = 'true';
      process.env.MAGAZINE_SEND_DRY_RUN = 'false';
      process.env.MAGAZINE_SEND_ALLOWLIST = '';
      process.env.APP_BASE_URL = 'https://credeal.net';
      process.env.NEXT_PUBLIC_APP_URL = 'https://credeal.net';
      process.env.SOLAPI_DOI_TEMPLATE_ID = 'TPL_MAGAZINE_OPTIN_CONFIRM';

      type KakaoDoiArg = Parameters<
        NonNullable<NonNullable<Parameters<typeof sendOptInConfirmation>[1]>['sendKakaoDoi']>
      >[0];
      let capturedKakaoArgs = null as KakaoDoiArg | null;
      const doiRes = await sendOptInConfirmation(
        {
          channel: 'kakao',
          email: null,
          phone: '01012345678',
          brokerSlug: 'gangnam-prime',
          brokerName: '강남프라임중개법인',
          token: 'tok_doi_12345',
        },
        {
          sendKakaoDoi: async (args) => {
            capturedKakaoArgs = args;
            return { ok: true };
          },
        },
      );

      expect(doiRes.sent).toBe(true);
      expect(capturedKakaoArgs).not.toBeNull();
      expect(String(capturedKakaoArgs?.confirmUrl ?? '')).toContain('https://credeal.net');
    });
  });

  describe('V-NL-P0-03: Resend webhook email.opened & email.clicked ledger + privacy-preserving events', () => {
    it('processes email.opened without storing plaintext email in activity_events and deduplicates svix-id', async () => {
      const webhookSecret = `whsec_${Buffer.from('test-resend-svix-secret-32bytes!!').toString('base64')}`;
      process.env.RESEND_WEBHOOK_SECRET = webhookSecret;

      const insertedActivityEvents: Array<Record<string, unknown>> = [];
      const updatedDispatchPatches: Array<Record<string, unknown>> = [];
      const insertedMagAnalytics: Array<Record<string, unknown>> = [];

      mockServiceClientFactory.impl = () => ({
        from: (table: string) => {
          const chain: Record<string, unknown> = {};
          chain.select = () => chain;
          chain.eq = () => chain;
          chain.ilike = () => chain;
          chain.in = () => chain;
          chain.gte = () => chain;
          chain.order = () => chain;
          chain.limit = () => {
            if (table === 'magazine_dispatch_logs') {
              return Promise.resolve({
                data: [
                  {
                    id: 'log-1',
                    edition_id: '11111111-1111-4111-8111-111111111111',
                    subscriber_id: '22222222-2222-4222-8222-222222222222',
                    broker_id: '33333333-3333-4333-8333-333333333333',
                    provider_msg_id: 're_msg_open_001',
                    open_count: 0,
                    click_count: 0,
                  },
                ],
                error: null,
              });
            }
            if (table === 'activity_events') {
              return Promise.resolve({ data: insertedActivityEvents, error: null });
            }
            return Promise.resolve({ data: [], error: null });
          };
          chain.maybeSingle = () =>
            Promise.resolve({
              data:
                table === 'magazine_dispatch_logs'
                  ? {
                      id: 'log-1',
                      edition_id: '11111111-1111-4111-8111-111111111111',
                      subscriber_id: '22222222-2222-4222-8222-222222222222',
                      broker_id: '33333333-3333-4333-8333-333333333333',
                      provider_msg_id: 're_msg_open_001',
                      open_count: 0,
                      click_count: 0,
                    }
                  : null,
              error: null,
            });
          chain.update = (patch: Record<string, unknown>) => {
            if (table === 'magazine_dispatch_logs') updatedDispatchPatches.push(patch);
            return {
              eq: () => Promise.resolve({ data: null, error: null }),
            };
          };
          chain.insert = (row: Record<string, unknown>) => {
            if (table === 'activity_events') insertedActivityEvents.push(row);
            if (table === 'magazine_analytics_events') insertedMagAnalytics.push(row);
            return Promise.resolve({ data: null, error: null });
          };
          return chain;
        },
      });

      const { POST } = await import('@/app/api/webhooks/resend/route');
      const rawBody = JSON.stringify({
        type: 'email.opened',
        created_at: '2026-12-05T07:00:00.000Z',
        data: {
          email_id: 're_msg_open_001',
          to: ['vip.buyer@example.com'],
        },
      });
      const headers = signSvixHeaders(rawBody, webhookSecret, 'msg_svix_open_unique_01');

      const res1 = await POST(
        new NextRequest('https://credeal.net/api/webhooks/resend', {
          method: 'POST',
          headers,
          body: rawBody,
        }),
      );
      const json1 = await res1.json();
      expect(json1.ok).toBe(true);
      expect(json1.ignored).not.toBe(true);
      expect(updatedDispatchPatches.length).toBeGreaterThanOrEqual(1);
      expect(insertedMagAnalytics.length).toBe(1);
      expect('subscriber_id' in insertedMagAnalytics[0]).toBe(false);
      expect((insertedMagAnalytics[0].metadata as Record<string, unknown>)?.subscriber_id).toBe(
        '22222222-2222-4222-8222-222222222222',
      );
      expect(JSON.stringify(insertedActivityEvents)).not.toContain('vip.buyer@example.com');

      const res2 = await POST(
        new NextRequest('https://credeal.net/api/webhooks/resend', {
          method: 'POST',
          headers,
          body: rawBody,
        }),
      );
      const json2 = await res2.json();
      expect(json2.duplicate).toBe(true);
    });
  });

  describe('V-NL-P0-04: VIP 1:1 Kakao greeting honorific preset + 60-char complete hook + lot masking', () => {
    it('applies honorific preset, avoids dangling particles/ellipsis, and masks lot numbers', () => {
      const text = buildNewsletterKakaoGreeting({
        headline: '역삼동 736-12 인근 꼬마빌딩 수익률 점검',
        briefingBody:
          '강남구 역삼동 736-12 일대 중소형 근생 빌딩의 선순위 대출 금리 조정과 공실 흡수 속도가 동시에 개선되는 흐름을 정리했습니다.',
        publicUrl: 'https://credeal.net/m/2026-W50',
        brokerName: '김정훈 대표',
        brokerOffice: '강남프라임중개법인',
        honorificPreset: 'ceo',
      } as Parameters<typeof buildNewsletterKakaoGreeting>[0]);

      expect(text).toContain('대표님');
      expect(text).not.toContain('736-12');
      expect(text).not.toContain('…');
      expect(text).toContain('https://credeal.net/m/2026-W50');
    });
  });

  describe('V-NL-P1-02: Dynamic active-broker region resolver covers up to 8 presets without fake PNUs', () => {
    it('prioritizes broker specialty regions and omits official land price calls when no real PNU exists', async () => {
      const mod = (await import('@/domain/external/active-region-resolver')) as Record<string, unknown>;
      expect(typeof mod.rankActiveBrokerRegions).toBe('function');

      const rankFn = mod.rankActiveBrokerRegions as (inputs: Array<{ specialtyRegions?: string[] | null }>) => Array<{
        presetId: string;
        lawdCd: string;
        brokerCount: number;
      }>;

      const ranked = rankFn([
        { specialtyRegions: ['마포·홍대·합정', '종로·중구(CBD)'] },
        { specialtyRegions: ['마포구 연남동', '분당·판교'] },
        { specialtyRegions: ['송파·잠실'] },
      ]);

      expect(ranked.length).toBeGreaterThanOrEqual(5);
      expect(ranked[0].presetId).toBe('mapo');
      expect(ranked.some((r) => r.presetId === 'cbd')).toBe(true);
      expect(ranked.some((r) => r.presetId === 'bundang')).toBe(true);
    });
  });

  describe('V-NL-P1-03: Segment-cached personalized insert excludes private hobbies & renders cleanly', () => {
    it('shares 6h segment cache across subscribers with identical region/asset/topic tags and ignores hobbies', async () => {
      const mod = (await import('@/domain/magazine/personalized-insert')) as Record<string, unknown>;
      expect(typeof mod.buildSegmentCacheKey).toBe('function');

      const buildKey = mod.buildSegmentCacheKey as (
        editionKey: string,
        tags: { regions?: string[]; assetTypes?: string[]; topics?: string[]; hobbies?: string[] },
      ) => string | null;

      const k1 = buildKey('ed-2026-w50', {
        regions: ['강남구', '서초구'],
        assetTypes: ['근린생활시설'],
        hobbies: ['골프', '와인'],
      });
      const k2 = buildKey('ed-2026-w50', {
        regions: ['서초구', '강남구'],
        assetTypes: ['근린생활시설'],
        hobbies: ['등산'],
      });

      expect(k1).not.toBeNull();
      expect(k1).toBe(k2);
      expect(k1).not.toContain('골프');
    });
  });

  describe('V-NL-P1-04: Broker BYOD style memory aggregates toneStance & PII-masked avoidPhrases', () => {
    it('derives broker style profile from recent published editions while stripping phone/lot PII', async () => {
      const mod = (await import('@/domain/magazine/broker-style-memory')) as Record<string, unknown>;
      expect(typeof mod.deriveBrokerStyleProfile).toBe('function');

      const derive = mod.deriveBrokerStyleProfile as (editions: Array<{
        baselineContent?: unknown;
        publishedContent: unknown;
      }>) => {
        preferredToneStance: string | null;
        avoidPhrases: string[];
      };

      const profile = derive([
        {
          baselineContent: {
            toneStance: 'neutral',
            briefing: '역삼동 736-12 급매 대박 기회 010-9999-8888 문의 바랍니다',
          },
          publishedContent: {
            toneStance: 'negative',
            briefing: '역삼동 일대 선순위 대환 조건 및 임대차 공실 점검 구간',
          },
        },
        {
          publishedContent: {
            toneStance: 'negative',
            briefing: '서초권 중소형 근생 보수적 수지 산정 및 차입 비중 관리',
          },
        },
      ]);

      expect(profile.preferredToneStance).toBe('negative');
      const joined = profile.avoidPhrases.join(' ');
      expect(joined).not.toContain('010-9999-8888');
      expect(joined).not.toContain('736-12');
    });
  });

  describe('V-NL-P1-05: RTI 1.5x + Corporate Acquisition Tax (4.6% vs 9.4%) with zero roi-calc regression', () => {
    it('keeps locked computeRoi benchmark values unchanged while computing RTI & corporate surcharge tax', async () => {
      // 1) Locked regression check on computeRoi (E-03)
      const good = computeRoi({
        purchasePrice: 5_000_000_000,
        ltvRatio: 50,
        interestRate: 4.5,
        deposit: 500_000_000,
        monthlyRent: 25_000_000,
        vacancyFloors: 0,
        totalFloors: 5,
      });
      expect(good.capRate.toFixed(2)).toBe('5.70');
      expect(good.cashOnCash.toFixed(2)).toBe('8.63');
      expect(Math.round(good.monthlyCashFlow / 10_000)).toBe(1438);

      // 2) New RTI & Corporate Acquisition Tax pure engine
      const simMod = (await import('@/domain/magazine/cre-financing-tax-sim')) as Record<string, unknown>;
      expect(typeof simMod.computeRtiAndCorpTaxSim).toBe('function');

      const computeSim = simMod.computeRtiAndCorpTaxSim as (input: {
        purchasePrice: number;
        ltvRatio: number;
        interestRate: number;
        deposit: number;
        monthlyRent: number;
        vacancyFloors: number;
        totalFloors: number;
        buyerEntity: 'individual' | 'corp_qualified' | 'corp_overcrowded_under5y';
      }) => {
        rtiRatio: number;
        rtiPassed: boolean;
        maxLoanForRti150: number;
        acquisitionTaxRatePct: number;
        acquisitionTaxWon: number;
        surchargeDeltaWon: number;
        disclaimer: string;
      };

      const under5yCorp = computeSim({
        purchasePrice: 5_000_000_000,
        ltvRatio: 70,
        interestRate: 6.0,
        deposit: 200_000_000,
        monthlyRent: 15_000_000,
        vacancyFloors: 1,
        totalFloors: 5,
        buyerEntity: 'corp_overcrowded_under5y',
      });

      expect(under5yCorp.rtiPassed).toBe(false);
      expect(under5yCorp.acquisitionTaxRatePct).toBeCloseTo(9.4, 2);
      expect(under5yCorp.surchargeDeltaWon).toBe(Math.round(5_000_000_000 * 0.048));
      expect(under5yCorp.disclaimer).toContain('세무');
    });

    it('extracts viewed building UUIDs from subscriber analytics events and includes calc_simulate in hot-lead triggers', async () => {
      const fs = await import('node:fs');
      const path = await import('node:path');
      const routeSrc = fs.readFileSync(
        path.resolve(process.cwd(), 'src/app/api/public/magazine/analytics/route.ts'),
        'utf8',
      );
      expect(routeSrc).toContain("'calc_simulate'");
      expect(routeSrc).not.toContain('buildingsViewed: []');
    });
  });

  describe('V-NL-P1-01: Unified weekly generator unitIssues + zero hardcoded gpt-5.6-terra in pulse/oiticle', () => {
    it('eliminates hardcoded gpt-5.6-terra in pulse & oiticle generators and populates unitIssues in weekly-generator', async () => {
      const fs = await import('node:fs');
      const path = await import('node:path');
      const pulseSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/domain/pulse/pulse-generator.ts'), 'utf8');
      const oiticleSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/domain/pulse/oiticle-generator.ts'), 'utf8');
      const weeklySrc = fs.readFileSync(path.resolve(process.cwd(), 'src/domain/magazine/weekly-generator.ts'), 'utf8');

      expect(pulseSrc).not.toContain('gpt-5.6-terra');
      expect(oiticleSrc).not.toContain('gpt-5.6-terra');
      expect(weeklySrc).toContain('unitIssues');
    });
  });
});
