import { NextResponse } from 'next/server';
import { reportCronError } from '@/lib/observability/cron-error-report';

import { createModuleLogger } from '@/lib/logger';
import { acquireCronIdempotencySlot, verifyCronRequest } from '@/lib/security/cron-auth';

const log = createModuleLogger('route');

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const SCORE_DROP_THRESHOLD = 0.5;

export async function GET(req: Request) {
  const authFailure = verifyCronRequest(req);
  if (authFailure) return authFailure;

  try {
    const { createServiceClient } = await import('@/lib/supabase/service');
    const supabase = createServiceClient();

    const bucketKey = new Date().toISOString().slice(0, 13);
    const slot = await acquireCronIdempotencySlot(supabase, 'ai-quality-monitor', bucketKey);
    if (!slot.acquired) {
      return NextResponse.json({ ok: true, skipped: 'DUPLICATE_SLOT' }, { status: 200 });
    }

    // 이번 주 점수 조회 (최근 7일)
    const oneWeekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const { data: thisWeekScores, error: twErr } = await supabase
      .from('im_fewshot_usage_log')
      .select('result_judge_score')
      .gte('created_at', oneWeekAgo)
      .not('result_judge_score', 'is', null)
      .limit(2000);

    if (twErr) {
      log.error('[ai-quality-monitor] Failed to query this week scores:', twErr);
      console.error('[ai-quality-monitor] Database query failed (this week):', twErr);
      return NextResponse.json({ ok: false, error: 'Database query failed' }, { status: 500 });
    }

    // 지난 주 점수 조회 (7~14일 전)
    const twoWeeksAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
    const { data: lastWeekScores, error: lwErr } = await supabase
      .from('im_fewshot_usage_log')
      .select('result_judge_score')
      .gte('created_at', twoWeeksAgo)
      .lt('created_at', oneWeekAgo)
      .not('result_judge_score', 'is', null)
      .limit(2000);

    if (lwErr) {
      log.error('[ai-quality-monitor] Failed to query last week scores:', lwErr);
      console.error('[ai-quality-monitor] Database query failed (last week):', lwErr);
      return NextResponse.json({ ok: false, error: 'Database query failed' }, { status: 500 });
    }

    // 평균 점수 계산
    const calcAvg = (scores: Array<{ result_judge_score: number | null }>) => {
      const valid = scores.filter((s) => s.result_judge_score !== null);
      if (valid.length === 0) return null;
      return valid.reduce((sum, s) => sum + (s.result_judge_score ?? 0), 0) / valid.length;
    };

    const thisWeekAvg = calcAvg(thisWeekScores || []);
    const lastWeekAvg = calcAvg(lastWeekScores || []);

    const result = {
      thisWeek: { avg: thisWeekAvg, count: thisWeekScores?.length ?? 0 },
      lastWeek: { avg: lastWeekAvg, count: lastWeekScores?.length ?? 0 },
      scoreDrop: null as number | null,
      alert: false,
    };

    // 점수 하락 감지
    if (thisWeekAvg !== null && lastWeekAvg !== null) {
      const drop = lastWeekAvg - thisWeekAvg;
      result.scoreDrop = Math.round(drop * 100) / 100;

      if (drop >= SCORE_DROP_THRESHOLD) {
        result.alert = true;
        log.warn(
          `[ai-quality-monitor] ⚠️ AI Judge score dropped by ${drop.toFixed(2)} ` +
            `(${lastWeekAvg.toFixed(2)} → ${thisWeekAvg.toFixed(2)})`,
        );

        // Slack Webhook 알림
        const webhookUrl = process.env.SLACK_WEBHOOK_URL?.trim();
        if (webhookUrl) {
          try {
            await fetch(webhookUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                text:
                  `🔴 *AI Judge 품질 경고*\n` +
                  `점수 하락: ${lastWeekAvg.toFixed(2)} → ${thisWeekAvg.toFixed(2)} (▼${drop.toFixed(2)})\n` +
                  `이번 주 샘플: ${thisWeekScores?.length ?? 0}건\n` +
                  `지난 주 샘플: ${lastWeekScores?.length ?? 0}건`,
              }),
              signal: AbortSignal.timeout(2500),
            });
          } catch (webhookErr) {
            log.error('[ai-quality-monitor] Webhook notification failed:', webhookErr);
          }
        }
      }
    }

    log.info('[ai-quality-monitor] Check completed:', result);
    return NextResponse.json({ ok: true, ...result }, { status: 200 });
  } catch (err) {
    log.error('[ai-quality-monitor] Unexpected error:', err);
    await reportCronError('ai-quality-monitor', err);
    console.error('[ai-quality-monitor] Internal server error:', err);
    return NextResponse.json({ ok: false, error: 'Internal server error' }, { status: 500 });
  }
}
