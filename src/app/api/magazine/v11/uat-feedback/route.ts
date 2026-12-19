import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod/v4";
import { requireBrokerContext, jsonError } from "@/lib/magazine/authz";
import { GENERIC_ERROR_MESSAGE } from "@/lib/magazine/user-message";
import { createModuleLogger } from "@/lib/logger";

const log = createModuleLogger("api-magazine-v11-uat-feedback");

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FeedbackSchema = z.object({
  editionId: z.string().trim().max(100).optional(),
  cadence: z.enum(["daily", "weekly", "monthly", "special"]).default("daily"),
  rating: z.enum(["good", "needs_fix"]),
  note: z.string().trim().max(300).optional().default(""),
});

/**
 * POST /api/magazine/v11/uat-feedback
 * 스튜디오 내 v11.5 UAT 한 줄 피드백 수집 엔드포인트.
 * 개인정보(PII)를 저장하지 않고 구조화된 로그로만 기록한다(DB 마이그레이션 불필요).
 */
export async function POST(request: NextRequest) {
  try {
    const { ctx, error: authError } = await requireBrokerContext(request);
    if (authError || !ctx) {
      return authError ?? jsonError("UNAUTHORIZED", "로그인이 필요합니다.", 401);
    }

    let raw: unknown = {};
    try {
      const text = await request.text();
      raw = text ? JSON.parse(text) : {};
    } catch {
      return jsonError("INVALID_JSON", "요청 형식이 올바르지 않습니다.", 400);
    }

    const parsed = FeedbackSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      return jsonError("INVALID_INPUT", "피드백 형식을 확인해 주세요.", 400);
    }

    const receivedAt = new Date().toISOString();
    log.info("v11.5 studio uat feedback", {
      event: "v115_uat_feedback",
      brokerSlug: ctx.slug ?? "unknown",
      editionId: parsed.data.editionId || "unsaved",
      cadence: parsed.data.cadence,
      rating: parsed.data.rating,
      noteLength: parsed.data.note.length,
      note: parsed.data.note,
      receivedAt,
    });

    return NextResponse.json({ ok: true, receivedAt }, { status: 200 });
  } catch (err: unknown) {
    log.error(
      "[api/magazine/v11/uat-feedback]",
      err instanceof Error ? err.message : String(err),
    );
    return jsonError("INTERNAL_ERROR", GENERIC_ERROR_MESSAGE, 500);
  }
}
