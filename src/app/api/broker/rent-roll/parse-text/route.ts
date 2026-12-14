import { NextRequest, NextResponse } from "next/server";
import { requireBroker } from "@/lib/auth-guard";
import { parseRentRollTextWithServerPipeline } from "@/lib/rent-roll/server-text-parser";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const guard = await requireBroker(req);
    if (guard.error) return guard.error;

    const body = await req.json();
    const text = typeof body?.text === "string" ? body.text : "";

    const parsed = await parseRentRollTextWithServerPipeline({
      req,
      userId: guard.user?.id ?? "",
      text,
      quotaFeature: "rent_roll_parse_text",
    });
    if (!parsed.ok) {
      return parsed.response;
    }
    return NextResponse.json(parsed.data);
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "렌트롤 파싱에 실패했습니다." },
      { status: 400 },
    );
  }
}
