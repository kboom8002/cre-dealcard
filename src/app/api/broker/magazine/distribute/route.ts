import { NextRequest, NextResponse } from "next/server";
import { requireBrokerContext, assertOwnsRow, jsonError, notFoundResponse } from "@/lib/magazine/authz";
import { createServiceClient } from "@/lib/supabase/service";
import { parseIssueDate, toKstDate, todayKst } from "@/lib/magazine/kst";
import { checkRateLimit } from "@/lib/rate-limiter";
import {
  distributeMagazine,
  verifyPostApprovalMonthlyCharts,
  type DistributeMagazineEditionInput,
} from "@/domain/magazine/distribute-magazine";
import { computeNextKst0830Iso, enqueueMagazineDispatch } from "@/domain/magazine/distribute-queue";
import { DISPATCH_LEDGER_TABLE, isMissingLedgerColumn } from "@/domain/magazine/send-gate";
import { assertPublishable } from "@/lib/legal/publish-gate";
import { createModuleLogger } from "@/lib/logger";

const log = createModuleLogger("api-broker-magazine-distribute");

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const TARGETS = ["all", "buyer", "seller"] as const;

const RECENT_DISTRIBUTE_IDEMPOTENCY = new Map<
  string,
  { ts: number; status: number; body: Record<string, unknown> }
>();
const INFLIGHT_DISTRIBUTE_REQUESTS = new Map<
  string,
  Promise<{ status: number; body: Record<string, unknown> }>
>();
const IDEMPOTENCY_TTL_MS = 5 * 60_000;

function pruneIdempotencyCache(now: number) {
  if (RECENT_DISTRIBUTE_IDEMPOTENCY.size <= 100) return;
  for (const [k, v] of RECENT_DISTRIBUTE_IDEMPOTENCY.entries()) {
    if (now - v.ts > IDEMPOTENCY_TTL_MS) {
      RECENT_DISTRIBUTE_IDEMPOTENCY.delete(k);
    }
  }
}

/**
 * POST /api/broker/magazine/distribute
 * 에디션 발송(이메일/알림톡). 모든 발송은 sendGate를 경유하며,
 * `MAGAZINE_SEND_ENABLED=false`(기본)이면 발행은 유지하고 발송만 중지된 결과(200, blocked:'SEND_DISABLED')를 돌려준다.
 * 같은 (브로커, 발행일, kind)로 두 번째 호출하면 수신자 전원이 DUPLICATE로 차단된다(멱등 원장).
 */
export async function POST(req: NextRequest) {
  try {
    const { ctx, error } = await requireBrokerContext(req, { requireSlug: true });
    if (error || !ctx || !ctx.slug) return error ?? jsonError("UNAUTHORIZED", "로그인이 필요합니다.", 401);

    const allowed = await checkRateLimit(ctx.userId, "magazine_distribute", 5, 60_000);
    if (!allowed) {
      return jsonError("RATE_LIMITED", "발송 요청이 너무 많습니다. 1분 후 다시 시도해 주세요.", 429);
    }

    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return jsonError("BAD_REQUEST", "요청 본문이 올바르지 않습니다.", 400);
    }

    const action = typeof body.action === "string" ? body.action : undefined;
    const editionId = typeof body.editionId === "string" && body.editionId.trim() ? body.editionId.trim() : undefined;
    const batchId = typeof body.batchId === "string" && body.batchId.trim() ? body.batchId.trim() : undefined;
    const scheduleKey =
      typeof body.scheduleKey === "string" && body.scheduleKey.trim()
        ? body.scheduleKey.trim()
        : undefined;
    const approvalPlanKey =
      typeof body.approvalPlanKey === "string" && body.approvalPlanKey.trim()
        ? body.approvalPlanKey.trim()
        : typeof body.expectedApprovalPlanKey === "string" && body.expectedApprovalPlanKey.trim()
          ? body.expectedApprovalPlanKey.trim()
          : undefined;
    const approvalBindingDigest =
      typeof body.approvalBindingDigest === "string" && body.approvalBindingDigest.trim()
        ? body.approvalBindingDigest.trim()
        : undefined;
    const expectedUpdatedAt =
      typeof body.expectedUpdatedAt === "string" && body.expectedUpdatedAt.trim()
        ? body.expectedUpdatedAt.trim()
        : typeof body.confirmedServerUpdatedAt === "string" && body.confirmedServerUpdatedAt.trim()
          ? body.confirmedServerUpdatedAt.trim()
          : undefined;
    const clientRequestId =
      typeof body.clientRequestId === "string" && body.clientRequestId.trim()
        ? body.clientRequestId.trim()
        : undefined;
    const supabase = createServiceClient();

    if (action === "cancel_schedule") {
      if (!editionId) {
        return jsonError(
          "EDITION_ID_REQUIRED",
          "예약 발송을 취소할 에디션 ID가 필요합니다.",
          400,
        );
      }
      const ownRow = await assertOwnsRow<{ id: string }>(supabase, "magazine_editions", editionId, ctx, {
        select: "id",
      });
      if (!ownRow) return notFoundResponse();

      let cancelledCount = 0;
      if (batchId || scheduleKey) {
        const { data: schedRows, error: schedQueryErr } = await supabase
          .from(DISPATCH_LEDGER_TABLE)
          .select("id, idempotency_key, payload")
          .in("broker_id", ctx.brokerKeys)
          .eq("status", "retryable")
          .eq("blocked_reason", "SCHEDULED_0830")
          .eq("edition_id", editionId);
        if (schedQueryErr) {
          if (
            isMissingLedgerColumn(schedQueryErr) ||
            schedQueryErr.code === "42P01" ||
            schedQueryErr.code === "PGRST205"
          ) {
            return jsonError("SCHEDULE_UNAVAILABLE", "예약 발송 대기열 스키마가 준비되지 않았습니다.", 503);
          }
          throw new Error(`예약 발송 취소 조회 실패: ${schedQueryErr.message}`);
        }
        const matchedIds = (Array.isArray(schedRows) ? schedRows : [])
          .filter((raw) => {
            if (!raw || typeof raw !== "object") return false;
            const rec = raw as {
              id?: unknown;
              idempotency_key?: unknown;
              payload?: Record<string, unknown> | null;
            };
            const p = rec.payload && typeof rec.payload === "object" ? rec.payload : null;
            const batchOk = !batchId || p?.batchId === batchId;
            const schedOk =
              !scheduleKey ||
              p?.scheduleKey === scheduleKey ||
              p?.editionKey === scheduleKey ||
              (typeof rec.idempotency_key === "string" &&
                rec.idempotency_key.startsWith(scheduleKey));
            return batchOk && schedOk && typeof rec.id === "string";
          })
          .map((raw) => (raw as { id: string }).id);

        if (matchedIds.length > 0) {
          const { data: delRows, error: delErr, count: delRawCount } = await supabase
            .from(DISPATCH_LEDGER_TABLE)
            .delete()
            .in("id", matchedIds)
            .eq("edition_id", editionId)
            .eq("status", "retryable")
            .eq("blocked_reason", "SCHEDULED_0830")
            .select("id");
          if (delErr) {
            throw new Error(`예약 발송 취소 실패: ${delErr.message}`);
          }
          cancelledCount = Array.isArray(delRows)
            ? delRows.length
            : typeof delRawCount === "number"
              ? delRawCount
              : matchedIds.length;
        }
      } else {
        const { data: cancelledRows, error: cancelErr, count: cancelledRawCount } = await supabase
          .from(DISPATCH_LEDGER_TABLE)
          .delete()
          .in("broker_id", ctx.brokerKeys)
          .eq("status", "retryable")
          .eq("blocked_reason", "SCHEDULED_0830")
          .eq("edition_id", editionId)
          .select("id");
        if (cancelErr) {
          if (
            isMissingLedgerColumn(cancelErr) ||
            cancelErr.code === "42P01" ||
            cancelErr.code === "PGRST205"
          ) {
            return jsonError("SCHEDULE_UNAVAILABLE", "예약 발송 대기열 스키마가 준비되지 않았습니다.", 503);
          }
          throw new Error(`예약 발송 취소 실패: ${cancelErr.message}`);
        }
        cancelledCount = Array.isArray(cancelledRows)
          ? cancelledRows.length
          : typeof cancelledRawCount === "number"
            ? cancelledRawCount
            : 0;
      }

      return NextResponse.json({
        ok: true,
        success: true,
        editionId,
        ...(batchId ? { batchId } : {}),
        ...(scheduleKey ? { scheduleKey } : {}),
        cancelled: cancelledCount,
        message:
          cancelledCount > 0
            ? `오전 08:30 예약 발송 ${cancelledCount}건을 취소했습니다.`
            : "취소할 오전 08:30 예약 발송 건이 없습니다.",
      });
    }

    const title = typeof body.title === "string" ? body.title : "";
    const headline = typeof body.headline === "string" ? body.headline : undefined;
    const marketTemp = typeof body.market_temp === "string" ? body.market_temp : undefined;

    let issueDate = todayKst();
    if (typeof body.date === "string" && body.date) {
      if (!parseIssueDate(body.date)) return jsonError("BAD_REQUEST", "날짜 형식이 올바르지 않습니다.", 400);
      issueDate = body.date;
    }

    const target = TARGETS.find((t) => t === body.target) ?? "all";
    if (body.target !== undefined && target !== body.target) {
      return jsonError("BAD_REQUEST", "target은 all, buyer, seller 중 하나여야 합니다.", 400);
    }

    // 소유한 에디션만 대상 (불일치는 404) + 발행 여부 확인 + 정본 발행일(issueDate) 도출 + G05 승인판 검증
    let published: boolean | null = null;
    let editionUpdatedAt: string | null = null;
    if (editionId) {
      let row = await assertOwnsRow<{
        id: string;
        status: string;
        edition_type?: string | null;
        title?: string | null;
        issue_date?: string | null;
        published_at?: string | null;
        updated_at?: string | null;
        content?: Record<string, unknown> | null;
      }>(supabase, "magazine_editions", editionId, ctx, {
        select: "id, status, edition_type, title, issue_date, published_at, updated_at, content",
      });
      if (!row) {
        row = await assertOwnsRow<{
          id: string;
          status: string;
          title?: string | null;
          content?: Record<string, unknown> | null;
        }>(supabase, "magazine_editions", editionId, ctx, {
          select: "id, status, title, content",
        });
      }
      if (!row) return notFoundResponse();
      published = row.status === "published";
      editionUpdatedAt = typeof row.updated_at === "string" ? row.updated_at : null;
      // P2-2: 발행되지 않은(초안·검토 대기) 에디션은 발송하지 않는다 — 수신자 링크가 빈 페이지/이전 호를 가리키게 된다.
      if (!published) {
        return jsonError("EDITION_NOT_PUBLISHED", "발행되지 않은 에디션은 발송할 수 없습니다. 먼저 발행해 주세요.", 409);
      }
      const rowContent =
        row.content && typeof row.content === "object" && !Array.isArray(row.content)
          ? (row.content as Record<string, unknown>)
          : null;
      const monthlyGuard = verifyPostApprovalMonthlyCharts(
        rowContent,
        typeof row.edition_type === "string"
          ? row.edition_type
          : typeof body.editionType === "string"
            ? body.editionType
            : null,
      );
      if (!monthlyGuard.ok) {
        return jsonError(monthlyGuard.reason, monthlyGuard.message, 409);
      }
      if (
        approvalBindingDigest &&
        typeof rowContent?.approvalBindingDigest === "string" &&
        rowContent.approvalBindingDigest.trim() &&
        rowContent.approvalBindingDigest.trim() !== approvalBindingDigest
      ) {
        return jsonError(
          "APPROVAL_PLAN_STALE",
          "승인 결합 지문이 최신 원고·대상과 달라 발송을 중단했습니다.",
          409,
        );
      }
      if (expectedUpdatedAt && editionUpdatedAt && editionUpdatedAt !== expectedUpdatedAt) {
        return jsonError(
          "EDITION_REVISION_CONFLICT",
          "에디션이 수정되어 최신 원고 판을 다시 확인한 뒤 발송해 주세요.",
          409,
        );
      }
      if (approvalPlanKey) {
        const serverPlanKey =
          (typeof rowContent?.approvalPlanKey === "string" && rowContent.approvalPlanKey.trim()) ||
          (typeof rowContent?.approval_plan_key === "string" && rowContent.approval_plan_key.trim()) ||
          (typeof rowContent?.revisionKey === "string" && rowContent.revisionKey.trim()) ||
          null;
        if (serverPlanKey && serverPlanKey !== approvalPlanKey) {
          return jsonError(
            "APPROVAL_PLAN_STALE",
            "승인된 원고 판이 최신 내용과 달라 발송을 중단했습니다.",
            409,
          );
        }
        if (
          typeof row.title === "string" &&
          row.title.trim() &&
          title.trim() &&
          row.title.trim() !== title.trim()
        ) {
          return jsonError(
            "APPROVAL_PLAN_STALE",
            "승인 후 에디션 제목이 변경되어 발송을 중단했습니다.",
            409,
          );
        }
      }
      const canonicalDbDate =
        (typeof rowContent?.issueDate === "string" && parseIssueDate(rowContent.issueDate)
          ? rowContent.issueDate
          : null) ??
        (typeof rowContent?.issue_date === "string" && parseIssueDate(rowContent.issue_date)
          ? rowContent.issue_date
          : null) ??
        (typeof row.issue_date === "string" && parseIssueDate(row.issue_date)
          ? row.issue_date
          : null) ??
        (typeof row.published_at === "string" && row.published_at
          ? toKstDate(new Date(row.published_at))
          : null);
      if (canonicalDbDate) {
        issueDate = canonicalDbDate;
      }
    }

    const statutoryGate = await assertPublishable({
      supabase,
      userId: ctx.userId,
      kind: "magazine",
    });
    if (!statutoryGate.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: { code: statutoryGate.code, message: statutoryGate.message },
          missingFields: statutoryGate.missingFields,
          missingLabels: statutoryGate.missingLabels,
        },
        { status: 422 },
      );
    }

    const rawEditionType =
      typeof body.editionType === "string" ? body.editionType : undefined;
    const cadenceTitleLabel =
      rawEditionType === "daily"
        ? "일간 리포트"
        : rawEditionType === "weekly"
          ? "주간 리포트"
          : rawEditionType === "monthly"
            ? "월간 리포트"
            : "부동산 소식지";

    const edition: DistributeMagazineEditionInput = {
      id: editionId,
      editionType: rawEditionType,
      title: title || `${issueDate} ${cadenceTitleLabel}`,
      headline,
      market_temp: marketTemp,
      date: issueDate,
      target,
      ...(approvalPlanKey ? { approvalPlanKey } : {}),
      ...(approvalBindingDigest ? { approvalBindingDigest } : {}),
      ...(expectedUpdatedAt || editionUpdatedAt
        ? { expectedEditionUpdatedAt: expectedUpdatedAt ?? editionUpdatedAt }
        : {}),
      ...(batchId ? { batchId } : {}),
      ...(scheduleKey ? { scheduleKey } : {}),
      ...(clientRequestId ? { clientRequestId } : {}),
    };

    const scheduleMorning = body.scheduleMorning === true;
    const forceAsync = body.async === true || scheduleMorning;
    const forceSync = body.sync === true && !scheduleMorning;

    const idempotencyToken = clientRequestId || approvalPlanKey || null;
    const idempotencyKey = idempotencyToken
      ? `${ctx.userId}:${editionId ?? issueDate}:${target}:${scheduleMorning ? "sched" : "now"}:${approvalPlanKey ?? ""}:${clientRequestId ?? "plan"}`
      : null;

    if (idempotencyKey) {
      const nowMs = Date.now();
      pruneIdempotencyCache(nowMs);
      const cached = RECENT_DISTRIBUTE_IDEMPOTENCY.get(idempotencyKey);
      if (cached && nowMs - cached.ts <= IDEMPOTENCY_TTL_MS) {
        return NextResponse.json(
          { ...cached.body, deduplicated: true },
          { status: cached.status },
        );
      }
      const inflight = INFLIGHT_DISTRIBUTE_REQUESTS.get(idempotencyKey);
      if (inflight) {
        const res = await inflight;
        return NextResponse.json(
          { ...res.body, deduplicated: true },
          { status: res.status },
        );
      }
    }

    const executeDispatch = async (): Promise<{ status: number; body: Record<string, unknown> }> => {
    let useAsyncQueue = forceAsync;
    if (!forceAsync && !forceSync) {
      const { count: activeSubCount } = await supabase
        .from("magazine_subscribers")
        .select("id", { count: "exact", head: true })
        .in("broker_id", ctx.brokerKeys)
        .eq("status", "active");
      if ((activeSubCount ?? 0) > 50) {
        useAsyncQueue = true;
      }
    }

    if (useAsyncQueue) {
      let promotedScheduledCount = 0;
      if (!scheduleMorning && editionId && !batchId && !scheduleKey) {
        // M-04 + G05: 같은 에디션·같은 세그먼트의 08:30 예약 행만 선택적으로 승격하며 타 에디션·타 배치는 절대 승격하지 않는다.
        const nowIso = new Date().toISOString();
        const { data: candidateSchedRows, error: schedSelErr } = await supabase
          .from(DISPATCH_LEDGER_TABLE)
          .select("id, payload")
          .in("broker_id", ctx.brokerKeys)
          .eq("status", "retryable")
          .eq("blocked_reason", "SCHEDULED_0830")
          .eq("edition_id", editionId);
        if (!schedSelErr && Array.isArray(candidateSchedRows)) {
          const matchingIds = candidateSchedRows
            .filter((raw) => {
              if (!raw || typeof raw !== "object") return false;
              const rec = raw as { id?: unknown; payload?: Record<string, unknown> | null };
              if (typeof rec.id !== "string") return false;
              const p = rec.payload && typeof rec.payload === "object" ? rec.payload : null;
              if (p?.batchId || p?.scheduleKey) return false;
              if (target !== "all" && p?.targetSegment && p.targetSegment !== target) {
                return false;
              }
              return true;
            })
            .map((raw) => (raw as { id: string }).id);
          if (matchingIds.length > 0) {
            const { data: promotedRows, error: promoteErr } = await supabase
              .from(DISPATCH_LEDGER_TABLE)
              .update({
                status: "pending_worker",
                next_attempt_at: nowIso,
                blocked_reason: null,
                updated_at: nowIso,
              })
              .in("id", matchingIds)
              .eq("edition_id", editionId)
              .eq("status", "retryable")
              .eq("blocked_reason", "SCHEDULED_0830")
              .select("id");
            if (!promoteErr && Array.isArray(promotedRows)) {
              promotedScheduledCount = promotedRows.length;
            }
          }
        }
      }

      const scheduledForIso = scheduleMorning ? computeNextKst0830Iso() : undefined;
      const brokerTargetKey = ctx.slug ?? ctx.userId;
      const queueRes = await enqueueMagazineDispatch(
        supabase,
        brokerTargetKey,
        edition,
        scheduledForIso ? { scheduledForIso } : undefined,
      );
      if (queueRes.queueUnavailable) {
        if (scheduleMorning) {
          return {
            status: 503,
            body: {
              success: false,
              blocked: "SCHEDULE_UNAVAILABLE",
              message: queueRes.message,
              published,
              sent: 0,
            },
          };
        }
        // D2 사전 컷오버: 대기열 스키마(000003) 미적용 → 기존 동기 발송 경로로 폴백(아래로 진행)
        log.warn(`[api/broker/magazine/distribute] queue unavailable — falling back to sync send for ${ctx.slug}`);
      } else {
        if (!queueRes.ok && queueRes.blockedReason) {
          return {
            status: 200,
            body: {
              success: false,
              blocked: queueRes.blockedReason,
              message: queueRes.message,
              published,
              sent: 0,
              result: queueRes,
            },
          };
        }

        let alreadyScheduled = false;
        let effectiveQueued = queueRes.queued + promotedScheduledCount;
        if (scheduleMorning && queueRes.queued === 0 && queueRes.total > 0) {
          let existingQ = supabase
            .from(DISPATCH_LEDGER_TABLE)
            .select("id", { count: "exact", head: true })
            .in("broker_id", ctx.brokerKeys)
            .eq("status", "retryable")
            .eq("blocked_reason", "SCHEDULED_0830");
          if (editionId) {
            existingQ = existingQ.eq("edition_id", editionId);
          }
          const { count: existingCount, error: existingErr } = await existingQ;
          if (!existingErr && (existingCount ?? 0) > 0) {
            alreadyScheduled = true;
            effectiveQueued = existingCount ?? 0;
          }
        }

        return {
          status: 200,
          body: {
            success: true,
            asyncQueued: true,
            ...(alreadyScheduled ? { alreadyScheduled: true } : {}),
            ...(promotedScheduledCount > 0 ? { promoted: promotedScheduledCount } : {}),
            ...(scheduledForIso ? { scheduledForIso } : {}),
            published,
            dryRun: queueRes.dryRun,
            subscriberCount: queueRes.subscriberCount,
            total: queueRes.total,
            queued: effectiveQueued,
            sent: 0,
            failed: 0,
            blocked: queueRes.blocked,
            ...(alreadyScheduled
              ? { message: `이미 오전 08:30 예약 발송이 등록되어 있습니다. (예약 ${effectiveQueued}건)` }
              : {}),
            result: queueRes,
          },
        };
      }
    }

    const brokerTargetKey = ctx.slug ?? ctx.userId;
    const result = await distributeMagazine(supabase, brokerTargetKey, edition);

    if (!result.ok && result.blockedReason === "SEND_DISABLED") {
      // 발행은 별도로 완료되었을 수 있으므로 200 + 중지 사유로 전달(에디터가 안내 문구 표시)
      return {
        status: 200,
        body: {
          success: false,
          blocked: "SEND_DISABLED",
          message: result.message,
          published,
          sent: 0,
          result,
        },
      };
    }

    if (!result.ok && result.blockedReason) {
      return {
        status: 409,
        body: {
          ok: false,
          success: false,
          error: { code: result.blockedReason, message: result.message },
          blocked: result.blockedReason,
          message: result.message,
          published,
          sent: 0,
          result,
        },
      };
    }

    log.info(`[api/broker/magazine/distribute] Completed for broker ${ctx.slug}`, {
      sent: result.sent,
      recorded: result.recorded,
      failed: result.failed,
      blocked: result.blocked,
      dryRun: result.dryRun,
    });

    return {
      status: 200,
      body: {
        success: true,
        published,
        dryRun: result.dryRun,
        sent: result.sent,
        failed: result.failed,
        blocked: result.blocked,
        result,
      },
    };
    };

    if (!idempotencyKey) {
      const outcome = await executeDispatch();
      return NextResponse.json(outcome.body, { status: outcome.status });
    }

    const runIdempotentDispatch = async (): Promise<{
      status: number;
      body: Record<string, unknown>;
      fromPersistedLedger?: boolean;
    }> => {
      // G05: 인메모리 캐시 미스(응답 유실 재시도/콜드스타트) 시 영속 원장(activity_events) 멱등 조회
      try {
        const ledgerLookup = await supabase
          .from("activity_events")
          .select("metadata")
          .eq("actor_id", ctx.userId)
          .eq("event_type", "magazine_distribute_request")
          .order("created_at", { ascending: false })
          .limit(50);
        if (!ledgerLookup.error && Array.isArray(ledgerLookup.data)) {
          const hit = (ledgerLookup.data as Array<{ metadata?: Record<string, unknown> | null }>).find(
            (r) => r?.metadata?.idempotency_key === idempotencyKey && r?.metadata?.response,
          );
          if (hit?.metadata?.response && typeof hit.metadata.response === "object") {
            const persistedBody = hit.metadata.response as Record<string, unknown>;
            const persistedStatus =
              typeof hit.metadata.status === "number" ? hit.metadata.status : 200;
            return {
              status: persistedStatus,
              body: { ...persistedBody, deduplicated: true },
              fromPersistedLedger: true,
            };
          }
        }
      } catch {
        // 테스트 목/스키마 미적용 시 인메모리 및 sendGate 원장 멱등성으로 계속 진행
      }
      return executeDispatch();
    };

    const promise = runIdempotentDispatch();
    INFLIGHT_DISTRIBUTE_REQUESTS.set(idempotencyKey, promise);
    try {
      const outcome = await promise;
      if (outcome.status < 500) {
        RECENT_DISTRIBUTE_IDEMPOTENCY.set(idempotencyKey, {
          ts: Date.now(),
          status: outcome.status,
          body: outcome.body,
        });
        if (!outcome.fromPersistedLedger) {
          try {
            await supabase.from("activity_events").insert({
              actor_id: ctx.userId,
              actor_role: "broker",
              event_type: "magazine_distribute_request",
              entity_type: "magazine_editions",
              metadata: {
                broker_id: ctx.slug,
                edition_id: editionId ?? null,
                idempotency_key: idempotencyKey,
                client_request_id: clientRequestId ?? null,
                approval_plan_key: approvalPlanKey ?? null,
                status: outcome.status,
                response: outcome.body,
              },
            });
          } catch {
            // ignore ledger insert errors on mocks without activity_events
          }
        }
      }
      return NextResponse.json(outcome.body, { status: outcome.status });
    } finally {
      INFLIGHT_DISTRIBUTE_REQUESTS.delete(idempotencyKey);
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    log.error("[api/broker/magazine/distribute] Error:", message);
    return jsonError("INTERNAL_ERROR", "발송 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.", 500);
  }
}
