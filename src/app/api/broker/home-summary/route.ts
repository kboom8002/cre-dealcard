import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getAggregatedBrokerHomeData } from "@/domain/broker/home-aggregated";

export const dynamic = "force-dynamic";

/**
 * Lightweight async summary endpoint for /broker instant-shell hydration (p.2 v3).
 * Returns live door counts, resume item, recent activities, callbacks, and statutory status
 * so the /broker page shell renders instantly (<300ms) while numbers hydrate asynchronously.
 */
export async function GET() {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { ok: false, error: "로그인이 필요합니다." },
        { status: 401, headers: { "Cache-Control": "private, no-store" } },
      );
    }

    const data = await getAggregatedBrokerHomeData(supabase, user.id);
    return NextResponse.json(
      { ok: true, data },
      { status: 200, headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (err) {
    console.error("[GET /api/broker/home-summary]", err);
    return NextResponse.json(
      { ok: false, error: "홈 요약 정보를 불러오지 못했습니다." },
      { status: 500, headers: { "Cache-Control": "private, no-store" } },
    );
  }
}
