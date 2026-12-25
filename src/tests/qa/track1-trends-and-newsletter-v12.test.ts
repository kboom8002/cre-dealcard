import { describe, expect, it } from "vitest";
import {
  buildCompactRegionalFactSheet,
  buildEightTrendAnalyses,
  buildLiveTrendAnalyses,
  resolveDynamicTxWindows,
} from "@/domain/trends/analysis-engine";
import type { TrendRawTransaction } from "@/domain/trends/tx-ledger";
import { formatKoreanWonShort } from "@/domain/magazine/v11/fact-pack-builder";
import { normalizeKoreanNumberCommas } from "@/domain/magazine/v11/whole-edition-writer";
import { evaluateGateG11 } from "@/domain/magazine/v11/gate-g11-editorial-honesty";
import { buildMobileLead60CharHook } from "@/domain/magazine/editorial-copy-contract";
import { compressKoreanTitle, trimPreservingAtomicNumbers } from "@/domain/magazine/issue-clustering";
import { formatPriceKo } from "@/lib/magazine/view-helpers";
import type { DraftV115, FactPackV11 } from "@/domain/magazine/v11/types";

function makePack(): FactPackV11 {
  return {
    id: "p-track1",
    mode: "fixture",
    cutoff: "2026-12-23T12:00:00.000Z",
    packHash: "hash1",
    sources: [],
    facts: [],
    rules: [],
  };
}

function makeDraft(overrides: Partial<DraftV115> = {}): DraftV115 {
  return {
    cadence: "weekly",
    packHash: "hash1",
    audience: "buyer",
    region: "seongsu",
    period: ["2026-12-16", "2026-12-23"],
    factTable: [],
    cover: {
      title: { text: "성수 공실률 4.37%, 협상 구간 진입", slots: [], claims: [] },
      lead: { text: "실거래와 금리, 상권을 종합했습니다.", slots: [], claims: [] },
    },
    briefing: [
      { text: "성수 통건물 실거래 합계는 2,250억 9,000만 원으로 선별 매수가 이어졌습니다.", slots: [], claims: [] },
      { text: "대환 시 연 4.55% 기준 월 이자 부담을 먼저 비교해야 합니다.", slots: [], claims: [] },
      { text: "저층 상가와 상층 오피스 임대 조건을 분리해 실사하는 편이 유리합니다.", slots: [], claims: [] },
    ],
    cards: [
      {
        id: "c1",
        eventId: "ev1",
        leadFactId: "f1",
        memoTone: "sky",
        headline: { text: "성수 중대형 상가 공실 안정", slots: [], claims: [] },
        strip: [],
        kpiItems: [{ text: "공실률 4.37%", tone: "green", factIds: ["f1"] }],
        zoneA: { text: "한국부동산원 2026년 3분기 통계 비교 결과 성수 공실률은 4.37%였습니다.", slots: [], claims: [] },
        zoneB: { text: "저층 임차 갱신 시 주변 호가를 확인하세요.", slots: [], claims: [] },
        pointLabel: "매수 포인트",
        notes: [],
        sourceRefs: [],
      },
    ],
    charts: [],
    l3: [],
    sourceRefs: [],
    teaser: {
      title: { text: "성수 공실률 4.37%, 협상 구간 진입", slots: [], claims: [] },
      bullets: [{ text: "실거래 2,250억 9,000만 원 및 금리 여력 점검", slots: [], claims: [] }],
    },
    ...overrides,
  };
}

describe("Track 1 — Market Trends 4-Pillar Live Rolling Truth Engine", () => {
  const decTxs: TrendRawTransaction[] = [
    { id: "d1", sigungu_code: "11200", transaction_date: "2026-12-03", transaction_price: 9_000_000_000, building_area: 500, building_type: "일반" },
    { id: "d2", sigungu_code: "11200", transaction_date: "2026-12-10", transaction_price: 11_000_000_000, building_area: 600, building_type: "일반" },
    { id: "d3", sigungu_code: "11200", transaction_date: "2026-12-17", transaction_price: 7_500_000_000, building_area: 450, building_type: "일반" },
    { id: "d4", sigungu_code: "11200", transaction_date: "2026-12-20", transaction_price: 12_000_000_000, building_area: 700, building_type: "일반", cdeal_type: "O" },
    { id: "p1", sigungu_code: "11200", transaction_date: "2026-11-05", transaction_price: 8_000_000_000, building_area: 480, building_type: "일반" },
    { id: "p2", sigungu_code: "11200", transaction_date: "2026-11-12", transaction_price: 10_000_000_000, building_area: 550, building_type: "일반" },
    { id: "p3", sigungu_code: "11200", transaction_date: "2026-11-18", transaction_price: 6_500_000_000, building_area: 420, building_type: "일반" },
  ];

  it("computes rolling 30d window anchored to KST asOf without hardcoded 2026-10 dates", () => {
    const plan = resolveDynamicTxWindows({
      windowMode: "rolling_30d",
      asOfIso: "2026-12-23T12:00:00+09:00",
      txRows: decTxs,
      hasExplicitAsOf: true,
    });
    expect(plan.current.start).toBe("2026-11-24");
    expect(plan.current.endExclusive).toBe("2026-12-24");
    expect(plan.current.label).toBe("최근 30일");
    expect(plan.current.defaultCompleteness).toBe("provisional");
    expect(plan.previous.start).toBe("2026-10-25");
    expect(plan.previous.endExclusive).toBe("2026-11-24");
    expect(plan.previous.label).toBe("직전 30일");
  });

  it("returns strictly 4 live-DB truth pillars and purges static #5~#8 topics", () => {
    const details = buildLiveTrendAnalyses({
      regionKey: "seongsu",
      transactionsOverride: decTxs,
      macroRows: [
        { series_code: "BOK_CORP_LOAN_NEW", period_label: "202611", value: 4.55 },
        { series_code: "BOK_CORP_LOAN_NEW", period_label: "202610", value: 4.49 },
        { series_code: "BOK_BASE_RATE", period_label: "202611", value: 3.0 },
        { series_code: "KTB_3Y", period_label: "20261222", value: 3.12 },
      ],
      rentalRows: [{ region: "seongsu", quarter: "2026Q3", vacancy_rate: 4.37, rental_index: 103.1 }],
      seoulRentalRows: [{ region: "seoul", quarter: "2026Q3", vacancy_rate: 8.95, rental_index: 101.2 }],
      asOfIso: "2026-12-23T12:00:00+09:00",
      windowMode: "rolling_30d",
      syntheticFallbackAllowed: false,
    });

    expect(details.map((d) => d.topicKey)).toEqual([
      "tx_concentration",
      "price_per_pyeong",
      "bok_rates",
      "vacancy_compare",
    ]);
    // Alias returns identical 4 pillars
    expect(buildEightTrendAnalyses({ regionKey: "gbd" })).toHaveLength(4);

    const blob = JSON.stringify(details);
    expect(blob).not.toContain("2026-10-01");
    expect(blob).not.toContain("2026-10-31");
    expect(details[0]!.periodLabel).toBe("최근 30일");
    expect(details[1]!.periodLabel).toBe("최근 30일");
    expect(blob).not.toContain("11조 7,427억");
    expect(blob).not.toContain("8건 → 7건");
    expect(blob).not.toContain("심의 완료 2건");
    expect(blob).not.toContain("+0.16%");

    // Pillar 1 notes actual cancelled row excluded from cdeal_type
    expect(details[0]!.subHeadline).toContain("계약 해제 1건 자동 제외");
    // Pillar 3 includes KTB_3Y and 100억 LTV 60% monthly interest (60억 * 4.55% / 12 = 2,275만 원)
    expect(details[2]!.subHeadline).toContain("2,275만 원");
    expect(details[2]!.subHeadline).toContain("국고채 3년 연 3.12%");
    // Pillar 4 uses dynamic quarter, DB Seoul avg, and live rental_index
    expect(details[3]!.headline).toContain("2026년 3분기");
    expect(details[3]!.headline).toContain("8.95%");
    expect(details[3]!.subHeadline).toContain("103.10");

    const sheet = buildCompactRegionalFactSheet(details);
    expect(sheet.items).toHaveLength(4);
    expect(sheet.synthetic).toBe(false);
  });

  it("reports honest delayed/withheld state for R-ONE vacancy when DB rows are absent", () => {
    const details = buildLiveTrendAnalyses({
      regionKey: "seongsu",
      transactionsOverride: [],
      macroRows: [],
      rentalRows: [],
      seoulRentalRows: [],
      asOfIso: "2026-12-23T12:00:00+09:00",
      windowMode: "rolling_30d",
      syntheticFallbackAllowed: false,
    });
    expect(details[0]!.availabilityState).toBe("no_data");
    expect(details[2]!.availabilityState).toBe("delayed");
    expect(details[3]!.availabilityState).toBe("delayed");
    expect(details[3]!.state).toBe("withheld");
    expect(details[3]!.reasonCodes).toContain("UPSTREAM_RONE_MISSING");
    expect(JSON.stringify(details[3])).not.toContain("4.37");
    expect(JSON.stringify(details[3])).not.toContain("9.9");
  });
});

describe("Track 1 — Newsletter v11.5 Korean Money, Zero-Echo & Atomic Hook Guards", () => {
  it("formats Korean CRE amounts with thousand commas and 만 원 under 1억 across all sibling paths", () => {
    expect(formatKoreanWonShort(BigInt(225_090_000_000))).toBe("2,250억 9,000만 원");
    expect(formatKoreanWonShort(BigInt(54_000_000))).toBe("5,400만 원");
    expect(formatKoreanWonShort(BigInt(306_600_000_000))).toBe("3,066억 원");

    expect(formatPriceKo(225_090_000_000)).toBe("2,250억 9,000만");
    expect(formatPriceKo(120_000_000_000)).toBe("1,200억");
    expect(formatPriceKo(610_000_000)).toBe("6.1억");
    expect(formatPriceKo(54_000_000)).toBe("5,400만");

    expect(
      normalizeKoreanNumberCommas("평당 0.54억 원(0.5억), 총 2250.9억 원, 2026년 3066억 원"),
    ).toBe("평당 5,400만 원(5,000만), 총 2,250억 9,000만 원, 2026년 3,066억 원");
  });

  it("enforces G11_KOREAN_MONEY_FORMAT and G11_CROSS_SLOT_STAT_ECHO in evaluateGateG11", () => {
    const clean = evaluateGateG11(makeDraft(), makePack());
    expect(clean.blockCount).toBe(0);

    const badMoney = evaluateGateG11(
      makeDraft({
        briefing: [
          { text: "평당 0.54억 원과 2250.9억 원 표기가 섞였습니다.", slots: [], claims: [] },
          { text: "대출 조건을 확인하세요.", slots: [], claims: [] },
          { text: "임차 갱신 여부를 점검하세요.", slots: [], claims: [] },
        ],
      }),
      makePack(),
    );
    expect(badMoney.findings.filter((f) => f.code === "G11_KOREAN_MONEY_FORMAT")).toHaveLength(3);

    const fourSlotEcho = evaluateGateG11(
      makeDraft({
        cover: {
          title: { text: "성수 공실률 4.37% 최저치", slots: [], claims: [] },
          lead: { text: "성수 시장을 점검했습니다.", slots: [], claims: [] },
        },
        briefing: [
          { text: "성수 공실률 4.37%가 유지됐습니다.", slots: [], claims: [] },
          { text: "대환 금리 조건을 먼저 보세요.", slots: [], claims: [] },
          { text: "협상 기준을 점검하세요.", slots: [], claims: [] },
        ],
        cards: [
          {
            id: "c1",
            eventId: "ev1",
            leadFactId: "f1",
            memoTone: "sky",
            headline: { text: "성수 공실률 4.37% 방어력", slots: [], claims: [] },
            strip: [],
            kpiItems: [{ text: "공실률 4.37%", tone: "green", factIds: ["f1"] }],
            zoneA: { text: "한국부동산원 2026년 3분기 통계 비교 성수 공실률 4.37%였습니다.", slots: [], claims: [] },
            zoneB: { text: "1층과 상층부를 나눠 확인하세요.", slots: [], claims: [] },
            pointLabel: "매수 포인트",
            notes: [],
            sourceRefs: [],
          },
        ],
      }),
      makePack(),
    );
    expect(
      fourSlotEcho.findings.some((f) => f.code === "G11_CROSS_SLOT_STAT_ECHO" && f.severity === "BLOCK"),
    ).toBe(true);
  });

  it("never truncates decimals or units mid-number in 28-char / 58-char Kakao hooks", () => {
    const trimmed = trimPreservingAtomicNumbers("강남 상가 공실률 4.37% 하락세", 13);
    expect(trimmed).not.toContain("4.3");
    expect(trimmed).not.toContain("4.");
    expect(trimmed).toBe("강남 상가 공실률");

    const h1 = buildMobileLead60CharHook({
      headline: "강남·홍대 상권 공실률 격차 21.53%p 확대 주의",
      maxChars: 28,
    });
    expect(h1).toContain("21.53%p");
    expect(h1).not.toContain("21.5%");
    expect(h1).not.toMatch(/(?<!\d\.)53%p/);
    expect(h1).not.toMatch(/\d+\.$/);

    const h2 = compressKoreanTitle("성수동 통건물 실거래 합계 2,250.9억 원 돌파 안내", 20);
    expect(h2).not.toContain("2,250.");
    expect(h2).not.toMatch(/\d+\.$/);
  });
});
