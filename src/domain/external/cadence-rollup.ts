/**
 * @file src/domain/external/cadence-rollup.ts
 * @description 일간 → 주간(`weekly_market_digests`) → 월간(`monthly_market_snapshots`) 3계층 축적·가공 롤업 엔진
 *              + 수집기 자가 진단 로그(`collector_health_logs`).
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { SQM_RATIO } from "@/lib/utils/area-conversion";
import { addDays, isoWeekLabel, previousMonthKst, todayKst } from "@/lib/magazine/kst";
import {
  areArticlesSameEvent,
  isCreRelevantArticle,
  type SpecificNewsChannelId,
} from "@/domain/magazine/news-channels";
import { detectCompetitorPrArticle } from "@/domain/magazine/fact-atoms";
import { createModuleLogger } from "@/lib/logger";
import {
  STANDARD_REGION_SPECS,
  type StandardCollectorRegionKey,
} from "./collector-regions";
import {
  evaluateArticleFactCard,
  isCleanCreResearchReport,
  isTruncatedHeadline,
} from "./fact-card-extractor";

const log = createModuleLogger("cadence-rollup");

function isMissingTableOrCol(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === "42P01" ||
    err.code === "PGRST205" ||
    err.code === "42703" ||
    /does not exist|schema cache/i.test(String(err.message ?? ""))
  );
}

export async function recordCollectorHealth(
  supabase: SupabaseClient,
  entry: {
    collectorName: string;
    status: "ok" | "warn" | "error";
    metrics: Record<string, unknown>;
    warnings?: string[];
    durationMs: number;
  },
): Promise<void> {
  try {
    const { error } = await supabase.from("collector_health_logs").insert({
      collector_name: entry.collectorName,
      status: entry.status,
      metrics: entry.metrics,
      warnings: entry.warnings ?? [],
      duration_ms: Math.max(0, Math.round(entry.durationMs)),
    });
    if (error && !isMissingTableOrCol(error)) {
      log.warn(`[collector-health] insert failed for ${entry.collectorName}:`, error.message);
    }
  } catch {
    // 모니터링 기록 실패로 본 배치를 중단하지 않는다
  }
}

export interface DigestEventItem {
  id: string;
  eventClusterId: string;
  title: string;
  summary: string;
  source: string;
  url?: string;
  channel: SpecificNewsChannelId;
  regions: string[];
  sourceTier: string;
  coverageCount: number;
  completenessScore: number;
  publishedAt: string;
  verifiedNumbers: Array<{ raw: string; unit: string }>;
}

export interface WeeklyDigestSummary {
  weekLabel: string;
  regionKey: string;
  windowStart: string;
  windowEnd: string;
  topEvents: DigestEventItem[];
  txSummary: {
    txCount14d: number;
    txCount30d?: number;
    medianGfaPriceManwonPerPyeong: number | null;
    medianLandPriceManwonPerPyeong: number | null;
    maxDealPriceEok: number | null;
    notableDealDistrict?: string | null;
    sampleDongs: string[];
  };
  researchHighlights: Array<{
    institution: string;
    title: string;
    summary: string;
    url?: string;
    publishedDate: string;
  }>;
  auctionSummary: Array<{
    caseNumber: string;
    address: string;
    auctionDate: string;
    minimumBidEok: number | null;
    discountPct: number | null;
  }>;
  coverageStats: {
    totalCandidates: number;
    regionMatchedCount: number;
    officialCount: number;
    byChannel: Record<string, number>;
  };
}

function computeMedian(nums: number[]): number | null {
  const valid = nums.filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  if (valid.length < 3) return null;
  const mid = Math.floor(valid.length / 2);
  const val = valid.length % 2 === 1 ? valid[mid] : (valid[mid - 1] + valid[mid]) / 2;
  return Math.round(val);
}

/**
 * 지정 권역(또는 'seoul_all')의 최근 7일 주간 시장 결산을 구축하고 `weekly_market_digests`에 적재한다.
 */
export async function buildWeeklyMarketDigest(
  supabase: SupabaseClient,
  regionKey: StandardCollectorRegionKey | "seoul_all" = "seoul_all",
  asOfIsoDate = todayKst(),
): Promise<{ digest: WeeklyDigestSummary; persisted: boolean; migrationPending?: boolean }> {
  const weekLabel = isoWeekLabel(asOfIsoDate);
  const windowStart = addDays(asOfIsoDate, -7);
  const txWindowStart = addDays(asOfIsoDate, -14);
  const txWindowStart30d = addDays(asOfIsoDate, -30);
  const windowStartIso = `${windowStart}T00:00:00+09:00`;

  const spec =
    regionKey === "seoul_all"
      ? null
      : STANDARD_REGION_SPECS.find((s) => s.key === regionKey) ?? null;

  // 1) 7일간 뉴스 전수 조회 후 동일 사건 병합 + 완성도·권역·다중보도 순위화
  //    published_at(원기사 발표일) 우선 신선도 검증 — created_at(수집일)으로 오래된 기사를 속보로 오인하지 않는다.
  const windowStartMs = Date.parse(windowStartIso);
  const fetchSince = `${addDays(asOfIsoDate, -14)}T00:00:00+09:00`;
  const rawNewsFullRes = await supabase
    .from("external_news")
    .select("id, title, summary, content, source, url, topic, regions, importance_score, published_at, created_at, coverage_count, is_competitor_pr, license_kind, source_tier")
    .or(`published_at.gte.${windowStartIso},and(published_at.is.null,created_at.gte.${fetchSince})`)
    .order("published_at", { ascending: false, nullsFirst: false })
    .limit(400);
  let rawNews: Array<Record<string, any>> | null =
    rawNewsFullRes.data as Array<Record<string, any>> | null;
  if (rawNewsFullRes.error && isMissingTableOrCol(rawNewsFullRes.error)) {
    const fallbackRes = await supabase
      .from("external_news")
      .select("id, title, summary, content, source, url, topic, regions, importance_score, published_at, created_at")
      .gte("published_at", windowStartIso)
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(400);
    rawNews = fallbackRes.data as Array<Record<string, any>> | null;
  }

  const clustered: DigestEventItem[] = [];
  for (const row of (rawNews ?? []) as Array<Record<string, any>>) {
    const title = String(row.title ?? "").trim();
    const summary = String(row.summary || row.content || "").trim();
    if (!title || isTruncatedHeadline(title)) continue;
    if (
      row.is_competitor_pr === true ||
      row.license_kind === "kogl_type4_restricted" ||
      detectCompetitorPrArticle({ title, summary, source: row.source })
    ) {
      continue;
    }
    if (!isCreRelevantArticle({ title, summary, topic: row.topic, url: row.url })) continue;

    const publishedAt = String(row.published_at || row.created_at || new Date().toISOString());
    const pubMs = Date.parse(publishedAt);
    if (Number.isFinite(windowStartMs) && Number.isFinite(pubMs) && pubMs < windowStartMs) {
      continue;
    }
    const card = evaluateArticleFactCard({
      title,
      summary,
      content: row.content,
      source: row.source,
      url: row.url,
      topic: row.topic,
      publishedAt,
    });
    if (card.completenessScore < 50 || card.licenseKind === "kogl_type4_restricted" || card.isCompetitorPr) continue;

    const rowCoverage = Math.max(1, Number(row.coverage_count) || 1);
    const existingIdx = clustered.findIndex((c) => areArticlesSameEvent(c.title, title));
    if (existingIdx >= 0) {
      clustered[existingIdx].coverageCount += rowCoverage;
      if (card.completenessScore > clustered[existingIdx].completenessScore) {
        clustered[existingIdx].summary = summary;
        clustered[existingIdx].completenessScore = card.completenessScore;
        clustered[existingIdx].verifiedNumbers = card.verifiedNumbers;
      }
      continue;
    }

    const rowRegions = Array.isArray(row.regions) ? (row.regions as string[]) : [];
    const mergedRegions = Array.from(new Set([...rowRegions, ...card.regions].filter((r) => r !== "all")));

    clustered.push({
      id: String(row.id),
      eventClusterId: card.eventClusterId,
      title,
      summary,
      source: String(row.source ?? "경제·업계 보도"),
      url: typeof row.url === "string" ? row.url : undefined,
      channel: card.channel,
      regions: mergedRegions.length > 0 ? mergedRegions : ["all"],
      sourceTier: String(row.source_tier || card.sourceTier),
      coverageCount: rowCoverage,
      completenessScore: card.completenessScore,
      publishedAt,
      verifiedNumbers: card.verifiedNumbers,
    });
  }

  const ranked = [...clustered].sort((a, b) => {
    const aReg = regionKey !== "seoul_all" && a.regions.includes(regionKey) ? 1 : 0;
    const bReg = regionKey !== "seoul_all" && b.regions.includes(regionKey) ? 1 : 0;
    if (bReg !== aReg) return bReg - aReg;
    const tierScore = (t: string) => (t === "official_kogl1" ? 3 : t === "research_house" ? 2 : 1);
    const scoreA = a.completenessScore + a.coverageCount * 10 + tierScore(a.sourceTier) * 8;
    const scoreB = b.completenessScore + b.coverageCount * 10 + tierScore(b.sourceTier) * 8;
    return scoreB - scoreA;
  });

  // 5채널 균형 Top 15 선별
  const byChannelCount: Record<string, number> = {};
  const topEvents: DigestEventItem[] = [];
  for (const item of ranked) {
    if (topEvents.length >= 15) break;
    const chCnt = byChannelCount[item.channel] ?? 0;
    if (chCnt >= 5 && topEvents.length < 12) continue;
    byChannelCount[item.channel] = chCnt + 1;
    topEvents.push(item);
  }

  // 2) 최근 30일 누적 + 최근 14일 통건물 실거래 요약 (S-A5: 30일 신고시차로 인한 14일 0건 공백 보완)
  let txQ = supabase
    .from("external_transactions")
    .select("district, dong, transaction_price, building_area, land_area, transaction_date, raw_data")
    .gte("transaction_date", txWindowStart30d)
    .order("transaction_date", { ascending: false })
    .limit(800);
  if (spec && spec.districtNames.length > 0) {
    txQ = txQ.in("district", [...spec.districtNames]);
  }
  const { data: txRows } = await txQ;
  const cleanTxs30d = ((txRows ?? []) as Array<Record<string, any>>).filter((r) => {
    const raw = (r.raw_data ?? {}) as Record<string, unknown>;
    if (String(raw.cdeal_type ?? "") === "O") return false;
    if (String(raw.buildingType ?? "") === "집합") return false;
    if (String(raw.shareDealingType ?? "") === "지분") return false;
    return Number(r.transaction_price) > 0;
  });
  const cleanTxs = cleanTxs30d.filter(
    (r) => String(r.transaction_date ?? "").slice(0, 10) >= txWindowStart,
  );
  const txPoolForMedian = cleanTxs.length >= 3 ? cleanTxs : cleanTxs30d;

  const gfaPerPyeong = txPoolForMedian
    .filter((r) => Number(r.building_area) > 0)
    .map((r) => (Number(r.transaction_price) / (Number(r.building_area) / SQM_RATIO)) / 10_000);
  const landPerPyeong = txPoolForMedian
    .filter((r) => Number(r.land_area) > 0)
    .map((r) => (Number(r.transaction_price) / (Number(r.land_area) / SQM_RATIO)) / 10_000);
  const topDeal = txPoolForMedian.reduce<Record<string, any> | null>(
    (best, r) => (!best || Number(r.transaction_price) > Number(best.transaction_price) ? r : best),
    null,
  );
  const maxPrice = topDeal ? Number(topDeal.transaction_price) || 0 : 0;
  const notableDealDistrict = topDeal
    ? [String(topDeal.district ?? "").trim(), String(topDeal.dong ?? "").trim()].filter(Boolean).join(" ") || null
    : null;
  const sampleDongs = Array.from(
    new Set(txPoolForMedian.map((r) => String(r.dong ?? "").trim()).filter(Boolean)),
  ).slice(0, 6);

  // 3) 정화된 최근 14일 리서치 리포트
  const { data: repRows } = await supabase
    .from("external_reports")
    .select("institution, title, summary, url, published_date")
    .gte("published_date", txWindowStart)
    .order("published_date", { ascending: false })
    .limit(15);

  const researchHighlights = ((repRows ?? []) as Array<Record<string, any>>)
    .filter((r) => isCleanCreResearchReport({ title: String(r.title ?? ""), summary: r.summary }))
    .slice(0, 5)
    .map((r) => ({
      institution: String(r.institution ?? "CRE 리서치"),
      title: String(r.title ?? "").trim(),
      summary: String(r.summary ?? "").trim(),
      url: typeof r.url === "string" ? r.url : undefined,
      publishedDate: String(r.published_date ?? ""),
    }));

  // 4) 다가오는 입찰 예정 경매
  const { data: aucRows } = await supabase
    .from("auction_listings")
    .select("case_number, address, auction_date, minimum_bid, appraised_value")
    .gte("auction_date", asOfIsoDate)
    .order("auction_date", { ascending: true })
    .limit(5);

  const auctionSummary = ((aucRows ?? []) as Array<Record<string, any>>).map((a) => {
    const minBid = Number(a.minimum_bid);
    const appVal = Number(a.appraised_value);
    const discountPct =
      Number.isFinite(minBid) && Number.isFinite(appVal) && appVal > 0 && minBid > 0 && minBid <= appVal
        ? Math.round((1 - minBid / appVal) * 100)
        : null;
    return {
      caseNumber: String(a.case_number ?? ""),
      address: String(a.address ?? ""),
      auctionDate: String(a.auction_date ?? "").slice(0, 10),
      minimumBidEok: Number.isFinite(minBid) && minBid > 0 ? Number((minBid / 1e8).toFixed(1)) : null,
      discountPct,
    };
  });

  const digest: WeeklyDigestSummary = {
    weekLabel,
    regionKey,
    windowStart,
    windowEnd: asOfIsoDate,
    topEvents,
    txSummary: {
      txCount14d: cleanTxs.length,
      txCount30d: cleanTxs30d.length,
      medianGfaPriceManwonPerPyeong: computeMedian(gfaPerPyeong),
      medianLandPriceManwonPerPyeong: computeMedian(landPerPyeong),
      maxDealPriceEok: maxPrice > 0 ? Number((maxPrice / 1e8).toFixed(1)) : null,
      notableDealDistrict,
      sampleDongs,
    },
    researchHighlights,
    auctionSummary,
    coverageStats: {
      totalCandidates: clustered.length,
      regionMatchedCount:
        regionKey === "seoul_all"
          ? clustered.length
          : clustered.filter((c) => c.regions.includes(regionKey)).length,
      officialCount: clustered.filter((c) => c.sourceTier === "official_kogl1").length,
      byChannel: byChannelCount,
    },
  };

  const { error } = await supabase.from("weekly_market_digests").upsert(
    {
      week_label: weekLabel,
      region_key: regionKey,
      window_start: windowStart,
      window_end: asOfIsoDate,
      top_events: digest.topEvents,
      tx_summary: digest.txSummary,
      research_highlights: digest.researchHighlights,
      auction_summary: digest.auctionSummary,
      coverage_stats: digest.coverageStats,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "week_label,region_key" },
  );

  if (error) {
    if (isMissingTableOrCol(error)) {
      return { digest, persisted: false, migrationPending: true };
    }
    log.warn(`[weekly-rollup] upsert failed for ${regionKey}:`, error.message);
    return { digest, persisted: false };
  }

  return { digest, persisted: true };
}

/**
 * 지정 권역(또는 'seoul_all')의 월간 시장 스냅샷(M-1 마감 + 6개월 실거래·거시·30일 Top 이슈)을
 * 구축하고 `monthly_market_snapshots`에 적재한다.
 */
export async function buildMonthlyMarketSnapshot(
  supabase: SupabaseClient,
  regionKey: StandardCollectorRegionKey | "seoul_all" = "seoul_all",
  targetYm = previousMonthKst(),
): Promise<{
  ym: string;
  regionKey: string;
  isProvisional: boolean;
  txMonthCount: number;
  macroPointCount: number;
  topEventCount: number;
  persisted: boolean;
  migrationPending?: boolean;
}> {
  const spec =
    regionKey === "seoul_all"
      ? null
      : STANDARD_REGION_SPECS.find((s) => s.key === regionKey) ?? null;

  // 30일 신고시차: 대상월 말일로부터 35일 이내이면 잠정(provisional)
  const [yNum, mNum] = targetYm.split("-").map((v) => parseInt(v, 10));
  const monthEndMs = Date.UTC(yNum || 2026, mNum || 1, 0);
  const isProvisional = Date.now() - monthEndMs < 35 * 86_400_000;

  // 1) 6개월 통건물 실거래 RPC 집계
  let txSeries: unknown[] = [];
  try {
    const rpcRes = await supabase.rpc("get_monthly_regional_tx_stats", {
      p_sigungu_codes: spec ? [...spec.sigunguCodes] : [],
      p_district_keywords: spec ? [...spec.districtNames] : [],
      p_months: 6,
      p_anchor_ym: targetYm,
    });
    if (!rpcRes.error && Array.isArray(rpcRes.data)) {
      txSeries = rpcRes.data;
    }
  } catch {
    txSeries = [];
  }

  // 2) 공공 거시·금리·임대 시계열 (`market_macro_series`) — macro_series & rental_series 분리 적재
  let macroSeries: Array<Record<string, unknown>> = [];
  let rentalSeries: Array<Record<string, unknown>> = [];
  const regionFilterKeys =
    regionKey === "seoul_all" ? ["national", "seoul"] : ["national", "seoul", regionKey];
  const macroRes = await supabase
    .from("market_macro_series")
    .select("provider, series_code, region_key, period_type, period_label, value, unit, source_citation")
    .in("region_key", regionFilterKeys)
    .order("period_label", { ascending: false })
    .limit(96);
  if (!macroRes.error && Array.isArray(macroRes.data)) {
    const allMacro = macroRes.data as Array<Record<string, unknown>>;
    rentalSeries = allMacro.filter((r) => String(r.provider ?? "") === "reb_rone").slice(0, 48);
    macroSeries = allMacro.filter((r) => String(r.provider ?? "") !== "reb_rone").slice(0, 48);
  }

  // 3) 최근 35일간 Top 이슈 + 리서치 리포트 (published_at 신선도 검증 + 경쟁사 PR/KOGL-4 배제 + DB coverage_count 보존)
  const thirtyFiveDaysAgo = `${addDays(todayKst(), -35)}T00:00:00+09:00`;
  const thirtyFiveDaysAgoMs = Date.parse(thirtyFiveDaysAgo);
  const rawNewsFullRes = await supabase
    .from("external_news")
    .select("id, title, summary, content, source, url, topic, regions, importance_score, published_at, created_at, coverage_count, is_competitor_pr, license_kind, source_tier")
    .gte("published_at", thirtyFiveDaysAgo)
    .order("importance_score", { ascending: false })
    .order("published_at", { ascending: false, nullsFirst: false })
    .limit(500);
  let rawNews: Array<Record<string, any>> | null =
    rawNewsFullRes.data as Array<Record<string, any>> | null;
  if (rawNewsFullRes.error && isMissingTableOrCol(rawNewsFullRes.error)) {
    const fallbackRes = await supabase
      .from("external_news")
      .select("id, title, summary, content, source, url, topic, regions, importance_score, published_at, created_at")
      .gte("published_at", thirtyFiveDaysAgo)
      .order("importance_score", { ascending: false })
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(500);
    rawNews = fallbackRes.data as Array<Record<string, any>> | null;
  }

  const monthlyEvents: DigestEventItem[] = [];
  for (const row of (rawNews ?? []) as Array<Record<string, any>>) {
    const title = String(row.title ?? "").trim();
    const summary = String(row.summary || row.content || "").trim();
    if (!title || isTruncatedHeadline(title)) continue;
    if (
      row.is_competitor_pr === true ||
      row.license_kind === "kogl_type4_restricted" ||
      detectCompetitorPrArticle({ title, summary, source: row.source })
    ) {
      continue;
    }
    if (!isCreRelevantArticle({ title, summary, topic: row.topic, url: row.url })) continue;
    const publishedAt = String(row.published_at || row.created_at || new Date().toISOString());
    const pubMs = Date.parse(publishedAt);
    if (Number.isFinite(thirtyFiveDaysAgoMs) && Number.isFinite(pubMs) && pubMs < thirtyFiveDaysAgoMs) {
      continue;
    }
    const card = evaluateArticleFactCard({
      title,
      summary,
      content: row.content,
      source: row.source,
      url: row.url,
      topic: row.topic,
      publishedAt,
    });
    if (card.completenessScore < 55 || card.licenseKind === "kogl_type4_restricted" || card.isCompetitorPr) continue;

    const rowCoverage = Math.max(1, Number(row.coverage_count) || 1);
    const dupIdx = monthlyEvents.findIndex((e) => areArticlesSameEvent(e.title, title));
    if (dupIdx >= 0) {
      monthlyEvents[dupIdx].coverageCount += rowCoverage;
      continue;
    }
    const rowRegions = Array.isArray(row.regions) ? (row.regions as string[]) : [];
    const mergedRegions = Array.from(new Set([...rowRegions, ...card.regions].filter((r) => r !== "all")));
    monthlyEvents.push({
      id: String(row.id),
      eventClusterId: card.eventClusterId,
      title,
      summary,
      source: String(row.source ?? "경제·업계 보도"),
      url: typeof row.url === "string" ? row.url : undefined,
      channel: card.channel,
      regions: mergedRegions.length > 0 ? mergedRegions : ["all"],
      sourceTier: String(row.source_tier || card.sourceTier),
      coverageCount: rowCoverage,
      completenessScore: card.completenessScore,
      publishedAt,
      verifiedNumbers: card.verifiedNumbers,
    });
  }

  const topMonthlyEvents = monthlyEvents
    .sort((a, b) => {
      const aReg = regionKey !== "seoul_all" && a.regions.includes(regionKey) ? 1 : 0;
      const bReg = regionKey !== "seoul_all" && b.regions.includes(regionKey) ? 1 : 0;
      if (bReg !== aReg) return bReg - aReg;
      return (b.coverageCount * 12 + b.completenessScore) - (a.coverageCount * 12 + a.completenessScore);
    })
    .slice(0, 15);

  const { data: repRows } = await supabase
    .from("external_reports")
    .select("institution, title, summary, url, published_date")
    .gte("published_date", addDays(todayKst(), -35))
    .order("published_date", { ascending: false })
    .limit(20);

  const researchHighlights = ((repRows ?? []) as Array<Record<string, any>>)
    .filter((r) => isCleanCreResearchReport({ title: String(r.title ?? ""), summary: r.summary }))
    .slice(0, 6);

  const citations = [
    `국토교통부 상업·업무용 부동산 매매 실거래가 (${targetYm} 기준${isProvisional ? ", 신고시차 잠정 포함" : ""})`,
    ...(macroSeries.length > 0 || rentalSeries.length > 0
      ? ["한국은행 ECOS · 한국부동산원 R-ONE · 소상공인진흥공단 공식 시계열"]
      : []),
  ];

  const { error } = await supabase.from("monthly_market_snapshots").upsert(
    {
      ym: targetYm,
      region_key: regionKey,
      is_provisional: isProvisional,
      tx_series: txSeries,
      macro_series: macroSeries,
      rental_series: rentalSeries,
      top_events: topMonthlyEvents,
      research_highlights: researchHighlights,
      source_citations: citations,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "ym,region_key" },
  );

  if (error) {
    if (isMissingTableOrCol(error)) {
      return {
        ym: targetYm,
        regionKey,
        isProvisional,
        txMonthCount: txSeries.length,
        macroPointCount: macroSeries.length,
        topEventCount: topMonthlyEvents.length,
        persisted: false,
        migrationPending: true,
      };
    }
    log.warn(`[monthly-rollup] upsert failed for ${regionKey}:`, error.message);
  }

  return {
    ym: targetYm,
    regionKey,
    isProvisional,
    txMonthCount: txSeries.length,
    macroPointCount: macroSeries.length,
    topEventCount: topMonthlyEvents.length,
    persisted: !error,
  };
}
