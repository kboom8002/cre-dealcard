import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod/v4";
import { runV11LiveEditionGeneration } from "@/domain/magazine/v11/v11-live-batch";
import { ensureNewsletterCoverTopicCoherence } from "@/domain/magazine/cover-topic-coherence";
import { requireBrokerContext, jsonError } from "@/lib/magazine/authz";
import { todayKst } from "@/lib/magazine/kst";
import { GENERIC_ERROR_MESSAGE } from "@/lib/magazine/user-message";
import { createServiceClient } from "@/lib/supabase/service";
import { createModuleLogger } from "@/lib/logger";

const log = createModuleLogger("api-magazine-v11-generate-draft");

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;

const STANDARD_REGION_KEYS = [
  "gbd",
  "seongsu",
  "ybd",
  "mapo",
  "cbd",
  "songpa",
  "bundang",
  "seoul_all",
] as const;

const BodySchema = z.object({
  cadence: z.enum(["daily", "weekly", "monthly"]).default("daily"),
  regionKey: z.enum(STANDARD_REGION_KEYS).default("gbd"),
  audience: z.enum(["buyer", "owner"]).default("buyer"),
  tone: z.enum(["positive", "neutral", "negative"]).default("neutral"),
  marketTemp: z
    .enum(["적극 매수", "선별 매수", "관망", "조정 대기", "위기 경계"])
    .nullable()
    .optional(),
  voicePreset: z
    .enum(["calm_advisor", "field_broker", "yield_focused"])
    .default("calm_advisor"),
  periodKey: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9._-]{4,32}$/)
    .optional(),
});

/**
 * POST /api/magazine/v11/generate-draft
 * 인증된 중개인이 스튜디오에서 매수자/건물주 및 관점(긍정·중립·방어) 설정으로
 * v11.5 실시간 초안을 1클릭 재생성할 때 호출한다. 고객 발송은 수행하지 않는다.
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

    const parsed = BodySchema.safeParse(raw ?? {});
    if (!parsed.success) {
      return jsonError("INVALID_INPUT", "생성 옵션을 확인해 주세요.", 400);
    }

    const { cadence, regionKey, audience, tone, marketTemp, voicePreset } = parsed.data;
    const periodKey = parsed.data.periodKey ?? todayKst();
    const supabase = createServiceClient();

    const result = await runV11LiveEditionGeneration({
      supabase,
      cadence,
      regionKey,
      audience,
      tone,
      marketTemp: marketTemp ?? null,
      voicePreset,
      periodKey,
    });

    ensureNewsletterCoverTopicCoherence(
      result.editionContentPatch as unknown as Record<string, unknown> | null | undefined,
    );

    const payload = {
      ok: result.status === "verified",
      status: result.status,
      myMoneyImpact: result.myMoneyImpact,
      editionContentPatch: result.editionContentPatch,
      g01To06: result.g01To06,
      g07To10: result.g07To10,
      repaired: result.repaired,
      totalTokens: result.totalTokens,
      selectedEventCount: result.selectedEventCount,
      rejectedEventCount: result.rejectedEventCount,
      durationMs: result.durationMs,
    };

    log.info("v11.5 draft generated", {
      cadence,
      regionKey,
      audience,
      tone,
      status: result.status,
      repaired: result.repaired,
      totalTokens: result.totalTokens,
      durationMs: result.durationMs,
    });

    if (result.status === "held") {
      return NextResponse.json(
        {
          ...payload,
          error: {
            code: "V115_QUALITY_GATE_HELD",
            message: "품질 게이트 검증을 통과하지 못해 보류되었습니다. 다시 시도하거나 문구를 확인해 주세요.",
          },
        },
        { status: 422 },
      );
    }

    return NextResponse.json(payload, { status: 200 });
  } catch (err: unknown) {
    log.error(
      "[api/magazine/v11/generate-draft]",
      err instanceof Error ? err.message : String(err),
    );
    return jsonError("INTERNAL_ERROR", GENERIC_ERROR_MESSAGE, 500);
  }
}
