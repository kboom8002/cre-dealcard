import { NextRequest, NextResponse } from "next/server";
import { createModuleLogger } from "@/lib/logger";
const log = createModuleLogger("broker-trends-id");
import { requireBroker } from "@/lib/auth-guard";
import { createServiceClient } from "@/lib/supabase/service";
import {
  buildLiveTrendAnalyses,
  loadTrendDatasetsFromSupabase,
  resolveSupportedTrendRegion,
} from "@/domain/trends/analysis-engine";
import { listBrokerTrendBookmarks } from "@/domain/trends/handoff-store";
import type { TrendPopulation } from "@/domain/trends/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireBroker(req);
  if (auth.error || !auth.user) {
    return auth.error ?? NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }

  const { id } = await context.params;
  const decodedId = decodeURIComponent(id ?? "").trim();
  if (!decodedId) {
    return NextResponse.json(
      { ok: false, error: { code: "BAD_REQUEST", message: "분석 ID가 필요합니다." } },
      { status: 400 },
    );
  }

  const sp = req.nextUrl.searchParams;
  const parts = decodedId.split(":");
  const requestedRegion = sp.get("region") ?? parts[1] ?? "gbd";
  const regionCheck = resolveSupportedTrendRegion(requestedRegion);
  if (!regionCheck.ok) {
    log.warn({ code: "UNSUPPORTED_REGION_SCOPE", requested: regionCheck.requested }, "[broker/trends/:id] 422");
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "UNSUPPORTED_REGION_SCOPE",
          message: `지원하지 않는 권역(${regionCheck.requested})입니다.`,
        },
      },
      { status: 422 },
    );
  }

  const population: TrendPopulation =
    sp.get("population") === "whole_30_500"
      ? "whole_30_500"
      : parts[3] === "whole_30_500"
        ? "whole_30_500"
        : "whole_ge5";
  const excludeLargest = sp.get("excludeLargest") === "1" || sp.get("excludeLargest") === "true";

  const supabase = createServiceClient();
  const [datasets, bookmarks] = await Promise.all([
    loadTrendDatasetsFromSupabase(supabase, regionCheck.regionKey),
    listBrokerTrendBookmarks(supabase, auth.user.id),
  ]);

  const list = buildLiveTrendAnalyses({
    regionKey: regionCheck.regionKey,
    population,
    excludeLargest,
    bookmarkedIds: bookmarks,
    transactionsOverride: datasets.hasLiveTx ? datasets.transactions : undefined,
    delayedUpstream: datasets.delayed && !datasets.hasLiveTx,
    macroRows: datasets.macroRows,
    rentalRows: datasets.rentalRows,
    seoulRentalRows: datasets.seoulRentalRows,
    ronePoints: datasets.ronePoints,
    storyCount: datasets.storyCount,
    asOfIso: new Date().toISOString(),
    windowMode: "settled_30d",
    syntheticFallbackAllowed: false,
  });

  const targetTopic = parts[2];
  const detail =
    list.find((d) => d.analysisId === decodedId) ??
    (targetTopic ? list.find((d) => d.topicKey === targetTopic) : undefined);

  if (!detail) {
    return NextResponse.json(
      { ok: false, error: { code: "NOT_FOUND", message: "해당 시장 분석을 찾을 수 없습니다." } },
      { status: 404 },
    );
  }

  return NextResponse.json({
    ok: true,
    detail,
  });
}
