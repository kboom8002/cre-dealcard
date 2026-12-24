import { describe, expect, it } from "vitest";
import { aggregateLedgerWindow, resolveTxSigunguCode, type TrendRawTransaction } from "@/domain/trends/tx-ledger";
import { buildCompactRegionalFactSheet, buildLiveTrendAnalyses, resolveDynamicTxWindows } from "@/domain/trends/analysis-engine";
import { buildRentalRowsFromRoneMacro, detectTrendMarketSignals } from "@/domain/trends/unified-market-snapshot";
import { composePbKakaoBrief, composeTrendBrokerComment, composeTrendV115Card } from "@/domain/trends/asset-composer";
import { isHighValueCreNews } from "@/domain/magazine/v11/v11-live-batch";
import { isCreRelevantArticle } from "@/domain/magazine/news-channels";

describe("Market Trends v2.0 & Newsletter v11.5 Unified Synergy", () => {
  it("resolves sigungu_code via 3-tier fallback (sigungu_code -> raw_data.sigunguCode -> district)", () => {
    expect(resolveTxSigunguCode({ sigungu_code: "11680", district: "서초구" })).toBe("11680");
    expect(
      resolveTxSigunguCode({
        sigungu_code: null,
        district: "마포구",
        raw_data: { sigunguCode: "11440" },
      }),
    ).toBe("11440");
    expect(resolveTxSigunguCode({ sigungu_code: null, district: "성남시 분당구" })).toBe("41135");
    expect(resolveTxSigunguCode({ sigungu_code: "", district: "영등포구" })).toBe("11560");
  });

  it("computes dual land/GFA unit prices, corporate buyer ratio, and avoids provisional -100% collapse in settled_30d", () => {
    const asOfIso = "2026-12-24T00:00:00.000Z";
    const win = resolveDynamicTxWindows({
      windowMode: "settled_30d",
      asOfIso,
      txRows: [],
      hasExplicitAsOf: true,
    });
    expect(win.current.label).toBe("확정 30일");
    expect(win.previous.label).toBe("직전 30일");
    expect(win.provisionalWindow?.label).toBe("최근 30일(속보)");

    const rows: TrendRawTransaction[] = [
      // Previous settled window (D-90..D-61: 2026-09-25..2026-10-24)
      {
        sigungu_code: null,
        district: "강남구",
        dong: "역삼동",
        transaction_date: "2026-10-05",
        transaction_price: 10_000_000_000,
        land_area: 330.58, // 100py -> 1.0억/평
        building_area: 991.74, // 300py
        building_type: "일반",
        raw_data: { buyerGbn: "법인" },
      },
      // Current settled window (D-60..D-31: 2026-10-25..2026-11-23)
      {
        sigungu_code: null,
        district: "강남구",
        dong: "신사동",
        transaction_date: "2026-11-05",
        transaction_price: 15_000_000_000,
        land_area: 330.58, // 100py -> 1.5억/평
        building_area: 991.74,
        building_type: "일반",
        raw_data: { buyerGbn: "법인" },
      },
      {
        sigungu_code: "11680",
        district: "강남구",
        dong: "논현동",
        transaction_date: "2026-11-10",
        transaction_price: 12_000_000_000,
        land_area: 330.58, // 100py -> 1.2억/평
        building_area: 991.74,
        building_type: "일반",
        raw_data: { buyerGbn: "개인" },
      },
      {
        sigungu_code: "11680",
        district: "강남구",
        dong: "청담동",
        transaction_date: "2026-11-15",
        transaction_price: 18_000_000_000,
        land_area: 330.58, // 100py -> 1.8억/평
        building_area: 991.74,
        building_type: "일반",
        raw_data: { buyerGbn: "법인" },
      },
    ];

    const agg = aggregateLedgerWindow({
      rows,
      codeSet: ["11680", "11650"],
      population: "whole_ge5",
      start: win.current.start,
      endExclusive: win.current.endExclusive,
      completeness: "complete",
    });
    expect(agg.count).toBe(3);
    expect(agg.landAreaValidCount).toBe(3);
    expect(agg.corpBuyerCount).toBe(2);
    expect(agg.buyerKnownCount).toBe(3);
    expect(agg.corpBuyerRatioPct).toBe(67);

    const details = buildLiveTrendAnalyses({
      regionKey: "gbd",
      asOfIso,
      windowMode: "settled_30d",
      transactionsOverride: rows,
      syntheticFallbackAllowed: false,
      macroRows: [
        { series_code: "BOK_CORP_LOAN_NEW", period_label: "2026-10", value: 4.35 },
        { series_code: "BOK_BASE_RATE", period_label: "2026-10", value: 2.5 },
        { series_code: "BOK_KTB_3Y_DAILY", period_label: "2026-12-22", value: 3.12 },
        { series_code: "BOK_CORP_BOND_AA3Y_DAILY", period_label: "2026-12-22", value: 3.65 },
      ],
      rentalRows: [{ region: "gbd", quarter: "2026-Q3", vacancy_rate: 5.38, rental_index: 104.2 }],
      seoulRentalRows: [{ region: "seoul", quarter: "2026-Q3", vacancy_rate: 8.15, rental_index: 102.0 }],
    });

    const tx = details.find((d) => d.topicKey === "tx_concentration")!;
    const py = details.find((d) => d.topicKey === "price_per_pyeong")!;
    const rate = details.find((d) => d.topicKey === "bok_rates")!;
    const vac = details.find((d) => d.topicKey === "vacancy_compare")!;

    expect(tx.availabilityState).toBe("ready");
    expect(tx.subHeadline).toContain("법인 매수 67%");
    expect(py.availabilityState).toBe("ready");
    expect(py.kpis[0]?.label).toContain("대지 평당가");
    expect(py.kpis[0]?.value).not.toMatch(/0\.\d+억/);
    expect(rate.availabilityState).toBe("ready");
    expect(rate.subHeadline).toContain("국고채 3년");
    expect(rate.subHeadline).toContain("RTI 1.5배");
    expect(vac.availabilityState).toBe("ready");
  });

  it("maps R-ONE macro series across all 8 canonical regions and detects submarket contrast signals", () => {
    const sampleMacro = [
      { provider: "reb_rone", series_code: "RONE_OFFICE_VACANCY", region_key: "seoul", period_label: "2026 Q3", value: 8.9 },
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "seoul", period_label: "2026 Q3", value: 10.1 },
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "gyeonggi", period_label: "2026 Q3", value: 11.2 },
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "gbd_cheongdam", period_label: "2026 Q3", value: 26.4 },
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "gbd_apgujeong", period_label: "2026 Q3", value: 4.87 },
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "seongsu", period_label: "2026 Q3", value: 4.37 },
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "mapo_yongsan", period_label: "2026 Q3", value: 8.39 },
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "cbd_euljiro", period_label: "2026 Q3", value: 20.27 },
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "ybd", period_label: "2026 Q3", value: 5.12 },
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "songpa_gangdong", period_label: "2026 Q3", value: 16.05 },
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "bundang_pangyo", period_label: "2026 Q3", value: 4.1 },
    ];

    for (const region of ["gbd", "seongsu", "mapo", "cbd", "ybd", "songpa", "bundang", "seoul_all"]) {
      const mapped = buildRentalRowsFromRoneMacro(region, sampleMacro);
      expect(mapped.rentalRows.length).toBeGreaterThan(0);
      expect(mapped.seoulRentalRows.length).toBeGreaterThan(0);
    }

    const gbdMapped = buildRentalRowsFromRoneMacro("gbd", sampleMacro);
    const signals = detectTrendMarketSignals({
      regionKey: "gbd",
      transactions: [],
      macroRows: [
        { series_code: "BOK_KTB_3Y_DAILY", period_label: "2026-12-22", value: 3.15 },
        { series_code: "BOK_KTB_3Y_DAILY", period_label: "2026-12-21", value: 3.05 },
      ],
      ronePoints: gbdMapped.ronePoints,
      asOfIso: "2026-12-24T00:00:00.000Z",
    });
    expect(signals.some((s) => s.kind === "vacancy_gap")).toBe(true);
    expect(signals.some((s) => s.kind === "rate_move")).toBe(true);
  });

  it("composes valid v11.5 card assets, natural broker comments, and 3-line Kakao PB brief", () => {
    const details = buildLiveTrendAnalyses({
      regionKey: "gbd",
      asOfIso: "2026-12-24T00:00:00.000Z",
      windowMode: "settled_30d",
      transactionsOverride: [
        {
          sigungu_code: "11680",
          transaction_date: "2026-11-05",
          transaction_price: 15_000_000_000,
          land_area: 330.58,
          building_area: 991.74,
          building_type: "일반",
        },
      ],
      syntheticFallbackAllowed: false,
      macroRows: [
        { series_code: "BOK_CORP_LOAN_NEW", period_label: "2026-10", value: 4.35 },
        { series_code: "BOK_BASE_RATE", period_label: "2026-10", value: 2.5 },
      ],
      rentalRows: [{ region: "gbd", quarter: "2026-Q3", vacancy_rate: 5.38, rental_index: 104.2 }],
      seoulRentalRows: [{ region: "seoul", quarter: "2026-Q3", vacancy_rate: 8.15, rental_index: 102.0 }],
    });

    const card = composeTrendV115Card(details[0]!);
    expect(card.v115?.headlineChunks.length).toBeGreaterThanOrEqual(1);
    expect(card.v115?.kpiItems.length).toBeGreaterThanOrEqual(2);
    expect(card.v115?.sourceRefs?.length).toBeGreaterThanOrEqual(1);

    const comment = composeTrendBrokerComment(details[0]!);
    expect(comment).not.toContain("공공 실거래/시장 DB");

    const brief = composePbKakaoBrief("강남·서초", details);
    expect(brief.length).toBeGreaterThan(50);
    expect(brief).toContain("1)");
    expect(brief).toContain("2)");
    expect(brief).toContain("3)");
    expect(brief).not.toMatch(/010-\d{4}-\d{4}/);

    const sheet = buildCompactRegionalFactSheet(details);
    expect(sheet.pbKakaoBrief).toBe(brief);
    expect(sheet.items[0]?.v115CardAsset?.v115?.kpiItems.length).toBeGreaterThanOrEqual(2);
  });

  it("blocks non-CRE labor dispute headlines including Korail Seoul HQ keyword bypass", () => {
    const korail = {
      title: "코레일 노사 임금 3.5% 인상 합의…서울사옥 앞 농성 해제",
      summary: "철도공사 노사 임금 협상 및 단체협약 잠정 타결",
    };
    expect(isHighValueCreNews(korail)).toBe(false);
    expect(isCreRelevantArticle(korail)).toBe(false);
    expect(isHighValueCreNews({ title: "강남 테헤란로 오피스 빌딩 850억 원 통매각 완료", summary: "평당가 신고가" })).toBe(true);
    expect(isHighValueCreNews({ title: "을지로 중견기업 서울사옥 420억 원 매각 추진", summary: "CBD 오피스 거래" })).toBe(true);
  });

  it("formats positive tx delta with '+' sign and marks zero settled_30d deals as no_data", () => {
    const asOfIso = "2026-12-24T00:00:00.000Z";
    const positiveRows: TrendRawTransaction[] = [
      { sigungu_code: "11440", transaction_date: "2026-10-05", transaction_price: 5_000_000_000, building_type: "일반" },
      { sigungu_code: "11440", transaction_date: "2026-11-05", transaction_price: 13_235_000_000, building_type: "일반" },
    ];
    const posDetails = buildLiveTrendAnalyses({
      regionKey: "mapo",
      asOfIso,
      windowMode: "settled_30d",
      transactionsOverride: positiveRows,
      syntheticFallbackAllowed: false,
    });
    const posTx = posDetails.find((d) => d.topicKey === "tx_concentration")!;
    expect(posTx.kpis[0]?.deltaText).toContain("+164.7%");

    const zeroCurrentRows: TrendRawTransaction[] = [
      { sigungu_code: "11710", transaction_date: "2026-10-05", transaction_price: 8_000_000_000, building_type: "일반" },
    ];
    const zeroDetails = buildLiveTrendAnalyses({
      regionKey: "songpa",
      asOfIso,
      windowMode: "settled_30d",
      transactionsOverride: zeroCurrentRows,
      syntheticFallbackAllowed: false,
    });
    const zeroTx = zeroDetails.find((d) => d.topicKey === "tx_concentration")!;
    expect(zeroTx.availabilityState).toBe("no_data");
    expect(zeroTx.kpis[0]?.value).toBe("거래 없음");
  });
});
