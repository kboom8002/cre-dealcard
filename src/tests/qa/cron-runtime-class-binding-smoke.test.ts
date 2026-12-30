/**
 * @file src/tests/qa/cron-runtime-class-binding-smoke.test.ts
 * @description Smoke gate across ALL 17 cron routes:
 *  1) Rejects requests without valid CRON_SECRET (401/403).
 *  2) Executes every handler against a strict JS class-based Supabase client mock
 *     whose `from()` / `rpc()` / `auth` throw TypeError("Cannot read properties of undefined (reading 'rest')")
 *     whenever a method is detached without `.bind(supabase)`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const hoisted = vi.hoisted(() => ({
  serviceClient: null as unknown,
  cronErrors: [] as Array<{ cronName: string; err: unknown }>,
}));

class StrictChainableQuery {
  private readonly result = { data: [] as any[], error: null, count: 0 };

  private makeProxy(): any {
    const self = this;
    const fn = () => proxy;
    const proxy: any = new Proxy(fn, {
      get(_target, prop) {
        if (prop === 'then') {
          return (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
            Promise.resolve(self.result).then(resolve, reject);
        }
        if (prop === 'catch') {
          return (reject: (e: unknown) => unknown) => Promise.resolve(self.result).catch(reject);
        }
        if (prop === 'finally') {
          return (cb: () => void) => Promise.resolve(self.result).finally(cb);
        }
        if (prop === 'maybeSingle' || prop === 'single') {
          return () => Promise.resolve({ data: null, error: null });
        }
        if (prop === 'data') return self.result.data;
        if (prop === 'error') return self.result.error;
        if (prop === 'count') return self.result.count;
        return () => proxy;
      },
    });
    return proxy;
  }

  create(): any {
    return this.makeProxy();
  }
}

class StrictClassSupabaseClient {
  rest = {
    query: new StrictChainableQuery(),
  };

  auth = {
    admin: {
      listUsers: async () => ({ data: { users: [] }, error: null }),
      deleteUser: async () => ({ data: null, error: null }),
      getUserById: async () => ({ data: { user: null }, error: null }),
    },
  };

  from(_table: string) {
    // Mirrors @supabase/supabase-js runtime: detached `const fn = supabase.from` fails on `this.rest`!
    const restClient = this?.rest;
    if (!restClient) {
      throw new TypeError("Cannot read properties of undefined (reading 'rest')");
    }
    return restClient.query.create();
  }

  rpc(_fn: string, _args?: Record<string, unknown>) {
    const restClient = this?.rest;
    if (!restClient) {
      throw new TypeError("Cannot read properties of undefined (reading 'rest')");
    }
    return restClient.query.create();
  }
}

vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => hoisted.serviceClient,
  createServiceClientOrNull: () => hoisted.serviceClient,
}));

vi.mock('@/lib/observability/cron-error-report', () => ({
  reportCronError: vi.fn(async (cronName: string, err: unknown) => {
    hoisted.cronErrors.push({ cronName, err });
  }),
}));

// Lightweight external collector mocks so smoke test executes zero network calls
vi.mock('@/domain/external/macro-stats-collector', () => ({
  syncMacroStats: vi.fn(async () => ({ persisted: 0, skippedProviders: [], errors: [] })),
}));
vi.mock('@/domain/external/molit-collector', () => ({
  syncMolitTransactions: vi.fn(async () => ({ persisted: 0, errors: [] })),
}));
vi.mock('@/domain/external/opendart-cre-collector', () => ({
  collectOpenDartCreEvents: vi.fn(async () => ({ status: 'ok', events: [] })),
}));
vi.mock('@/domain/external/seoul-urban-plan-collector', () => ({
  collectSeoulUrbanPlanEvents: vi.fn(async () => ({ status: 'ok', events: [] })),
}));
vi.mock('@/domain/external/permit-collector', () => ({
  collectBuildingPermitCreEvents: vi.fn(async () => ({ status: 'ok', events: [] })),
}));
vi.mock('@/domain/external/onbid-collector', () => ({
  collectOnbidCreAuctionEvents: vi.fn(async () => ({ status: 'ok', events: [] })),
}));
vi.mock('@/domain/external/market-crawlers', () => ({
  crawlCreNews: vi.fn(async () => []),
  ingestGlobalReports: vi.fn(async () => []),
  trackSocialSentiment: vi.fn(async () => []),
  trackYoutubeTrends: vi.fn(async () => []),
  crawlAuctions: vi.fn(async () => []),
  computeRentalMarketRates: vi.fn(async () => []),
}));

import { GET as aiQualityMonitorGet } from '@/app/api/cron/ai-quality-monitor/route';
import { GET as circleApprovalTimeoutGet } from '@/app/api/cron/circle-approval-timeout/route';
import { GET as consentReconfirmGet } from '@/app/api/cron/consent-reconfirm-2yr/route';
import { GET as consistencyCheckGet } from '@/app/api/cron/consistency-check/route';
import { GET as dataHygieneGet } from '@/app/api/cron/data-hygiene/route';
import { GET as holdExpiryGet } from '@/app/api/cron/hold-expiry/route';
import { GET as macroStatsSyncGet } from '@/app/api/cron/macro-stats-sync/route';
import { GET as magazineDispatchWorkerGet } from '@/app/api/cron/magazine-dispatch-worker/route';
import { GET as molitTxSyncGet } from '@/app/api/cron/molit-tx-sync/route';
import { GET as monthlySnapshotRollupGet } from '@/app/api/cron/monthly-snapshot-rollup/route';
import { GET as morningBriefingGet } from '@/app/api/cron/morning-briefing/route';
import { GET as newsIngestGet } from '@/app/api/cron/news-ingest/route';
import { GET as newsletterEnsembleBatchGet } from '@/app/api/cron/newsletter-ensemble-batch/route';
import { GET as retentionPurgeGet } from '@/app/api/cron/retention-purge/route';
import { GET as subscriptionExpiryGet } from '@/app/api/cron/subscription-expiry/route';
import { GET as weeklyDigestRollupGet } from '@/app/api/cron/weekly-digest-rollup/route';
import { GET as weeklyMagazineGet } from '@/app/api/cron/weekly-magazine/route';

const CRON_ROUTES: Array<{
  name: string;
  handler: (req: NextRequest) => Promise<Response>;
  query?: string;
}> = [
  { name: 'ai-quality-monitor', handler: aiQualityMonitorGet },
  { name: 'circle-approval-timeout', handler: circleApprovalTimeoutGet },
  { name: 'consent-reconfirm-2yr', handler: consentReconfirmGet },
  { name: 'consistency-check', handler: consistencyCheckGet },
  { name: 'data-hygiene', handler: dataHygieneGet },
  { name: 'hold-expiry', handler: holdExpiryGet },
  { name: 'macro-stats-sync', handler: macroStatsSyncGet },
  { name: 'magazine-dispatch-worker', handler: magazineDispatchWorkerGet },
  { name: 'molit-tx-sync', handler: molitTxSyncGet },
  { name: 'monthly-snapshot-rollup', handler: monthlySnapshotRollupGet },
  { name: 'morning-briefing', handler: morningBriefingGet },
  { name: 'news-ingest', handler: newsIngestGet },
  { name: 'newsletter-ensemble-batch', handler: newsletterEnsembleBatchGet, query: '?dryRun=1' },
  { name: 'retention-purge', handler: retentionPurgeGet },
  { name: 'subscription-expiry', handler: subscriptionExpiryGet },
  { name: 'weekly-digest-rollup', handler: weeklyDigestRollupGet },
  { name: 'weekly-magazine', handler: weeklyMagazineGet },
];

describe('17-Cron Runtime Class-Binding & Auth Guard Smoke Suite', () => {
  const prevSecret = process.env.CRON_SECRET;

  beforeEach(() => {
    process.env.CRON_SECRET = 'test-cron-secret-smoke';
    hoisted.serviceClient = new StrictClassSupabaseClient();
    hoisted.cronErrors = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ ok: true, items: [] }), { status: 200 })),
    );
  });

  afterEach(() => {
    if (prevSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prevSecret;
    vi.unstubAllGlobals();
  });

  it('registers all 17 cron routes', () => {
    expect(CRON_ROUTES).toHaveLength(17);
  });

  it.each(CRON_ROUTES)('$name rejects unauthenticated requests (401/403)', async ({ name, handler, query }) => {
    const req = new NextRequest(`https://www.credeal.net/api/cron/${name}${query ?? ''}`, {
      method: 'GET',
    });
    const res = await handler(req);
    expect([401, 403]).toContain(res.status);
  });

  it.each(CRON_ROUTES)(
    '$name never throws detached-this `reading rest` TypeError against StrictClassSupabaseClient',
    async ({ name, handler, query }) => {
      const req = new NextRequest(`https://www.credeal.net/api/cron/${name}${query ?? ''}`, {
        method: 'GET',
        headers: { authorization: 'Bearer test-cron-secret-smoke' },
      });
      const res = await handler(req);
      const bodyText = await res.text();
      expect(bodyText).not.toMatch(/reading ['"]rest['"]/i);
      for (const errRec of hoisted.cronErrors) {
        const msg = errRec.err instanceof Error ? errRec.err.message : String(errRec.err);
        expect(msg).not.toMatch(/reading ['"]rest['"]/i);
      }
      // Smoke verifies route completes with a valid HTTP status and zero detached-this crash
      expect(res.status).toBeGreaterThanOrEqual(200);
      expect(res.status).toBeLessThan(600);
    },
  );
});
