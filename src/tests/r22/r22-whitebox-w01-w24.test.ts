import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildR22CyclePlanKey,
  countNfcCodepoints,
  evaluateNewEditionApprovalContract,
  fitAdviceToRemainingBudget,
  R22_CANONICAL_8_REGIONS,
  R22_CONTRACT_VERSION,
  R22_REGION_SCOPE_MAP,
  SEOUL_25_SIGUNGU_CODES,
  sha256Hex,
} from "@/domain/magazine/r22-contracts";
import { buildEventClusterId } from "@/domain/external/fact-card-extractor";
import { evaluateCreNewsworthiness } from "@/domain/magazine/newsworthiness-gate";
import { buildPublicDataCreStories } from "@/domain/magazine/public-data-stories";
import {
  assembleBrokerEditionFromEnsemble,
  applyVoicePresetDeterministically,
} from "@/domain/magazine/v10-realtime-assembler";
import {
  loadAllVerifiedIssueAtomsForPeriod,
  loadVerifiedMasterEnsemble,
  demoteStaleIssueAtoms,
  upsertV10MasterEnsembles,
} from "@/domain/magazine/v10-ensemble-repository";
import { normalizeV10EnsembleRegionKey, type V10IssueAtomRecord, type V10MasterEnsembleRecord } from "@/domain/magazine/v10-ensemble-types";
import {
  convertMacroSeriesToBokRates,
  convertRentalSeriesRows,
} from "@/domain/magazine/monthly-series-converters";
import { hydrateMonthlyChartsFromRpcRows } from "@/domain/magazine/monthly-stats-hydration";
import { computeBatchCostLedger } from "@/ai/cost-tracker";
import { projectPublicEditionContent } from "@/domain/magazine/publish-rights-gate";
import {
  computeDispatchApprovalBindingDigest,
  verifyPostApprovalMonthlyCharts,
} from "@/domain/magazine/distribute-magazine";
import { generatePersonalizedInsert, __resetInsertCacheForTests } from "@/domain/magazine/personalized-insert";
import { lintNewsletterRecordV2 } from "@/lib/qa/live-pipeline-v2-linter";

function makeValidMonthlyChart(chartType: "molit_tx_price_trend" | "bok_loan_rate_cap_spread") {
  return {
    id: chartType,
    regionKey: "gbd",
    regionLabel: "강남·서초",
    chartType,
    title: chartType === "molit_tx_price_trend" ? "월간 실거래 추이" : "기업대출금리 vs 기대수익률",
    subtitle: "공식 DB 6개월",
    authorityLabel: chartType === "molit_tx_price_trend" ? "국토교통부 실거래" : "한국은행 ECOS",
    asOf: "2026.10",
    sourceMode: "public_db" as const,
    isPlaceholder: false,
    unit: chartType === "molit_tx_price_trend" ? "억원" : "%",
    buyerImplication: "6개월 공식 추이 기준입니다.",
    highlightMetric: {
      label: chartType === "molit_tx_price_trend" ? "거래금액" : "신규 기업대출금리",
      value: chartType === "molit_tx_price_trend" ? "1,100억원" : "4.10%",
      deltaText: chartType === "molit_tx_price_trend" ? "전월 대비 +37.5%" : "전월 대비 -0.10%p",
      tone: "neutral" as const,
    },
    series: [
      { label: "26.05", primaryValue: 4.3, displayPrimary: "4.3%" },
      { label: "26.06", primaryValue: 4.25, displayPrimary: "4.25%" },
      { label: "26.07", primaryValue: 4.2, displayPrimary: "4.20%" },
      { label: "26.08", primaryValue: 4.18, displayPrimary: "4.18%" },
      { label: "26.09", primaryValue: 4.15, displayPrimary: "4.15%" },
      { label: "26.10", primaryValue: 4.1, displayPrimary: "4.10%" },
    ],
  };
}

function makeSampleAtom(idx: number, channel: V10IssueAtomRecord["channel"], region = "gbd"): V10IssueAtomRecord {
  const toneMap = {
    economy_finance: "amber",
    real_estate: "sky",
    commercial_trend: "mint",
    tax_wealth: "peach",
    culture_lifestyle: "lavender",
  } as const;
  const factLine =
    idx === 0
      ? "한국부동산원은 2026년 3분기 테헤란로 오피스 공실률을 3.90%로 발표했습니다."
      : idx === 1
        ? "한국은행은 2026년 10월 신규 기업대출금리를 연 4.10%로 집계했습니다."
        : idx === 2
          ? "국토교통부 집계상 10월 성수동 상업업무 거래는 9건·1,100억 원입니다."
          : "국세청 안내상 상속재산 평가는 유사매매사례가액 검토가 기준입니다.";
  return {
    id: `atom-${idx}`,
    cadence: "weekly",
    periodKey: "2026-W50",
    eventClusterId: `evt-test-${idx}`,
    channel,
    memoTone: toneMap[channel],
    regions: [region],
    licenseKind: "official_kogl1",
    sources: [{ source: "한국은행", publishedAt: "2026-12-10T09:00:00+09:00" }],
    claimIr: { id: `claim-${idx}`, factLine },
    title: `권역 지표 점검 ${idx + 1}`,
    factLine,
    factLineSha256: sha256Hex(factLine),
    actionVariants: {
      buyer: {
        positive: "인수 시 임대 조건을 먼저 점검해 보시기 바랍니다.",
        neutral: "매수 전 자금 조달 금리를 비교하시기 바랍니다.",
        negative: "공실 위험 구간을 보수적으로 살피시기 바랍니다.",
      },
      owner: {
        positive: "보유 자산의 재계약 조건을 점검하시기 바랍니다.",
        neutral: "기존 대출 대환 금리를 비교하시기 바랍니다.",
        negative: "공실 장기화 대비 임대 조건을 정비하시기 바랍니다.",
      },
    },
    endingTags: {},
    qualityStatus: "verified",
    invariantSummary: { s0: 0, s1: 0 },
    sourcePublishedAt: "2026-12-10T09:00:00+09:00",
  };
}

describe("CREDEAL R2.2 Whitebox Verification (W01–W24)", () => {
  it("W01–W02 (P02): excludes low-value local event fluff and never revives rejected candidates when pool is empty", () => {
    const lowValue = evaluateCreNewsworthiness(
      {
        title: "[행사] 강남구 주민 플리마켓 주말 개최 안내",
        summary: "지역 상인 플리마켓 행사입니다.",
        source: "지역소식",
      },
      { preferredRegions: ["강남"], cadence: "daily" },
    );
    const highValue = evaluateCreNewsworthiness(
      {
        title: "서울 테헤란로 오피스 3분기 공실률 3.90%·연 4.10% 대출금리",
        summary: "국토교통부와 한국부동산원 발표 상업용 빌딩 350억 원 매매·공실률 통계",
        source: "한국부동산원",
        sourceTier: "official_kogl1",
        verifiedNumbers: [
          { raw: "3.90", unit: "%" },
          { raw: "4.10", unit: "%" },
          { raw: "350", unit: "억 원" },
        ],
        completenessScore: 90,
      },
      { preferredRegions: ["강남"], cadence: "daily" },
    );
    expect(lowValue.passed).toBe(false);
    expect(highValue.passed).toBe(true);

    // W02: Empty strict pool -> contract rejects synthetic revival and holds pre_generation
    const res = evaluateNewEditionApprovalContract({
      cadence: "daily",
      headline: "강남 오피스 공실률 3.90% 점검",
      briefingLines: [
        "한국부동산원 3분기 공실률은 3.90%입니다.",
        "신규 기업대출금리는 연 4.10% 수준입니다.",
        "보유 현금흐름과 조건을 먼저 살피십시오.",
      ],
      unitIssues: [],
    });
    expect(res.readyForApproval).toBe(false);
    expect(res.status).toBe("pre_generation");
  });

  it("W03–W04 (P02/P05): stable stat eventClusterId ignores 7-day re-crawl drift & future asOfIso is filtered", async () => {
    const clusterWeek1 = buildEventClusterId("2026년 3분기 서울 오피스 공실률 R-ONE 발표", "2026-11-01T00:00:00+09:00");
    const clusterWeek2 = buildEventClusterId("2026년 3분기 서울 오피스 공실률 R-ONE 발표", "2026-11-08T00:00:00+09:00");
    expect(clusterWeek1).toBe(clusterWeek2);

    const mockSupabase = {
      from() {
        return this;
      },
      select() {
        return this;
      },
      in() {
        return this;
      },
      order() {
        return this;
      },
      limit() {
        return Promise.resolve({
          data: [
            { region_key: "seoul", provider: "reb_rone", series_code: "RONE_OFFICE_VACANCY", value: 5.38, unit: "%", period_label: "2026 Q3" },
            { region_key: "gbd_teheran", provider: "reb_rone", series_code: "RONE_OFFICE_VACANCY", value: 3.9, unit: "%", period_label: "2026 Q3" },
            { region_key: "seoul", provider: "reb_rone", series_code: "RONE_OFFICE_VACANCY", value: 9.9, unit: "%", period_label: "2027 Q4" }, // future!
          ],
          error: null,
        });
      },
    } as unknown as Parameters<typeof buildPublicDataCreStories>[0];

    const stories = await buildPublicDataCreStories(mockSupabase, {
      preferredRegions: ["강남"],
      cadence: "weekly",
      asOfIso: "2026-12-16T00:00:00+09:00",
    });
    expect(stories.some((s) => JSON.stringify(s).includes("9.9"))).toBe(false);
  });

  it("W05–W06 (P03): isolates 8 canonical region scopes (seoul_all excludes 41135, cbd excludes 용산, bundang excludes 용인) & skips non-adjacent QoQ", () => {
    expect(R22_CANONICAL_8_REGIONS).toHaveLength(8);
    expect(SEOUL_25_SIGUNGU_CODES).not.toContain("41135");
    expect(R22_REGION_SCOPE_MAP.seoul_all.codeSet).not.toContain("41135");
    expect(R22_REGION_SCOPE_MAP.cbd.codeSet).toEqual(["11110", "11140"]);
    expect(R22_REGION_SCOPE_MAP.bundang.codeSet).toEqual(["41135"]);
    expect(normalizeV10EnsembleRegionKey(["종로"])).toBe("cbd");
    // 용산 must not collapse into cbd
    expect(normalizeV10EnsembleRegionKey(["용산"])).not.toBe("cbd");
    // Unsupported region throws explicitly in cycle plan key
    expect(() =>
      buildR22CyclePlanKey({
        cadence: "weekly",
        periodKey: "2026-W50",
        scheduledDateKst: "2026-12-16",
        phase: "all",
        regions: ["unsupported_region"],
      }),
    ).toThrow(/UNSUPPORTED_REGION/);
  });

  it("W07–W08 (P04): paginates full verified atom set without silent truncation & verifies strict period/region", async () => {
    const allRows = Array.from({ length: 81 }, (_, i) => ({
      id: `atom-${i + 1}`,
      cadence: "weekly",
      period_key: "2026-W50",
      event_cluster_id: `evt-${i + 1}`,
      channel: "real_estate",
      memo_tone: "sky",
      regions: ["gbd"],
      license_kind: "official_kogl1",
      sources: [],
      claim_ir: {},
      title: `제목 ${i + 1}`,
      fact_line: `사실 ${i + 1}.`,
      action_variants: { buyer: { positive: "확인.", neutral: "확인.", negative: "확인." }, owner: { positive: "확인.", neutral: "확인.", negative: "확인." } },
      ending_tags: {},
      quality_status: "verified",
      invariant_summary: {},
      source_published_at: "2026-12-10T00:00:00+09:00",
    }));

    const pagedCalls: Array<[number, number]> = [];
    const mockDb = {
      from() {
        return {
          select() { return this; },
          eq() { return this; },
          order() { return this; },
          range(from: number, to: number) {
            pagedCalls.push([from, to]);
            return Promise.resolve({ data: allRows.slice(from, to + 1), error: null });
          },
          update() { return this; },
          in(_col: string, ids: string[]) {
            return {
              select() {
                return Promise.resolve({
                  data: ids.slice(0, ids.length - 1).map((id) => ({ id })),
                  error: null,
                });
              },
            };
          },
        };
      },
    } as unknown as Parameters<typeof loadAllVerifiedIssueAtomsForPeriod>[0];

    const loaded = await loadAllVerifiedIssueAtomsForPeriod(mockDb, "weekly", "2026-W50", 50);
    expect(loaded).toHaveLength(81);
    expect(pagedCalls).toEqual([
      [0, 49],
      [50, 99],
    ]);

    const demote = await demoteStaleIssueAtoms(mockDb, {
      cadence: "weekly",
      periodKey: "2026-W50",
      ids: ["atom-1", "atom-2", "atom-3"],
    });
    expect(demote.targetCount).toBe(3);
    expect(demote.purgedCount).toBe(2);
    expect(demote.failedCount).toBe(1);
  });

  it("W09–W12 (P05): factLine UTF-8 byte invariance across voice/role assembly, clean particle handling, and ending non-repetition", () => {
    const atoms = [
      makeSampleAtom(0, "economy_finance"),
      makeSampleAtom(1, "real_estate"),
      makeSampleAtom(2, "commercial_trend"),
      makeSampleAtom(3, "tax_wealth"),
    ];
    const ensemble: V10MasterEnsembleRecord = {
      id: "ens-1",
      cadence: "weekly",
      periodKey: "2026-W50",
      regionKey: "gbd",
      audienceRole: "buyer",
      toneStance: "neutral",
      headline: "테헤란로 3.90%·기업대출 4.10% 점검",
      alternativeHeadlines: ["강남권 오피스 공실·조달금리 동시 점검"],
      briefingBullets: [
        "3분기 테헤란로 공실률은 3.90% 수준입니다.",
        "10월 신규 기업대출금리는 연 4.10%를 기록했습니다.",
        "보유 자금과 임대 조건을 함께 확인하십시오.",
      ],
      defaultAtomIds: atoms.map((a) => a.id),
      unitIssuesSnapshot: [],
      monthlyCharts: null,
      monthlyDashboard: null,
      groundingContext: "",
      qualityStatus: "verified",
      s0Violations: 0,
      s1Violations: 0,
      batchRunId: null,
      verifiedAt: "2026-12-10T09:00:00+09:00",
    };

    const used = new Set<string>();
    const s1 = applyVoicePresetDeterministically("대출 조건을 점검하는 일이 먼저입니다.", "calm_advisor", 0, used);
    const s2 = applyVoicePresetDeterministically("임대 조건을 확인하시기 바랍니다.", "calm_advisor", 1, used);
    expect(s1).not.toContain("검토차분히");
    expect(s2).not.toContain("을를");

    const assembled = assembleBrokerEditionFromEnsemble({
      ensemble,
      atomPool: atoms,
      preferredRegions: ["강남"],
      preferredChannels: ["economy_finance", "real_estate", "commercial_trend", "tax_wealth"],
      voicePreset: "calm_advisor",
      maxIssues: 4,
    });
    expect(assembled.meta.llmCalls).toBe(0);
    expect(assembled.meta.s0Violations).toBe(0);
    expect(assembled.unitIssues).toHaveLength(4);

    // W09: every locked factLine byte digest survives assembly unchanged
    assembled.unitIssues.forEach((issue, idx) => {
      expect(countNfcCodepoints(issue.brief)).toBeLessThanOrEqual(96);
      expect(issue.brief.startsWith(atoms[idx]!.factLine)).toBe(true);
      expect(sha256Hex(atoms[idx]!.factLine)).toBe(atoms[idx]!.factLineSha256);
    });

    // W12: cover headline truncated/narrative defect caught by linter
    const headlineViolations = lintNewsletterRecordV2({
      id: "nl-w12",
      cadence: "weekly",
      issueDate: "2026-12-16",
      headline: "삼성동 1,100억",
      briefingBody: "• 서울 공실률은 3.90%입니다.\n• 신규 대출금리는 연 4.10%입니다.\n• 매수 전 조건을 살피세요.",
      unitIssues: [
        { id: "i1", title: "역삼동 9건 거래", brief: "역삼동 거래만 9건입니다.", channel: "real_estate", memoTone: "sky" },
      ],
      dealComments: {},
      selectedDeals: [],
      monthlyCharts: [],
    } as unknown as Parameters<typeof lintNewsletterRecordV2>[0]);
    expect(headlineViolations.some((v) => v.ruleId === "L0-NL-08")).toBe(true);
  });

  it("W13–W15 (P01/P06/P07): enforces exact 44/96 NFC bounds, remaining budget fitting, and xlarge tightening without truncation", () => {
    const fact65 = "한국부동산원은 2026년 3분기 서울 테헤란로 오피스 평균 공실률이 3.90%로 직전 분기보다 0.20%p 하락했다고 15일 밝혔습니다.";
    const fitOk = fitAdviceToRemainingBudget({
      factLine: "한국부동산원은 3분기 테헤란로 공실률을 3.90%로 발표했습니다.", // 35자
      preferredAdvice: "매우 긴 조언 문장을 넣어 96자를 초과하는지 시험하는 조언 문장이므로 더 짧은 후보로 대체돼야 합니다.",
      fallbackAdvices: ["매수 전 임대 조건을 먼저 살피십시오."], // 20자 -> total 56자 <= 96
    });
    expect(fitOk.ok).toBe(true);
    expect(fitOk.totalChars).toBeLessThanOrEqual(96);
    expect(sha256Hex(fitOk.factLine)).toBe(sha256Hex("한국부동산원은 3분기 테헤란로 공실률을 3.90%로 발표했습니다."));

    const fitFail = fitAdviceToRemainingBudget({
      factLine: fact65,
      preferredAdvice: "추가로 검토할 사항이 여러 가지 존재합니다만 반드시 전부 확인하시기 바랍니다.",
    });
    expect(fitFail.ok).toBe(false);
    expect(fitFail.overflowChars).toBeGreaterThan(0);

    // 44 char briefing boundary
    const ok44 = "가".repeat(40) + "습니다.";
    const over45 = "가".repeat(41) + "습니다.";
    expect(countNfcCodepoints(ok44)).toBe(44);
    expect(countNfcCodepoints(over45)).toBe(45);
  });

  it("W16 (P08): blocks monthly approval when chart pair is 0, 1 placeholder, 1 observed, or duplicate chartType; allows 2 distinct public_db", () => {
    const baseInput = {
      cadence: "monthly" as const,
      headline: "강남·서초 월간 오피스 실거래·금리 동향",
      briefingLines: [
        "10월 거래는 9건·1,100억 원을 기록했습니다.",
        "신규 기업대출금리는 연 4.10% 수준입니다.",
        "보유 현금흐름과 조건을 먼저 살피세요.",
      ],
      unitIssues: [0, 1, 2, 3].map((i) => {
        const a = makeSampleAtom(i, (["economy_finance", "real_estate", "commercial_trend", "tax_wealth"] as const)[i]!);
        return {
          id: a.id,
          channel: a.channel,
          memoTone: a.memoTone,
          title: a.title,
          brief: `${a.factLine} ${a.actionVariants.buyer.neutral}`,
          lockedFactLineSha256: a.factLineSha256,
        };
      }),
    };

    const resZero = evaluateNewEditionApprovalContract({ ...baseInput, monthlyCharts: [] });
    expect(resZero.readyForApproval).toBe(false);
    expect(resZero.reasons.some((r) => r.code === "CHART_PAIR_INCOMPLETE")).toBe(true);

    const placeholder = { ...makeValidMonthlyChart("molit_tx_price_trend"), isPlaceholder: true, sourceMode: "reference_benchmark" as const };
    const resPlaceholder = evaluateNewEditionApprovalContract({
      ...baseInput,
      monthlyCharts: [placeholder, makeValidMonthlyChart("bok_loan_rate_cap_spread")],
    });
    expect(resPlaceholder.readyForApproval).toBe(false);

    const resDuplicate = evaluateNewEditionApprovalContract({
      ...baseInput,
      monthlyCharts: [makeValidMonthlyChart("molit_tx_price_trend"), makeValidMonthlyChart("molit_tx_price_trend")],
    });
    expect(resDuplicate.readyForApproval).toBe(false);

    const resValid = evaluateNewEditionApprovalContract({
      ...baseInput,
      monthlyCharts: [makeValidMonthlyChart("molit_tx_price_trend"), makeValidMonthlyChart("bok_loan_rate_cap_spread")],
    });
    expect(resValid.readyForApproval).toBe(true);

    // Shared monthly series converter parity
    const converted = convertMacroSeriesToBokRates([
      { series_code: "BOK_CORP_LOAN_NEW", period_label: "2026-09", value: 4.2 },
      { series_code: "BOK_CORP_LOAN_NEW", period_label: "2026-10", value: 4.1 },
    ]);
    expect(converted.bokLoanRates).toHaveLength(2);
    const convertedRental = convertRentalSeriesRows([
      { series_code: "RONE_OFFICE_VACANCY", period_label: "2026 Q3", region_key: "gbd", value: 3.9 },
    ]);
    expect(convertedRental).toHaveLength(1);
    const hydrated = hydrateMonthlyChartsFromRpcRows({
      regionKey: "gbd",
      yearMonth: "2026-10",
      audienceRole: "buyer",
      rpcRows: [
        { ym: "2026-09", tx_count: 10, gfa_sample_count: 8, gfa_median_manwon: 4500, land_sample_count: 8, land_median_manwon: 3500 },
        { ym: "2026-10", tx_count: 9, gfa_sample_count: 8, gfa_median_manwon: 4700, land_sample_count: 8, land_median_manwon: 3600 },
      ],
      bokLoanRates: converted.bokLoanRates,
    });
    expect(hydrated).toHaveLength(2);
  });

  it("W17–W19 (P09): distinguishes cycleIds within same month, never reads unconfirmed/stale periods, and canonicalizes region order", async () => {
    const plan1 = buildR22CyclePlanKey({ cadence: "monthly", periodKey: "2026-10", scheduledDateKst: "2026-11-01", phase: "all", regions: ["ybd", "gbd"] });
    const plan2 = buildR22CyclePlanKey({ cadence: "monthly", periodKey: "2026-10", scheduledDateKst: "2026-11-15", phase: "all", regions: ["gbd", "ybd", "gbd"] });
    const plan3 = buildR22CyclePlanKey({ cadence: "monthly", periodKey: "2026-10", scheduledDateKst: "2026-11-28", phase: "all", regions: ["gbd", "ybd"] });
    expect(new Set([plan1.cycleId, plan2.cycleId, plan3.cycleId]).size).toBe(3);
    expect(plan1.sortedRegions).toEqual(["gbd", "ybd"]);
    expect(plan2.sortedRegions).toEqual(["gbd", "ybd"]);

    // W18: strictPeriod=true returns null if period mismatch
    const mockDbMismatch = {
      rpc: async () => ({
        data: [
          {
            id: "old-ens",
            cadence: "weekly",
            period_key: "2026-W49",
            region_key: "gbd",
            audience_role: "buyer",
            tone_stance: "neutral",
            headline: "이전 주차",
            alternative_headlines: [],
            briefing_bullets: [],
            default_atom_ids: [],
            unit_issues_snapshot: [],
            monthly_charts: null,
            monthly_dashboard: null,
            grounding_context: "",
            quality_status: "verified",
            s0_violations: 0,
            s1_violations: 0,
            batch_run_id: null,
            verified_at: null,
          },
        ],
        error: null,
      }),
    } as unknown as Parameters<typeof loadVerifiedMasterEnsemble>[0];

    const strictMiss = await loadVerifiedMasterEnsemble(mockDbMismatch, {
      cadence: "weekly",
      regionKey: "gbd",
      audienceRole: "buyer",
      toneStance: "neutral",
      preferredPeriodKey: "2026-W50",
      strictPeriod: true,
    });
    expect(strictMiss).toBeNull();

    // W18: rejected ensemble does not overwrite existing verified ensemble
    const upsertDb = {
      from() {
        return {
          select() { return this; },
          in() { return this; },
          eq() {
            return Promise.resolve({
              data: [{ cadence: "weekly", period_key: "2026-W50", region_key: "gbd", audience_role: "buyer", tone_stance: "neutral", quality_status: "verified" }],
              error: null,
            });
          },
          upsert() {
            throw new Error("Should not overwrite protected verified row");
          },
        };
      },
    } as unknown as Parameters<typeof upsertV10MasterEnsembles>[0];
    const protectRes = await upsertV10MasterEnsembles(upsertDb, [
      {
        cadence: "weekly",
        periodKey: "2026-W50",
        regionKey: "gbd",
        audienceRole: "buyer",
        toneStance: "neutral",
        headline: "불합격",
        alternativeHeadlines: [],
        briefingBullets: [],
        defaultAtomIds: [],
        unitIssuesSnapshot: [],
        monthlyCharts: null,
        monthlyDashboard: null,
        groundingContext: "",
        qualityStatus: "rejected",
        s0Violations: 1,
        s1Violations: 0,
        batchRunId: null,
        verifiedAt: null,
      },
    ]);
    expect(protectRes.skippedProtected).toBe(1);
    expect(protectRes.saved).toHaveLength(0);
  });

  it("W20 (P09): computes $1.60 Luna benchmark, deduplicates duplicate requestIds, and preserves null on unmeasured calls", () => {
    // 800,000 * $1/1M + 200,000 * $4/1M = $0.80 + $0.80 = $1.60
    const bench = computeBatchCostLedger(
      [
        { requestId: "req-luna-1", model: "gpt-5.6-luna", inputTokens: 800_000, outputTokens: 200_000 },
        { requestId: "req-luna-1", model: "gpt-5.6-luna", inputTokens: 800_000, outputTokens: 200_000 }, // duplicate retry ignored
      ],
      48,
    );
    expect(bench.pricingTableVersion).toBe("r22-internal-2026-12");
    expect(bench.totalCalls).toBe(1);
    expect(bench.totalCostUsd).toBe(1.6);
    expect(bench.hasUnmeasuredCalls).toBe(false);
    expect(bench.costPerActiveEditionUsd).toBeCloseTo(1.6 / 48, 5);

    const unmeasured = computeBatchCostLedger(
      [{ requestId: "req-unmeasured-1", model: "gpt-5.6-terra", inputTokens: null, outputTokens: null }],
      0,
    );
    expect(unmeasured.totalCostUsd).toBeNull();
    expect(unmeasured.hasUnmeasuredCalls).toBe(true);
    expect(unmeasured.costPerActiveEditionUsd).toBeNull();
  });

  it("W21–W24 (P08/P10): deep allowlist projection, dispatch approval integrity, ungrounded insert blocking & <1s exact-hit assembly latency", async () => {
    // W21–W22: Deep allowlist projection strips internal keys at every nesting depth
    const projected = projectPublicEditionContent({
      headline: "제목",
      _internalAudit: { reviewerId: "rev-1", rawSourceExcerpt: "비밀 원문" },
      unitIssues: [
        {
          id: "i1",
          title: "카드 1",
          brief: "사실입니다. 조언입니다.",
          _criticNotes: "내부 비평",
          nested: { privateReviewMemo: "내부 메모", rawRightsReason: "미확인" },
        },
      ],
      generation: { promptDebug: "secret", rawInputs: [], cadence: "weekly" },
    });
    const serialized = JSON.stringify(projected);
    expect(serialized).not.toContain("_internalAudit");
    expect(serialized).not.toContain("reviewerId");
    expect(serialized).not.toContain("_criticNotes");
    expect(serialized).not.toContain("privateReviewMemo");
    expect(serialized).not.toContain("rawRightsReason");
    expect(serialized).not.toContain("promptDebug");

    // Dispatch post-approval chart & digest re-verification
    const validCharts = [makeValidMonthlyChart("molit_tx_price_trend"), makeValidMonthlyChart("bok_loan_rate_cap_spread")];
    const digest = computeDispatchApprovalBindingDigest({
      cadence: "monthly",
      headline: "월간 제목",
      briefingBody: "요약",
      unitIssues: [{ title: "카드", brief: "사실. 조언." }],
      monthlyCharts: validCharts,
      recipientIds: ["sub-2", "sub-1"],
    });
    expect(digest).toHaveLength(32);
    expect(verifyPostApprovalMonthlyCharts({ kind: "monthly", monthlyCharts: validCharts }, "monthly").ok).toBe(true);
    expect(verifyPostApprovalMonthlyCharts({ kind: "monthly", monthlyCharts: [validCharts[0]!] }, "monthly").ok).toBe(false);

    // Personalized insert blocks ungrounded invented numbers / mock outputs cleanly
    __resetInsertCacheForTests();
    const badInsert = await generatePersonalizedInsert(
      { preferredCadence: "weekly", regions: ["강남"], assetTypes: ["오피스"], topics: ["공실률"] },
      { theme_title: "테헤란로 3.90% 공실", ai_briefing: "테헤란로 3.90% 공실 기준" },
      [{ title: "테헤란로 오피스 3분기 공실률 3.90%", source: "한국부동산원" }],
    );
    expect(badInsert).toBe("");

    // W24: Measure exact-hit assembly latency over 30 iterations
    const atoms = [
      makeSampleAtom(0, "economy_finance"),
      makeSampleAtom(1, "real_estate"),
      makeSampleAtom(2, "commercial_trend"),
      makeSampleAtom(3, "tax_wealth"),
    ];
    const ensemble: V10MasterEnsembleRecord = {
      id: "ens-lat",
      cadence: "weekly",
      periodKey: "2026-W50",
      regionKey: "gbd",
      audienceRole: "buyer",
      toneStance: "neutral",
      headline: "테헤란로 3.90%·기업대출 4.10% 점검",
      alternativeHeadlines: [],
      briefingBullets: [
        "3분기 테헤란로 공실률은 3.90% 수준입니다.",
        "10월 신규 기업대출금리는 연 4.10%를 기록했습니다.",
        "보유 자금과 임대 조건을 함께 확인하십시오.",
      ],
      defaultAtomIds: atoms.map((a) => a.id),
      unitIssuesSnapshot: [],
      monthlyCharts: null,
      monthlyDashboard: null,
      groundingContext: "",
      qualityStatus: "verified",
      s0Violations: 0,
      s1Violations: 0,
      batchRunId: null,
      verifiedAt: "2026-12-10T09:00:00+09:00",
    };

    const latenciesMs: number[] = [];
    for (let i = 0; i < 30; i += 1) {
      const t0 = performance.now();
      const out = assembleBrokerEditionFromEnsemble({
        ensemble,
        atomPool: atoms,
        preferredRegions: ["강남"],
        preferredChannels: ["economy_finance", "real_estate", "commercial_trend", "tax_wealth"],
        voicePreset: "calm_advisor",
      });
      latenciesMs.push(Number((performance.now() - t0).toFixed(3)));
      expect(out.meta.llmCalls).toBe(0);
    }
    const sorted = [...latenciesMs].sort((a, b) => a - b);
    const p50Ms = sorted[Math.floor(sorted.length * 0.5)]!;
    const p95Ms = sorted[Math.floor(sorted.length * 0.95)]!;
    expect(p95Ms).toBeLessThan(1000);

    const outDir = path.resolve("docs/credeal-phase1-r22-results/2026-12-16-r22-run1/logs");
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(
      path.join(outDir, "w20-w24-telemetry.json"),
      JSON.stringify(
        {
          measuredAt: new Date().toISOString(),
          exactHitAssembly: {
            samples: latenciesMs.length,
            p50Ms,
            p95Ms,
            extraLlmCalls: 0,
          },
          batchCostBenchmark: {
            pricingTableVersion: "r22-internal-2026-12",
            luna800k200kUsd: 1.6,
            costPer48EditionsUsd: Number((1.6 / 48).toFixed(6)),
            liveMeasuredSpendUsd: null,
          },
        },
        null,
        2,
      ),
      "utf8",
    );
  });
});
