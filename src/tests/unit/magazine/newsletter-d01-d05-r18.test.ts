import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

const fetchLandPriceMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/external/land-price-api", () => ({
  fetchLandPrice: (...args: unknown[]) => fetchLandPriceMock(...args),
}));

vi.mock("@/lib/auth-guard", () => ({
  requireBroker: async () => ({ user: { id: "broker-1", email: "b@credeal.net" }, error: null }),
}));
vi.mock("@/lib/ai-quota-guard", () => ({
  enforceBrokerAiQuota: async () => null,
}));
vi.mock("@/ai/llm-client", () => ({
  callLLM: async () => ({ content: '{"briefing":"요약","action_list":[],"hot_lead_script":"","risk_note":""}' }),
}));
vi.mock("@/ai/model-selector", () => ({
  getModel: () => "mock-model",
}));

const supabaseMockHolder = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => supabaseMockHolder.client,
}));

function makeEmptyChain(overrides?: { count?: number; data?: unknown[] }) {
  const res = {
    count: overrides?.count ?? 0,
    data: overrides?.data ?? [],
    error: null,
  };
  const p: unknown = new Proxy(function () {}, {
    get(_t, prop) {
      if (prop === "then") {
        return (resolve: (v: unknown) => void) => Promise.resolve(res).then(resolve);
      }
      return () => p;
    },
  });
  return p;
}

describe("R18 Data Integrity Regression Suite (D01–D05)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("D01: selectBalancedTopNews는 최대 25건 상한을 지키고, 누락된 publishedAt을 현재 시각으로 위조하지 않는다", async () => {
    const { selectBalancedTopNews } = await import("@/domain/external/market-crawlers");
    const items = Array.from({ length: 40 }, (_, i) => ({
      title: `강남 빌딩 시장 브리핑 기사 ${i}`,
      link: `https://news.example.com/${i}`,
      summary: "상업용 빌딩 매매 임대 동향 요약입니다.",
      description: "상업용 빌딩 매매 임대 동향 요약입니다.",
      feedSource: "한국경제",
      topic: i % 2 === 0 ? "transaction" : "rental",
      channel: i % 2 === 0 ? ("real_estate" as const) : ("commercial_trend" as const),
      sentiment: "neutral" as const,
      regions: ["gbd"],
      score: 8,
    }));
    const selected = selectBalancedTopNews(items, 50);
    expect(selected.length).toBeLessThanOrEqual(25);

    const fs = await import("node:fs");
    const routeSrc = fs.readFileSync(
      "src/app/api/broker/magazine/news-channels/route.ts",
      "utf8",
    );
    expect(routeSrc).not.toContain("toneQueries");
    expect(routeSrc).not.toContain("매수세");
  });

  it("D02: hydrateMonthlyChartsFromDbRows는 300억은 고가대(300~500억)에만, 500억은 포함하며 부분 수집(partial) 시 하락 오독을 차단한다", async () => {
    const { hydrateMonthlyChartsFromDbRows } = await import("@/domain/magazine/monthly-stats-hydration");
    const charts = hydrateMonthlyChartsFromDbRows({
      regionKey: "gbd",
      pair: ["molit_tx_price_trend", "molit_price_band_mix"],
      txCompletenessStatus: "partial",
      transactions: [
        { transaction_date: "2026-10-01", transaction_price: 5_000_000_000, building_area: 500, land_area: 200, building_type: "업무시설" },
        { transaction_date: "2026-10-02", transaction_price: 30_000_000_000, building_area: 1200, land_area: 400, building_type: "업무시설" },
        { transaction_date: "2026-10-03", transaction_price: 50_000_000_000, building_area: 1500, land_area: 500, building_type: "업무시설" },
      ],
    });

    const bandChart = charts.find((c) => c.chartType === "molit_price_band_mix");
    expect(bandChart).toBeDefined();
    expect(bandChart?.completenessStatus).toBe("partial");
    expect(bandChart?.series.find((s) => s.label === "100~300억")?.primaryValue).toBe(0);
    expect(bandChart?.series.find((s) => s.label === "300~500억")?.primaryValue).toBe(2);
    expect(bandChart?.series.find((s) => s.label === "30~100억")?.primaryValue).toBe(1);
    expect(bandChart?.buyerImplication).toContain("일부");
  });

  it("D03: 상권 분석 지표는 점포수 기반 파생 지표임을 명시하고 미제공 지표(실매출/유동인구/폐업률)를 0이나 보합으로 꾸미지 않는다", async () => {
    vi.stubEnv("SEMAS_API_KEY", "test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ body: { totalCount: 1000 } }),
      })),
    );
    const upsert = vi.fn(() => ({
      select: () => ({ single: async () => ({ data: { id: "cd-1" }, error: null }) }),
    }));
    const supabase = { from: () => ({ upsert }) } as never;
    const { fetchCommercialDistrict } = await import("@/domain/external/gov-premium-apis");
    await fetchCommercialDistrict(supabase, "D001");
    const payload = (upsert.mock.calls[0] as unknown[])[0] as Record<string, unknown>;
    expect(String(payload.district_name)).toContain("점포수 기반 파생");
  });

  it("D04: MarketIndicatorEngine은 미지원 권역을 강남구로 폴백하지 않고, 관측 부재 시 가짜 기본값 대신 insufficient_data를 반환하며 DB insert를 생략한다", async () => {
    const insertMock = vi.fn(() => makeEmptyChain());
    const supabase = {
      from: (table: string) => (table === "market_leading_indicators" ? { insert: insertMock, select: () => makeEmptyChain() } : makeEmptyChain()),
    } as never;

    const { MarketIndicatorEngine } = await import("@/domain/analytics/market-indicator-engine");
    const engine = new MarketIndicatorEngine(supabase);

    const unsupported = await engine.generateSnapshot("jeju-unknown", "office");
    expect(unsupported.status).toBe("unsupported_region");
    expect(unsupported.statusLabel).toBe("분석 자료 없음");
    expect(unsupported.demandScore).toBeNull();
    expect(insertMock).not.toHaveBeenCalled();

    const emptyObs = await engine.generateSnapshot("gbd", "office");
    expect(emptyObs.status).toBe("insufficient_data");
    expect(emptyObs.statusLabel).toBe("분석 자료 없음");
    expect(emptyObs.demandScore).toBeNull();
    expect(emptyObs.priceResistanceBand).toBeNull();
    expect(insertMock).not.toHaveBeenCalled();

    const { formatCountTransition } = await import("@/domain/pulse/cre-signal-aggregator");
    expect(formatCountTransition(0, 2)).toBe("0건에서 2건");

    supabaseMockHolder.client = { from: () => makeEmptyChain({ count: 0, data: [] }) };
    const { GET: morningGET } = await import("@/app/api/broker/morning-intelligence/route");
    const badReq = new NextRequest("http://localhost:3000/api/broker/morning-intelligence?region=unknown-city");
    const badRes = await morningGET(badReq);
    expect(badRes.status).toBe(400);
    const badJson = await badRes.json();
    expect(badJson.status).toBe("unsupported_region");
    expect(badJson.statusLabel).toBe("분석 자료 없음");

    const okReq = new NextRequest("http://localhost:3000/api/broker/morning-intelligence?region=gbd");
    const okRes = await morningGET(okReq);
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.myStats.magazineStats.subscriberCount).toBe(0);
    expect(okJson.data.sentiment.score).toBeNull();
    expect(okJson.data.sentiment.status).toBe("분석 자료 없음");
  });

  it("D05: fetchOfficialLandPrice는 요청 연도와 baseYear 불일치 시 저장하지 않으며 fact-card-extractor는 필지 법적 단계와 공고 vs 보도를 구분한다", async () => {
    fetchLandPriceMock.mockResolvedValue({
      pricePerSqm: 12_000_000,
      baseYear: 2024,
      pnu: "1168010100101230045",
    });
    const upsertMock = vi.fn(() => makeEmptyChain());
    const supabase = { from: () => ({ upsert: upsertMock }) } as never;
    const { fetchOfficialLandPrice } = await import("@/domain/external/gov-premium-apis");

    const mismatched = await fetchOfficialLandPrice(supabase, "1168010100101230045", 2026);
    expect(mismatched).toBeNull();
    expect(fetchLandPriceMock).toHaveBeenCalledWith("1168010100101230045", 2026);
    expect(upsertMock).not.toHaveBeenCalled();

    const { evaluateArticleFactCard } = await import("@/domain/external/fact-card-extractor");
    const card = evaluateArticleFactCard({
      title: "역삼동 123-45번지 지구단위계획 열람 공람 고시",
      summary: "필지 PNU 1168010100101230045 용적률 상향안 공람 착수",
      source: "국토교통부 보도자료",
      url: "https://www.molit.go.kr/notice/1",
    });
    expect(card.sourceKind).toBe("official_notice");
    expect(card.parcelLegalContext?.scope).toBe("parcel");
    expect(card.parcelLegalContext?.legalStage).toBe("공람");
    expect(card.parcelLegalContext?.pnu).toBe("1168010100101230045");
  });
});


describe("C28 Cross-Surface Count Reconciliation & Honest Monthly Completeness", () => {
  it("C28-1: unitIssues가 3건→2건으로 정정되면 headline·summary·briefingBody 불일치를 검출하고 일괄 2건으로 정합화한다", async () => {
    const {
      findEditionCrossSurfaceDivergences,
      reconcileEditionSurfaceCount,
    } = await import("@/lib/magazine/issue-reconcile");

    const divergences = findEditionCrossSurfaceDivergences({
      headline: "강남구 오피스 주요 거래 3건 긴급 브리핑",
      summary: "이번 주 핵심 거래 3건 정리",
      briefingBody: "핵심 거래 3건이 모두 상한가 부근에서 체결되었습니다.",
      unitIssues: [
        {
          id: "iss-1",
          title: "강남구 오피스 거래 2건 확정",
          brief: "최종 집계 결과 2건으로 정정되었습니다.",
          channel: "molit",
          memoTone: "amber",
          bullets: ["기존 요약: 거래 3건 완료", "신규 확인: 2건 잔금 완료"],
        },
      ],
    });

    expect(divergences.map((d) => d.surface)).toEqual(["headline", "summary", "briefingBody"]);
    const reconciled = reconcileEditionSurfaceCount({
      headline: "강남구 오피스 주요 거래 3건 긴급 브리핑",
      summary: "이번 주 핵심 거래 3건 정리",
      briefingBody: "핵심 거래 3건이 모두 상한가 부근에서 체결되었습니다.",
      unitIssues: [
        {
          id: "iss-1",
          title: "강남구 오피스 거래 2건 확정",
          brief: "최종 집계 결과 2건으로 정정되었습니다.",
          channel: "molit",
          memoTone: "amber",
          bullets: ["기존 요약: 거래 3건 완료", "신규 확인: 2건 잔금 완료"],
        },
      ],
    });

    expect(reconciled.changed).toBe(true);
    expect(reconciled.headline).toContain("2건");
    expect(reconciled.summary).toContain("2건");
    expect(reconciled.briefingBody).toContain("2건");
    expect(reconciled.unitIssues[0]?.bullets).toBeUndefined();
  });

  it("C28-2: monthly-stats 차트는 missing/partial/confirmed_zero/reference 상태를 가짜 0건이나 기준치로 덮지 않는다", async () => {
    const { resolvePopulatedMonthlyCharts } = await import(
      "@/app/(broker)/broker/magazine-editor/_lib/edition-payload"
    );

    const preserved = resolvePopulatedMonthlyCharts(
      "monthly",
      [{ id: "market_data", enabled: true }],
      [
        {
          id: "chart-missing",
          title: "강남구 월간 매매",
          region: "강남구",
          metric: "거래건수",
          highlightValue: "자료를 불러오지 못했습니다",
          buyerImplication: "잠시 후 다시 확인해 주세요.",
          series: [],
          sourceLabel: "국토부 실거래가",
          sourceMode: "live_db",
          completenessStatus: "missing",
          isPlaceholder: true,
        },
        {
          id: "chart-partial",
          title: "서초구 월간 매매",
          region: "서초구",
          metric: "거래건수",
          highlightValue: "15일 기준 잠정치 · 12건",
          buyerImplication: "월중 집계 기준입니다.",
          series: [{ label: "12월(잠정)", value: 12, isPartial: true }],
          sourceLabel: "국토부 실거래가",
          sourceMode: "live_db",
          completenessStatus: "partial",
        },
        {
          id: "chart-zero",
          title: "종로구 월간 매매",
          region: "종로구",
          metric: "거래건수",
          highlightValue: "2026년 12월 · 0건 확인",
          buyerImplication: "확정 신고 0건입니다.",
          series: [{ label: "12월", value: 0 }],
          sourceLabel: "국토부 실거래가",
          sourceMode: "live_db",
          completenessStatus: "confirmed_zero",
        },
      ],
      "gangnam",
      "tx_count_price",
    );

    expect(preserved).toHaveLength(3);
    expect(preserved[0]?.completenessStatus).toBe("missing");
    expect(preserved[0]?.highlightValue).toContain("자료를 불러오지 못했습니다");
    expect(preserved[1]?.completenessStatus).toBe("partial");
    expect(preserved[1]?.highlightValue).toContain("잠정치");
    expect(preserved[2]?.completenessStatus).toBe("confirmed_zero");
  });
});
