import { NextRequest, NextResponse } from "next/server";
import { createModuleLogger } from "@/lib/logger";
const log = createModuleLogger("broker-trends");
import { requireBroker } from "@/lib/auth-guard";
import { createServiceClient } from "@/lib/supabase/service";
import {
  buildCompactRegionalFactSheet,
  buildLiveTrendAnalyses,
  loadTrendDatasetsFromSupabase,
  persistTrendAnalysisRevisions,
  resolveSupportedTrendRegion,
  summarizeTrendAnalysis,
} from "@/domain/trends/analysis-engine";
import { listBrokerTrendBookmarks } from "@/domain/trends/handoff-store";
import type { TrendPopulation, TrendTopicKey } from "@/domain/trends/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireBroker(req);
  if (auth.error || !auth.user) {
    return auth.error ?? NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }

  const sp = req.nextUrl.searchParams;
  const rawRegion = sp.get("region") ?? sp.get("regionKey") ?? "gbd";
  const regionCheck = resolveSupportedTrendRegion(rawRegion);
  if (!regionCheck.ok) {
    log.warn({ code: "UNSUPPORTED_REGION_SCOPE", requested: regionCheck.requested }, "[broker/trends] 422");
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "UNSUPPORTED_REGION_SCOPE",
          message: `지원하지 않는 권역(${regionCheck.requested})입니다. 지원 권역만 선택할 수 있습니다.`,
        },
      },
      { status: 422 },
    );
  }

  const population: TrendPopulation =
    sp.get("population") === "whole_30_500" ? "whole_30_500" : "whole_ge5";
  const excludeLargest = sp.get("excludeLargest") === "1" || sp.get("excludeLargest") === "true";
  const bookmarkedOnly = sp.get("bookmarkedOnly") === "1" || sp.get("bookmarkedOnly") === "true";
  const rawTopic = sp.get("topic")?.trim() || null;

  const supabase = createServiceClient();
  const [datasets, bookmarks] = await Promise.all([
    loadTrendDatasetsFromSupabase(supabase, regionCheck.regionKey),
    listBrokerTrendBookmarks(supabase, auth.user.id),
  ]);

  const details = buildLiveTrendAnalyses({
    regionKey: regionCheck.regionKey,
    population,
    excludeLargest,
    topicFilter: rawTopic as TrendTopicKey | null,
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

  const filtered = bookmarkedOnly ? details.filter((d) => Boolean(d.bookmarked)) : details;
  const items = filtered.map(summarizeTrendAnalysis);
  const compactFactSheet = buildCompactRegionalFactSheet(details);

  if (datasets.hasLiveTx && !excludeLargest && population === "whole_ge5") {
    void persistTrendAnalysisRevisions(supabase, details).catch(() => undefined);
  }

  return NextResponse.json({
    ok: true,
    regionKey: regionCheck.regionKey,
    regionLabel: regionCheck.label,
    population,
    excludeLargest,
    synthetic: details[0]?.synthetic ?? true,
    items,
    details,
    compactFactSheet,
    relatedNews: datasets.relatedNews,
    signals: datasets.signals,
    pbKakaoBrief: compactFactSheet.pbKakaoBrief ?? "",
  });
}
