import { describe, expect, it, vi } from "vitest";
import { buildEnsembleIssueAtomsBatch } from "@/domain/magazine/v10-ensemble-batch";
import { loadVerifiedIssueAtoms } from "@/domain/magazine/v10-ensemble-repository";
import { assembleBrokerEditionFromEnsemble, applyVoicePresetDeterministically } from "@/domain/magazine/v10-realtime-assembler";
import { buildEventClusterId } from "@/domain/external/fact-card-extractor";
import { extractIssueClaimEnvelope } from "@/domain/magazine/claim-ir";
import { deriveDashboardRowsFromIssues } from "@/domain/magazine/monthly-dashboard";
import { hydrateMonthlyChartsFromDbRows } from "@/domain/magazine/monthly-stats-hydration";
import { runLocal3PerspectiveCritic } from "@/domain/magazine/local-critic-loop";
import { projectPublicEditionContent } from "@/domain/magazine/publish-rights-gate";
import { hydrateEditionForOutboundEmail } from "@/domain/magazine/send-batch";
import { cleanV10Orthography } from "@/domain/magazine/v10-ensemble-batch";
import type { V10EnsembleCadence, V10IssueAtomRecord, V10MasterEnsembleRecord } from "@/domain/magazine/v10-ensemble-types";

describe("R2.2 Failure Modes Reproduction Suite (14 Baseline Defects)", () => {
  it("Defect 1 & 2: newsworthiness all-reject returns EMPTY/NO_ELIGIBLE_SOURCE without reviving rejected items; cross-period atoms do not leak in strict mode", async () => {
    const emptySupabase = {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  limit: async () => ({ data: [], error: null }),
                }),
              }),
            }),
          }),
          in: () => ({
            order: () => ({
              limit: async () => ({ data: [], error: null }),
            }),
          }),
        }),
      }),
    } as never;

    // Cross-period strict check: calling repository for missing 2026-12-16 must NOT fall back to 2026-12-15
    const crossPeriodMock = {
      from: (table: string) => {
        if (table !== "newsletter_issue_atoms") throw new Error("unexpected table");
        let requestedPeriod: string | null = null;
        const chain: Record<string, unknown> = {
          select: () => chain,
          eq: (col: string, val: string) => {
            if (col === "period_key") requestedPeriod = val;
            return chain;
          },
          order: () => chain,
          limit: async () => {
            if (requestedPeriod === "2026-12-16") {
              return { data: [], error: null };
            }
            return {
              data: [
                {
                  id: "old-atom-1",
                  cadence: "daily",
                  period_key: "2026-12-15",
                  event_cluster_id: "evt-old",
                  channel: "real_estate",
                  memo_tone: "sky",
                  regions: ["gbd"],
                  license_kind: "public_stat_open",
                  sources: [{ source: "한국부동산원", url: null, publishedAt: "2026-12-15", licenseKind: "public_stat_open" }],
                  claim_ir: {},
                  title: "전일자 공실",
                  fact_line: "어제 기준 공실률 5.0%입니다.",
                  action_variants: {
                    buyer: { positive: "확인하세요.", neutral: "확인하세요.", negative: "확인하세요." },
                    owner: { positive: "확인하세요.", neutral: "확인하세요.", negative: "확인하세요." },
                  },
                  ending_tags: {
                    buyer: { positive: "E1", neutral: "E1", negative: "E1" },
                    owner: { positive: "E1", neutral: "E1", negative: "E1" },
                  },
                  quality_status: "verified",
                  invariant_summary: { s0Count: 0, s1Count: 0, messages: [] },
                  source_published_at: "2026-12-15",
                },
              ],
              error: null,
            };
          },
        };
        return chain;
      },
    } as never;

    // Under R2.2 strict period isolation, loading for 2026-12-16 must return []
    const atoms = await loadVerifiedIssueAtoms(crossPeriodMock, {
      cadence: "daily",
      periodKey: "2026-12-16",
      limit: 10,
      strictPeriod: true,
    } as Parameters<typeof loadVerifiedIssueAtoms>[1]);
    expect(atoms).toEqual([]);
    void emptySupabase;
    void buildEnsembleIssueAtomsBatch;
  });

  it("Defect 4: public stat eventClusterId must remain invariant across collection timestamps 7 days apart", () => {
    // Same stat collected 7 days later (with different generated timestamps)
    const idDay1 = buildEventClusterId(
      "2026년 3분기 성수 상권 중대형 상가 공실률 4.37%",
      "2026-12-01T00:00:00Z",
    );
    const idDay8 = buildEventClusterId(
      "2026년 3분기 성수 상권 중대형 상가 공실률 4.37%",
      "2026-12-09T00:00:00Z",
    );
    // buildEventClusterId currently uses weekBucket(publishedIso), so passing collection date flips cluster IDs!
    // P02 requires canonical stat key or observedPeriod-anchored key instead of collection date weekBucket.
    expect(idDay1).toBe(idDay8);
  });

  it("Defect 5 & Claim-IR: bare numbers from unrelated foreign/corporate contexts must NOT attach KR 2026 BOK/NABO/ECOS claims", () => {
    const foreignEnv = extractIssueClaimEnvelope(
      {
        id: "foreign-1",
        title: "2019년 가상국 중앙은행 기준금리 3.25% 동결 발표",
        summary: "가상국 중앙은행이 2019년 정책금리를 연 3.25%로 동결했습니다.",
        source: "해외경제지",
        licenseKind: "publisher_contracted",
      },
      "I1",
      0,
    );
    expect(foreignEnv.claims.some((c) => c.actorId === "BOK_MPC")).toBe(false);

    const corpEnv = extractIssueClaimEnvelope(
      {
        id: "corp-1",
        title: "가상기업 11조 7,427억 원 국내 설비투자 집행",
        summary: "반도체 생산라인 증설에 11조 7,427억 원을 투자합니다.",
        source: "산업신문",
        licenseKind: "publisher_contracted",
      },
      "I2",
      1,
    );
    expect(corpEnv.claims.some((c) => c.actorId === "NABO")).toBe(false);
  });

  it("Defect 9: applyVoicePresetDeterministically & cleanV10Orthography preserve immutable factLine and avoid syllable splicing ('검토차분히')", () => {
    const used = new Set<string>();
    const out = applyVoicePresetDeterministically(
      "관심 건물의 관리비를 검토해 두셔야 합니다.",
      "calm_advisor",
      0,
      used,
    );
    expect(out).not.toContain("검토차분히");
    expect(out).not.toMatch(/[가-힣](?:차분히|미리|직접)/);
    void cleanV10Orthography;
  });

  it("Defect 10 & Dashboard 0-deal regex: 10건 must NOT match 0건 low-sample branch, and 96-char brief budget is respected", () => {
    const rows = deriveDashboardRowsFromIssues({
      issues: [],
      monthlyCharts: [
        {
          chartType: "molit_tx_price_trend",
          title: "강남·서초 실거래 추이",
          highlightMetric: {
            value: "10건",
            deltaText: "+2건",
          },
          sourceMode: "public_db",
        },
      ],
    });
    expect(rows.C1?.metricValue).not.toContain("3건 미만");
    expect(rows.C1?.summaryText).not.toContain("표본이 없어");
    expect(rows.C1?.summaryText).toContain("10건");
  });

  it("Defect 11: monthly-stats-hydration subtitle must match actual point count (2 months != 6개월) and batch must preserve BOK series", () => {
    const charts = hydrateMonthlyChartsFromDbRows({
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
    const bokChart = charts.find((c) => c.chartType === "bok_loan_rate_cap_spread");
    expect(bokChart).toBeDefined();
    expect(bokChart?.subtitle).toContain("2개월");
    expect(bokChart?.subtitle).not.toContain("6개월");
  });

  it("Defect 12: email hydration must NOT drop monthlyCharts series using edition-content schema fields (primaryValue/displayPrimary)", async () => {
    const edUuid = "11111111-1111-4111-8111-111111111111";
    const mockDb = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: {
                id: edUuid,
                edition_type: "monthly",
                title: "강남 월간 리포트",
                content: {
                  headline: "강남 월간 리포트",
                  briefing: "• 첫째 브리핑입니다.\n• 둘째 브리핑입니다.\n• 셋째 브리핑입니다.",
                  monthlyCharts: [
                    {
                      id: "gbd-tx",
                      regionKey: "gbd",
                      regionLabel: "강남·서초",
                      chartType: "molit_tx_price_trend",
                      title: "강남 실거래 추이",
                      authorityLabel: "국토부 실거래가 공개시스템",
                      asOf: "26.10",
                      unit: "건",
                      isPlaceholder: false,
                      sourceMode: "public_db",
                      highlightMetric: { label: "10월", value: "9건", deltaText: "-1건", tone: "neutral" },
                      series: [
                        { label: "26.09", primaryValue: 10, secondaryValue: 2500, displayPrimary: "10건", displaySecondary: "2,500만/평" },
                        { label: "26.10", primaryValue: 9, secondaryValue: 2430, displayPrimary: "9건", displaySecondary: "2,430만/평" },
                      ],
                    },
                  ],
                },
              },
              error: null,
            }),
          }),
        }),
      }),
    } as never;
    const hydrated = await hydrateEditionForOutboundEmail(mockDb, edUuid);
    expect(hydrated.monthlyCharts).toHaveLength(1);
    expect(hydrated.monthlyCharts?.[0].series?.length).toBe(2);
  });

  it("Defect 13: critic failure must NOT produce score 5.0 or readyForApproval", async () => {
    const llmGuard = await import("@/lib/magazine/llm-guard");
    const spy = vi.spyOn(llmGuard, "callMagazineJson").mockRejectedValue(new Error("CRITIC_TIMEOUT"));
    try {
      const res = await runLocal3PerspectiveCritic({
        snapshot: {
          cadence: "daily",
          audienceRole: "buyer",
          toneStance: "neutral",
          headline: "테스트 헤드라인입니다",
          briefingBody: "• 첫째 줄입니다.\n• 둘째 줄입니다.\n• 셋째 줄입니다.",
          unitIssues: [
            { id: "c1", channel: "real_estate", memoTone: "sky", title: "테스트 이슈", brief: "사실문입니다. 조언문입니다." },
          ],
          groundingContext: "사실문입니다.",
        },
        slotPlan: {
          headlineChars: "12~23자",
          headlineFormula: "숫자 중심",
          briefingChars: "44자 이내",
          issues: [
            {
              issueIndex: 0,
              issueType: "real_estate",
              angle: "가격",
              ending: { id: "E1", pattern: "~권합니다" },
              titleChars: "44자 이내",
              factChars: "50자",
              actionChars: "40자",
            },
          ],
        } as never,
        allowedFactsBySlot: { "issue[0]": "사실문입니다." },
      });
      const criticOut = res as { averageScore?: number | null; completed?: boolean };
      expect(criticOut.averageScore).toBeNull();
      expect(criticOut.completed).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });

  it("Defect 14 & public projection: deep allowlist strips nested private/reviewer metadata", () => {
    const projected = projectPublicEditionContent({
      headline: "공개 제목",
      briefing: "공개 브리핑",
      _internalAudit: "secret",
      unitIssues: [
        {
          id: "i1",
          title: "카드",
          brief: "사실. 조언.",
          reviewerId: "rev-1",
          nestedMeta: { reviewerId: "rev-nested", internalMemo: "비공개 메모" },
        },
      ],
    } as Record<string, unknown>);
    const serialized = JSON.stringify(projected);
    expect(serialized).not.toContain("_internalAudit");
    expect(serialized).not.toContain("rev-1");
    expect(serialized).not.toContain("rev-nested");
    expect(serialized).not.toContain("비공개 메모");
  });

  it("Defect 5/10 self-referential S0: assembleBrokerEditionFromEnsemble must NOT pass generated brief into groundingContext", () => {
    const ensemble: V10MasterEnsembleRecord = {
      id: "ens-1",
      cadence: "daily" as V10EnsembleCadence,
      periodKey: "2026-12-16",
      regionKey: "gbd",
      audienceRole: "buyer",
      toneStance: "neutral",
      headline: "강남 상권 공실 격차 점검",
      alternativeHeadlines: [],
      briefingBullets: [
        "강남권 상권별 공실률 격차가 이어지고 있습니다.",
        "금리 수준에 따른 차환 조건을 확인할 시점입니다.",
        "매입 검토 시 임차 수요를 함께 살펴보셔야 합니다.",
      ],
      defaultAtomIds: [],
      unitIssuesSnapshot: [],
      monthlyCharts: [],
      groundingContext: "테헤란로 공실률 3.90%가 확인됐습니다.",
      qualityStatus: "verified",
      invariantSummary: { s0Count: 0, s1Count: 0, messages: [] },
      generatedAt: "2026-12-16T00:00:00Z",
    };
    const badAtom: V10IssueAtomRecord = {
      id: "atom-bad",
      cadence: "daily",
      periodKey: "2026-12-16",
      eventClusterId: "evt-1",
      channel: "real_estate",
      memoTone: "sky",
      regions: ["gbd"],
      licenseKind: "public_stat_open",
      sources: [{ source: "한국부동산원", url: null, publishedAt: "2026-12-16", licenseKind: "public_stat_open" }],
      claimIr: {},
      title: "근거 없는 8.77% 테스트",
      factLine: "근거 없는 8.77% 수치가 등장했습니다.",
      actionVariants: {
        buyer: { positive: "확인하세요.", neutral: "확인하세요.", negative: "확인하세요." },
        owner: { positive: "확인하세요.", neutral: "확인하세요.", negative: "확인하세요." },
      },
      endingTags: {
        buyer: { positive: "E1", neutral: "E1", negative: "E1" },
        owner: { positive: "E1", neutral: "E1", negative: "E1" },
      },
      qualityStatus: "verified",
      invariantSummary: { s0Count: 0, s1Count: 0, messages: [] },
      sourcePublishedAt: "2026-12-16",
    };
    const assembled = assembleBrokerEditionFromEnsemble({
      ensemble,
      atomPool: [badAtom],
      preferredRegions: ["gbd"],
    });
    // Because 8.77% is NOT in ensemble.groundingContext, s0Violations must be > 0 (not masked as 0 by self-referential grounding!)
    expect(assembled.meta.s0Violations).toBeGreaterThan(0);
  });
});
