import { describe, expect, it } from "vitest";
import {
  assembleBrokerEditionFromEnsemble,
  dedupeTripleRepeatedHeadlinePriceInBriefing,
  syncBriefingBulletsWithSecondaryBlend,
  syncMonthlyDashboardWithAssembledEdition,
} from "@/domain/magazine/v10-realtime-assembler";
import { deriveDashboardRowsFromIssues } from "@/domain/magazine/monthly-dashboard";
import {
  mapClosedUatSurveyRowToObservations,
  runPpgtPhase2Calibration,
} from "@/domain/qa/ppgt-phase2-calibrator";
import { checkV9SymmetricInvariants } from "@/lib/qa/v9-symmetric-invariants";
import type {
  V10IssueAtomRecord,
  V10MasterEnsembleRecord,
} from "@/domain/magazine/v10-ensemble-types";

describe("r33: Closed UAT polish (2nd-region sync, C3/C4 coverage, 3x price dedup, UAT survey ledger)", () => {
  it("syncs monthly briefing[2] and monthlyDashboard C2 when 2nd-region blending swaps commercial_trend card, fills C3/C4 from neutral atomPool, and preserves V-61 tone invariance", () => {
    const gbdAnchorAtom: V10IssueAtomRecord = {
      id: "atom-gbd-anchor",
      cadence: "monthly",
      periodKey: "2026-11",
      eventClusterId: "pubstat:pub-bok-rate-2026-11",
      channel: "economy_finance",
      memoTone: "amber",
      regions: ["all"],
      licenseKind: "public_stat_open",
      sources: [{ source: "한국은행 ECOS", publishedAt: "2026-11-26T01:00:00+00:00" }],
      claimIr: { claims: [{ subject: "기준금리", value: "3.25%" }] },
      title: "기준금리 0.25%p 인상, 연 3.25%",
      factLine: "한국은행은 11월 26일 기준금리를 연 3.00%에서 연 3.25%로 0.25%p 인상했습니다.",
      factLineSha256: "sha-gbd-anchor",
      actionVariants: {
        buyer: {
          positive: "인수 대출 금리를 비교해 보시길 권합니다.",
          neutral: "인수 대출 금리를 살펴두셔야 합니다.",
          negative: "조달 금리를 보수적으로 살피는 편이 안전합니다.",
        },
        owner: {
          positive: "기존 대출 대환 조건을 비교해 보시길 권합니다.",
          neutral: "기존 대출 조건을 살펴두셔야 합니다.",
          negative: "이자 부담을 먼저 확인해 두셔야 합니다.",
        },
      },
      endingTags: {},
      qualityStatus: "verified",
      invariantSummary: {},
      sourcePublishedAt: "2026-11-26T01:00:00+00:00",
    };

    const gbdRetailAtom: V10IssueAtomRecord = {
      id: "atom-gbd-retail",
      cadence: "monthly",
      periodKey: "2026-11",
      eventClusterId: "pubstat:pub-rone-retail-gbd-2026 Q3",
      channel: "commercial_trend",
      memoTone: "mint",
      regions: ["gbd"],
      licenseKind: "public_stat_open",
      sources: [{ source: "한국부동산원 R-ONE", publishedAt: "2026-10-29T02:00:00+00:00" }],
      claimIr: { claims: [{ subject: "압구정", value: "4.87%" }] },
      title: "압구정·청담 중대형 상가 공실 격차",
      factLine: "한국부동산원의 2026년 3분기 중대형 상가 공실률은 압구정 4.87%, 청담 26.40%입니다.",
      factLineSha256: "sha-gbd-retail",
      actionVariants: {
        buyer: {
          positive: "관심 건물의 공실을 매입가 협상에 활용해 보시길 권합니다.",
          neutral: "관심 건물의 공실 현황을 살펴두셔야 합니다.",
          negative: "관심 건물의 공실 부담을 보수적으로 살피는 편이 안전합니다.",
        },
        owner: {
          positive: "보유 건물의 임대 조건을 다듬어 보시길 권합니다.",
          neutral: "보유 건물의 임대 조건을 살펴두셔야 합니다.",
          negative: "보유 건물의 공실 위험을 먼저 챙겨 두셔야 합니다.",
        },
      },
      endingTags: {},
      qualityStatus: "verified",
      invariantSummary: {},
      sourcePublishedAt: "2026-10-29T02:00:00+00:00",
    };

    const cbdRetailAtom: V10IssueAtomRecord = {
      id: "atom-cbd-retail",
      cadence: "monthly",
      periodKey: "2026-11",
      eventClusterId: "pubstat:pub-rone-retail-cbd-2026 Q3",
      channel: "commercial_trend",
      memoTone: "mint",
      regions: ["cbd"],
      licenseKind: "public_stat_open",
      sources: [{ source: "한국부동산원 R-ONE", publishedAt: "2026-10-29T02:00:00+00:00" }],
      claimIr: { claims: [{ subject: "도심", value: "11.59%" }] },
      title: "도심·서울 중대형 상가 공실 격차",
      factLine: "2026년 3분기 중대형 상가 공실률은 도심 11.59%, 서울 중대형 상가 평균 9.90%입니다.",
      factLineSha256: "sha-cbd-retail",
      actionVariants: {
        buyer: {
          positive: "관심 건물의 공실 현황을 매입가 협상에 활용해 보시길 권합니다.",
          neutral: "관심 건물의 공실 현황을 살펴두셔야 합니다.",
          negative: "관심 건물의 공실 추이를 보수적으로 살피는 편이 안전합니다.",
        },
        owner: {
          positive: "보유 건물의 임대 조건을 점검해 보시길 권합니다.",
          neutral: "보유 건물의 공실 추이를 살펴두셔야 합니다.",
          negative: "보유 건물의 공실 부담을 먼저 확인해 두셔야 합니다.",
        },
      },
      endingTags: {},
      qualityStatus: "verified",
      invariantSummary: {},
      sourcePublishedAt: "2026-10-29T02:00:00+00:00",
    };

    const gbdDevAtom: V10IssueAtomRecord = {
      id: "atom-gbd-dev",
      cadence: "monthly",
      periodKey: "2026-11",
      eventClusterId: "evt_dev_gangnam",
      channel: "real_estate",
      memoTone: "sky",
      regions: ["gbd"],
      licenseKind: "publisher_link_only",
      sources: [{ source: "매일경제", publishedAt: "2026-11-29T00:00:00+00:00" }],
      claimIr: { claims: [{ subject: "강남대로", value: "20층" }] },
      title: "강남대로 복합오피스 부지 매물",
      factLine: "매일경제는 11월 29일 강남대로 830평 부지의 지상 20층 복합오피스 추진을 보도했습니다.",
      factLineSha256: "sha-gbd-dev",
      actionVariants: {
        buyer: {
          positive: "주변 개발 계획을 비교해 보시길 권합니다.",
          neutral: "주변 개발 계획을 살펴두셔야 합니다.",
          negative: "인허가 일정을 보수적으로 살피는 편이 안전합니다.",
        },
        owner: {
          positive: "인근 개발 여건을 점검해 보시길 권합니다.",
          neutral: "인근 개발 일정을 살펴두셔야 합니다.",
          negative: "인근 공급 일정을 먼저 확인해 두셔야 합니다.",
        },
      },
      endingTags: {},
      qualityStatus: "verified",
      invariantSummary: {},
      sourcePublishedAt: "2026-11-29T00:00:00+00:00",
    };

    const gbdSalesAtom: V10IssueAtomRecord = {
      id: "atom-gbd-sales",
      cadence: "monthly",
      periodKey: "2026-11",
      eventClusterId: "evt_sales_seoul",
      channel: "real_estate",
      memoTone: "sky",
      regions: ["gbd", "cbd"],
      licenseKind: "publisher_link_only",
      sources: [{ source: "아시아경제", publishedAt: "2026-12-15T00:00:00+00:00" }],
      claimIr: { claims: [{ subject: "서울 상권", value: "7곳" }] },
      title: "서울 주요 상권의 업종별 매출",
      factLine: "아시아경제는 2026년 12월 15일 서울 상권 7곳의 업종별 매출을 보도했습니다.",
      factLineSha256: "sha-gbd-sales",
      actionVariants: {
        buyer: {
          positive: "상권 매출 흐름을 비교해 보시길 권합니다.",
          neutral: "상권 매출 흐름을 살펴두셔야 합니다.",
          negative: "업종 매출 변동성을 살피는 편이 안전합니다.",
        },
        owner: {
          positive: "임차 업종 매출을 점검해 보시길 권합니다.",
          neutral: "임차 업종 매출을 살펴두셔야 합니다.",
          negative: "임차 매출 변화를 먼저 확인해 두셔야 합니다.",
        },
      },
      endingTags: {},
      qualityStatus: "verified",
      invariantSummary: {},
      sourcePublishedAt: "2026-12-15T00:00:00+00:00",
    };

    const baseEnsemble = (toneStance: "positive" | "negative"): V10MasterEnsembleRecord => ({
      id: `ens-${toneStance}`,
      cadence: "monthly",
      periodKey: "2026-11",
      regionKey: "gbd",
      audienceRole: "buyer",
      toneStance,
      headline: "강남·서초 통건물 거래 전월비 4건 증가",
      alternativeHeadlines: [],
      briefingBullets: [
        "강남·서초 5억 원 이상 통건물 10월 거래는 23건(전월 19건)입니다.",
        "10월 기업대출금리는 잠정 연 4.55%(동월 기준금리 연 3.00%)입니다.",
        "3분기 중대형 상가 공실률은 압구정이 4.87%, 청담이 26.40%입니다.",
      ],
      defaultAtomIds: ["atom-gbd-anchor", "atom-gbd-retail"],
      unitIssuesSnapshot: [
        {
          id: "atom-gbd-retail",
          channel: "commercial_trend",
          memoTone: "mint",
          title: gbdRetailAtom.title,
          brief: `${gbdRetailAtom.factLine} 관심 건물의 공실 현황을 매입가 협상에 활용해 보시길 권합니다.`,
          sources: ["한국부동산원 R-ONE"],
        },
      ],
      monthlyCharts: null,
      monthlyDashboard: {
        flowSummary: "강남·서초 2026-11 월간 시장 핵심 요약입니다.",
        checklistRows: [
          {
            categoryCode: "C1",
            categoryLabel: "[시세·거래] 거래·가격",
            status: "엇갈림",
            summaryText: "마감월 통건물 거래가 전월보다 늘며 23건으로 집계됐습니다.",
          },
          {
            categoryCode: "C2",
            categoryLabel: "[임대·상권]",
            status: "지켜볼 것",
            summaryText: "압구정·청담 중대형 상가 공실 격차",
          },
          {
            categoryCode: "C3",
            categoryLabel: "[수요·소비] 임차수요·관광소비",
            status: "소식 없음",
            summaryText: "이달에 기준을 바꿀 확정 소식이 없었습니다.",
          },
          {
            categoryCode: "C4",
            categoryLabel: "[정비·개발] 도시정비·교통개발",
            status: "소식 없음",
            summaryText: "이달에 기준을 바꿀 확정 소식이 없었습니다.",
          },
        ],
        sourceRefs: ["한국부동산원 R-ONE"],
        upcomingSchedule: [],
      },
      groundingContext:
        "강남·서초 5억 원 이상 통건물 10월 거래는 23건(전월 19건). 10월 기업대출금리는 잠정 연 4.55%(동월 기준금리 연 3.00%). 한국은행은 11월 26일 기준금리를 연 3.00%에서 연 3.25%로 0.25%p 인상했습니다. 2026년 3분기 중대형 상가 공실률은 압구정 4.87%, 청담 26.40%.",
      qualityStatus: "verified",
      s0Violations: 0,
      s1Violations: 0,
      batchRunId: null,
      verifiedAt: null,
    });

    const pool = [gbdAnchorAtom, gbdRetailAtom, cbdRetailAtom, gbdDevAtom, gbdSalesAtom];
    const pos = assembleBrokerEditionFromEnsemble({
      ensemble: baseEnsemble("positive"),
      atomPool: pool,
      preferredRegions: ["강남·서초", "종로·중구"],
      secondaryGroundingContext: `2026년 3분기 중대형 상가 공실률은 도심 11.59%, 서울 중대형 상가 평균 9.90%입니다.`,
    });
    const neg = assembleBrokerEditionFromEnsemble({
      ensemble: baseEnsemble("negative"),
      atomPool: pool,
      preferredRegions: ["강남·서초", "종로·중구"],
      secondaryGroundingContext: `2026년 3분기 중대형 상가 공실률은 도심 11.59%, 서울 중대형 상가 평균 9.90%입니다.`,
    });

    expect(pos.meta.s0Violations).toBe(0);
    const normalizedPosBriefing = pos.briefingBody.replace(/\u00A0/g, " ");
    expect(normalizedPosBriefing).toContain("도심 11.59%");
    expect(normalizedPosBriefing).not.toContain("압구정");

    const rowsPos = (pos.monthlyDashboard as { checklistRows: Array<{ categoryCode: string; status: string; summaryText: string }> }).checklistRows;
    const rowsNeg = (neg.monthlyDashboard as { checklistRows: Array<{ categoryCode: string; status: string; summaryText: string }> }).checklistRows;
    expect(rowsPos.find((r) => r.categoryCode === "C2")?.summaryText).toBe("도심·서울 중대형 상가 공실 격차");
    expect(rowsPos.find((r) => r.categoryCode === "C3")?.status).toBe("지켜볼 것");
    expect(rowsPos.find((r) => r.categoryCode === "C4")?.status).toBe("지켜볼 것");
    expect(rowsPos).toEqual(rowsNeg); // V-61 tone invariance preserved

    const directDerived = deriveDashboardRowsFromIssues({
      issues: [],
      poolAtoms: [
        { title: gbdDevAtom.title, factLine: gbdDevAtom.factLine, channel: gbdDevAtom.channel },
        { title: gbdSalesAtom.title, factLine: gbdSalesAtom.factLine, channel: gbdSalesAtom.channel },
      ],
    });
    expect(directDerived.C4?.summaryText).toContain("복합오피스");
    expect(directDerived.C3?.summaryText).toContain("매출");
  });

  it("flags 3x repeated currency price as S2 in INV-15 and dedupes daily 4,152만 원 repeat into Seoul 3,227만 원", () => {
    const violations = checkV9SymmetricInvariants({
      cadence: "daily",
      audienceRole: "buyer",
      toneStance: "positive",
      headline: "강남 오피스 평당 4,152만 원 최고",
      briefingBody: [
        "• 1~3분기 강남업무권역 오피스 평균가는 3.3㎡당 4,152만 원입니다.",
        "• 12월 17일 국고채 3년물 금리는 연 3.510%로 전주 말보다 내렸습니다.",
        "• 강남·서초 5억 원 이상 통건물 최근 45일 거래는 18건입니다.",
      ].join("\n"),
      unitIssues: [
        {
          id: "u1",
          channel: "real_estate",
          memoTone: "sky",
          title: "강남업무권역 3.3㎡당 4,152만 원 최고",
          brief:
            "올해 1~3분기 오피스 평균 거래가는 강남업무권역 3.3㎡당 4,152만 원(서울 3,227만 원)입니다. 관심 건물 단가와 권역 거래 시세를 비교해 보실 때입니다.",
          sources: ["아주경제"],
        },
      ],
      groundingContext:
        "올해 1~3분기 오피스 평균 거래가는 강남업무권역 3.3㎡당 4,152만 원(서울 3,227만 원)입니다. 12월 17일 국고채 3년물 연 3.510%. 5억 원 이상 통건물 최근 45일 18건.",
    });
    expect(
      violations.some(
        (v) =>
          v.invariantId === "INV-15" &&
          v.severity === "S2" &&
          v.exactQuote.includes("4,152만 원"),
      ),
    ).toBe(true);

    const deduped = dedupeTripleRepeatedHeadlinePriceInBriefing({
      headline: "강남 오피스 평당 4,152만 원 최고",
      bullets: [
        "1~3분기 강남업무권역 오피스 평균가는 3.3㎡당 4,152만 원입니다.",
        "12월 17일 국고채 3년물 금리는 연 3.510%로 전주 말보다 내렸습니다.",
      ],
      unitIssues: [
        {
          id: "u1",
          channel: "real_estate",
          memoTone: "sky",
          title: "강남업무권역 3.3㎡당 4,152만 원 최고",
          brief:
            "올해 1~3분기 오피스 평균 거래가는 강남업무권역 3.3㎡당 4,152만 원(서울 3,227만 원)입니다. 관심 건물 단가와 권역 거래 시세를 비교해 보실 때입니다.",
          sources: ["아주경제"],
        },
      ],
      isMonthly: false,
    });
    expect(deduped[0]).toContain("3,227만");
    expect(deduped[0]).not.toContain("4,152만");

    const syncedDirect = syncBriefingBulletsWithSecondaryBlend({
      bullets: ["10월 거래 23건", "대출 4.55%", "압구정 4.87%, 청담 26.40%입니다."],
      replaced: { title: "압구정·청담", brief: "압구정 4.87%, 청담 26.40%입니다." },
      blended: { title: "도심·서울", brief: "2026년 3분기 중대형 상가 공실률은 도심 11.59%, 서울 중대형 상가 평균 9.90%입니다." },
      isMonthly: true,
    });
    expect(syncedDirect[2]).toContain("도심 11.59%");
  });

  it("maps Closed UAT feedback survey rows into PPGT Phase 2 posterior calibration", () => {
    const obs = mapClosedUatSurveyRowToObservations({
      id: "survey-1234",
      step_index: 91,
      completed_at: "2026-12-18T13:30:00Z",
      answers: {
        surveyType: "newsletter_closed_uat_r1",
        brokerSlug: "gyoseok-18c8ba",
        testerRole: "broker_author",
        dailyScore: 4,
        weeklyScore: 5,
        monthlyScore: 4,
        axisScores: {
          U1_first10s_clarity: 4,
          U2_visual_ergonomics: 5,
          C1_provenance_honesty: 5,
          C2_artifact_shareability: 4,
          C3_safe_domain_fit: 4,
        },
        submittedAt: "2026-12-18T13:30:00Z",
      },
    });
    expect(obs).toHaveLength(3);
    const ledger = runPpgtPhase2Calibration({
      observations: obs,
      brokerScope: ["gyoseok-18c8ba"],
    });
    expect(ledger.observationCount).toBe(3);
    expect(ledger.effectiveSampleSizeNEff).toBe(3);
    const brokerPersona = ledger.personas.find((p) => p.personaId === "CRE-PRO-01");
    expect(brokerPersona?.empiricalMeanMuD).toBeCloseTo(4.3333, 3);
    expect(brokerPersona?.populationShare).toBeNull(); // INV-P01
  });
});
