import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireBroker } from "@/lib/auth-guard";
import { createServiceClient } from "@/lib/supabase/service";
import {
  listBrokerTrendBookmarks,
  setBrokerTrendBookmark,
} from "@/domain/trends/handoff-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bookmarkBodySchema = z.object({
  analysisId: z.string().trim().min(1).max(160),
  bookmarked: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireBroker(req);
  if (auth.error || !auth.user) {
    return auth.error ?? NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }
  const supabase = createServiceClient();
  const set = await listBrokerTrendBookmarks(supabase, auth.user.id);
  return NextResponse.json({
    ok: true,
    bookmarks: Array.from(set),
  });
}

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
  const parsed = bookmarkBodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: { code: "BAD_REQUEST", message: "analysisId가 필요합니다." } },
      { status: 400 },
    );
  }

  const supabase = createServiceClient();
  const res = await setBrokerTrendBookmark(
    supabase,
    auth.user.id,
    parsed.data.analysisId,
    parsed.data.bookmarked ?? true,
  );
  return NextResponse.json(res);
}

export async function DELETE(req: NextRequest) {
  const auth = await requireBroker(req);
  if (auth.error || !auth.user) {
    return auth.error ?? NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }
  const analysisId = req.nextUrl.searchParams.get("analysisId")?.trim();
  if (!analysisId) {
    return NextResponse.json(
      { ok: false, error: { code: "BAD_REQUEST", message: "analysisId가 필요합니다." } },
      { status: 400 },
    );
  }
  const supabase = createServiceClient();
  const res = await setBrokerTrendBookmark(supabase, auth.user.id, analysisId, false);
  return NextResponse.json(res);
}
