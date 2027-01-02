/**
 * @file src/app/api/broker/im/ai-points/route.ts
 * @description IM 작업공간 핵심 장점 3가지(제목 + 2~3문장 설명) SOTA Neuro-Symbolic LLM 생성 API
 */
import { NextRequest, NextResponse } from "next/server";
import { requireBroker } from "@/lib/auth-guard";
import {
  buildAiUnavailable503Response,
  enforceBrokerAiQuota,
  isLLMMockNotAllowedError,
} from "@/lib/ai-quota-guard";
import { toApiError } from "@/lib/api-error";
import {
  generateImPointsWithSsotFallback,
  imAiPointsRequestSchema,
} from "@/domain/building/mobile-im/im-points-generator";

export const maxDuration = 60;

function fail(status: number, code: string, message: string) {
  return NextResponse.json({ ok: false, error: { code, message } }, { status });
}

export async function POST(req: NextRequest) {
  const auth = await requireBroker(req);
  if (auth.error) return auth.error;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return fail(400, "BAD_REQUEST", "요청 형식이 올바르지 않습니다.");
  }

  const parsed = imAiPointsRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return fail(
      400,
      "BAD_REQUEST",
      parsed.error.issues[0]?.message ?? "입력 정보를 확인해 주세요.",
    );
  }

  const quotaErr = await enforceBrokerAiQuota(req, auth.user?.id ?? "", "im_ai_points");
  if (quotaErr) return quotaErr;

  try {
    const out = await generateImPointsWithSsotFallback(parsed.data);
    return NextResponse.json({
      ok: true,
      source: out.source,
      result: {
        points: out.points,
        ...(out.reservePoints && out.reservePoints.length > 0
          ? { reservePoints: out.reservePoints }
          : {}),
      },
      ...(out.warnings.length > 0 ? { warnings: out.warnings } : {}),
    });
  } catch (err: unknown) {
    if (isLLMMockNotAllowedError(err)) {
      return buildAiUnavailable503Response();
    }
    return toApiError(err);
  }
}
