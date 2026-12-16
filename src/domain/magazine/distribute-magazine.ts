/**
 * @module distributeMagazine
 * @description 매거진 발행 시 카카오 알림톡 + 이메일 일괄 배포. **모든 발송은 sendGate를 경유**한다.
 *
 * - P0-04: `MAGAZINE_SEND_ENABLED`가 false면 어떤 DB·provider 호출도 없이 즉시 `SEND_DISABLED` 반환.
 * - T2-02: 구독자 컬럼은 운영 스키마(`subscriber_email`, `interest_profile`)를 사용한다. select 에러는 throw.
 * - D2-12/M2-01: STUB 성공 집계를 제거하고 `{sent, blocked, failed, recorded, dryRun, total}`로 정직 보고한다.
 *   dry-run에서는 `sent`가 항상 0이며 원장에 기록된 건수는 `recorded`다.
 */
import { getBrokerSubscriptionTier, type SubscriptionTier } from '@/domain/subscription/tier-gate';
import { isMagazineSendDryRun, isMagazineSendEnabled, SEND_DISABLED_MESSAGE } from '@/lib/magazine/send-flags';
import { todayKst } from '@/lib/magazine/kst';
import { createModuleLogger } from '@/lib/logger';
import { hashEmailForSuppression, loadSuppressedEmailHashesForBroker } from '@/lib/legal/email-suppression';
import { sha256Hex } from '@/domain/magazine/r22-contracts';
import type { MagazineDbClient } from './types';
import { KAKAO_TEMPLATE_WEEKLY_ISSUE } from './templates/kakao-template-codes';
import type { GateDeps } from './send-gate';
import {
  buildEditionUrl,
  emptyTally,
  loadActiveSubscribers,
  loadBrokerIdentity,
  planTargets,
  resolveBaseUrl,
  runTargets,
  segmentMatches,
  SUBSCRIBER_COLUMNS,
  SUBSCRIBER_COLUMNS_PRECUTOVER,
  type SubscriberRow,
  type TargetSegment,
} from './send-batch';

const log = createModuleLogger('distribute-magazine');

export interface DistributeMagazineEditionInput {
  id?: string;
  title: string;
  /** 발행 주기 구분 ('daily' | 'weekly' | 'monthly' | 'special'). 생략 시 하위 호환 'weekly' */
  editionType?: string;
  /** 발행일 YYYY-MM-DD (KST). 없으면 todayKst() */
  date?: string;
  headline?: string;
  market_temp?: string;
  /** DC-9: 구독자 segment 타깃. 기본 'all' */
  target?: TargetSegment;
  /** G05: 승인 시점 계획/원고 판 식별자 */
  approvalPlanKey?: string;
  /** G05: 승인 시점 에디션 updated_at */
  expectedEditionUpdatedAt?: string | null;
  /** G05: 배치/일정 범위 식별자 */
  batchId?: string;
  scheduleKey?: string;
  clientRequestId?: string;
  /** R2.2 P08: 에디션·초안판·근거지문·템플릿·수신대상·채널·예약시각 결합 승인 지문 */
  approvalBindingDigest?: string;
  expectedDraftVersion?: number;
}

export function computeDispatchApprovalBindingDigest(params: {
  editionId: string;
  draftVersion?: number | string | null;
  evidenceDigest?: string | null;
  templateVersion?: string | null;
  audienceHash?: string | null;
  channel?: string | null;
  scheduleAt?: string | null;
}): string {
  return sha256Hex(
    JSON.stringify({
      editionId: String(params.editionId ?? '').trim(),
      draftVersion: params.draftVersion ?? 1,
      evidenceDigest: String(params.evidenceDigest ?? '').trim(),
      templateVersion: String(params.templateVersion ?? 'r22').trim(),
      audienceHash: String(params.audienceHash ?? 'all').trim(),
      channel: String(params.channel ?? 'all').trim(),
      scheduleAt: String(params.scheduleAt ?? 'now').trim(),
    }),
  ).slice(0, 32);
}

export function verifyPostApprovalMonthlyCharts(
  rowContent: Record<string, unknown> | null | undefined,
  editionType?: string | null,
): { ok: true } | { ok: false; reason: 'APPROVAL_PLAN_STALE'; message: string } {
  const cadence = String(
    editionType ?? rowContent?.edition_type ?? rowContent?.kind ?? rowContent?.cadence ?? '',
  )
    .trim()
    .toLowerCase();
  if (cadence !== 'monthly' || !rowContent) return { ok: true };
  const rawCharts = Array.isArray(rowContent.monthlyCharts)
    ? rowContent.monthlyCharts
    : Array.isArray(rowContent.monthly_charts)
      ? rowContent.monthly_charts
      : null;
  if (rawCharts === null) return { ok: true };
  const valid = rawCharts.filter((c) => {
    if (!c || typeof c !== 'object' || Array.isArray(c)) return false;
    const rec = c as Record<string, unknown>;
    if (rec.isPlaceholder === true) return false;
    if (typeof rec.sourceMode === 'string' && rec.sourceMode !== 'public_db') return false;
    const series = Array.isArray(rec.series) ? rec.series : [];
    return series.length >= 2;
  });
  const distinct = new Set(
    valid
      .map((c) => {
        const rec = c as Record<string, unknown>;
        return String(rec.chartType ?? rec.id ?? rec.title ?? '').trim();
      })
      .filter(Boolean),
  );
  if (rawCharts.length !== 2 || valid.length !== 2 || distinct.size !== 2) {
    return {
      ok: false,
      reason: 'APPROVAL_PLAN_STALE',
      message: `월간 발송 직전 실측 통계 그래픽 2종 요건(${valid.length}/2)이 손상되어 발송을 중단했습니다.`,
    };
  }
  return { ok: true };
}

export interface DistributeMagazineResult {
  /** false = 전체 발송 중지(blockedReason 참조). 개별 수신자 차단은 ok:true + blocked 집계 */
  ok: boolean;
  blockedReason?:
    | 'SEND_DISABLED'
    | 'APPROVAL_PLAN_STALE'
    | 'EDITION_NOT_PUBLISHED'
    | 'EDITION_NOT_FOUND';
  message?: string;
  dryRun: boolean;
  /** 판정 대상 사람(고유 구독자) 수 */
  subscriberCount?: number;
  /** 판정 대상 (구독자×채널) 수 */
  total: number;
  /** 실제 provider 발송 성공 수 (dry-run이면 0) */
  sent: number;
  failed: number;
  /** dry-run으로 원장에 기록된 수 */
  recorded: number;
  /** 차단 사유별 건수 */
  blocked: Record<string, number>;
  /** target 세그먼트 불일치로 제외된 구독자 수 */
  segmentExcluded: number;
  // 하위 호환 필드
  kakaoSent: number;
  kakaoFailed: number;
  /** 카카오 채널 미지원(CHANNEL_NOT_AVAILABLE) 건수 */
  kakaoSkipped: number;
  emailSent: number;
  emailFailed: number;
  isPaidTier: boolean;
  tier: SubscriptionTier;
}

function disabledResult(): DistributeMagazineResult {
  return {
    ok: false,
    blockedReason: 'SEND_DISABLED',
    message: SEND_DISABLED_MESSAGE,
    dryRun: isMagazineSendDryRun(),
    subscriberCount: 0,
    total: 0,
    sent: 0,
    failed: 0,
    recorded: 0,
    blocked: {},
    segmentExcluded: 0,
    kakaoSent: 0,
    kakaoFailed: 0,
    kakaoSkipped: 0,
    emailSent: 0,
    emailFailed: 0,
    isPaidTier: false,
    tier: 'free',
  };
}

function blockedEditionResult(
  blockedReason: NonNullable<DistributeMagazineResult['blockedReason']>,
  message: string,
  extra: { dryRun: boolean; isPaidTier: boolean; tier: SubscriptionTier },
): DistributeMagazineResult {
  return {
    ok: false,
    blockedReason,
    message,
    dryRun: extra.dryRun,
    subscriberCount: 0,
    total: 0,
    sent: 0,
    failed: 0,
    recorded: 0,
    blocked: { [blockedReason]: 1 },
    segmentExcluded: 0,
    kakaoSent: 0,
    kakaoFailed: 0,
    kakaoSkipped: 0,
    emailSent: 0,
    emailFailed: 0,
    isPaidTier: extra.isPaidTier,
    tier: extra.tier,
  };
}

function isMissingEditionTableOrColumn(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  return (
    e.code === '42P01' ||
    e.code === 'PGRST205' ||
    e.code === '42703' ||
    e.code === 'PGRST204' ||
    /does not exist|schema cache|column .* does not exist/i.test(e.message ?? '')
  );
}

async function verifyEditionBeforeDispatch(
  supabase: MagazineDbClient,
  edition: DistributeMagazineEditionInput,
): Promise<{ ok: true } | { ok: false; reason: NonNullable<DistributeMagazineResult['blockedReason']>; message: string }> {
  if (!edition.id) return { ok: true };
  const strict = Boolean(edition.approvalPlanKey || edition.expectedEditionUpdatedAt);

  try {
    let res = await supabase
      .from('magazine_editions')
      .select('id, status, edition_type, title, content, updated_at')
      .eq('id', edition.id)
      .maybeSingle();

    if (res.error && isMissingEditionTableOrColumn(res.error)) {
      res = await supabase
        .from('magazine_editions')
        .select('id, status, title, content')
        .eq('id', edition.id)
        .maybeSingle();
    }

    if (res.error) {
      if (!strict && isMissingEditionTableOrColumn(res.error)) {
        return { ok: true };
      }
      return {
        ok: false,
        reason: 'APPROVAL_PLAN_STALE',
        message: '발송 직전 에디션 상태를 확인하지 못해 발송을 중단했습니다.',
      };
    }

    const row = res.data as Record<string, unknown> | null;
    if (!row) {
      if (!strict) return { ok: true };
      return {
        ok: false,
        reason: 'EDITION_NOT_FOUND',
        message: '발송 대상 에디션을 찾을 수 없어 발송을 중단했습니다.',
      };
    }

    if (typeof row.status === 'string' && row.status !== 'published') {
      return {
        ok: false,
        reason: 'EDITION_NOT_PUBLISHED',
        message: '발행되지 않은 에디션은 발송할 수 없습니다.',
      };
    }

    if (
      edition.expectedEditionUpdatedAt &&
      typeof row.updated_at === 'string' &&
      row.updated_at !== edition.expectedEditionUpdatedAt
    ) {
      return {
        ok: false,
        reason: 'APPROVAL_PLAN_STALE',
        message: '발송 직전 에디션이 수정되어 발송을 중단했습니다.',
      };
    }

    const rowContent =
      row.content && typeof row.content === 'object' && !Array.isArray(row.content)
        ? (row.content as Record<string, unknown>)
        : null;

    if (edition.approvalBindingDigest && rowContent) {
      const serverBinding =
        typeof rowContent.approvalBindingDigest === 'string' && rowContent.approvalBindingDigest.trim()
          ? rowContent.approvalBindingDigest.trim()
          : null;
      if (serverBinding && serverBinding !== edition.approvalBindingDigest) {
        return {
          ok: false,
          reason: 'APPROVAL_PLAN_STALE',
          message: '승인 결합 지문이 최신 원고·대상과 달라 발송을 중단했습니다.',
        };
      }
    }

    const monthlyCheck = verifyPostApprovalMonthlyCharts(
      rowContent,
      (typeof row.edition_type === 'string' ? row.edition_type : edition.editionType) ?? null,
    );
    if (!monthlyCheck.ok) {
      return monthlyCheck;
    }

    if (edition.approvalPlanKey) {
      const content = rowContent;
      const serverPlanKey =
        (typeof content?.approvalPlanKey === 'string' && content.approvalPlanKey.trim()) ||
        (typeof content?.approval_plan_key === 'string' && content.approval_plan_key.trim()) ||
        (typeof content?.revisionKey === 'string' && content.revisionKey.trim()) ||
        null;
      if (serverPlanKey && serverPlanKey !== edition.approvalPlanKey) {
        return {
          ok: false,
          reason: 'APPROVAL_PLAN_STALE',
          message: '승인된 원고 판과 달라 발송을 중단했습니다.',
        };
      }
      if (
        typeof row.title === 'string' &&
        row.title.trim() &&
        edition.title.trim() &&
        row.title.trim() !== edition.title.trim()
      ) {
        return {
          ok: false,
          reason: 'APPROVAL_PLAN_STALE',
          message: '발송 직전 제목이 변경되어 발송을 중단했습니다.',
        };
      }
    }
    return { ok: true };
  } catch {
    if (!strict) return { ok: true };
    return {
      ok: false,
      reason: 'APPROVAL_PLAN_STALE',
      message: '발송 직전 에디션 검증에 실패하여 발송을 중단했습니다.',
    };
  }
}

async function reverifySubscribersBeforeSend(
  supabase: MagazineDbClient,
  brokerUserId: string | null,
  subscribers: SubscriberRow[],
): Promise<SubscriberRow[]> {
  if (subscribers.length === 0) return subscribers;
  const subIds = Array.from(
    new Set(subscribers.map((s) => s.id).filter((id): id is string => typeof id === 'string' && id.trim().length > 0)),
  );
  const freshMap = new Map<string, SubscriberRow>();
  let freshQueryOk = false;

  if (subIds.length > 0) {
    try {
      let res = await supabase
        .from('magazine_subscribers')
        .select(SUBSCRIBER_COLUMNS)
        .in('id', subIds);
      if (
        res.error &&
        (res.error.code === '42703' ||
          res.error.code === 'PGRST204' ||
          /column .* does not exist|schema cache/i.test(res.error.message ?? ''))
      ) {
        res = await supabase
          .from('magazine_subscribers')
          .select(SUBSCRIBER_COLUMNS_PRECUTOVER)
          .in('id', subIds);
      }
      if (!res.error && Array.isArray(res.data)) {
        freshQueryOk = true;
        for (const row of res.data as SubscriberRow[]) {
          if (row?.id) freshMap.set(row.id, row);
        }
      }
    } catch {
      freshQueryOk = false;
    }
  }

  let suppressedHashes = new Set<string>();
  try {
    suppressedHashes = await loadSuppressedEmailHashesForBroker(supabase, brokerUserId);
  } catch {
    suppressedHashes = new Set<string>();
  }

  const nowIso = new Date().toISOString();
  return subscribers.map((sub) => {
    const fresh = freshQueryOk && sub.id ? freshMap.get(sub.id) : undefined;
    const merged: SubscriberRow = fresh ? { ...sub, ...fresh } : { ...sub };
    const consentStatus = String(merged.consent_status ?? '').trim().toLowerCase();
    const isRevoked =
      (freshQueryOk && sub.id && !fresh) ||
      merged.status !== 'active' ||
      Boolean(merged.unsubscribed_at) ||
      consentStatus === 'unsubscribed' ||
      consentStatus === 'revoked' ||
      consentStatus === 'withdrawn';
    if (isRevoked) {
      merged.suppressed = true;
      if (!merged.unsubscribed_at && (merged.status !== 'active' || consentStatus === 'revoked' || consentStatus === 'withdrawn')) {
        merged.unsubscribed_at = nowIso;
      }
    }
    if (merged.subscriber_email) {
      const h = hashEmailForSuppression(merged.subscriber_email);
      if (h && suppressedHashes.has(h)) {
        merged.suppressed = true;
      }
    }
    return merged;
  });
}

export async function distributeMagazine(
  supabase: MagazineDbClient,
  brokerId: string,
  edition: DistributeMagazineEditionInput,
  deps: GateDeps = {},
): Promise<DistributeMagazineResult> {
  // 0. 킬스위치 — DB·provider 어느 것도 건드리기 전에 차단
  if (!isMagazineSendEnabled()) return disabledResult();

  const issueDate = edition.date || todayKst(deps.now);
  const effectiveDryRun = deps.dryRun ?? isMagazineSendDryRun();

  // 1. 브로커·구독자 (에러는 throw — T2-02b)
  const broker = await loadBrokerIdentity(supabase, brokerId);
  if (!broker) throw new Error(`브로커 프로필을 찾을 수 없습니다: ${brokerId}`);
  const brokerKeys = [broker.slug, broker.userId].filter((k): k is string => !!k);
  const rawSubscribers = await loadActiveSubscribers(supabase, brokerKeys);

  // 2. 타깃 세그먼트 (DC-9)
  const target = edition.target ?? 'all';
  const filteredSubscribers = rawSubscribers.filter((s) => segmentMatches(target, s.segment));

  // 3. 구독 티어 (Free는 이메일만)
  const { tier, isPaid } = await getBrokerSubscriptionTier(supabase, broker.userId ?? '');

  // 3b. G05: 발송 직전 에디션 승인판/발행상태 재검증 + 구독자 동의/수신거부/차단 재검증
  const editionCheck = await verifyEditionBeforeDispatch(supabase, edition);
  if (!editionCheck.ok) {
    return blockedEditionResult(editionCheck.reason, editionCheck.message, {
      dryRun: effectiveDryRun,
      isPaidTier: isPaid,
      tier,
    });
  }
  const subscribers = await reverifySubscribersBeforeSend(
    supabase,
    broker.userId ?? null,
    filteredSubscribers,
  );

  const tally = emptyTally();
  const baseUrl = resolveBaseUrl();
  const targets = planTargets(subscribers, { allowKakao: isPaid }, tally);

  const rawId = edition.id?.trim() ?? '';
  const rawType = edition.editionType?.trim() ?? '';
  const isUuidEditionId = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(rawId);
  const baseSlot = rawType || (rawId ? 'weekly' : 'issue');
  const slotToken = isUuidEditionId
    ? `${baseSlot}:${rawId}`
    : rawType
      ? `${rawType}${rawId ? `:${rawId}` : ''}`
      : baseSlot;

  await runTargets(
    {
      supabase,
      broker,
      kind: rawType === 'special' ? 'flash' : 'weekly',
      editionKey: `${broker.slug}:${issueDate}:${slotToken}`,
      editionId: edition.id ?? null,
      baseUrl,
      edition: {
        title: edition.title,
        headline: edition.headline ?? '',
        marketTemp: edition.market_temp ?? '',
        date: issueDate,
        cadence: rawType || undefined,
        // P2-1: ?edition=<uuid> 로 같은 날짜의 다른 호와 구분 (+ 기존 ?target= 보존)
        url: buildEditionUrl(baseUrl, broker.slug, issueDate, { editionId: edition.id, target }),
      },
      kakaoTemplateId: KAKAO_TEMPLATE_WEEKLY_ISSUE,
      gateDeps: deps,
    },
    targets,
    tally,
  );

  // 4. 배포 이력(관측용). 원장(magazine_dispatch_logs)이 진실의 원천이며 이 기록의 실패는 발송 결과에 영향 없음
  if (broker.userId) {
    const { error: logError } = await supabase.from('activity_events').insert({
      actor_id: broker.userId,
      actor_role: 'broker',
      event_type: 'magazine_distributed',
      entity_type: 'magazine_editions',
      metadata: {
        broker_id: broker.slug,
        edition_id: edition.id ?? null,
        issue_date: issueDate,
        dry_run: deps.dryRun ?? isMagazineSendDryRun(),
        total: tally.total,
        total_count: tally.total,
        subscriber_count: subscribers.length,
        sent_count: tally.sent,
        recorded_count: tally.recorded,
        failed_count: tally.failed,
        blocked: tally.blocked,
      },
    });
    if (logError) log.warn('[Magazine Distribution] activity_events insert failed', logError.message);
  }

  log.info(
    `[Magazine Distribution] ${broker.slug} ${issueDate}: subscribers=${subscribers.length} total=${tally.total} sent=${tally.sent} recorded=${tally.recorded} failed=${tally.failed}`,
    { blocked: tally.blocked },
  );

  return {
    ok: true,
    dryRun: deps.dryRun ?? isMagazineSendDryRun(),
    subscriberCount: subscribers.length,
    total: tally.total,
    sent: tally.sent,
    failed: tally.failed,
    recorded: tally.recorded,
    blocked: tally.blocked,
    segmentExcluded: rawSubscribers.length - subscribers.length,
    kakaoSent: tally.kakao.sent,
    kakaoFailed: tally.kakao.failed,
    kakaoSkipped: tally.blocked.CHANNEL_NOT_AVAILABLE ?? 0,
    emailSent: tally.email.sent,
    emailFailed: tally.email.failed,
    isPaidTier: isPaid,
    tier,
  };
}
