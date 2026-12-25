import { describe, expect, it } from "vitest";
import {
  buildFactPackFromRows,
  getRegionEntityPattern,
  resolveNewsFactRegion,
} from "@/domain/magazine/v11/fact-pack-builder";
import { evaluateGateG11 } from "@/domain/magazine/v11/gate-g11-editorial-honesty";
import { computeMyMoneyImpact } from "@/domain/magazine/v11/my-money-calculator";
import { buildRegionalAnchorFacts } from "@/domain/magazine/v11/regional-anchor-facts";
import { rankAndSelectTopics } from "@/domain/magazine/v11/topic-ranker";
import {
  buildTopicCandidatesFromPack,
  selectCadenceBlueprintFacts,
} from "@/domain/magazine/v11/v11-live-batch";
import type { DraftV115, FactPackV11 } from "@/domain/magazine/v11/types";
import { kpiToneSchema, memoToneSchema } from "@/domain/magazine/v11/types";

const CUTOFF = "2026-12-23T02:00:00.000Z";

function makeDraft(region: string, coverTitle: string, cardText: string, briefing?: [string, string, string]): DraftV115 {
  return {
    cadence: "weekly",
    packHash: "p2-hash",
    audience: "buyer",
    region,
    period: ["2026-12-16", "2026-12-23"],
    factTable: [],
    teaser: { title: { text: coverTitle, slots: [], claims: [] }, bullets: [] },
    cover: {
      title: { text: coverTitle, slots: [], claims: [] },
      lead: { text: "권역 핵심 지표입니다.", slots: [], claims: [] },
    },
    briefing: (briefing ?? [
      "판교 오피스 공실은 저점 수준이라 우량 임차인 선점이 유리합니다.",
      "분당역세권 중대형 상가도 공실이 낮아 임대료 방어력이 높습니다.",
      "매입가 100억 원 기준 월 이자는 2,275만 원입니다.",
    ]).map((t) => ({ text: t, slots: [], claims: [] })),
    cards: [
      {
        id: "c1",
        eventId: "ev1",
        leadFactId: "f1",
        memoTone: "sky",
        headline: { text: `${region} 권역 주요 상권 공실 및 조달금리 점검`, slots: [], claims: [] },
        strip: [],
        kpiItems: [{ text: "공실률 4.10%", tone: "blue", factIds: [] }],
        zoneA: { text: cardText, slots: [], claims: [] },
        zoneB: { text: "매입 전 임대 조건과 이자 부담을 대조합니다.", slots: [], claims: [] },
        pointLabel: "매수 포인트",
        notes: [],
        sourceRefs: [],
      },
    ],
    charts: [],
    l3: [],
    sourceRefs: [],
  };
}

function makePack(): FactPackV11 {
  return {
    id: "p2-pack",
    mode: "live",
    cutoff: CUTOFF,
    sources: [],
    facts: [],
    rules: [],
    packHash: "p2-hash",
  };
}

describe("P2-1: Stop fake region stamping & classify provincial news", () => {
  it("classifies Sejong/Busan news without metro region tags as 'provincial', never targetRegion", () => {
    const sejongRow = {
      id: "n-sejong",
      title: "불 꺼진 상가들… 세종 한솔동 공실률 22.8%",
      summary: "세종시 한솔동 상가 공실이 장기화되고 있습니다.",
      regions: ["all"],
    };
    expect(resolveNewsFactRegion(sejongRow, "bundang")).toBe("provincial");
    expect(resolveNewsFactRegion(sejongRow, "seongsu")).toBe("provincial");
    expect(resolveNewsFactRegion(sejongRow, "gbd")).toBe("provincial");
  });

  it("classifies national CRE news with no regional entity as 'all'", () => {
    const natRow = {
      id: "n-nat",
      title: "부동산 대출 1000억 넣는 건근공...수익률 눈높이 높아졌다",
      regions: ["all"],
    };
    expect(resolveNewsFactRegion(natRow, "bundang")).toBe("all");
  });

  it("exposes hyper-local entity patterns for all 7 metro regions", () => {
    expect(getRegionEntityPattern("bundang")?.test("판교테크노밸리 오피스 공실률 4.10%")).toBe(true);
    expect(getRegionEntityPattern("gbd")?.test("압구정 중대형 상가 공실률 4.87%")).toBe(true);
    expect(getRegionEntityPattern("seongsu")?.test("뚝섬(성수) 상가 공실률")).toBe(true);
    expect(getRegionEntityPattern("seoul_all")).toBeNull();
  });
});

describe("P2-2: Server-owned hyper-local public-data anchor synthesizer", () => {
  it("synthesizes Anchors A (TX), B (R-ONE), and C (Finance/MyMoney) with honest framing", () => {
    const myMoney = computeMyMoneyImpact({ annualRatePct: 4.55, ltvRatio: 0.6, rtiTarget: 1.5 });
    const { sources, facts } = buildRegionalAnchorFacts({
      regionKey: "bundang",
      cadence: "weekly",
      cutoffIso: CUTOFF,
      txRows: [
        { id: "t1", district: "성남시 분당구", dong: "궁내동", sigungu_code: "41135", transaction_date: "2026-10-01", transaction_price: 7_300_000_000, land_area: 400, usage_type: "근린생활시설" },
        { id: "t2", district: "성남시 분당구", dong: "분당동", sigungu_code: "41135", transaction_date: "2026-08-28", transaction_price: 13_100_000_000, land_area: 600, usage_type: "근린생활시설" },
      ],
      macroRows: [
        { provider: "reb_rone", series_code: "RONE_OFFICE_VACANCY", region_key: "bundang_pangyo", period_label: "2026 Q3", value: 4.1, fetched_at: "2026-12-23T00:00:00Z" },
        { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "bundang_pangyo", period_label: "2026 Q3", value: 0.6, fetched_at: "2026-12-23T00:00:00Z" },
        { provider: "bok_ecos", series_code: "BOK_KTB_3Y_DAILY", region_key: "national", period_label: "2026-12-22", value: 3.475, fetched_at: "2026-12-23T00:00:00Z" },
        { provider: "bok_ecos", series_code: "BOK_KTB_3Y_DAILY", region_key: "national", period_label: "2026-12-19", value: 3.49, fetched_at: "2026-12-23T00:00:00Z" },
        { provider: "bok_ecos", series_code: "BOK_CORP_LOAN_NEW", region_key: "national", period_label: "2026-10", value: 4.55, fetched_at: "2026-12-23T00:00:00Z" },
        { provider: "bok_ecos", series_code: "BOK_BASE_RATE", region_key: "national", period_label: "2026-11", value: 3.25, fetched_at: "2026-12-23T00:00:00Z" },
      ],
      myMoneyImpact: myMoney,
    });

    expect(sources).toHaveLength(3);
    expect(facts).toHaveLength(3);

    const anchorA = facts.find((f) => f.asset === "regional_anchor_tx")!;
    expect(anchorA.metric).toContain("분당·판교");
    expect(anchorA.metric).toContain("범위"); // n=2 < 5 -> range rule
    expect(anchorA.metric).toContain("참고 비교"); // >14d old framed honestly

    const anchorB = facts.find((f) => f.asset === "regional_anchor_rone")!;
    expect(anchorB.metric).toContain("분기 통계 비교");
    expect(anchorB.metric).toContain("4.10%");
    expect(anchorB.metric).toContain("0.60%");

    const anchorC = facts.find((f) => f.asset === "regional_anchor_finance")!;
    expect(anchorC.metric).toContain("3.475%");
    expect(anchorC.metric).toContain("-1.5bp");
    expect(anchorC.metric).toContain("2,275만 원");
  });
});

describe("P2-3: 3-Cadence blueprint keeps regional lead & blocks provincial hijacking", () => {
  it("never puts Sejong provincial news in Slot 1 for bundang", () => {
    const myMoney = computeMyMoneyImpact({ annualRatePct: 4.55, ltvRatio: 0.6, rtiTarget: 1.5 });
    const anchors = buildRegionalAnchorFacts({
      regionKey: "bundang",
      cadence: "weekly",
      cutoffIso: CUTOFF,
      txRows: [
        { id: "t1", district: "성남시 분당구", dong: "궁내동", sigungu_code: "41135", transaction_date: "2026-10-01", transaction_price: 7_300_000_000, land_area: 400 },
      ],
      macroRows: [
        { provider: "reb_rone", series_code: "RONE_OFFICE_VACANCY", region_key: "bundang_pangyo", period_label: "2026 Q3", value: 4.1, fetched_at: "2026-12-23T00:00:00Z" },
        { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "bundang_pangyo", period_label: "2026 Q3", value: 0.6, fetched_at: "2026-12-23T00:00:00Z" },
        { provider: "bok_ecos", series_code: "BOK_KTB_3Y_DAILY", region_key: "national", period_label: "2026-12-22", value: 3.475, fetched_at: "2026-12-23T00:00:00Z" },
      ],
      myMoneyImpact: myMoney,
    });
    const pack = buildFactPackFromRows({
      id: "pack-bp",
      mode: "live",
      cutoffIso: CUTOFF,
      region: "bundang",
      newsRows: [
        { id: "s1", title: "불 꺼진 상가들… 세종 한솔동 공실률 22.8%", published_at: "2026-12-22T00:00:00Z", regions: ["all"] },
        { id: "n1", title: "판교 오피스 수요 회복, 사옥 임차 문의 증가", published_at: "2026-12-22T00:00:00Z", regions: ["bundang_pangyo"] },
      ],
      extraSources: anchors.sources,
      extraFacts: anchors.facts,
    });
    const ranked = rankAndSelectTopics(buildTopicCandidatesFromPack(pack, "bundang"), { targetCount: 10 });
    const weekly = selectCadenceBlueprintFacts(ranked.selected, "weekly", "bundang");
    expect(weekly[0].leadFact.region).toBe("bundang");
    expect(weekly[0].leadFact.id).toBe("fact-news-n1"); // News-First: fresh regional news leads over stale Oct TX anchor
    expect(weekly.some((c) => c.leadFact.region === "provincial")).toBe(false);
  });
});

describe("P2-4: G11_REGIONAL_LEAD_MISMATCH & passive hedging review", () => {
  it("blocks bundang edition with Sejong cover title", () => {
    const draft = makeDraft(
      "bundang",
      "세종 상가 공실률 22.8% 경고",
      "세종시 한솔동 상가 공실률이 22.8%로 집계되었습니다.",
    );
    const report = evaluateGateG11(draft, makePack());
    expect(report.status).toBe("BLOCK");
    expect(report.findings.some((f) => f.code === "G11_REGIONAL_LEAD_MISMATCH")).toBe(true);
  });

  it("passes bundang edition featuring Pangyo/Bundang with BLUF briefings", () => {
    const draft = makeDraft(
      "bundang",
      "판교 오피스 공실률 4.10% · 분당역세권 0.60%",
      "한국부동산원 2026년 3분기 분기 통계 비교 기준 판교 오피스 공실률은 4.10%입니다.",
    );
    const report = evaluateGateG11(draft, makePack());
    expect(report.status).toBe("PASS");
    expect(report.blockCount).toBe(0);
  });

  it("flags passive textbook briefing with REVIEW (not BLOCK)", () => {
    const draft = makeDraft(
      "bundang",
      "판교 오피스 공실률 4.10% vs 분당 0.60%",
      "한국부동산원 2026년 3분기 분기 통계 비교 기준 판교 오피스 공실률은 4.10%입니다.",
      [
        "세종 사례는 입점 현황을 함께 볼 필요성을 보여줍니다.",
        "임차인의 매출 상황도 살펴볼 지점입니다.",
        "매입가 100억 원 기준 월 이자는 2,275만 원입니다.",
      ],
    );
    const report = evaluateGateG11(draft, makePack());
    expect(report.status).toBe("REVIEW");
    expect(report.blockCount).toBe(0);
    expect(report.findings.some((f) => f.code === "G11_PASSIVE_TEXTBOOK_BRIEFING")).toBe(true);
  });
});

describe("P3 Polish: provincial hard-ban, calm-day finance context, tone coercion", () => {
  it("excludes provincial Sejong news from all 4 slots for bundang even when filling slot #4", () => {
    const myMoney = computeMyMoneyImpact({ annualRatePct: 4.55, ltvRatio: 0.6, rtiTarget: 1.5 });
    const anchors = buildRegionalAnchorFacts({
      regionKey: "bundang",
      cadence: "weekly",
      cutoffIso: CUTOFF,
      txRows: [
        { id: "t1", district: "성남시 분당구", dong: "궁내동", sigungu_code: "41135", transaction_date: "2026-10-01", transaction_price: 7_300_000_000, land_area: 400 },
      ],
      macroRows: [
        { provider: "reb_rone", series_code: "RONE_OFFICE_VACANCY", region_key: "bundang_pangyo", period_label: "2026 Q3", value: 4.1, fetched_at: "2026-12-23T00:00:00Z" },
        { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "bundang_pangyo", period_label: "2026 Q3", value: 0.6, fetched_at: "2026-12-23T00:00:00Z" },
        { provider: "bok_ecos", series_code: "BOK_KTB_3Y_DAILY", region_key: "national", period_label: "2026-12-22", value: 3.475, fetched_at: "2026-12-23T00:00:00Z" },
      ],
      myMoneyImpact: myMoney,
    });
    const pack = buildFactPackFromRows({
      id: "pack-p3-bundang",
      mode: "live",
      cutoffIso: CUTOFF,
      region: "bundang",
      newsRows: [
        { id: "s1", title: "불 꺼진 상가들… 세종 한솔동 공실률 22.8%", published_at: "2026-12-22T00:00:00Z", regions: ["all"] },
      ],
      extraSources: anchors.sources,
      extraFacts: anchors.facts,
    });
    const ranked = rankAndSelectTopics(buildTopicCandidatesFromPack(pack, "bundang"), { targetCount: 10 });
    const weekly = selectCadenceBlueprintFacts(ranked.selected, "weekly", "bundang");
    expect(weekly.length).toBe(3); // anchors only; provincial Sejong NOT pulled into slot #4
    expect(weekly.some((c) => c.leadFact.region === "provincial")).toBe(false);
  });

  it("sets regional_anchor_finance comparisonMode to context when |ktbDeltaBp| < 5 and lead when >= 5", () => {
    const myMoney = computeMyMoneyImpact({ annualRatePct: 4.55, ltvRatio: 0.6, rtiTarget: 1.5 });
    const calm = buildRegionalAnchorFacts({
      regionKey: "gbd",
      cadence: "daily",
      cutoffIso: CUTOFF,
      txRows: [],
      macroRows: [
        { provider: "bok_ecos", series_code: "BOK_KTB_3Y_DAILY", region_key: "national", period_label: "2026-12-22", value: 3.475, fetched_at: CUTOFF },
        { provider: "bok_ecos", series_code: "BOK_KTB_3Y_DAILY", region_key: "national", period_label: "2026-12-19", value: 3.49, fetched_at: CUTOFF },
      ],
      myMoneyImpact: myMoney,
    });
    expect(calm.facts.find((f) => f.asset === "regional_anchor_finance")?.comparisonMode).toBe("context");

    const volatile = buildRegionalAnchorFacts({
      regionKey: "gbd",
      cadence: "daily",
      cutoffIso: CUTOFF,
      txRows: [],
      macroRows: [
        { provider: "bok_ecos", series_code: "BOK_KTB_3Y_DAILY", region_key: "national", period_label: "2026-12-22", value: 3.55, fetched_at: CUTOFF },
        { provider: "bok_ecos", series_code: "BOK_KTB_3Y_DAILY", region_key: "national", period_label: "2026-12-19", value: 3.48, fetched_at: CUTOFF },
      ],
      myMoneyImpact: myMoney,
    });
    expect(volatile.facts.find((f) => f.asset === "regional_anchor_finance")?.comparisonMode).toBe("lead");
  });

  it("normalizes LLM tone synonyms safely without throwing ZodError", () => {
    expect(kpiToneSchema.parse("warm")).toBe("red");
    expect(kpiToneSchema.parse("positive")).toBe("green");
    expect(kpiToneSchema.parse("accent")).toBe("blue");
    expect(kpiToneSchema.parse("unknown_xyz")).toBe("neutral");
    expect(memoToneSchema.parse("gold")).toBe("amber");
    expect(memoToneSchema.parse("invalid_tone")).toBe("sky");
  });
});
