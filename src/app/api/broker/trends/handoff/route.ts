import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireBroker } from "@/lib/auth-guard";
import {
  createTrendContextRecord,
  getTrendContextForBroker,
  markTrendContextConsumed,
} from "@/domain/trends/handoff-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createContextSchema = z.object({
  sourceWorkspace: z.enum(["magazine", "im", "dealcards", "inbox", "home"]),
  draftId: z.string().max(160).nullable().optional(),
  draftVersion: z.number().int().min(1).optional(),
  stableSlotId: z.string().max(80).nullable().optional(),
  cadence: z.enum(["daily", "weekly", "monthly"]).optional(),
  beforeDigest: z.string().max(128).nullable().optional(),
  beforeText: z.string().max(1000).nullable().optional(),
  analysisId: z.string().max(160).nullable().optional(),
  regionKey: z.string().max(40).nullable().optional(),
  returnPath: z
    .string()
    .trim()
    .refine((p) => p.startsWith("/broker"), "허용되지 않은 복귀 경로입니다."),
  focusSelector: z.string().max(160).nullable().optional(),
  scrollY: z.number().min(0).max(50000).optional(),
});

export async function POST(req: NextRequest) {
  const auth = await requireBroker(req);
  if (auth.error || !auth.user) {
    return auth.error ?? NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: { code: "BAD_REQUEST", message: "요청 형식이 올바르지 않습니다." } },
      { status: 400 },
    );
  }
  const parsed = createContextSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: { code: "BAD_REQUEST", message: parsed.error.issues[0]?.message ?? "입력 오류" } },
      { status: 400 },
    );
  }

  const record = createTrendContextRecord({
    brokerUserId: auth.user.id,
    ...parsed.data,
  });

  return NextResponse.json({
    ok: true,
    contextId: record.contextId,
    expiresAt: record.expiresAt,
  });
}

export async function GET(req: NextRequest) {
  const auth = await requireBroker(req);
  if (auth.error || !auth.user) {
    return auth.error ?? NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }
  const contextId = req.nextUrl.searchParams.get("contextId")?.trim();
  if (!contextId) {
    return NextResponse.json(
      { ok: false, error: { code: "BAD_REQUEST", message: "contextId가 필요합니다." } },
      { status: 400 },
    );
  }

  const lookup = getTrendContextForBroker(contextId, auth.user.id);
  if (!lookup.ok) {
    return NextResponse.json(
      { ok: false, error: { code: lookup.status === 403 ? "FORBIDDEN" : lookup.status === 410 ? "EXPIRED" : "NOT_FOUND", message: lookup.message } },
      { status: lookup.status },
    );
  }

  if (req.nextUrl.searchParams.get("consume") === "1") {
    markTrendContextConsumed(contextId, auth.user.id);
  }

  return NextResponse.json({
    ok: true,
    context: lookup.context,
  });
}
