import { SECTION_LABELS } from '@/domain/ontology/d56-labels';
import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { requireBrokerContext, assertOwnsRow, notFoundResponse, jsonError } from "@/lib/magazine/authz";
import { GENERIC_ERROR_MESSAGE } from "@/lib/magazine/user-message";
import { isUuid } from "@/lib/magazine/slug";
import { toKstDate } from "@/lib/magazine/kst";
import { VISITOR_HASH_LIKE } from "@/lib/magazine/visitor-hash";
import { isMagazineSendDryRun, isMagazineSendEnabled, isMagazineTrackingEnabled } from '@/lib/magazine/send-flags';
import { isMissingColumnError } from "@/lib/magazine/subscriber-view";
import { computeTemperatures, loadSubscriberEvents, TEMPERATURE_LOOKBACK_DAYS } from "@/lib/magazine/subscriber-temperature";
import { classifyEvent, computeBuyerTemperature, emptyTemperatureDistribution, type TemperatureEvent } from "@/domain/magazine/buyer-temperature";
import { hotLeadThresholdMeta, parseHotLeadLimit, parseHotLeadTier, selectHotLeads } from "@/lib/magazine/hot-lead-filter";
import {
  KPI_DEFINITIONS,
  aggregatePageDwell,
  aggregateSections,
  completionRate,
  countUniqueVisitors,
  dailyTrendKst,
  pollHourlyDistribution,
  type AnalyticsRow,
} from "@/domain/magazine/analytics-aggregate";

import { createModuleLogger } from '@/lib/logger';
const log = createModuleLogger('route');


export const dynamic = "force-dynamic";

const DAY_MS = 86_400_000;
/** 대시보드 이벤트 상한 — 도달하면 `viewStats.truncated=true` 로 정직하게 알린다 */
const MAX_EVENT_ROWS = 10_000;
const MAX_EDITION_SCOPE = 100;
const MAX_SUBSCRIBERS = 500;

/** DB 오류를 빈 값으로 위장하지 않기 위한 내부 예외 (바깥 try/catch 에서 500) */
class QueryError extends Error {}

function must<T>(res: { data: T; error: { message?: string } | null }, label: string): T {
  if (res.error) throw new QueryError(`${label}: ${res.error.message ?? "unknown"}`);
  return res.data;
}

const DATA_QUALITY = {
  legacyExcluded: true,
  since: "2026-10",
  note: "2026-10 이전 데이터는 방문자 식별 오류(기기 지문 충돌)·에디션 미연결로 정확도가 낮아 집계에서 제외됩니다.",
} as const;

export async function GET(req: NextRequest) {
  try {
    const { ctx, error: authError } = await requireBrokerContext(req);
    if (authError || !ctx) return authError ?? jsonError("UNAUTHORIZED", "인증이 필요합니다.", 401);

    const supabase = createServiceClient();
    const { searchParams } = new URL(req.url);
    const subscriberId = searchParams.get("subscriberId");

    // 1. 서버가 결정한 broker 식별자 (slug + user.id) — 모든 쿼리의 기준
    const brokerIds = ctx.brokerKeys;

    // ── 구독자별 상세 행동 드릴다운 ──
    if (subscriberId) {
      // 1. 소유권 확인 (S2-03): 타 브로커/없음/비정상 id → 404. PII는 소유 구독자에 한해서만 반환.
      const sub = await assertOwnsRow<Record<string, any>>(supabase, "magazine_subscribers", subscriberId, ctx, {
        select: "id, subscriber_name, subscriber_phone, subscriber_email, segment, channel, interest_profile, status, subscribed_at, broker_id",
      });
      if (!sub || !isUuid(sub.id)) {
        return notFoundResponse("해당 구독자를 찾을 수 없습니다.");
      }

      // 2. 최근 190일 해당 구독자 이벤트 조회 (대시보드와 lookback 통일) — 내 에디션 + v2 방문자로 한정
      const lookbackIso = new Date(Date.now() - TEMPERATURE_LOOKBACK_DAYS * DAY_MS).toISOString();
      const { data: ownEditionRows, error: edErr } = await supabase
        .from("magazine_editions")
        .select("id")
        .in("broker_id", brokerIds)
        .limit(500);
      if (edErr) {
        log.error("[GET /api/broker/magazine/analytics] edition lookup", edErr.message);
        return jsonError("INTERNAL_ERROR", GENERIC_ERROR_MESSAGE, 500);
      }
      const ownEditionIds = (ownEditionRows || []).map((e: { id: string }) => e.id);

      const { data: events, error: evErr } = await supabase
        .from("magazine_analytics_events")
        .select("id, event_type, edition_id, visitor_id, scroll_pct, dwell_seconds, section_id, target_url, target_param, metadata, created_at")
        .or(`visitor_id.eq.${sub.id},metadata->>subscriber_id.eq.${sub.id}`)
        .in("edition_id", ownEditionIds)
        .like("visitor_id", VISITOR_HASH_LIKE)
        .gte("created_at", lookbackIso)
        .order("created_at", { ascending: false })
        .limit(500);
      if (evErr) {
        log.error("[GET /api/broker/magazine/analytics] events lookup", evErr.message);
        return jsonError("INTERNAL_ERROR", GENERIC_ERROR_MESSAGE, 500);
      }

      const eventList = (events || []) as Array<AnalyticsRow & { id: string; edition_id: string | null; target_url: string | null; target_param: string | null }>;
      const views = eventList.filter(e => e.event_type === "page_view").length;
      const pageDwell = aggregatePageDwell(eventList);
      const sections = aggregateSections(eventList).map(s => ({
        sectionId: s.sectionId,
        label: SECTION_LABELS[s.sectionId] || s.sectionId,
        count: s.count,
        avgDwellSeconds: s.avgDwellSeconds,
      }));
      const viewedSections = [...new Set(eventList.map(e => e.section_id).filter(Boolean))];

      // 온도 — 대시보드·구독자 목록과 동일한 함수 (T3-ANL-1)
      const temp = computeBuyerTemperature({
        profile: sub.interest_profile,
        events: eventList as TemperatureEvent[],
        subscribedAt: sub.subscribed_at,
      });

      return NextResponse.json({
        subscriber: sub,
        analytics: {
          totalViews: views,
          // 기존 키 유지: 표본 없으면 0 (별도 avgDwellSamples 로 구분)
          avgDwellSeconds: pageDwell.avgSeconds ?? 0,
          avgDwellSamples: pageDwell.samples,
          lastActivityAt: eventList[0]?.created_at || null,
          viewedSections,
          sections,
          recentEvents: eventList.slice(0, 30).map(e => ({
            id: e.id,
            event_type: e.event_type,
            edition_id: e.edition_id,
            scroll_pct: e.scroll_pct ?? null,
            dwell_seconds: e.dwell_seconds ?? null,
            section_id: e.section_id ?? null,
            target_url: e.target_url ?? null,
            target_param: e.target_param ?? null,
            created_at: e.created_at,
          })),
          temperature: {
            label: temp.tier.label,
            score: temp.composite,
            reason: temp.reason,
            engagementScore: temp.engagement,
            crossChannelScore: temp.crossChannelScore,
            counts: temp.counts,
          },
        },
      });
    }


    // ── 전체 브로커 또는 단일 에디션(?editionId=) 매거진 성과 대시보드 ──
    const editionIdParamRaw = searchParams.get("editionId")?.trim() || null;
    const editionIdParam = editionIdParamRaw || null;
    const hotLeadTier = parseHotLeadTier(searchParams.get("tier"));
    if (!hotLeadTier) {
      return jsonError("INVALID_PARAMETER", "tier 는 hot, warm, all 중 하나여야 합니다.", 400);
    }
    const hotLeadLimit = parseHotLeadLimit(searchParams.get("limit"));
    const now = Date.now();

    const thirtyDaysAgo = new Date(now - 30 * DAY_MS).toISOString();

    // 2. 활성 확인 구독자 수 (pending 미확인·수신거부 제외, pre-cutover 스키마 42703/PGRST204 폴백; .or() 중복 덮어쓰기 방지)
    let subCountRes = await supabase
      .from("magazine_subscribers")
      .select("id", { count: "exact" })
      .in("broker_id", brokerIds)
      .eq("status", "active")
      .is("unsubscribed_at", null)
      .not("confirm_status", "eq", "pending")
      .not("consent_status", "eq", "pending")
      .limit(1);
    if (subCountRes.error && (isMissingColumnError(subCountRes.error) || !subCountRes.error.message)) {
      subCountRes = await supabase
        .from("magazine_subscribers")
        .select("id", { count: "exact" })
        .in("broker_id", brokerIds)
        .eq("status", "active")
        .is("unsubscribed_at", null)
        .not("confirm_status", "eq", "pending")
        .limit(1);
      if (subCountRes.error && (isMissingColumnError(subCountRes.error) || !subCountRes.error.message)) {
        subCountRes = await supabase
          .from("magazine_subscribers")
          .select("id", { count: "exact" })
          .in("broker_id", brokerIds)
          .eq("status", "active")
          .limit(1);
      }
    }
    if (subCountRes.error) throw new QueryError(`subscriber count: ${subCountRes.error.message}`);
    const subscriberCount = subCountRes.count ?? 0;

    // 3. 최근 배포 이력 (activity_events)
    const distEvents = must(
      await supabase
        .from("activity_events")
        .select("created_at, metadata")
        .eq("actor_id", ctx.userId) // uuid 컬럼 — slug를 넣으면 22P02
        .eq("event_type", "magazine_distributed")
        .order("created_at", { ascending: false })
        .limit(editionIdParam ? 50 : 10),
      "distribution history",
    );

    const rawDistList = Array.isArray(distEvents) ? distEvents : [];
    const distList = editionIdParam
      ? rawDistList.filter((ev) => {
          const meta = (ev?.metadata ?? {}) as Record<string, unknown>;
          return meta.edition_id === editionIdParam;
        })
      : rawDistList;
    let recentDistributions: Array<{
      editionId: string | null;
      createdAt: string | null;
      date: string | null;
      issueDate: string | null;
      sentCount: number;
      failedCount: number;
      recordedCount: number;
      queuedCount: number;
      scheduledCount: number;
      scheduledForIso: string | null;
      totalCount: number;
      dryRun: boolean;
      asyncQueued?: boolean;
    }> = distList.map((ev) => {
      const meta = (ev?.metadata ?? {}) as Record<string, unknown>;
      const createdAt = ev?.created_at ? String(ev.created_at) : null;
      const scheduledForIso =
        typeof meta.scheduled_for_iso === "string" && meta.scheduled_for_iso
          ? meta.scheduled_for_iso
          : null;
      return {
        editionId: typeof meta.edition_id === "string" && meta.edition_id ? meta.edition_id : null,
        createdAt,
        date: createdAt
          ? toKstDate(ev.created_at instanceof Date ? ev.created_at : new Date(createdAt))
          : null,
        issueDate: typeof meta.issue_date === "string" ? meta.issue_date : null,
        sentCount: meta.dry_run === true ? 0 : ((meta.sent_count as number | undefined) ?? 0),
        failedCount: (meta.failed_count as number | undefined) ?? 0,
        recordedCount: (meta.recorded_count as number | undefined) ?? 0,
        queuedCount:
          meta.async_queued === true && !scheduledForIso
            ? ((meta.queued_count as number | undefined) ?? 0)
            : 0,
        scheduledCount:
          meta.async_queued === true && scheduledForIso
            ? ((meta.queued_count as number | undefined) ?? 0)
            : 0,
        scheduledForIso,
        totalCount:
          (meta.total_count as number | undefined) ??
          (meta.subscriber_count as number | undefined) ??
          (meta.total as number | undefined) ??
          0,
        dryRun: meta.dry_run === true,
        ...(meta.async_queued === true ? { asyncQueued: true } : {}),
      };
    });

    const lastDist = distList[0];
    const lastDistMeta = (lastDist?.metadata ?? {}) as Record<string, unknown>;
    const lastDistDate = lastDist?.created_at
      ? toKstDate(lastDist.created_at instanceof Date ? lastDist.created_at : new Date(String(lastDist.created_at)))
      : null;
    const lastDistribution = lastDist ? {
      date: lastDistDate,
      sentCount: (lastDistMeta.sent_count as number | undefined) ?? 0,
      failedCount: (lastDistMeta.failed_count as number | undefined) ?? 0,
      totalCount:
        (lastDistMeta.total_count as number | undefined) ??
        (lastDistMeta.subscriber_count as number | undefined) ??
        (lastDistMeta.total as number | undefined) ??
        0,
    } : null;

    // 4. 에디션 (이벤트 범위는 내 에디션 전체 최근 100건, 화면 표시는 20건)
    const scopeEditions = must(
      await supabase
        .from("magazine_editions")
        .select("id, broker_id, edition_type, edition_label, title, status, market_temp, view_count, share_count, published_at, created_at")
        .in("broker_id", brokerIds)
        .order("created_at", { ascending: false })
        .limit(MAX_EDITION_SCOPE),
      "editions",
    ) as Array<{ id: string; status?: string | null; published_at?: string | null; created_at?: string | null; [k: string]: unknown }>;
    const editions = scopeEditions.slice(0, 20);
    const editionIds = scopeEditions.map(e => e.id);
    let targetEventEditionIds = editionIds;
    if (editionIdParam) {
      if (editionIds.includes(editionIdParam)) {
        targetEventEditionIds = [editionIdParam];
      } else {
        const ownedExtra = await assertOwnsRow<{ id: string }>(
          supabase,
          "magazine_editions",
          editionIdParam,
          ctx,
          { select: "id" },
        );
        targetEventEditionIds = ownedExtra ? [editionIdParam] : [];
      }
    }

    // 5. 열람 통계 (최근 30일, v2 방문자만 · edition_id 연결된 이벤트만)
    type ScopedAnalyticsRow = AnalyticsRow & {
      target_url?: string | null;
      target_param?: string | null;
      metadata?: Record<string, unknown> | null;
    };
    let eventRows: ScopedAnalyticsRow[] = [];
    if (targetEventEditionIds.length > 0) {
      let evRes: {
        data: ScopedAnalyticsRow[] | null;
        error: { code?: string; message?: string } | null;
      } = (await supabase
        .from("magazine_analytics_events")
        .select("event_type, visitor_id, section_id, dwell_seconds, scroll_pct, target_url, target_param, created_at, metadata")
        .in("edition_id", targetEventEditionIds)
        .like("visitor_id", VISITOR_HASH_LIKE)
        .gte("created_at", thirtyDaysAgo)
        .order("created_at", { ascending: false })
        .limit(MAX_EVENT_ROWS)) as unknown as {
        data: ScopedAnalyticsRow[] | null;
        error: { code?: string; message?: string } | null;
      };
      if (evRes.error && isMissingColumnError(evRes.error)) {
        evRes = (await supabase
          .from("magazine_analytics_events")
          .select("event_type, visitor_id, section_id, dwell_seconds, scroll_pct, created_at, metadata")
          .in("edition_id", targetEventEditionIds)
          .like("visitor_id", VISITOR_HASH_LIKE)
          .gte("created_at", thirtyDaysAgo)
          .order("created_at", { ascending: false })
          .limit(MAX_EVENT_ROWS)) as unknown as {
          data: ScopedAnalyticsRow[] | null;
          error: { code?: string; message?: string } | null;
        };
      }
      eventRows = must(evRes as { data: ScopedAnalyticsRow[] | null; error: { message?: string } | null }, "events") ?? [];
    }
    const truncated = eventRows.length >= MAX_EVENT_ROWS;

    const MEANINGFUL_REPLY_KINDS = new Set([
      "im_request",
      "phone_click",
      "listing_click",
      "inquiry",
      "poll_vote",
      "calc_simulate",
    ]);
    const meaningfulReplierSet = new Set<string>();
    let meaningfulReplyEventCount = 0;
    for (const ev of eventRows) {
      const kind = classifyEvent(ev as TemperatureEvent);
      if (!kind || !MEANINGFUL_REPLY_KINDS.has(kind)) continue;
      meaningfulReplyEventCount += 1;
      const metaSubId =
        ev.metadata && typeof ev.metadata === "object" && typeof ev.metadata.subscriber_id === "string"
          ? ev.metadata.subscriber_id.trim()
          : "";
      const actorKey = metaSubId || (typeof ev.visitor_id === "string" ? ev.visitor_id.trim() : "");
      if (actorKey) meaningfulReplierSet.add(actorKey);
    }
    const meaningfulReplierIds = Array.from(meaningfulReplierSet);
    const meaningfulUniqueReplierCount = meaningfulReplierSet.size;

    const viewRows = eventRows.filter(r => r.event_type === "page_view");
    const totalViews = viewRows.length;
    const uniqueVisitors = countUniqueVisitors(viewRows);
    const pageDwell = aggregatePageDwell(eventRows);
    const viewVisitors = new Set(viewRows.map(r => r.visitor_id).filter((v): v is string => !!v));
    const completedVisitors = new Set(
      eventRows.filter(r => r.event_type === "scroll_depth" && r.scroll_pct === 100).map(r => r.visitor_id).filter((v): v is string => !!v),
    );
    const completion = completionRate(viewVisitors, completedVisitors);

    // 5e. 섹션별 열람 & 체류시간
    const sectionStats = aggregateSections(eventRows).map(s => ({
      sectionId: s.sectionId,
      label: SECTION_LABELS[s.sectionId] || s.sectionId,
      count: s.count,
      avgDwellSeconds: s.avgDwellSeconds ?? 0,
      dwellSamples: s.dwellSamples,
    }));

    // 6. 구독자 매수 온도 — analytics·subscribers 가 같은 함수·같은 입력을 쓴다 (T3-ANL-1)
    const activeSubscribers = must(
      await supabase
        .from("magazine_subscribers")
        .select("id, subscriber_name, subscriber_phone, subscriber_email, segment, channel, interest_profile, subscribed_at")
        .in("broker_id", brokerIds)
        .eq("status", "active")
        .limit(MAX_SUBSCRIBERS),
      "subscribers",
    ) as Array<Record<string, any>>;

    const loaded = await loadSubscriberEvents(supabase, brokerIds, activeSubscribers.map(s => s.id), now);
    if (!loaded.ok) throw new QueryError(`subscriber events: ${loaded.message}`);
    const temps = computeTemperatures(activeSubscribers as any, loaded.bySubscriber, now);

    const temperatureDistribution = emptyTemperatureDistribution() as Record<string, number>;

    const enrichedSubscribers = activeSubscribers.map(sub => {
      const temp = temps.get(sub.id)!;
      const events = loaded.bySubscriber.get(sub.id) ?? [];
      const activeSections = [...new Set(events.filter(e => e.event_type === "section_view").map(e => e.section_id).filter((s): s is string => !!s))];
      temperatureDistribution[temp.tier.label] = (temperatureDistribution[temp.tier.label] ?? 0) + 1;

      return {
        id: sub.id,
        subscriber_name: sub.subscriber_name,
        subscriber_phone: sub.subscriber_phone,
        subscriber_email: sub.subscriber_email,
        segment: sub.segment === "investor" ? "매수·투자자" : (sub.segment || "매수·투자자"),
        channel: sub.channel,
        interest_tags: sub.interest_profile?.tags || {},
        buyerTemperature: temp.tier.label,
        temperatureConfig: temp.tier,
        temperatureReason: temp.reason,
        engagementScore: temp.engagement,
        crossChannelScore: temp.crossChannelScore,
        // 모든 화면의 점수 = 온도 판정에 쓴 복합 점수 (analytics·subscribers 동일)
        score: temp.composite,
        totalViews: temp.counts.page_view,
        lastActiveAt: temp.lastActivityAt || temp.lastEngagedAt || sub.subscribed_at,
        recentSections: activeSections.slice(0, 3).map(sid => SECTION_LABELS[sid] || sid),
      };
    });

    // 핫리드: 점수 임계(tier) 이상만 — 점수 0·냉각·미확인 구독자는 제외 (정렬: 점수 → 최근 활동)
    const hotSelection = selectHotLeads(enrichedSubscribers, hotLeadTier, hotLeadLimit);
    const hotLeads = hotSelection.leads;


    // 7. 최근 14일 일별 열람 추이 (KST)
    const fourteenDaysAgo = now - 14 * DAY_MS;
    const dailyTrend = dailyTrendKst(
      viewRows.filter(r => new Date(r.created_at).getTime() >= fourteenDaysAgo),
      14,
      new Date(now),
    );

    // 8. 선택 에디션(없으면 최신 에디션) 독자 투표 결과 (+ 시간대별 분포: 실데이터만, 5건 미만 숨김)
    let latestPollResults: Record<string, unknown> | null = null;
    let pollUnavailable: "NOT_MIGRATED" | null = null;
    const pollTargetEdition = editionIdParam
      ? scopeEditions.find((e) => e.id === editionIdParam) ?? null
      : editions[0] ?? null;
    if (pollTargetEdition) {
      const latestEdition = pollTargetEdition;
      const rawDate = (latestEdition.published_at as string | null | undefined) || (latestEdition.created_at as string | null | undefined);
      const pollDate = rawDate ? toKstDate(new Date(rawDate)) : null;

      if (pollDate) {
        type VoteRow = { choice: number; created_at?: string | null };
        let votes: VoteRow[] = [];
        let pollError: { code?: string; message: string } | null = null;
        const withTime = await supabase
          .from("magazine_poll_responses")
          .select("choice, created_at")
          .in("broker_id", brokerIds)
          .eq("edition_date", pollDate);
        pollError = withTime.error;
        let pollData2: VoteRow[] = (withTime.data ?? []) as VoteRow[];
        if (withTime.error && isMissingColumnError(withTime.error)) {
          // created_at 컬럼이 아직 없으면 시간대 분포 없이 선택지 집계만
          const noTime = await supabase
            .from("magazine_poll_responses")
            .select("choice")
            .in("broker_id", brokerIds)
            .eq("edition_date", pollDate);
          pollError = noTime.error;
          pollData2 = (noTime.data ?? []) as VoteRow[];
        }
        if (pollError) {
          if (pollError.code === "42P01" || pollError.code === "PGRST205") {
            pollUnavailable = "NOT_MIGRATED";
          } else {
            throw new QueryError(`poll responses: ${pollError.message}`);
          }
        } else {
          votes = pollData2;
        }

        const { data: latestFullEdition, error: fullErr } = await supabase
          .from("magazine_editions")
          .select("content")
          .eq("id", latestEdition.id)
          .maybeSingle();
        if (fullErr) throw new QueryError(`latest edition content: ${fullErr.message}`);

        const pollData = latestFullEdition?.content?.poll;

        if (pollData && pollData.choices) {
          const total = votes.length;
          const counts: Record<number, number> = {};
          for (const v of votes) {
            counts[v.choice] = (counts[v.choice] || 0) + 1;
          }
          const hourly = pollHourlyDistribution(votes);
          latestPollResults = {
            question: pollData.question,
            choices: pollData.choices,
            total,
            counts,
            hourly: hourly.hours,
            hourlyHidden: hourly.hidden,
          };
        }
      }
    }

    // KPI 가 0 인 이유 (빈 숫자만 보여 주지 않는다)
    const hasPublished = scopeEditions.some(e => e.status === "published");
    let kpiNotice: { code: "TRACKING_DISABLED" | "NO_PUBLISHED_EDITION" | "NO_V2_EVENTS"; message: string } | null = null;
    if (!isMagazineTrackingEnabled()) {
      kpiNotice = { code: "TRACKING_DISABLED", message: "열람 수집이 꺼져 있어 새 데이터가 쌓이지 않습니다." };
    } else if (!hasPublished) {
      kpiNotice = { code: "NO_PUBLISHED_EDITION", message: "발행된 호수가 없어 열람 데이터가 없습니다." };
    } else if (totalViews === 0) {
      kpiNotice = { code: "NO_V2_EVENTS", message: "최근 30일 새 기준 열람 기록이 없습니다. 2026-10 이전 데이터는 정확도가 낮아 제외됩니다." };
    }

    // 9. 수신자별 발송·수신확인(열람) 내역 (best-effort; 모의/미마이그레이션 환경에서도 안전 폴백)
    type DeliveryReceiptStatus = "opened" | "sent" | "queued" | "scheduled" | "failed";
    type DeliveryReceipt = {
      id: string;
      recipientLabel: string;
      editionLabel: string;
      channel?: string | null;
      sentAt: string | null;
      deliveredAt?: string | null;
      clickedAt?: string | null;
      clickCount?: number;
      openedAt: string | null;
      scheduledFor?: string | null;
      editionId?: string | null;
      status: DeliveryReceiptStatus;
    };
    let deliveryReceipts: DeliveryReceipt[] = [];
    let receiptsStatus: "ok" | "unavailable" = "ok";
    const deliveredRecipientIdSet = new Set<string>();
    const offlineReplies: Array<{
      id: string;
      editionId: string | null;
      clientKey: string;
      clientName: string;
      channel: "phone" | "kakao";
      note: string;
      loggedAt: string;
      clientRequestId?: string;
    }> = [];
    try {
      const subMap = new Map<string, { name: string; contact: string }>();
      for (const s of activeSubscribers) {
        if (s && typeof s.id === "string") {
          const name = String(s.subscriber_name ?? "").trim() || "구독 고객";
          const contact = String(s.subscriber_email || s.subscriber_phone || "").trim();
          subMap.set(s.id, { name, contact });
        }
      }
      const edMap = new Map<string, string>();
      const edDateMap = new Map<string, string>();
      for (const ed of scopeEditions) {
        if (ed && typeof ed.id === "string") {
          const label =
            (typeof ed.title === "string" && ed.title.trim()) ||
            (typeof ed.edition_label === "string" && ed.edition_label.trim()) ||
            "뉴스레터";
          edMap.set(ed.id, label);
          const rawEdDate =
            (typeof ed.published_at === "string" && ed.published_at) ||
            (typeof ed.created_at === "string" && ed.created_at) ||
            null;
          if (rawEdDate) {
            edDateMap.set(ed.id, toKstDate(new Date(rawEdDate)));
          }
        }
      }

      const DISPATCH_COLS_EXT =
        "id, edition_id, subscriber_id, channel, status, created_at, blocked_reason, next_attempt_at, delivered_at, clicked_at, click_count";
      const DISPATCH_COLS_BASE =
        "id, edition_id, subscriber_id, channel, status, created_at";

      const runDispQuery = async (cols: string) => {
        let q = supabase
          .from("magazine_dispatch_logs")
          .select(cols)
          .in("broker_id", brokerIds)
          .neq("status", "dry_run");
        if (editionIdParam) {
          q = q.eq("edition_id", editionIdParam);
        }
        return q.order("created_at", { ascending: false }).limit(500);
      };

      let dispRes: {
        data: unknown;
        error: { code?: string; message?: string } | null;
      } = await runDispQuery(DISPATCH_COLS_EXT);
      if (
        dispRes?.error &&
        (dispRes.error.code === "42703" ||
          dispRes.error.code === "PGRST204" ||
          isMissingColumnError(dispRes.error))
      ) {
        dispRes = await runDispQuery(DISPATCH_COLS_BASE);
      }

      let offlineQuery = supabase
        .from("activity_events")
        .select("id, entity_id, created_at, metadata")
        .eq("actor_id", ctx.userId)
        .eq("event_type", "magazine_offline_reply")
        .order("created_at", { ascending: false })
        .limit(200);
      if (editionIdParam) {
        offlineQuery = offlineQuery.eq("entity_id", editionIdParam);
      }

      const [viewActRes, offlineActRes] = await Promise.all([
        supabase
          .from("activity_events")
          .select("id, event_type, created_at, metadata")
          .eq("actor_id", ctx.userId)
          .eq("event_type", "magazine_view")
          .order("created_at", { ascending: false })
          .limit(200),
        offlineQuery,
      ]);

      const offlineActRows =
        !offlineActRes?.error && Array.isArray(offlineActRes?.data)
          ? (offlineActRes.data as Array<{ id?: unknown; entity_id?: unknown; event_type?: unknown; created_at?: unknown; metadata?: unknown }>)
          : [];
      const seenOfflineReqIds = new Set<string>();
      const seenOfflineRowIds = new Set<string>();
      for (const ev of offlineActRows) {
        const meta = (ev?.metadata && typeof ev.metadata === "object" ? ev.metadata : {}) as Record<string, unknown>;
        const evType = typeof ev?.event_type === "string" ? ev.event_type : "magazine_offline_reply";
        if (evType !== "magazine_offline_reply" && meta.source !== "offline_reply") continue;
        const edId =
          (typeof meta.edition_id === "string" && meta.edition_id) ||
          (typeof ev?.entity_id === "string" && ev.entity_id) ||
          null;
        if (editionIdParam && edId !== editionIdParam) continue;
        const clientReqId =
          typeof meta.client_request_id === "string" && meta.client_request_id.trim()
            ? meta.client_request_id.trim()
            : undefined;
        if (clientReqId && seenOfflineReqIds.has(clientReqId)) continue;
        const clientName =
          (typeof meta.client_name === "string" && meta.client_name.trim()) || "구독 고객";
        const clientKey =
          (typeof meta.client_key === "string" && meta.client_key.trim()) ||
          clientName.toLowerCase();
        const channel = meta.channel === "kakao" ? "kakao" : "phone";
        const note = typeof meta.note === "string" ? meta.note : "";
        const loggedAt =
          (typeof meta.logged_at === "string" && meta.logged_at) ||
          (ev?.created_at ? String(ev.created_at) : new Date().toISOString());
        const rowId =
          (typeof ev?.id === "string" && ev.id) ||
          `${clientKey}:${loggedAt}`;
        if (seenOfflineRowIds.has(rowId)) continue;
        seenOfflineRowIds.add(rowId);
        if (clientReqId) seenOfflineReqIds.add(clientReqId);
        offlineReplies.push({
          id: rowId,
          editionId: edId,
          clientKey,
          clientName,
          channel,
          note,
          loggedAt,
          ...(clientReqId ? { clientRequestId: clientReqId } : {}),
        });
      }

      const openBySubAndEd = new Map<string, string>();
      const sidViews: Array<{ subscriberId: string; editionId: string | null; issueDate: string | null; openedAt: string }> = [];
      const viewActRows =
        !viewActRes?.error && Array.isArray(viewActRes?.data)
          ? (viewActRes.data as Array<{ id?: unknown; event_type?: unknown; created_at?: unknown; metadata?: unknown }>)
          : [];
      for (const ev of viewActRows) {
        const meta = (ev?.metadata && typeof ev.metadata === "object" ? ev.metadata : {}) as Record<string, unknown>;
        const evType = typeof ev?.event_type === "string" ? ev.event_type : "";
        if (evType === "magazine_offline_reply" || meta.source === "offline_reply") {
          continue;
        }
        if (meta.source !== "sid_link") continue;
        const subId = typeof meta.subscriber_id === "string"
          ? meta.subscriber_id
          : typeof meta.recipient_id === "string"
            ? meta.recipient_id
            : "";
        if (!subId) continue;
        const openedAt = ev?.created_at ? String(ev.created_at) : "";
        if (!openedAt) continue;
        const edId = typeof meta.edition_id === "string" && meta.edition_id ? meta.edition_id : null;
        if (editionIdParam && edId !== editionIdParam) continue;
        const issueDate = typeof meta.issue_date === "string" && meta.issue_date ? meta.issue_date : null;
        sidViews.push({ subscriberId: subId, editionId: edId, issueDate, openedAt });
        if (edId) {
          const pairKey = `${subId}:${edId}`;
          const prev = openBySubAndEd.get(pairKey);
          if (!prev || openedAt > prev) openBySubAndEd.set(pairKey, openedAt);
        }
      }

      const dispQueryOk = !dispRes?.error;
      if (!dispQueryOk) {
        receiptsStatus = "unavailable";
      }
      const rawDispRows =
        dispQueryOk && Array.isArray(dispRes?.data)
          ? (dispRes.data as Array<Record<string, unknown>>)
          : [];
      const dispRows = rawDispRows.filter((row) => {
        const st = String(row?.status ?? "").trim().toLowerCase();
        const br = String(row?.blocked_reason ?? "").trim().toUpperCase();
        if (
          st === "dry_run" ||
          row?.dry_run === true ||
          row?.is_dry_run === true ||
          br === "CANCELLED"
        ) {
          return false;
        }
        if (editionIdParam && String(row?.edition_id ?? "") !== editionIdParam) return false;
        return true;
      });

      // 해지·일시정지된 과거 수신자도 이름·연락처가 보존되도록 status 필터 없이 보충 조회
      const targetSubIds =
        dispRows.length > 0
          ? dispRows.slice(0, 30).map((r) => (typeof r.subscriber_id === "string" ? r.subscriber_id : ""))
          : sidViews.slice(0, 30).map((v) => v.subscriberId);
      const missingSubIds = Array.from(new Set(targetSubIds)).filter(
        (id) => Boolean(id) && !subMap.has(id) && isUuid(id),
      );
      if (missingSubIds.length > 0) {
        const { data: histSubs, error: histErr } = await supabase
          .from("magazine_subscribers")
          .select("id, subscriber_name, subscriber_phone, subscriber_email")
          .in("broker_id", brokerIds)
          .in("id", missingSubIds);
        if (!histErr && Array.isArray(histSubs)) {
          for (const s of histSubs as Array<Record<string, unknown>>) {
            if (s && typeof s.id === "string") {
              const name = String(s.subscriber_name ?? "").trim() || "구독 고객";
              const contact = String(s.subscriber_email || s.subscriber_phone || "").trim();
              subMap.set(s.id, { name, contact });
            }
          }
        }
      }

      const QUEUED_STATUSES = new Set(["queued", "pending_worker", "retryable", "pending"]);
      const FAILED_STATUSES = new Set(["failed", "blocked", "bounced"]);
      const SENT_STATUSES = new Set(["sent", "delivered", "succeeded", "ok"]);

      const classifyDispRow = (row: Record<string, unknown>) => {
        const rawStatus = typeof row.status === "string" ? row.status.trim().toLowerCase() : "";
        const blockedReason =
          typeof row.blocked_reason === "string" ? row.blocked_reason.trim().toUpperCase() : "";
        const nextAttemptAt =
          typeof row.next_attempt_at === "string" && row.next_attempt_at
            ? row.next_attempt_at
            : null;
        const isScheduled =
          rawStatus === "retryable" && (blockedReason === "SCHEDULED_0830" || Boolean(nextAttemptAt));
        return { rawStatus, nextAttemptAt, isScheduled };
      };

      if (dispQueryOk && recentDistributions.length > 0) {
        recentDistributions = recentDistributions.map((dist) => {
          if (dist.dryRun) return dist;
          if (!dist.asyncQueued || dist.sentCount > 0) return dist;
          const matching = dispRows.filter((row) => {
            const edId = typeof row.edition_id === "string" ? row.edition_id : "";
            // W12: 날짜 단독 매칭 금지 — edition_id 기준 우선 매칭
            if (dist.editionId) {
              return edId === dist.editionId;
            }
            const rowEdDate = edId ? edDateMap.get(edId) : undefined;
            if (dist.issueDate && rowEdDate) {
              return rowEdDate === dist.issueDate;
            }
            if (dist.scheduledForIso && typeof row.next_attempt_at === "string") {
              return row.next_attempt_at === dist.scheduledForIso;
            }
            if (dist.issueDate && typeof row.created_at === "string" && row.created_at) {
              return toKstDate(new Date(row.created_at)) === dist.issueDate;
            }
            return true;
          });
          let sentAgg = 0;
          let queuedAgg = 0;
          let scheduledAgg = 0;
          let failedAgg = 0;
          let resolvedScheduledIso = dist.scheduledForIso;
          for (const row of matching) {
            const { rawStatus, nextAttemptAt, isScheduled } = classifyDispRow(row);
            if (isScheduled) {
              scheduledAgg += 1;
              if (!resolvedScheduledIso && nextAttemptAt) resolvedScheduledIso = nextAttemptAt;
            } else if (QUEUED_STATUSES.has(rawStatus)) {
              queuedAgg += 1;
            } else if (FAILED_STATUSES.has(rawStatus)) {
              failedAgg += 1;
            } else if (SENT_STATUSES.has(rawStatus)) {
              sentAgg += 1;
            }
          }
          return {
            ...dist,
            sentCount: sentAgg,
            queuedCount: queuedAgg,
            scheduledCount: scheduledAgg,
            failedCount: failedAgg,
            scheduledForIso: resolvedScheduledIso,
          };
        });
      }

      if (dispRows.length > 0) {
        for (const row of dispRows) {
          const subId = typeof row.subscriber_id === "string" ? row.subscriber_id.trim() : "";
          const edId = typeof row.edition_id === "string" ? row.edition_id.trim() : "";
          const { rawStatus } = classifyDispRow(row);
          const openedAt = subId && edId ? (openBySubAndEd.get(`${subId}:${edId}`) ?? null) : null;
          if (subId && (SENT_STATUSES.has(rawStatus) || Boolean(openedAt))) {
            deliveredRecipientIdSet.add(subId);
          }
        }
        deliveryReceipts = dispRows.slice(0, 30).map((row, idx) => {
          const subId = typeof row.subscriber_id === "string" ? row.subscriber_id : "";
          const edId = typeof row.edition_id === "string" ? row.edition_id : "";
          const sub = subId ? subMap.get(subId) : undefined;
          const recipientLabel = sub
            ? sub.contact
              ? `${sub.name} (${sub.contact})`
              : sub.name
            : "구독 고객";
          const editionLabel = (edId && edMap.get(edId)) || "뉴스레터";
          const sentAt =
            typeof row.created_at === "string" && row.created_at
              ? row.created_at
              : row.created_at instanceof Date
                ? row.created_at.toISOString()
                : null;
          const deliveredAt =
            typeof row.delivered_at === "string" && row.delivered_at ? row.delivered_at : null;
          const clickedAt =
            typeof row.clicked_at === "string" && row.clicked_at ? row.clicked_at : null;
          const clickCount =
            typeof row.click_count === "number" && Number.isFinite(row.click_count)
              ? row.click_count
              : 0;
          // Apple MPP 프리페치로 왜곡되는 opened_at 대신 실제 사람 행동(sid_link 열람 또는 Resend 이메일 클릭)만 opened로 반영
          const openedAt =
            (subId && edId ? (openBySubAndEd.get(`${subId}:${edId}`) ?? null) : null) ?? clickedAt;
          const { rawStatus, nextAttemptAt, isScheduled } = classifyDispRow(row);
          const status: DeliveryReceiptStatus = isScheduled
            ? "scheduled"
            : QUEUED_STATUSES.has(rawStatus)
              ? "queued"
              : FAILED_STATUSES.has(rawStatus)
                ? "failed"
                : SENT_STATUSES.has(rawStatus)
                  ? openedAt
                    ? "opened"
                    : "sent"
                  : openedAt
                    ? "opened"
                    : "sent";
          return {
            id: typeof row.id === "string" && row.id ? row.id : `disp-${idx}`,
            recipientLabel,
            editionLabel,
            channel: typeof row.channel === "string" ? row.channel : null,
            sentAt,
            deliveredAt,
            clickedAt,
            clickCount,
            openedAt,
            scheduledFor: isScheduled ? nextAttemptAt : null,
            editionId: edId || null,
            status,
          };
        });
      } else if (sidViews.length > 0) {
        deliveryReceipts = sidViews.slice(0, 30).map((v, idx) => {
          const sub = subMap.get(v.subscriberId);
          const recipientLabel = sub
            ? sub.contact
              ? `${sub.name} (${sub.contact})`
              : sub.name
            : "구독 고객";
          const editionLabel =
            (v.editionId && edMap.get(v.editionId)) ||
            (v.issueDate ? `${v.issueDate} 뉴스레터` : "뉴스레터");
          return {
            id: `sid-${v.subscriberId}-${idx}`,
            recipientLabel,
            editionLabel,
            channel: null,
            sentAt: null,
            openedAt: v.openedAt,
            scheduledFor: null,
            editionId: v.editionId,
            status: "opened",
          };
        });
      }
    } catch {
      deliveryReceipts = [];
      receiptsStatus = "unavailable";
    }

    const offlineUniqueClients = new Set(
      offlineReplies.map((r) => `${r.editionId ?? "draft"}::${r.clientKey}`),
    );

    return NextResponse.json({
      scope: editionIdParam ? "edition" : "all",
      editionId: editionIdParam,
      deliveredRecipientIds: Array.from(deliveredRecipientIdSet),
      meaningfulReplierIds,
      meaningfulUniqueReplierCount,
      meaningfulReplyEventCount,
      receiptsStatus,
      offlineReplies,
      offlineReplyActivityCount: offlineReplies.length,
      offlineUniqueClientCount: offlineUniqueClients.size,
      subscriberCount: subscriberCount ?? 0,
      editions: editions ?? [],
      lastDistribution,
      recentDistributions,
      deliveryReceipts,
      sendRuntimeStatus: {
        sendEnabled: isMagazineSendEnabled(),
        dryRun: isMagazineSendDryRun(),
        hasResendKey: Boolean(process.env.RESEND_API_KEY?.trim()),
      },
      viewStats: {
        totalViews,
        uniqueVisitors,
        avgDwellSeconds: pageDwell.avgSeconds ?? 0,
        dwellSamples: pageDwell.samples,
        completionRate: completion ?? 0,
        completionBase: viewVisitors.size,
        truncated,
      },
      kpiDefinitions: KPI_DEFINITIONS,
      kpiNotice,
      dataQuality: DATA_QUALITY,
      sectionStats,
      temperatureDistribution,
      hotLeads,
      // 핫리드 메타 (추가 키): 판정 기준 · 전체 구독자 수 · 일치/반환 수
      hotLeadThreshold: hotLeadThresholdMeta(hotLeadTier),
      totalSubscribers: subscriberCount ?? 0,
      hotLeadQuery: {
        tier: hotLeadTier,
        limit: hotLeadLimit,
        matched: hotSelection.matched,
        returned: hotLeads.length,
        evaluated: activeSubscribers.length,
      },
      dailyTrend,
      latestPollResults,
      pollUnavailable,
    });
  } catch (err: any) {
    log.error("[GET /api/broker/magazine/analytics]", err?.message ?? String(err));
    return jsonError("INTERNAL_ERROR", GENERIC_ERROR_MESSAGE, 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { ctx, error: authError } = await requireBrokerContext(req);
    if (authError || !ctx) return authError ?? jsonError("UNAUTHORIZED", "인증이 필요합니다.", 401);

    const body = (await req.json().catch(() => null)) as {
      editionId?: unknown;
      clientName?: unknown;
      channel?: unknown;
      note?: unknown;
      clientRequestId?: unknown;
    } | null;

    const editionId =
      typeof body?.editionId === "string" && body.editionId.trim()
        ? body.editionId.trim()
        : null;
    const rawName = typeof body?.clientName === "string" ? body.clientName.trim() : "";
    const clientName = rawName || "구독 고객";
    const clientKey = clientName.toLowerCase().replace(/\s+/g, " ");
    const channel: "phone" | "kakao" = body?.channel === "kakao" ? "kakao" : "phone";
    const note = typeof body?.note === "string" ? body.note.trim().slice(0, 300) : "";
    const clientRequestId =
      typeof body?.clientRequestId === "string" && body.clientRequestId.trim()
        ? body.clientRequestId.trim().slice(0, 120)
        : null;
    const loggedAt = new Date().toISOString();

    const supabase = createServiceClient();
    if (clientRequestId) {
      const { data: existingRows } = await supabase
        .from("activity_events")
        .select("id, entity_id, metadata, created_at")
        .eq("event_type", "magazine_offline_reply")
        .eq("actor_id", ctx.userId)
        .order("created_at", { ascending: false })
        .limit(50);

      const matched = (existingRows ?? []).find((row) => {
        const meta =
          row?.metadata && typeof row.metadata === "object"
            ? (row.metadata as Record<string, unknown>)
            : null;
        return meta?.client_request_id === clientRequestId;
      });
      if (matched) {
        const meta = (matched.metadata ?? {}) as Record<string, unknown>;
        return NextResponse.json(
          {
            ok: true,
            deduped: true,
            entry: {
              id: typeof matched.id === "string" && matched.id ? matched.id : `${clientKey}:${loggedAt}`,
              editionId:
                typeof meta.edition_id === "string"
                  ? meta.edition_id
                  : typeof matched.entity_id === "string"
                    ? matched.entity_id
                    : editionId,
              clientKey: typeof meta.client_key === "string" ? meta.client_key : clientKey,
              clientName: typeof meta.client_name === "string" ? meta.client_name : clientName,
              channel: meta.channel === "kakao" ? "kakao" : channel,
              note: typeof meta.note === "string" ? meta.note : note,
              loggedAt: typeof meta.logged_at === "string" ? meta.logged_at : loggedAt,
              clientRequestId,
            },
          },
          { status: 200 },
        );
      }
    }

    const { data, error } = await supabase
      .from("activity_events")
      .insert({
        event_type: "magazine_offline_reply",
        entity_type: "magazine_edition",
        entity_id: editionId,
        actor_id: ctx.userId,
        metadata: {
          source: "offline_reply",
          broker_id: ctx.userId,
          edition_id: editionId,
          client_key: clientKey,
          client_name: clientName,
          channel,
          note,
          logged_at: loggedAt,
          ...(clientRequestId ? { client_request_id: clientRequestId } : {}),
        },
      })
      .select("id")
      .single();

    if (error) {
      log.warn("[POST /api/broker/magazine/analytics] insert error:", error.message);
      return jsonError("INTERNAL_ERROR", GENERIC_ERROR_MESSAGE, 500);
    }

    return NextResponse.json(
      {
        ok: true,
        entry: {
          id: typeof data?.id === "string" && data.id ? data.id : `${clientKey}:${loggedAt}`,
          editionId,
          clientKey,
          clientName,
          channel,
          note,
          loggedAt,
          ...(clientRequestId ? { clientRequestId } : {}),
        },
      },
      { status: 201 },
    );
  } catch (err: unknown) {
    log.error("[POST /api/broker/magazine/analytics]", err instanceof Error ? err.message : String(err));
    return jsonError("INTERNAL_ERROR", GENERIC_ERROR_MESSAGE, 500);
  }
}
