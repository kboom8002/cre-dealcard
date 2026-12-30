import { NextRequest, NextResponse } from 'next/server';
import { reportCronError } from '@/lib/observability/cron-error-report';
import { createServiceClient } from '@/lib/supabase/service';
import {
  crawlCreNews,
  ingestGlobalReports,
  trackSocialSentiment,
  trackYoutubeTrends,
  crawlAuctions,
  computeRentalMarketRates,
} from '@/domain/external/market-crawlers';
import {
  fetchRentalTrend,
  fetchEnergyRating,
  fetchCommercialDistrict,
  fetchOfficialLandPrice,
  fetchConstructionPermits,
  fetchCommercialTransactions,
} from '@/domain/external/gov-premium-apis';
import { resolveActiveBrokerRegions } from '@/domain/external/active-region-resolver';
import { createModuleLogger } from '@/lib/logger';
import { acquireCronIdempotencySlot, verifyCronRequest } from '@/lib/security/cron-auth';

const log = createModuleLogger('route');

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const BATCH_SIZE = 5;
const TIME_BUDGET_MS = 250_000;

async function runBoundedBatches<T>(
  tasks: Array<() => Promise<T>>,
  opts: { batchSize?: number; startedAt?: number; budgetMs?: number } = {},
): Promise<{ results: T[]; skippedForBudget: number }> {
  const batchSize = opts.batchSize ?? BATCH_SIZE;
  const results: T[] = [];
  let skippedForBudget = 0;

  for (let i = 0; i < tasks.length; i += batchSize) {
    if (opts.startedAt && opts.budgetMs && Date.now() - opts.startedAt >= opts.budgetMs) {
      skippedForBudget += tasks.length - i;
      log.warn(`[cron/morning-briefing] Time budget (${opts.budgetMs}ms) reached, skipping remaining ${skippedForBudget} tasks.`);
      break;
    }
    const batch = tasks.slice(i, i + batchSize);
    const batchResults = await Promise.all(batch.map((task) => task()));
    results.push(...batchResults);
  }
  return { results, skippedForBudget };
}

/**
 * GET /api/cron/morning-briefing
 * Vercel Cron: UTC 23:00 (KST 08:00) 매일 자동 실행
 * 활성 브로커 주력 권역(최대 8대 권역) 및 실존 PNU 기반으로 공공 데이터를 유계 동시성(배치 5) 수집합니다.
 */
export async function GET(request: NextRequest) {
  const authFailure = verifyCronRequest(request);
  if (authFailure) return authFailure;

  const supabase = createServiceClient();
  const startedAt = Date.now();

  try {
    const bucketKey = new Date().toISOString().slice(0, 10);
    const slot = await acquireCronIdempotencySlot(supabase, 'morning-briefing', bucketKey);
    if (!slot.acquired) {
      return NextResponse.json({
        success: true,
        skipped: 'DUPLICATE_SLOT',
        timestamp: new Date().toISOString(),
      });
    }

    // 1. 보조 시그널 수집 (S-A3: crawlCreNews·ingestGlobalReports는 06:30 news-ingest, fetchCommercialTransactions는 04:00 molit-tx-sync가 전담하므로 중복 실행 제거)
    const forceDupCrawl = process.env.MORNING_BRIEFING_FORCE_DUP_CRAWL === '1';
    const crawlerTasks: Array<() => Promise<unknown[]>> = [
      ...(forceDupCrawl
        ? [() => crawlCreNews(supabase), () => ingestGlobalReports(supabase)]
        : []),
      () => trackSocialSentiment(supabase),
      () => trackYoutubeTrends(supabase),
      () => crawlAuctions(supabase),
      () => computeRentalMarketRates(supabase),
    ];
    const { results: crawlerResults } = await runBoundedBatches<unknown[]>(
      crawlerTasks,
      { batchSize: BATCH_SIZE, startedAt, budgetMs: TIME_BUDGET_MS },
    );
    const offset = forceDupCrawl ? 2 : 0;
    const news = forceDupCrawl ? (crawlerResults[0] ?? []) : [];
    const reports = forceDupCrawl ? (crawlerResults[1] ?? []) : [];
    const sentiments = crawlerResults[offset] ?? [];
    const youtube = crawlerResults[offset + 1] ?? [];
    const auctions = crawlerResults[offset + 2] ?? [];
    const rentals = crawlerResults[offset + 3] ?? [];

    // 2. 보유 건물 중 대표 1개 (에너지 등급용 — 건물 없으면 생략, 가짜 UUID 금지)
    const { data: buildings } = await supabase
      .from('building_ssot_lite')
      .select('id')
      .limit(1);
    const targetBuildingId = buildings?.[0]?.id ?? null;

    // 3. WP-P1-2: 활성 브로커 주력 권역 동적 해석 (폴백 스위치 MORNING_BRIEFING_DYNAMIC_REGIONS 지원)
    const useDynamicRegions = process.env.MORNING_BRIEFING_DYNAMIC_REGIONS !== 'false';
    const { regions: activeRegions, realBuildingPnus } = useDynamicRegions
      ? await resolveActiveBrokerRegions(supabase, { minRegions: 5, maxRegions: 8, maxRealPnus: 5 })
      : {
          regions: [
            { presetId: 'gbd', label: '강남·서초', lawdCd: '11680', districtCode: 'D002', brokerCount: 0 },
            { presetId: 'seongsu', label: '성수·왕십리', lawdCd: '11200', districtCode: 'D001', brokerCount: 0 },
            { presetId: 'ybd', label: '여의도·영등포', lawdCd: '11560', districtCode: 'D003', brokerCount: 0 },
          ],
          realBuildingPnus: [] as string[],
        };

    const currentYear = new Date().getUTCFullYear();
    const govTasks: Array<() => Promise<unknown>> = [
      ...activeRegions.map((r) => () => fetchRentalTrend(supabase, r.presetId)),
      ...(targetBuildingId ? [() => fetchEnergyRating(supabase, targetBuildingId)] : []),
      ...activeRegions.map((r) => () => fetchCommercialDistrict(supabase, r.districtCode)),
      // 공시지가: 실제 building_ssot_lite PNU가 존재하는 경우에만 조회 (가짜 PNU 호출 금지)
      ...realBuildingPnus.flatMap((pnu) => [
        () => fetchOfficialLandPrice(supabase, pnu, currentYear),
        () => fetchOfficialLandPrice(supabase, pnu, currentYear - 1),
      ]),
      ...activeRegions.map((r) => () => fetchConstructionPermits(supabase, r.presetId)),
      ...(forceDupCrawl ? activeRegions.map((r) => () => fetchCommercialTransactions(supabase, r.presetId)) : []),
    ];

    const { skippedForBudget } = await runBoundedBatches(govTasks, {
      batchSize: BATCH_SIZE,
      startedAt,
      budgetMs: TIME_BUDGET_MS,
    });

    const elapsedMs = Date.now() - startedAt;
    log.info(`[cron/morning-briefing] Completed in ${elapsedMs}ms across ${activeRegions.length} regions`);

    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      elapsedMs,
      summary: {
        newsFetched: news.length,
        reportsFetched: reports.length,
        sentimentsFetched: sentiments.length,
        youtubeFetched: youtube.length,
        auctionsFetched: auctions.length,
        rentalsFetched: rentals.length,
        activeRegions: activeRegions.map((r) => r.presetId),
        realPnusQueried: realBuildingPnus.length,
        skippedForBudget,
        govApisTriggered: true,
        transactionsFetched: true,
      },
    });
  } catch (err: unknown) {
    log.error({ err }, '[cron/morning-briefing] Error:');
    await reportCronError('morning-briefing', err, request);
    return NextResponse.json({ error: '서버 오류' }, { status: 500 });
  }
}
