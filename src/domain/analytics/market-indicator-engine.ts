import type { SupabaseClient } from "@supabase/supabase-js";
import { recordEvent } from "./record-event";

import { createModuleLogger } from '@/lib/logger';
const log = createModuleLogger('market-indicator-engine');


export type MarketIndicatorStatus = "ok" | "unsupported_region" | "insufficient_data";

export interface MarketIndicator {
  region: string;
  assetType: string;
  periodStart: string;
  periodEnd: string;
  status: MarketIndicatorStatus;
  statusLabel: string;
  demandScore: number | null;
  supplyScore: number | null;
  avgHoldDays: number | null;
  conversionRate: number | null;
  priceResistanceBand: {
    avgPriceGapPct: number;
    resistanceThresholdPct: number;
  } | null;
  absorptionRate: number | null;
  trendDirection: "up" | "flat" | "down" | null;
}

/**
 * Domain engine for calculating market leading indicators from pipeline data.
 */
export class MarketIndicatorEngine {
  constructor(private supabase: SupabaseClient) {}

  /**
   * Maps supported region keys/names to official district names.
   * Returns null for unsupported regions instead of defaulting silently to 강남구.
   */
  private getDistrictName(region: string): string | null {
    const r = region.trim().toLowerCase();
    if (!r) return null;
    if (r.includes("gbd") || r.includes("강남") || r.includes("서초")) return "강남구";
    if (r.includes("seongsu") || r.includes("성수") || r.includes("성동")) return "성동구";
    if (r.includes("ybd") || r.includes("영등포") || r.includes("여의도")) return "영등포구";
    if (r.includes("cbd") || r.includes("종로") || r.includes("중구") || r.includes("광화문")) return "종로구";
    if (r.includes("mapo") || r.includes("마포") || r.includes("홍대")) return "마포구";
    if (r.includes("yongsan") || r.includes("용산")) return "용산구";
    if (r.includes("pangyo") || r.includes("판교") || r.includes("분당")) return "성남시 분당구";
    return null;
  }

  /**
   * Computes the demand score for a region and asset type.
   * Based on matching S/A count, buyer/tenant intents, and activity.
   * Includes 3-layer fallback: Internal -> Public Big Data (MOLIT) -> Sentiment (Social/News)
   */
  async computeDemandScore(region: string, assetType: string): Promise<number | null> {
    const district = this.getDistrictName(region);
    if (!district) return null;

    try {
      // Layer 3: Internal transaction matching S/A count
      const { count: saleCount } = await this.supabase
        .from("match_results")
        .select("id", { count: "exact", head: true })
        .eq("grade", "S")
        .eq("purpose_weight_profile", assetType);

      const { count: leaseCount } = await this.supabase
        .from("lease_match_results")
        .select("lease_space_id", { count: "exact", head: true })
        .eq("grade", "S");

      const internalMatchCount = (saleCount || 0) + (leaseCount || 0);

      if (internalMatchCount > 0) {
        const base = (saleCount || 0) * 12 + (leaseCount || 0) * 8;
        const score = Math.min(100, Math.max(15, base + 45));
        return Math.round(score);
      }

      // Layer 2: Public Big Data (MOLIT real transactions)
      const { data: txs } = await this.supabase
        .from("external_transactions")
        .select("transaction_price")
        .eq("district", district);

      if (txs && txs.length > 0) {
        // Calculate dynamic score from public transactions count (scale up to 90)
        return Math.min(90, Math.max(30, 50 + txs.length * 3));
      }

      // Layer 1: Meta Intelligence (Social community and news sentiment)
      const { data: sentiments } = await this.supabase
        .from("social_sentiment")
        .select("sentiment_score");

      const validSentiments = (sentiments ?? []).filter(
        (s) => s.sentiment_score != null && Number.isFinite(Number(s.sentiment_score)),
      );
      if (validSentiments.length > 0) {
        const avg = validSentiments.reduce((acc, s) => acc + Number(s.sentiment_score), 0) / validSentiments.length;
        return Math.round(avg);
      }

      return null;
    } catch (e) {
      console.warn('[MarketIndicatorEngine] computeDemandScore failed:', e);
      return null;
    }
  }

  /**
   * Computes the supply score.
   * Based on active listings and new building/space registrations.
   * Fallback: Court auctions count
   */
  async computeSupplyScore(region: string, assetType: string): Promise<number | null> {
    const district = this.getDistrictName(region);
    if (!district) return null;

    try {
      // Layer 3: Internal supply listings
      const { count: buildingCount } = await this.supabase
        .from("building_ssot_lite")
        .select("id", { count: "exact", head: true })
        .eq("status", "public_signal_ready");

      const { count: leaseCount } = await this.supabase
        .from("lease_spaces")
        .select("id", { count: "exact", head: true })
        .eq("status", "active");

      const internalSupplyCount = (buildingCount || 0) + (leaseCount || 0);

      if (internalSupplyCount > 0) {
        const base = (buildingCount || 0) * 8 + (leaseCount || 0) * 5;
        const score = Math.min(100, Math.max(10, base + 35));
        return Math.round(score);
      }

      // Layer 2: Public Big Data (Court Auctions for distressed listings supply)
      const { count: auctionCount } = await this.supabase
        .from("auction_listings")
        .select("id", { count: "exact", head: true })
        .ilike("address", `%${district}%`);

      if (auctionCount && auctionCount > 0) {
        // High distressed supply adds up to supply score
        return Math.min(95, Math.max(20, 45 + auctionCount * 5));
      }

      return null;
    } catch (e) {
      console.warn('[MarketIndicatorEngine] computeSupplyScore failed:', e);
      return null;
    }
  }

  /**
   * Heuristically computes price resistance band using match failures.
   * Fallback: Public vacancy rates and trend analysis
   */
  async computePriceResistanceBand(
    region: string,
    assetType: string,
  ): Promise<{ avgPriceGapPct: number; resistanceThresholdPct: number } | null> {
    const district = this.getDistrictName(region);
    if (!district) return null;

    try {
      // Layer 3: Internal match failure logs
      const { data } = await this.supabase
        .from("match_failure_logs")
        .select("price_gap_pct")
        .eq("entity_type", assetType === "office" ? "lease" : "sale")
        .not("price_gap_pct", "is", null);

      if (data && data.length > 0) {
        const gaps = data.map((d) => Number(d.price_gap_pct));
        const avg = gaps.reduce((sum, v) => sum + v, 0) / gaps.length;
        const threshold = avg * 1.5;
        return {
          avgPriceGapPct: Math.round(avg * 10) / 10,
          resistanceThresholdPct: Math.round(threshold * 10) / 10,
        };
      }

      // Layer 2: Public/Crawl data fallback (Vacancy-adjusted pricing resistance)
      const { data: rentData } = await this.supabase
        .from("rental_market_data")
        .select("vacancy_rate")
        .eq("region", region.toLowerCase())
        .maybeSingle();

      if (rentData && rentData.vacancy_rate != null && Number.isFinite(Number(rentData.vacancy_rate))) {
        const vacancy = Number(rentData.vacancy_rate);
        // Under high vacancy, buyer price resistance increases
        const avgPriceGapPct = 8.5 + (vacancy * 0.5);
        const resistanceThresholdPct = avgPriceGapPct * 1.5;
        return {
          avgPriceGapPct: Math.round(avgPriceGapPct * 10) / 10,
          resistanceThresholdPct: Math.round(resistanceThresholdPct * 10) / 10,
        };
      }

      return null;
    } catch (e) {
      console.warn('[MarketIndicatorEngine] computePriceResistanceBand failed:', e);
      return null;
    }
  }

  /**
   * Computes average hold days and absorption rate from pipeline transitions.
   * Fallback: Public market vacancy rate
   */
  async computeHoldAndAbsorption(
    region: string,
    assetType: string,
  ): Promise<{ avgHoldDays: number; absorptionRate: number } | null> {
    const district = this.getDistrictName(region);
    if (!district) return null;

    try {
      // Layer 3: Internal pipeline transitions
      const { data } = await this.supabase
        .from("pipeline_stage_transitions")
        .select("hold_days");

      if (data && data.length > 0) {
        const days = data.map((d) => Number(d.hold_days)).filter((v) => Number.isFinite(v) && v >= 0);
        if (days.length > 0) {
          const avg = days.reduce((sum, v) => sum + v, 0) / days.length;
          const rate = Math.min(95, Math.max(20, 100 - (avg / 1.5)));
          return {
            avgHoldDays: Math.round(avg * 10) / 10,
            absorptionRate: Math.round(rate),
          };
        }
      }

      // Layer 2: Public/Crawl data fallback (Vacancy-adjusted absorption rates)
      const { data: rentData } = await this.supabase
        .from("rental_market_data")
        .select("vacancy_rate")
        .eq("region", region.toLowerCase())
        .maybeSingle();

      if (rentData && rentData.vacancy_rate != null && Number.isFinite(Number(rentData.vacancy_rate))) {
        const vacancy = Number(rentData.vacancy_rate);
        // Higher vacancy = slower deals (higher hold days) and lower absorption
        const avgHoldDays = 30 + (vacancy * 5);
        const absorptionRate = Math.max(10, 100 - (vacancy * 10));
        return {
          avgHoldDays: Math.round(avgHoldDays * 10) / 10,
          absorptionRate: Math.round(absorptionRate),
        };
      }

      return null;
    } catch (e) {
      console.warn('[MarketIndicatorEngine] computeHoldAndAbsorption failed:', e);
      return null;
    }
  }

  /**
   * Synthesizes and saves a snapshot of market indicators.
   */
  async generateSnapshot(region: string, assetType: string): Promise<MarketIndicator> {
    // Period: past 30 days
    const now = new Date();
    const periodEnd = now.toISOString().split("T")[0];
    const past30 = new Date();
    past30.setDate(now.getDate() - 30);
    const periodStart = past30.toISOString().split("T")[0];

    const district = this.getDistrictName(region);
    if (!district) {
      return {
        region,
        assetType,
        periodStart,
        periodEnd,
        status: "unsupported_region",
        statusLabel: "분석 자료 없음",
        demandScore: null,
        supplyScore: null,
        avgHoldDays: null,
        conversionRate: null,
        priceResistanceBand: null,
        absorptionRate: null,
        trendDirection: null,
      };
    }

    const demandScore = await this.computeDemandScore(region, assetType);
    const supplyScore = await this.computeSupplyScore(region, assetType);
    const priceBand = await this.computePriceResistanceBand(region, assetType);
    const holdAndAbsorption = await this.computeHoldAndAbsorption(region, assetType);

    const avgHoldDays = holdAndAbsorption?.avgHoldDays ?? null;
    const absorptionRate = holdAndAbsorption?.absorptionRate ?? null;

    // Trend direction based on demand vs supply only when both observations exist
    let trendDirection: "up" | "flat" | "down" | null = null;
    if (demandScore != null && supplyScore != null) {
      const gap = demandScore - supplyScore;
      if (gap > 10) trendDirection = "up";
      else if (gap < -10) trendDirection = "down";
      else trendDirection = "flat";
    }

    const hasAllObservations =
      demandScore != null &&
      supplyScore != null &&
      priceBand != null &&
      avgHoldDays != null &&
      absorptionRate != null &&
      trendDirection != null;

    const indicator: MarketIndicator = {
      region,
      assetType,
      periodStart,
      periodEnd,
      status: hasAllObservations ? "ok" : "insufficient_data",
      statusLabel: hasAllObservations ? "실측 집계 완료" : "분석 자료 없음",
      demandScore,
      supplyScore,
      avgHoldDays,
      conversionRate: absorptionRate != null ? Math.round(absorptionRate * 0.4) : null,
      priceResistanceBand: priceBand,
      absorptionRate,
      trendDirection,
    };

    if (!hasAllObservations) {
      return indicator;
    }

    // Save snapshot to database only when backed by real observations
    const { data, error } = await this.supabase
      .from("market_leading_indicators")
      .insert({
        region,
        asset_type: assetType,
        period_start: periodStart,
        period_end: periodEnd,
        demand_score: demandScore,
        supply_score: supplyScore,
        avg_hold_days: avgHoldDays,
        conversion_rate: indicator.conversionRate,
        price_resistance_band: priceBand,
        absorption_rate: absorptionRate,
        trend_direction: trendDirection,
      })
      .select("id")
      .single();

    if (error) {
      log.error("[generateSnapshot] Save failed:", error.message);
    } else {
      await recordEvent(this.supabase, {
        eventType: "market_indicator_computed" as any,
        entityType: "market_indicator" as any,
        entityId: data.id,
        metadata: { region, assetType, demandScore, supplyScore, trendDirection },
      });
    }

    return indicator;
  }
}
