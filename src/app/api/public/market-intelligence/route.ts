import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { todayKst } from "@/lib/magazine/kst";
import { verifyCronRequest } from "@/lib/security/cron-auth";
import { createModuleLogger } from '@/lib/logger';
const log = createModuleLogger('route');


import {
  crawlCreNews,
  ingestGlobalReports,
  trackSocialSentiment,
  trackYoutubeTrends,
  crawlAuctions,
  computeRentalMarketRates
} from "@/domain/external/market-crawlers";
import {
  fetchRentalTrend,
  fetchEnergyRating,
  fetchCommercialDistrict,
  fetchOfficialLandPrice
} from "@/domain/external/gov-premium-apis";

/**
 * GET /api/public/market-intelligence?action=crawl
 * Triggers all external market intelligence crawlers and populates the database (E2-E7)
 */
export async function GET(request: NextRequest) {
  try {
    const action = request.nextUrl.searchParams.get("action");
    const supabase = createServiceClient();

    if (action === "crawl") {
      const authFailure = verifyCronRequest(request);
      if (authFailure) return authFailure;

      // 1. Run basic market crawlers
      const [news, reports, sentiments, youtube, auctions, rentals] = await Promise.all([
        crawlCreNews(supabase),
        ingestGlobalReports(supabase),
        trackSocialSentiment(supabase),
        trackYoutubeTrends(supabase),
        crawlAuctions(supabase),
        computeRentalMarketRates(supabase)
      ]);

      // 2. Query for a building to attach energy ratings to (fallback to dummy UUID)
      const { data: buildings } = await supabase.from("building_ssot_lite").select("id").limit(1);
      const targetBuildingId = buildings?.[0]?.id || "33333333-0000-0000-0000-000000000001";

      // 3. Run government premium APIs
      await Promise.all([
        fetchRentalTrend(supabase, "gbd"),
        fetchRentalTrend(supabase, "seongsu"),
        fetchRentalTrend(supabase, "ybd"),
        fetchEnergyRating(supabase, targetBuildingId),
        fetchCommercialDistrict(supabase, "D001"), // Seongsu
        fetchCommercialDistrict(supabase, "D002"), // Gangnam
        fetchOfficialLandPrice(supabase, "1168010100101230045", 2026), // GBD
        fetchOfficialLandPrice(supabase, "1120011400100450012", 2026), // Seongsu
        fetchOfficialLandPrice(supabase, "1168010100101230045", 2025),
        fetchOfficialLandPrice(supabase, "1120011400100450012", 2025),
      ]);

      return NextResponse.json({
        success: true,
        summary: {
          newsFetched: news.length,
          reportsFetched: reports.length,
          sentimentsFetched: sentiments.length,
          youtubeFetched: youtube.length,
          auctionsFetched: auctions.length,
          rentalsFetched: rentals.length,
          govApisTriggered: true
        }
      });
    }

    // Default: fetch consolidated dashboard view
    const today = todayKst();
    const [news, reports, sentiments, youtube, auctions, rentals] = await Promise.all([
      supabase.from("external_news").select("id, title, url, source, summary, sentiment, importance_score, regions, topic, created_at").order("created_at", { ascending: false }).limit(5),
      supabase.from("external_reports").select("id, institution, title, url, summary, published_date, created_at").order("created_at", { ascending: false }).limit(5),
      supabase.from("social_sentiment").select("id, keyword, source, sentiment_score, mention_count, analysis_date").order("analysis_date", { ascending: false }).limit(5),
      supabase.from("youtube_trends").select("id, channel_title, title, video_id, view_count, published_at, created_at").order("created_at", { ascending: false }).limit(5),
      supabase.from("auction_listings").select("id, case_number, court, address, appraised_value, minimum_bid, status, auction_date, created_at").gte("auction_date", today).order("auction_date", { ascending: true }).limit(5),
      supabase.from("market_macro_series").select("id, region_key, series_code, period_label, value, unit, source_citation, fetched_at").eq("provider", "reb_rone").order("period_label", { ascending: false }).limit(20)
    ]);

    const mappedYoutube = (youtube.data || []).map((row: Record<string, unknown>) => ({
      ...row,
      channel_name: row.channel_title ?? null,
      video_title: row.title ?? null,
      video_url: row.video_id ? `https://www.youtube.com/watch?v=${String(row.video_id)}` : null,
    }));
    const activeAuctions = auctions.data || [];

    return NextResponse.json({
      success: true,
      data: {
        news: news.data || [],
        reports: reports.data || [],
        sentiments: sentiments.data || [],
        youtube: mappedYoutube,
        auctions: activeAuctions,
        rentals: rentals.data || [],
        meta: {
          auctionsStatus: activeAuctions.length > 0 ? "active" : "awaiting_update",
          auctionsMessage: activeAuctions.length > 0 ? null : "최신 공·경매 집계 대기 중",
        },
      }
    });
  } catch (err: unknown) {
    log.error("[api/public/market-intelligence] GET Error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "서버 오류" },
      { status: 500 }
    );
  }
}
