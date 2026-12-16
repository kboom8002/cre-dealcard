import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireBroker } from "@/lib/auth-guard";
import { createServiceClient } from "@/lib/supabase/service";
import { applyTrendHandoffWithValidation } from "@/domain/trends/handoff-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const baseFields = {
  analysisId: z.string().trim().min(1).max(160),
  analysisRevision: z.number().int().min(1),
  requestId: z.string().trim().min(1).max(120),
  contextId: z.string().trim().min(1).max(120),
  population: z.enum(["whole_ge5", "whole_30_500"]).optional(),
  excludeLargest: z.boolean().optional(),
  keepManualEdit: z.boolean().optional(),
};

const applySchema = z.discriminatedUnion("destination", [
  z.object({
    ...baseFields,
    destination: z.literal("magazine"),
    mode: z.literal("review_one"),
    role: z.enum(["buyer", "owner"]),
    cadence: z.enum(["daily", "weekly", "monthly"]).optional(),
    editionId: z.string().trim().min(1).max(160),
    expectedDraftVersion: z.number().int().min(1),
    stableSlotId: z.string().trim().min(1).max(80),
    beforeDigest: z.string().max(128),
  }),
  z.object({
    ...baseFields,
    destination: z.literal("im"),
    mode: z.literal("market_note"),
    imId: z.string().max(160).optional(),
  }),
  z.object({
    ...baseFields,
    destination: z.literal("dealcards"),
    mode: z.literal("private_check"),
    buildingId: z.string().max(160).optional(),
  }),
  z.object({
    ...baseFields,
    destination: z.literal("inbox"),
    mode: z.literal("draft_only"),
    threadId: z.string().max(160).optional(),
    role: z.enum(["buyer", "owner"]).optional(),
  }),
]);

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

  const parsed = applySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: { code: "BAD_REQUEST", message: parsed.error.issues[0]?.message ?? "요청 항목 오류" } },
      { status: 400 },
    );
  }

  const supabase = createServiceClient();
  const result = await applyTrendHandoffWithValidation({
    supabase,
    brokerUserId: auth.user.id,
    handoff: parsed.data,
  });

  return NextResponse.json(result, { status: result.status });
}
