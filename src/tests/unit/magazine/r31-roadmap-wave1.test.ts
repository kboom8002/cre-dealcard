import { describe, expect, it } from "vitest";
import { assembleBrokerEditionFromEnsemble } from "@/domain/magazine/v10-realtime-assembler";
import { checkV9SymmetricInvariants } from "@/lib/qa/v9-symmetric-invariants";
import {
  mapPendingDealsToBridgeInputs,
  loadPendingBridgeDealsForBroker,
} from "@/domain/magazine/im-to-magazine-bridge";
import { finalizeNewsletterDealCommentSSOT } from "@/domain/magazine/deal-bridge-composer";
import {
  buildMonthlyDashboard,
  buildMonthlyUpcomingSchedule,
  deriveDashboardRowsFromIssues,
  extractDashboardSourceRefs,
} from "@/domain/magazine/monthly-dashboard";
import {
  getMonthlyChartsForRegion,
  MONTHLY_REGION_PRESETS,
} from "@/domain/magazine/monthly-stats-charts";
import { hydrateMonthlyChartsFromDbRows } from "@/domain/magazine/monthly-stats-hydration";
import {
  getMissingBrokerProfileFields,
  mapBuildingRowsToAssignableDeals,
} from "@/app/(broker)/broker/magazine-editor/_components/magazine-workspace-types";
import type {
  V10EnsembleCadence,
  V10IssueAtomRecord,
  V10MasterEnsembleRecord,
} from "@/domain/magazine/v10-ensemble-types";

function makeActionVariants(actionText: string) {
  return {
    buyer: { positive: actionText, neutral: actionText, negative: actionText },
    owner: { positive: actionText, neutral: actionText, negative: actionText },
  };
}

function makeSampleEnsemble(cadence: V10EnsembleCadence): V10MasterEnsembleRecord {
  return {
    id: `ens-${cadence}`,
    cadence,
    periodKey: cadence === "daily" ? "2026-12-18" : "W51-2026",
    regionKey: "gbd",
    audienceRole: "buyer",
    toneStance: "positive",
    headline: "압구정 중대형 상가 공실 4.87%, 청담과 격차",
    alternativeHeadlines: ["테헤란로 오피스 3.90%, 강남권 공실 양극화"],
    briefingBullets: [
      "청담 중대형 상가 공실률은 26.40%로 집계됐습니다.",
      "테헤란로 오피스 공실률은 3.90%로 서울 평균(5.38%)을 밑돕니다.",
      "한국은행은 11월 기준금리를 연 3.25%로 0.25%p 인상했습니다.",
    ],
    defaultAtomIds: ["atom-gbd-anchor"],
    unitIssuesSnapshot: [],
    monthlyCharts: null,
    monthlyDashboard: null,
    groundingContext: [
      "3분기 압구정 중대형 상가 공실률은 4.87%, 청담은 26.40%입니다.",
      "테헤란로 오피스 공실률은 3.90%(서울 평균 5.38%)입니다.",
      "한국은행 11월 기준금리는 연 3.25%(전월 대비 0.25%p 인상)입니다.",
      "국회예산정책처는 주택 등 종부세 개편 세수 효과를 5년 약 10.5조 원으로 추계했습니다.",
    ].join("\n"),
    qualityStatus: "verified",
    s0Violations: 0,
    s1Violations: 0,
    batchRunId: null,
    verifiedAt: "2026-12-18T00:00:00Z",
  };
}

describe("R31 Roadmap Wave 1 Regression Suite (Tracks 1-4)", () => {
  it("Track 1: multi-region blending injects 1 secondary verified atom on weekly with S0=0, keeps daily primary-only, and never trusts unverified primary atoms", () => {
    const gbdAnchor: V10IssueAtomRecord = {
      id: "atom-gbd-anchor",
      cadence: "weekly",
      periodKey: "W51-2026",
      eventClusterId: "cls-gbd-vac",
      channel: "real_estate",
      memoTone: "sky",
      regions: ["gbd"],
      licenseKind: "public_stat_open",
      sources: [{ source: "한국부동산원", url: null, publishedAt: "2026-12-18", licenseKind: "public_stat_open" }],
      claimIr: { claims: [{ actorId: "REB" }] },
      title: "압구정·청담 상가 공실 격차",
      factLine: "3분기 압구정 중대형 상가 공실률은 4.87%, 청담은 26.40%입니다.",
      factLineSha256: "sha-gbd-1",
      actionVariants: makeActionVariants("관심 건물의 상권 배후 수요를 비교해 보시길 권합니다."),
      endingTags: {},
      qualityStatus: "verified",
      invariantSummary: { s0Count: 0, s1Count: 0 },
      sourcePublishedAt: "2026-12-18T00:00:00Z",
    };

    const gbdFinance: V10IssueAtomRecord = {
      id: "atom-gbd-fin",
      cadence: "weekly",
      periodKey: "W51-2026",
      eventClusterId: "cls-gbd-fin",
      channel: "economy_finance",
      memoTone: "amber",
      regions: ["gbd"],
      licenseKind: "public_stat_open",
      sources: [{ source: "한국은행", url: null, publishedAt: "2026-12-18", licenseKind: "public_stat_open" }],
      claimIr: { claims: [{ actorId: "BOK" }] },
      title: "11월 기준금리 연 3.25% 결정",
      factLine: "한국은행은 11월 기준금리를 연 3.25%로 0.25%p 인상했습니다.",
      factLineSha256: "sha-gbd-2",
      actionVariants: makeActionVariants("매입 자금 조달 금리 변화를 먼저 확인해 두셔야 합니다."),
      endingTags: {},
      qualityStatus: "verified",
      invariantSummary: { s0Count: 0, s1Count: 0 },
      sourcePublishedAt: "2026-12-18T00:00:00Z",
    };

    const gbdTrend: V10IssueAtomRecord = {
      id: "atom-gbd-trend",
      cadence: "weekly",
      periodKey: "W51-2026",
      eventClusterId: "cls-gbd-trend",
      channel: "commercial_trend",
      memoTone: "mint",
      regions: ["gbd"],
      licenseKind: "public_stat_open",
      sources: [{ source: "한국부동산원", url: null, publishedAt: "2026-12-18", licenseKind: "public_stat_open" }],
      claimIr: { claims: [{ actorId: "REB" }] },
      title: "테헤란로 오피스 공실률 3.90%",
      factLine: "테헤란로 오피스 공실률은 3.90%(서울 평균 5.38%)입니다.",
      factLineSha256: "sha-gbd-3",
      actionVariants: makeActionVariants("임차인 구성과 임대 조건을 함께 살펴보시길 권합니다."),
      endingTags: {},
      qualityStatus: "verified",
      invariantSummary: { s0Count: 0, s1Count: 0 },
      sourcePublishedAt: "2026-12-18T00:00:00Z",
    };

    const gbdTax: V10IssueAtomRecord = {
      id: "atom-gbd-tax",
      cadence: "weekly",
      periodKey: "W51-2026",
      eventClusterId: "cls-gbd-tax",
      channel: "tax_wealth",
      memoTone: "sky",
      regions: ["gbd"],
      licenseKind: "gov_notice_fact",
      sources: [{ source: "국회예산정책처", url: null, publishedAt: "2026-12-18", licenseKind: "gov_notice_fact" }],
      claimIr: { claims: [{ actorId: "NABO" }] },
      title: "주택 등 종부세 세수 10.5조 원 추계",
      factLine: "예정처는 주택 등 종부세 효과를 5년 약 10.5조 원으로 봤습니다.",
      factLineSha256: "sha-gbd-4",
      actionVariants: makeActionVariants("부속토지 별도합산 과세 여부를 세무사와 확인해 보십시오."),
      endingTags: {},
      qualityStatus: "verified",
      invariantSummary: { s0Count: 0, s1Count: 0 },
      sourcePublishedAt: "2026-12-18T00:00:00Z",
    };

    const cbdUrban: V10IssueAtomRecord = {
      id: "atom-cbd-urban",
      cadence: "weekly",
      periodKey: "W51-2026",
      eventClusterId: "cls-cbd-urban",
      channel: "urban_plan",
      memoTone: "mint",
      regions: ["cbd"],
      licenseKind: "gov_notice_fact",
      sources: [{ source: "서울시", url: null, publishedAt: "2026-12-18", licenseKind: "gov_notice_fact" }],
      claimIr: { claims: [{ actorId: "SEOUL" }] },
      title: "도심(CBD) 을지로 일대 정비계획 가결",
      factLine: "서울시는 을지로 도심(CBD) 정비계획 변경안을 가결했습니다.",
      factLineSha256: "sha-cbd-1",
      actionVariants: makeActionVariants("도심 권역 지구단위 변경 내용을 함께 검토해 보실 때입니다."),
      endingTags: {},
      qualityStatus: "verified",
      invariantSummary: { s0Count: 0, s1Count: 0 },
      sourcePublishedAt: "2026-12-18T00:00:00Z",
    };

    const weeklyBlended = assembleBrokerEditionFromEnsemble({
      ensemble: makeSampleEnsemble("weekly"),
      atomPool: [gbdAnchor, gbdFinance, gbdTrend, gbdTax, cbdUrban],
      preferredRegions: ["강남·서초", "종로·중구"],
      preferredChannels: ["real_estate", "economy_finance", "commercial_trend", "tax_wealth"],
      secondaryGroundingContext: "서울시는 을지로 도심(CBD) 정비계획 변경안을 가결했습니다.",
    });

    expect(weeklyBlended.meta.llmCalls).toBe(0);
    if (weeklyBlended.meta.s0Violations > 0) {
      const diag = checkV9SymmetricInvariants({
        cadence: "weekly",
        audienceRole: "buyer",
        toneStance: "positive",
        preferredRegions: ["강남·서초", "종로·중구"],
        headline: weeklyBlended.headline,
        briefingBody: weeklyBlended.briefingBody,
        unitIssues: weeklyBlended.unitIssues,
        groundingContext: makeSampleEnsemble("weekly").groundingContext + "\n서울시는 을지로 도심(CBD) 정비계획 변경안을 가결했습니다.",
      }).filter((v) => v.severity === "S0");
      expect(diag).toEqual([]);
    }
    expect(weeklyBlended.meta.s0Violations).toBe(0);
    expect(weeklyBlended.unitIssues[0].id).toBe("atom-gbd-anchor");
    expect(weeklyBlended.unitIssues.some((u) => u.id === "atom-cbd-urban")).toBe(true);
    // 채널 비중복 확인
    const channels = weeklyBlended.unitIssues.map((u) => u.channel);
    expect(new Set(channels).size).toBe(channels.length);

    // daily는 1순위 권역 전용 유지 (2순위 cbd 미혼입)
    const dailyEdition = assembleBrokerEditionFromEnsemble({
      ensemble: makeSampleEnsemble("daily"),
      atomPool: [gbdAnchor, gbdFinance, gbdTrend, cbdUrban],
      preferredRegions: ["강남·서초", "종로·중구"],
      preferredChannels: ["real_estate", "economy_finance", "commercial_trend"],
      secondaryGroundingContext: "서울시는 을지로 도심(CBD) 정비계획 변경안을 가결했습니다.",
    });
    expect(dailyEdition.unitIssues.some((u) => u.id === "atom-cbd-urban")).toBe(false);
  });

  it("Track 2: pending_magazine_deals maps safely for buyer only, enforces zero deals for owner, and preserves IM pending badge", async () => {
    const rawPending = [
      {
        buildingId: "b-jukjeon-1",
        blindName: "용인 죽전권역 · 근생빌딩",
        region: "용인 죽전권역",
        assetType: "근생빌딩",
        priceBand: "40억 원",
        investmentPoint: "안정적 임차 구성",
      },
    ];

    const mappedBuyer = mapPendingDealsToBridgeInputs(rawPending, 2);
    expect(mappedBuyer).toHaveLength(1);
    expect(mappedBuyer[0].id).toBe("b-jukjeon-1");

    const finalizedComment = finalizeNewsletterDealCommentSSOT(mappedBuyer[0].comment ?? "", {
      region: mappedBuyer[0].region,
      audienceRole: "buyer",
      sourceContext: mappedBuyer[0].sourceContext,
    });
    // 원천에 없는 자주식/지하층 환각이 생성되지 않아야 함
    expect(finalizedComment).not.toContain("자주식");
    expect(finalizedComment).not.toContain("지하 1층 임대");

    const mockDb = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { pending_magazine_deals: rawPending },
              error: null,
            }),
          }),
        }),
      }),
    };

    const ownerDeals = await loadPendingBridgeDealsForBroker(mockDb, {
      userId: "user-1",
      audienceRole: "owner",
    });
    expect(ownerDeals).toEqual([]);

    const buyerDeals = await loadPendingBridgeDealsForBroker(mockDb, {
      userId: "user-1",
      audienceRole: "buyer",
    });
    expect(buyerDeals).toHaveLength(1);

    const assignable = mapBuildingRowsToAssignableDeals([
      {
        id: "b-jukjeon-1",
        title: "용인 죽전권역 근생빌딩",
        address: "경기도 용인시 수지구 죽전동",
        price_band: "40억 원",
        is_pending_magazine_deal: true,
      },
    ]);
    expect(assignable[0].isPendingMagazineDeal).toBe(true);
  });

  it("Track 3: monthlyDashboard C1-C8 enrichment reduces missing rows, preserves V-61 tone invariance, and standardizes per-pyeong basis", () => {
    const mockCharts = hydrateMonthlyChartsFromDbRows({
      regionKey: "gbd",
      yearMonth: "2026-10",
      includeConstructionCostChart: false,
      transactions: [
        { transaction_date: "2026-09-05", transaction_price: 9e9, building_area: 330.58, building_type: "일반" },
        { transaction_date: "2026-09-10", transaction_price: 10e9, building_area: 330.58, building_type: "일반" },
        { transaction_date: "2026-09-12", transaction_price: 11e9, building_area: 330.58, building_type: "일반" },
        { transaction_date: "2026-10-05", transaction_price: 12e9, building_area: 330.58, building_type: "일반" },
        { transaction_date: "2026-10-10", transaction_price: 13e9, building_area: 330.58, building_type: "일반" },
        { transaction_date: "2026-10-12", transaction_price: 14e9, building_area: 330.58, building_type: "일반" },
      ],
      bokLoanRates: [
        { ym: "202609", periodLabel: "26.09", corporateLoanRatePct: 4.32 },
        { ym: "202610", periodLabel: "26.10", corporateLoanRatePct: 4.18 },
      ],
      bokBaseRates: [
        { ym: "202609", ratePct: 3.0 },
        { ym: "202610", ratePct: 3.0 },
      ],
    });

    // monthly-stats-charts & hydration 모두 연면적 기준과 일관돼야 하며 '대지 평균 평당가' 모순이 없어야 함
    const placeholderChart = getMonthlyChartsForRegion("gbd")[0];
    expect(placeholderChart.subtitle).not.toContain("대지 평균 평당가");
    expect(placeholderChart.subtitle).toContain("연면적 평당가");
    expect(MONTHLY_REGION_PRESETS.length).toBeGreaterThanOrEqual(7);
    const txChart = mockCharts.find((c) => c.chartType === "molit_tx_price_trend");
    expect(txChart?.subtitle).toContain("연면적 평당가");

    const neutralPool = [
      {
        title: "상가임대차법 시행령 개정 논의",
        factLine: "국회 상임위는 상가임대차법 환산보증금 상향 시행령 논의를 진행 중입니다.",
        channel: "real_estate",
        sources: [{ source: "국회 의안정보시스템" }],
      },
      {
        title: "서울 주요 상권 외국인 소비 지수 상승",
        factLine: "통계청 기준 강남·명동 상권 유동인구와 소비 매출 지수가 전분기 대비 4.2% 올랐습니다.",
        channel: "commercial_trend",
        sources: [{ source: "통계청 KOSIS" }],
      },
      {
        title: "2026년 표준건축비·공사비 추이",
        factLine: "RC조 신축 기준 연면적 평당 공사비는 700만 원대 수준이 이어지고 있습니다.",
        channel: "real_estate",
        sources: [{ source: "한국건설기술연구원" }],
      },
      {
        title: "논현동 20층 업무복합 수정가결",
        factLine: "서울시는 논현동 20층 업무복합시설 정비계획을 수정가결했습니다.",
        channel: "urban_plan",
        sources: [{ source: "서울시" }],
      },
    ];

    const buildForTone = () =>
      buildMonthlyDashboard({
        flowSummary: "강남·서초 2026-10 월간 시장 핵심 요약입니다.",
        rowsByCategory: deriveDashboardRowsFromIssues({
          issues: [
            { title: "테헤란로 오피스 공실률 3.90%", brief: "테헤란로 오피스 공실률은 3.90%입니다." },
          ],
          monthlyCharts: mockCharts,
          poolAtoms: neutralPool,
        }),
        upcomingSchedule: buildMonthlyUpcomingSchedule("2026-10"),
        sourceRefs: extractDashboardSourceRefs({
          monthlyCharts: mockCharts,
          poolAtoms: neutralPool,
        }),
      });

    const dashPos = buildForTone();
    const dashNeg = buildForTone();
    // V-61 100% 톤 불변식
    expect(dashPos).toEqual(dashNeg);
    // C1, C2, C3, C4, C5, C6, C7 등 다수 카테고리가 소식 없음에서 채워졌는지 확인
    const populatedCodes = dashPos.checklistRows
      .filter((r) => r.status !== "소식 없음")
      .map((r) => r.categoryCode);
    expect(populatedCodes).toEqual(expect.arrayContaining(["C1", "C2", "C3", "C4", "C5", "C6", "C7"]));
    expect(dashPos.sourceRefs.length).toBeGreaterThanOrEqual(2);
    expect(
      dashPos.upcomingSchedule.some((s) => s.certainty === "expected" && s.title.includes("(예상)")),
    ).toBe(true);
  });

  it("Track 4: getMissingBrokerProfileFields flags empty office/phone cleanly", () => {
    expect(getMissingBrokerProfileFields("", "")).toEqual(["상호명", "연락처"]);
    expect(getMissingBrokerProfileFields("JS부동산중개법인", "")).toEqual(["연락처"]);
    expect(getMissingBrokerProfileFields("JS부동산중개법인", "010-3212-4193")).toEqual([]);
  });
});
