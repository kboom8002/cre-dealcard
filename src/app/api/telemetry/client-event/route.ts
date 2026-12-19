import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod/v4";
import { createModuleLogger } from "@/lib/logger";
import { sanitizeTelemetryRoute, scrubTelemetryText } from "@/lib/telemetry/pii-scrub";

const log = createModuleLogger("client-telemetry");

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ClientEventSchema = z.object({
  kind: z.enum([
    "page_load",
    "runtime_error",
    "unhandled_rejection",
    "slow_interaction",
    "long_task",
    "tester_symptom",
  ]),
  route: z.string().trim().min(1).max(200),
  durationMs: z.number().min(0).max(600_000).optional(),
  ttfbMs: z.number().min(0).max(600_000).optional(),
  viewport: z.string().trim().max(32).optional(),
  appVersion: z.string().trim().max(40).optional(),
  errorName: z.string().trim().max(80).optional(),
  errorMessage: z.string().trim().max(400).optional(),
  symptomTag: z.string().trim().max(60).optional(),
});

// Best-effort lightweight per-instance rate limit (30 events/min per IP hash bucket)
const bucketMap = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = bucketMap.get(ip);
  if (!entry || now > entry.resetAt) {
    if (bucketMap.size > 500) bucketMap.clear();
    bucketMap.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 30) return false;
  entry.count++;
  return true;
}

/**
 * POST /api/telemetry/client-event
 * DB 마이그레이션 없이 즉시 Vercel/서버 구조화 로그로 비PII 클라이언트 성능·오류·프리징 이벤트를 수집한다.
 */
export async function POST(request: NextRequest) {
  try {
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
    if (!checkRateLimit(ip)) {
      return NextResponse.json({ ok: false, error: "RATE_LIMITED" }, { status: 429 });
    }

    let raw: unknown = {};
    try {
      const text = await request.text();
      raw = text ? JSON.parse(text) : {};
    } catch {
      return NextResponse.json({ ok: false, error: "INVALID_JSON" }, { status: 400 });
    }

    const parsed = ClientEventSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "INVALID_PAYLOAD" }, { status: 400 });
    }

    const safeEvent = {
      event: "client_telemetry",
      kind: parsed.data.kind,
      route: sanitizeTelemetryRoute(parsed.data.route),
      durationMs: parsed.data.durationMs !== undefined ? Math.round(parsed.data.durationMs) : undefined,
      ttfbMs: parsed.data.ttfbMs !== undefined ? Math.round(parsed.data.ttfbMs) : undefined,
      viewport: scrubTelemetryText(parsed.data.viewport, 24) || undefined,
      appVersion: scrubTelemetryText(parsed.data.appVersion, 32) || undefined,
      errorName: scrubTelemetryText(parsed.data.errorName, 60) || undefined,
      errorMessage: scrubTelemetryText(parsed.data.errorMessage, 200) || undefined,
      symptomTag: scrubTelemetryText(parsed.data.symptomTag, 40) || undefined,
      at: new Date().toISOString(),
    };

    if (
      safeEvent.kind === "runtime_error" ||
      safeEvent.kind === "unhandled_rejection" ||
      safeEvent.kind === "long_task"
    ) {
      log.warn("client telemetry alert", safeEvent);
    } else {
      log.info("client telemetry", safeEvent);
    }

    return NextResponse.json({ ok: true }, { status: 200 });
  } catch (err: unknown) {
    log.error(
      "[api/telemetry/client-event]",
      scrubTelemetryText(err instanceof Error ? err.message : String(err), 160),
    );
    return NextResponse.json({ ok: false, error: "INTERNAL_ERROR" }, { status: 500 });
  }
}
