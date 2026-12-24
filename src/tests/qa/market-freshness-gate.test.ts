import { describe, expect, it } from "vitest";
import {
  guardMacroSeriesOutliers,
  normalizeMacroPeriodLabel,
  type MacroSeriesRow,
} from "@/domain/external/macro-stats-sync";
import { sanitizeRentalSourceLabel } from "@/domain/external/market-crawlers";
import { isCreRelevantArticle } from "@/domain/magazine/news-channels";
import { evaluateGateG11 } from "@/domain/magazine/v11/gate-g11-editorial-honesty";
import { buildMonthlyChartsFromRows, formatYmDot } from "@/domain/magazine/v11/v11-live-batch";
import { evaluateMarketFreshness } from "@/domain/qa/market-freshness-evaluator";
import type { DraftV115, FactPackV11 } from "@/domain/magazine/v11/types";

function makeMinimalPack(cutoff = "2026-12-23T00:00:00.000Z"): FactPackV11 {
  return {
    id: "pack-g11-test",
    mode: "live",
    cutoff,
    sources: [],
    facts: [],
    rules: [],
    packHash: "hash-test",
  };
}

function makeMinimalDraft(overrides: Partial<DraftV115> = {}): DraftV115 {
  return {
    cadence: "daily",
    packHash: "hash-test",
    audience: "buyer",
    region: "gbd",
    period: ["2026-12-20", "2026-12-23"],
    factTable: [],
    teaser: { title: { text: "테스트", slots: [], claims: [] }, bullets: [] },
    cover: {
      title: { text: "강남 오피스 공실률 5.38% vs 서울 평균", slots: [], claims: [] },
      lead: { text: "이번 호 핵심 지표입니다.", slots: [], claims: [] },
    },
    briefing: [
      { text: "강남 오피스는 서울 평균보다 낮은 공실을 유지해 임대 협상력이 견고합니다.", slots: [], claims: [] },
      { text: "국고채 3년물 금리는 3.48%로 마감했습니다.", slots: [], claims: [] },
      { text: "매입 전 층별 공실 기간을 확인했습니다.", slots: [], claims: [] },
    ],
    cards: [
      {
        id: "c1",
        eventId: "ev1",
        leadFactId: "f1",
        memoTone: "sky",
        headline: { text: "강남 오피스 공실률 5.38% 유지", slots: [], claims: [] },
        strip: [],
        kpiItems: [{ text: "공실률 5.38%", tone: "blue", factIds: [] }],
        zoneA: { text: "한국부동산원 3분기 강남 오피스 공실률은 5.38%로 집계되었습니다.", slots: [], claims: [] },
        zoneB: { text: "매입 전 실제 공실 기간과 렌트프리 조건을 함께 확인합니다.", slots: [], claims: [] },
        pointLabel: "매수 포인트",
        notes: [],
        sourceRefs: [],
      },
    ],
    charts: [],
    l3: [],
    sourceRefs: [],
    ...overrides,
  };
}

describe("P0: macro period normalization & outlier guard", () => {
  it("normalizes 6-digit YYYYMM monthly labels to YYYY-MM", () => {
    expect(normalizeMacroPeriodLabel("202610", "M")).toBe("2026-10");
    expect(normalizeMacroPeriodLabel("2026-10", "M")).toBe("2026-10");
    expect(normalizeMacroPeriodLabel("2026-12-22", "D")).toBe("2026-12-22");
    expect(normalizeMacroPeriodLabel("2026 Q3", "Q")).toBe("2026 Q3");
  });

  it("accepts real BOK base rate steps (0.25%p) and rejects >1.00%p jump or out-of-range values", () => {
    const rows: MacroSeriesRow[] = [
      { provider: "bok_ecos", series_code: "BOK_BASE_RATE", region_key: "national", period_type: "M", period_label: "2026-06", value: 2.5, unit: "%", is_provisional: false, source_citation: "ECOS" },
      { provider: "bok_ecos", series_code: "BOK_BASE_RATE", region_key: "national", period_type: "M", period_label: "2026-07", value: 2.75, unit: "%", is_provisional: false, source_citation: "ECOS" },
      { provider: "bok_ecos", series_code: "BOK_BASE_RATE", region_key: "national", period_type: "M", period_label: "2026-08", value: 3.0, unit: "%", is_provisional: false, source_citation: "ECOS" },
      { provider: "bok_ecos", series_code: "BOK_BASE_RATE", region_key: "national", period_type: "M", period_label: "2026-09", value: 4.5, unit: "%", is_provisional: false, source_citation: "ECOS" },
      { provider: "bok_ecos", series_code: "BOK_CORP_LOAN_NEW", region_key: "national", period_type: "M", period_label: "202610", value: 4.55, unit: "%", is_provisional: false, source_citation: "ECOS" },
      { provider: "bok_ecos", series_code: "BOK_CORP_LOAN_NEW", region_key: "national", period_type: "M", period_label: "202611", value: 99, unit: "%", is_provisional: false, source_citation: "ECOS" },
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "gbd", period_type: "Q", period_label: "2026 Q3", value: 26.4, unit: "%", is_provisional: false, source_citation: "R-ONE" },
      { provider: "reb_rone", series_code: "RONE_SMALL_RETAIL_VACANCY", region_key: "ybd", period_type: "Q", period_label: "2026 Q3", value: 0, unit: "%", is_provisional: false, source_citation: "R-ONE" },
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "cbd", period_type: "Q", period_label: "2026 Q3", value: 105, unit: "%", is_provisional: false, source_citation: "R-ONE" },
    ];
    const res = guardMacroSeriesOutliers(rows);
    expect(res.accepted.map((r) => `${r.series_code}:${r.period_label}`)).toEqual([
      "RONE_RETAIL_VACANCY:2026 Q3",
      "RONE_SMALL_RETAIL_VACANCY:2026 Q3",
      "BOK_BASE_RATE:2026-06",
      "BOK_BASE_RATE:2026-07",
      "BOK_BASE_RATE:2026-08",
      "BOK_CORP_LOAN_NEW:2026-10",
    ]);
    expect(res.rejected).toHaveLength(3);
  });
});

describe("P0: rental_market_data source sanitizer & news relevance filter", () => {
  it("rejects headline-polluted rental sources and keeps clean publisher labels", () => {
    expect(sanitizeRentalSourceLabel("한국부동산원")).toBe("한국부동산원");
    expect(sanitizeRentalSourceLabel("CBRE")).toBe("CBRE");
    expect(sanitizeRentalSourceLabel("[오늘의 신문] ‘올공’ 투표지 247만장 반출...")).toBeNull();
    expect(sanitizeRentalSourceLabel("강남은 의료·뷰티 59%, 한남은 소매 62%")).toBeNull();
    expect(sanitizeRentalSourceLabel("외국 자본은 한국 부동산을 사는데… 왜 내 ...")).toBeNull();
  });

  it("blocks consumer finance / payment MOU / political noise while keeping direct CRE news", () => {
    expect(isCreRelevantArticle({ title: "삼성물산, 토스페이먼츠와 업무협약…'바인드'에 결제 기능 도입" })).toBe(false);
    expect(isCreRelevantArticle({ title: "100만원 빌려 월 1만원 갚으면 은행대출 연계…대통령은 \"부족하다\"" })).toBe(false);
    expect(isCreRelevantArticle({ title: "이자 6% 육박하는데 44조원 빌렸다…마이너스통장 연체액 67.7% 급증" })).toBe(false);
    expect(isCreRelevantArticle({ title: "광주일보 내수와 민생 함께 살리는 균형성장 이뤄야" })).toBe(false);
    expect(isCreRelevantArticle({ title: "효성중공업, 청담동 오피스 2553억원 계약" })).toBe(true);
  });
});

describe("P0: v11-live-batch removes hardcoded fallbacks & handles YYYY-MM / YYYYMM", () => {
  it("formats both YYYY-MM and YYYYMM cleanly as YYYY.MM", () => {
    expect(formatYmDot("2026-10")).toBe("2026.10");
    expect(formatYmDot("202610")).toBe("2026.10");
  });

  it("never emits fake [21,24,20,19,23,18] or fake 4.55% when inputs are empty", () => {
    const charts = buildMonthlyChartsFromRows([], [], "gbd");
    expect(charts).toHaveLength(1);
    expect(charts[0].series[0].values).not.toEqual([21, 24, 20, 19, 23, 18]);
    expect(charts[0].caption.text).toContain("표본");
  });

  it("builds real rate chart dynamically from normalized YYYY-MM macro rows", () => {
    const charts = buildMonthlyChartsFromRows(
      [],
      [
        { series_code: "BOK_CORP_LOAN_NEW", period_label: "2026-10", value: 4.62 },
        { series_code: "BOK_BASE_RATE", period_label: "2026-10", value: 3.0 },
        { series_code: "BOK_BASE_RATE", period_label: "2026-11", value: 3.25 },
      ],
      "gbd",
    );
    expect(charts).toHaveLength(2);
    expect(charts[1].asOfLabel).toBe("2026.10");
    expect(charts[1].series[0].values).toEqual([4.62, 3.0, 3.25]);
  });
});

describe("P1: G11 Editorial Honesty & Readability Gate", () => {
  it("passes clean grounded draft", () => {
    const report = evaluateGateG11(makeMinimalDraft(), makeMinimalPack());
    expect(report.status).toBe("PASS");
    expect(report.blockCount).toBe(0);
  });

  it("blocks cover-body topic drift (tax cover with zero tax card)", () => {
    const draft = makeMinimalDraft({
      cover: {
        title: { text: "세수 11조 순증과 종부세 부담 확대", slots: [], claims: [] },
        lead: { text: "이번 호입니다.", slots: [], claims: [] },
      },
    });
    const report = evaluateGateG11(draft, makeMinimalPack());
    expect(report.findings.some((f) => f.code === "G11_COVER_BODY_TOPIC_DRIFT")).toBe(true);
  });

  it("blocks unanchored percent without metric/denominator", () => {
    const draft = makeMinimalDraft();
    draft.cards[0].zoneA.text = "강남 의료·뷰티 59%, 한남 소매 62%가 확인되었습니다.";
    const report = evaluateGateG11(draft, makeMinimalPack());
    expect(report.findings.some((f) => f.code === "G11_UNANCHORED_PERCENT_DENOMINATOR")).toBe(true);
  });

  it("blocks lexical dup, collapsed spacing, and trailing headline period", () => {
    const draft = makeMinimalDraft();
    draft.cover.title.text = "송파중대형 상가공실 16.05% 고공실.";
    draft.cards[0].headline.text = "잠실 상가 공실 16.05% 고공실";
    const report = evaluateGateG11(draft, makeMinimalPack());
    const dupFindings = report.findings.filter((f) => f.code === "G11_LEXICAL_DUP_AND_SPACING");
    expect(dupFindings.length).toBeGreaterThanOrEqual(3);
  });
});

describe("qa:market:freshness evaluator", () => {
  const baseRegions = ["gbd", "seongsu", "mapo", "cbd", "ybd", "songpa", "bundang", "seoul_all"];

  it("passes 5/5 when all metrics are healthy", () => {
    const report = evaluateMarketFreshness({
      nowIso: "2026-12-23T02:00:00Z",
      news72hCount: 30,
      recentNews30: Array.from({ length: 30 }, (_, i) => ({ title: `강남 오피스 빌딩 매매 사례 ${i}` })),
      latestTxDate: "2026-12-21",
      recent30dValidWholeTxCount: 80,
      macroRows: [
        { series_code: "BOK_BASE_RATE", period_label: "2026-10", value: 3.0, fetched_at: "2026-12-23T00:00:00Z" },
        { series_code: "BOK_BASE_RATE", period_label: "2026-11", value: 3.25, fetched_at: "2026-12-23T00:00:00Z" },
        { series_code: "BOK_CORP_LOAN_NEW", period_label: "2026-10", value: 4.55, fetched_at: "2026-12-23T00:00:00Z" },
        { series_code: "BOK_KTB_3Y_DAILY", period_label: "2026-12-22", value: 3.475, fetched_at: "2026-12-23T00:00:00Z" },
      ],
      recentRentals50: [{ id: "1", region: "gbd", source: "한국부동산원" }],
      recentEnsembles7d: [
        ...baseRegions.map((r) => ({ cadence: "daily", region_key: r, quality_status: "verified", grounding_context: '{"engine":"v11.5"}' })),
        ...baseRegions.map((r) => ({ cadence: "weekly", region_key: r, quality_status: "verified", grounding_context: '{"engine":"v11.5"}' })),
      ],
      recentHealthLogs48h: [{ collector_name: "v11-ensemble-batch-daily", status: "ok", ran_at: "2026-12-23T01:00:00Z" }],
    });
    expect(report.overallPass).toBe(true);
    expect(report.passedCount).toBe(5);
  });

  it("fails CHECK_5 when v11.5 count < 16 or verified < 90% even if legacy v10 verified rows exist", () => {
    const report = evaluateMarketFreshness({
      nowIso: "2026-12-23T02:00:00Z",
      news72hCount: 30,
      recentNews30: Array.from({ length: 30 }, (_, i) => ({ title: `강남 오피스 빌딩 매매 사례 ${i}` })),
      latestTxDate: "2026-12-21",
      recent30dValidWholeTxCount: 80,
      macroRows: [
        { series_code: "BOK_BASE_RATE", period_label: "2026-10", value: 3.0, fetched_at: "2026-12-23T00:00:00Z" },
        { series_code: "BOK_BASE_RATE", period_label: "2026-11", value: 3.25, fetched_at: "2026-12-23T00:00:00Z" },
        { series_code: "BOK_CORP_LOAN_NEW", period_label: "2026-10", value: 4.55, fetched_at: "2026-12-23T00:00:00Z" },
        { series_code: "BOK_KTB_3Y_DAILY", period_label: "2026-12-22", value: 3.475, fetched_at: "2026-12-23T00:00:00Z" },
      ],
      recentRentals50: [{ id: "1", region: "gbd", source: "한국부동산원" }],
      recentEnsembles7d: [
        ...baseRegions.map((r) => ({ cadence: "daily", region_key: r, quality_status: "verified", grounding_context: "{}" })),
        ...baseRegions.map((r) => ({ cadence: "weekly", region_key: r, quality_status: "verified", grounding_context: "{}" })),
        { cadence: "daily", region_key: "gbd", quality_status: "rejected", grounding_context: '{"engine":"v11.5"}' },
      ],
      recentHealthLogs48h: [{ collector_name: "v11-ensemble-batch-daily", status: "ok", ran_at: "2026-12-23T01:00:00Z" }],
    });
    const c5 = report.checks.find((c) => c.id === "CHECK_5_ENSEMBLE_V11_HEALTH");
    expect(c5?.pass).toBe(false);
    expect(c5?.details?.some((d) => d.includes("v11.5"))).toBe(true);
  });

  it("fails all 5 checks when thresholds are violated", () => {
    const report = evaluateMarketFreshness({
      nowIso: "2026-12-23T02:00:00Z",
      news72hCount: 3,
      recentNews30: [{ title: "삼성물산, 토스페이먼츠와 업무협약…'바인드'에 결제 기능 도입" }],
      latestTxDate: "2026-11-01",
      recent30dValidWholeTxCount: 2,
      macroRows: [
        { series_code: "BOK_BASE_RATE", period_label: "2026-10", value: 3.0, fetched_at: "2026-12-01T00:00:00Z" },
        { series_code: "BOK_BASE_RATE", period_label: "2026-11", value: 4.5, fetched_at: "2026-12-01T00:00:00Z" },
        { series_code: "BOK_CORP_LOAN_NEW", period_label: "202610", value: 4.55, fetched_at: "2026-12-01T00:00:00Z" },
        { series_code: "BOK_KTB_3Y_DAILY", period_label: "2026-11-01", value: 3.475, fetched_at: "2026-12-01T00:00:00Z" },
      ],
      recentRentals50: [{ id: "1", region: "gbd", source: "강남은 의료·뷰티 59%..." }],
      recentEnsembles7d: [{ cadence: "daily", region_key: "gbd", quality_status: "rejected" }],
      recentHealthLogs48h: [],
    });
    expect(report.overallPass).toBe(false);
    expect(report.passedCount).toBe(0);
  });
});
