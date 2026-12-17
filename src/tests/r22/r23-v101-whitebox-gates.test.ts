import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import {
  extractVerifiedNumericFacts,
  normalizePublisherSource,
  validateClaimTupleIntegrity,
} from "@/domain/external/fact-card-extractor";
import {
  detectStandardRegions,
  detectStandardRegionsWithMacroSplit,
} from "@/domain/external/collector-regions";
import {
  hasUnanchoredMultiplierClaim,
  isArticleFreshForCadence,
  resolveNewsChannel,
} from "@/domain/magazine/news-channels";
import { evaluateCreNewsworthiness } from "@/domain/magazine/newsworthiness-gate";
import { extractStructuredFactAtoms } from "@/domain/magazine/fact-atoms";
import { buildSafeFactAtomFallbackBrief } from "@/domain/magazine/newsroom-engine";
import {
  buildPublicDataCreStories,
  buildRecentRegionalTxEventStories,
} from "@/domain/magazine/public-data-stories";
import { filterPoolForExternalLlmInput } from "@/domain/magazine/publish-rights-gate";
import {
  R22_COPY_BUDGET,
  applyKoreanOrphanNbspGuard,
  buildShortDeterministicAdvice,
  compressBriefingBulletToBudget,
  compressHeadlineToBudget,
  countNfcCodepoints,
  fitAdviceToRemainingBudget,
  fixInv07AssetTypeInText,
} from "@/domain/magazine/r22-contracts";
import {
  cleanV10FactOrthography,
  cleanV10Orthography,
  selectRegionAtoms,
} from "@/domain/magazine/v10-ensemble-batch";
import { lintNewsletterRecordV2 } from "@/lib/qa/live-pipeline-v2-linter";
import { hydrateMonthlyChartsFromRpcRows } from "@/domain/magazine/monthly-stats-hydration";
import { MonthlyGlassStatCard } from "@/components/magazine/MonthlyGlassStatCard";
import { buildSolapiV4RequestBody } from "@/domain/magazine/send-providers";
import {
  buildEightTrendAnalyses,
  persistTrendAnalysisRevisions,
} from "@/domain/trends/analysis-engine";
import { checkV9SymmetricInvariants } from "@/lib/qa/v9-symmetric-invariants";
import {
  toPreferredRegionLabelsForV10Key,
  type V10IssueAtomRecord,
} from "@/domain/magazine/v10-ensemble-types";

function makeAtom(overrides: Partial<V10IssueAtomRecord> = {}): V10IssueAtomRecord {
  const factLine =
    overrides.factLine ??
    "한국부동산원 3분기 조사에서 성수 상가 공실률은 4.37%입니다.";
  return {
    id: overrides.id ?? "atom-1",
    cadence: "weekly",
    periodKey: "2026-W51",
    eventClusterId: overrides.eventClusterId ?? "evt-1",
    channel: overrides.channel ?? "commercial_trend",
    memoTone: overrides.memoTone ?? "mint",
    regions: overrides.regions ?? ["seongsu"],
    licenseKind: overrides.licenseKind ?? "public_stat_open",
    sources: overrides.sources ?? [{ source: "한국부동산원", licenseKind: "public_stat_open" }],
    claimIr: overrides.claimIr ?? {},
    title: overrides.title ?? "성수 상가 저공실 4.37%",
    factLine,
    factLineSha256: overrides.factLineSha256 ?? "hash",
    actionVariants: overrides.actionVariants ?? {
      buyer: {
        positive: "임대 조건을 확인해 보시길 권합니다.",
        neutral: "현장 조건을 살펴보실 때입니다.",
        negative: "실수요 여력을 점검해 두셔야 합니다.",
      },
      owner: {
        positive: "재계약 조건을 확인해 보시길 권합니다.",
        neutral: "임차 구성을 살펴보실 때입니다.",
        negative: "유지비를 미리 점검해 두셔야 합니다.",
      },
    },
    endingTags: {},
    qualityStatus: "verified",
    invariantSummary: { s0Count: 0, s1Count: 0, messages: [] },
    sourcePublishedAt: overrides.sourcePublishedAt ?? "2026-12-15T09:00:00+09:00",
  };
}

describe("CREDEAL v10.1 / R2.3 Whitebox Regression Gates (F02–F11, EG-01–EG-10)", () => {
  it("F03/F04/EG-04: 복합 금액 '1억5975만원' 단일 파싱 · 매체 정규화('땅집고') · thin snippet 비문 차단", () => {
    const raw = "성수동1가 근린생활시설 최근 1년간 대지 3.3㎡당 1억5975만원 중앙값 기록";
    const metrics = extractVerifiedNumericFacts(raw);
    expect(metrics.some((m) => m.raw.includes("1억 5975만원"))).toBe(true);
    expect(metrics.some((m) => m.raw === "1억")).toBe(false);
    expect(metrics.some((m) => m.raw === "5975만원")).toBe(false);

    const atoms = extractStructuredFactAtoms({
      title: raw,
      summary: raw,
      source: "조선비즈",
      url: "https://realty.chosun.com/site/data/html_dir/2026/12/16/2026121600001.html",
    });
    expect(atoms.metrics.some((m) => m.raw.includes("1억 5975만원"))).toBe(true);
    expect(
      normalizePublisherSource({
        source: "조선비즈",
        url: "https://realty.chosun.com/site/data/html_dir/2026/12/16/test.html",
        title: "[땅집고] 성수동1가 빌딩",
      }),
    ).toBe("땅집고");

    const thinIntegrity = validateClaimTupleIntegrity({
      title: "성수동 빌딩 매각 사례",
      summary: "성수동 빌딩 3.3㎡ 1억 원 5975만 원",
      licenseKind: "publisher_link_only",
      factAtoms: extractStructuredFactAtoms({
        title: "성수동 빌딩 매각 사례",
        summary: "성수동 빌딩 3.3㎡ 1억 원 5975만 원",
      }),
    });
    expect(thinIntegrity.routeAsLinkCard).toBe(true);

    const safeBrief = buildSafeFactAtomFallbackBrief(
      {
        title: "성수동 빌딩 매각 사례",
        summary: "3.3㎡ 1억 원 5975만 원",
        source: "땅집고",
        licenseKind: "publisher_link_only",
      },
      "buyer",
    );
    expect(safeBrief).not.toMatch(/1억\s*원,\s*5975만\s*원이\s*나옵니다/);
    expect(safeBrief).toContain("땅집고");
  });

  it("F02/F05/EG-03/EG-10: R-ONE 520064는 '판교테크노밸리' 한정, 채권 하락(-18bp) 모순 금지, 한은 기준금리 변동 원자 생성", async () => {
    const fakeRows = [
      { provider: "reb_rone", series_code: "RONE_OFFICE_VACANCY", region_key: "seoul", period_label: "2026Q3", value: 5.38, unit: "%" },
      { provider: "reb_rone", series_code: "RONE_OFFICE_VACANCY", region_key: "bundang_pangyo", period_label: "2026Q3", value: 4.10, unit: "%" },
      { provider: "reb_rone", series_code: "RONE_OFFICE_VACANCY", region_key: "bundang_station", period_label: "2026Q3", value: 10.91, unit: "%" },
      { provider: "bok_ecos", series_code: "BOK_BASE_RATE", region_key: "national", period_label: "2026-11", value: 3.25, unit: "%" },
      { provider: "bok_ecos", series_code: "BOK_BASE_RATE", region_key: "national", period_label: "2026-10", value: 3.00, unit: "%" },
      { provider: "bok_ecos", series_code: "BOK_CORP_LOAN_NEW", region_key: "national", period_label: "2026-10", value: 4.55, unit: "%" },
      { provider: "bok_ecos", series_code: "BOK_KTB_3Y", region_key: "national", period_label: "2026-11", value: 3.68, unit: "%" },
      { provider: "bok_ecos", series_code: "BOK_KTB_3Y", region_key: "national", period_label: "2026-10", value: 3.86, unit: "%" },
      { provider: "bok_ecos", series_code: "BOK_CORP_BOND_AA3Y", region_key: "national", period_label: "2026-11", value: 4.36, unit: "%" },
      { provider: "bok_ecos", series_code: "BOK_CORP_BOND_AA3Y", region_key: "national", period_label: "2026-10", value: 4.55, unit: "%" },
    ];
    const mockSupabase = {
      from: (table: string) => ({
        select: () => ({
          in: () => ({
            order: () => ({
              limit: async () => ({ data: table === "market_macro_series" ? fakeRows : [], error: null }),
            }),
          }),
          gte: () => ({
            order: () => ({
              limit: async () => ({ data: [], error: null }),
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    const stories = await buildPublicDataCreStories(mockSupabase, {
      preferredRegions: ["분당·판교"],
      audienceRole: "buyer",
      cadence: "weekly",
      includeAllMajorRegions: true,
    });

    const bbdOffice = stories.find((s) => s.id.startsWith("pub-rone-office-bbd"));
    expect(bbdOffice?.title).toContain("판교테크노밸리");
    expect(bbdOffice?.title).not.toMatch(/^분당·판교 오피스 공실 4\.10%/);
    expect(bbdOffice?.regions).toEqual(["bundang_pangyo"]);

    const bondStory = stories.find((s) => s.id.startsWith("pub-bok-bond-spread"));
    expect(bondStory?.title).toContain("전월 대비 하락");
    expect(bondStory?.title).not.toContain("조달 부담 확대");

    const baseRateEvent = stories.find((s) => s.id.startsWith("pub-bok-base-rate-change"));
    expect(baseRateEvent).toBeDefined();
    expect(baseRateEvent?.summary).toContain("3.00%");
    expect(baseRateEvent?.summary).toContain("3.25%");
  });

  it("F09/F10/INV-REG-01: INV-08 대출금리 오탐 제거, CBRE 59% 통과, 타권역 혼입 S0 차단", () => {
    const violations = checkV9SymmetricInvariants({
      cadence: "monthly",
      audienceRole: "buyer",
      toneStance: "negative",
      preferredRegions: ["성수·서울숲"],
      headline: "성수 상가 4.37%, 분당 공실 10.91%",
      briefingBody:
        "• 성동구 통건물 10월 확정 거래는 1건입니다.\n• 10월 잠정 기업대출금리는 연 4.55%로 집계됐습니다.\n• 분당역세권 오피스 공실률은 10.91%입니다.",
      unitIssues: [
        {
          id: "u1",
          channel: "real_estate",
          memoTone: "sky",
          title: "CBRE 강남대로 상권 조사",
          brief:
            "CBRE 코리아 분석에서 최근 1년간 강남대로 상권 추정 매출의 59%는 의료·미용이었습니다. 관심 건물의 임대 구성을 확인해 두셔야 합니다.",
          sources: ["매일경제"],
        },
        {
          id: "u2",
          channel: "commercial_trend",
          memoTone: "mint",
          title: "성수(뚝섬) 중대형 상가 저공실",
          brief:
            "한국부동산원 3분기 조사에서 성수 중대형 상가 공실률은 4.37%입니다. 관심 건물의 임차 지속성을 살펴보실 때입니다.",
          sources: ["한국부동산원"],
        },
      ],
      groundingContext:
        "2026-10 마감 / 성수 상가 4.37% / 10월 잠정 기업대출금리 연 4.55% / 분당역세권 10.91% / CBRE 코리아 지난해 10월부터 올해 9월 1년간 강남대로 상권 추정 매출 59%",
    });

    // F09: 정상 '10월 잠정 기업대출금리'는 INV-08 오탐이 0건이어야 함
    expect(violations.some((v) => v.invariantId === "INV-08")).toBe(false);
    // F10: CBRE 59%는 누락 오탐이 없어야 함
    expect(violations.some((v) => v.slotId === "issues[0].factLine" && v.invariantId === "INV-15")).toBe(false);
    // INV-REG-01: 성수호에 분당 혼입 + 표지 이종 병치는 S0 차단
    expect(violations.some((v) => v.invariantId === "INV-REG-01" && v.severity === "S0")).toBe(true);
  });

  it("EG-02/EG-08: selectRegionAtoms 권역 하드 격리 + buyer 상속·증여세 분리 + all→seoul_all/unassigned 분리", () => {
    const seongsuAtom = makeAtom({ id: "a-seongsu", regions: ["seongsu"], channel: "commercial_trend" });
    const bundangAtom = makeAtom({
      id: "a-bundang",
      regions: ["bundang_pangyo"],
      channel: "real_estate",
      title: "분당역세권 오피스 공실 10.91%",
      factLine: "한국부동산원 3분기 분당역세권 오피스 공실률은 10.91%입니다.",
    });
    const macroInheritance = makeAtom({
      id: "a-inherit",
      regions: ["all"],
      channel: "tax_wealth",
      title: "OECD 상속·증여세 비중 2.4%",
      factLine: "한국 총조세 대비 상속·증여세 비중은 2.4%입니다.",
    });
    const macroNabo = makeAtom({
      id: "a-nabo",
      regions: ["all"],
      channel: "economy_finance",
      title: "한은 기준금리 3.25% 인상",
      factLine: "한국은행은 11월 기준금리를 연 3.25%로 인상했습니다.",
    });
    const macroInfra = makeAtom({
      id: "a-infra",
      regions: ["all"],
      channel: "culture_lifestyle",
      title: "서울 상업용 건축 트렌드",
      factLine: "서울 주요 상권의 리모델링 수요가 이어지고 있습니다.",
    });

    const selectedBuyer = selectRegionAtoms(
      [seongsuAtom, bundangAtom, macroInheritance, macroNabo, macroInfra],
      "seongsu",
      3,
      "weekly",
      "buyer",
    );
    expect(selectedBuyer.some((a) => a.id === "a-bundang")).toBe(false);
    expect(selectedBuyer.some((a) => a.id === "a-inherit")).toBe(false);

    const selectedOwner = selectRegionAtoms(
      [seongsuAtom, bundangAtom, macroInheritance, macroNabo],
      "seongsu",
      3,
      "weekly",
      "owner",
    );
    expect(selectedOwner.some((a) => a.id === "a-bundang")).toBe(false);
    expect(selectedOwner.some((a) => a.id === "a-inherit")).toBe(true);

    expect(detectStandardRegionsWithMacroSplit("한국은행 기준금리 3.25% 결정")).toEqual(["seoul_all"]);
    expect(detectStandardRegionsWithMacroSplit("글로벌 부동산 펀드 투자 동향")).toEqual(["unassigned"]);
  });

  it("EG-01/F11: R22_COPY_BUDGET 결정론적 압축기(<=44/<=23/<=96 NFC) · INV-07 자동수선 · NBSP 고아방지", () => {
    const compressedBullet = compressBriefingBulletToBudget(
      "성수 중대형 상가의 2026년 3분기 공실률은 한국부동산원 기준 4.37%로 서울 평균 9.90%보다 낮습니다.",
      R22_COPY_BUDGET.briefingMaxNfc,
    );
    expect(countNfcCodepoints(compressedBullet)).toBeLessThanOrEqual(44);
    expect(compressedBullet).toMatch(/서울\s*(?:상가|중대형\s*상가)\s*평균/);

    const compressedCover = compressHeadlineToBudget(
      "2026년 3분기 한국부동산원 성수 중대형 상가 공실률 4.37%, 서울 상가 평균 대비 절반",
      R22_COPY_BUDGET.coverMaxNfc.daily,
    );
    expect(countNfcCodepoints(compressedCover)).toBeLessThanOrEqual(R22_COPY_BUDGET.coverMaxNfc.daily);

    const shortAdvice = buildShortDeterministicAdvice("buyer", "real_estate", 0);
    const fitted = fitAdviceToRemainingBudget({
      factLine: "한국부동산원 3분기 성수 상가 공실률은 4.37%입니다.",
      preferredAdvice: "아주 길게 작성되어 96자 예산을 초과해 버리는 테스트용 장문 조언 문장이므로 반드시 짧은 후보로 치환돼야 하는 문장입니다.",
      fallbackAdvices: [shortAdvice],
      maxTotalChars: R22_COPY_BUDGET.cardBriefMaxNfc,
    });
    expect(fitted.ok).toBe(true);
    expect(fitted.totalChars).toBeLessThanOrEqual(96);

    const guarded = applyKoreanOrphanNbspGuard("3분기 성수 상가 공실률은 4.37% 입니다.");
    expect(guarded).toContain("\u00A0입니다.");
    expect(countNfcCodepoints(guarded)).toBe(countNfcCodepoints("3분기 성수 상가 공실률은 4.37% 입니다."));
  });

  it("F08 & Low-Sample Circle: 2026-05 기준금리 2.50% 보충, 결측 시 3.00% 대체 차단, 6열 표본 부족 '○' 렌더링", () => {
    const charts = hydrateMonthlyChartsFromRpcRows({
      regionKey: "seongsu",
      yearMonth: "2026-10",
      rpcRows: [
        { ym: "2026-05", tx_count: 1, gfa_median_manwon: null, gfa_sample_count: 1, land_median_manwon: null, land_sample_count: 1 },
        { ym: "2026-06", tx_count: 14, gfa_median_manwon: 6525, gfa_sample_count: 14, land_median_manwon: 7000, land_sample_count: 14 },
        { ym: "2026-07", tx_count: 8, gfa_median_manwon: 5900, gfa_sample_count: 8, land_median_manwon: 6200, land_sample_count: 8 },
        { ym: "2026-08", tx_count: 7, gfa_median_manwon: 6100, gfa_sample_count: 7, land_median_manwon: 6400, land_sample_count: 7 },
        { ym: "2026-09", tx_count: 8, gfa_median_manwon: 6200, gfa_sample_count: 8, land_median_manwon: 6500, land_sample_count: 8 },
        { ym: "2026-10", tx_count: 1, gfa_median_manwon: null, gfa_sample_count: 1, land_median_manwon: null, land_sample_count: 1 },
      ],
      bokLoanRates: [
        { ym: "202605", periodLabel: "26.05", corporateLoanRatePct: 4.13 },
        { ym: "202606", periodLabel: "26.06", corporateLoanRatePct: 4.20 },
        { ym: "202607", periodLabel: "26.07", corporateLoanRatePct: 4.30 },
        { ym: "202608", periodLabel: "26.08", corporateLoanRatePct: 4.38 },
        { ym: "202609", periodLabel: "26.09", corporateLoanRatePct: 4.49 },
        { ym: "202610", periodLabel: "26.10", corporateLoanRatePct: 4.55 },
      ],
      // 의도적으로 202605 기준금리 결측 상태로 202606부터 전달
      bokBaseRates: [
        { ym: "202606", ratePct: 2.50 },
        { ym: "202610", ratePct: 3.00 },
      ],
    });

    const txChart = charts.find((c) => c.chartType === "molit_tx_price_trend")!;
    const bokChart = charts.find((c) => c.chartType === "bok_loan_rate_cap_spread")!;
    expect(countNfcCodepoints(txChart.title)).toBeLessThanOrEqual(22);
    expect(countNfcCodepoints(bokChart.title)).toBeLessThanOrEqual(22);
    expect(bokChart.series[0]?.secondaryValue).toBe(2.5);

    const html = renderToStaticMarkup(React.createElement(MonthlyGlassStatCard, { index: 0, chart: txChart }));
    expect(html).toContain('data-testid="monthly-stat-low-sample-dot"');
    expect(html).toContain('data-testid="monthly-stat-low-sample-legend"');
  });

  it("trend_analysis_revisions & L01/L04: 분석 판본 멱등/리비전 증가 영속화 및 알림톡·원문 차단 검증", async () => {
    const stored: Array<Record<string, unknown>> = [];
    const mockSupabase = {
      from: (table: string) => {
        if (table !== "trend_analysis_revisions") throw new Error("unexpected table");
        return {
          select: () => ({
            in: () => ({
              order: async () => ({
                data: [...stored].sort((a, b) => Number(b.revision) - Number(a.revision)),
                error: null,
              }),
            }),
          }),
          insert: async (rows: Array<Record<string, unknown>>) => {
            stored.push(...rows);
            return { error: null };
          },
        };
      },
    } as unknown as SupabaseClient;

    const liveDetails = buildEightTrendAnalyses({
      regionKey: "gbd",
      syntheticFallbackAllowed: false,
      transactionsOverride: [
        { id: "t1", sigungu_code: "11680", transaction_date: "2026-09-12", transaction_price: 5_000_000_000, building_area: 500, building_type: "일반" },
        { id: "t2", sigungu_code: "11680", transaction_date: "2026-10-12", transaction_price: 8_000_000_000, building_area: 600, building_type: "일반" },
      ],
    });
    expect(liveDetails[0]?.synthetic).toBe(false);

    const firstSave = await persistTrendAnalysisRevisions(mockSupabase, liveDetails);
    expect(firstSave.persisted).toBe(liveDetails.length);

    const idempotentSave = await persistTrendAnalysisRevisions(mockSupabase, liveDetails);
    expect(idempotentSave.persisted).toBe(0);
    expect(idempotentSave.skippedUnchanged).toBe(liveDetails.length);

    // L01: 정보성 알림톡(ATA)에는 템플릿 외 광고 임의발송 금지, 친구톡만 광고(adFlag) 지원
    const ataBody = buildSolapiV4RequestBody({
      messageClass: "alimtalk_doi",
      to: "01012345678",
      from: "0212345678",
      pfId: "pf-test",
      templateId: "tpl-test",
      text: "뉴스레터 발송 안내",
    });
    expect(ataBody.messages[0]?.type).toBe("ATA");

    // L04: publisher_link_only는 원문 body/rawSourceExcerpt를 LLM 입력에서 제거
    const safePool = filterPoolForExternalLlmInput([
      {
        id: "media-1",
        title: "성수 빌딩 실거래",
        summary: "원문 문장 그대로 복사하면 안 되는 긴 본문 서술입니다.",
        source: "매일경제",
        licenseKind: "publisher_link_only",
      },
    ]);
    expect(safePool[0]?.rawSourceExcerpt).toBeUndefined();
    expect(safePool[0]?.summary).not.toContain("복사하면 안 되는");
  });

  it("v10.1.1: INV-03 높임주어 제거 · L0-NL-08/INV-15 표지 압축 · INV-07 서울평균 · L0-NL-01 공공통계 vs 언론 신선도", async () => {
    // 1) INV-03: '건물주께서는', '독자께서는', '소유주께서는', '매수자는' 제거
    expect(cleanV10Orthography("건물주께서는 만기 일정을 먼저 확인하는 편이 안전합니다.", "owner")).not.toMatch(
      /건물주께서는/,
    );
    expect(cleanV10Orthography("독자께서는 대출 금리를 먼저 따져 보실 때입니다.", "buyer")).not.toMatch(
      /독자께서는/,
    );
    expect(cleanV10Orthography("소유주께서는 재계약 조건을 확인해 두셔야 합니다.", "owner")).not.toMatch(
      /소유주께서는/,
    );
    expect(cleanV10Orthography("매수자는 실사 자료를 비교하는 일이 먼저입니다.", "buyer")).not.toMatch(
      /매수자는/,
    );

    // 2) compressHeadlineToBudget: trailing %/명사 보존 + 띄어쓰기 + 화살표 제거 + 길이 압축
    const tightH = compressHeadlineToBudget("여의도1.19%↑, 영등포4.74% 격차 확대 현황", 23);
    expect(tightH).not.toMatch(/↑|↓/);
    expect(tightH).not.toContain("여의도1.19%");
    expect(tightH).toContain("여의도 1.19%");
    expect(tightH).not.toMatch(/\d+(?:\.\d+)?\s*(?:%p|%)$/);
    expect(countNfcCodepoints(tightH)).toBeLessThanOrEqual(23);

    // 3) fixInv07AssetTypeInText
    expect(fixInv07AssetTypeInText("여의도 오피스 공실 1.19%, 서울 평균(5.38%) 하회입니다.")).toContain(
      "서울 오피스 평균",
    );
    expect(fixInv07AssetTypeInText("성수 중대형 상가 공실 4.37%, 서울 평균(9.90%) 하회입니다.")).toContain(
      "서울 상가 평균",
    );

    // 4) public-data-stories 2026-Q3 기간 추출 & L0-NL-01 공공통계(<=105d) vs 언론(>7d) 분기
    const fakeRows = [
      { provider: "reb_rone", series_code: "RONE_OFFICE_VACANCY", region_key: "seoul", period_label: "2026-Q3", value: 5.38, unit: "%" },
      { provider: "reb_rone", series_code: "RONE_OFFICE_VACANCY", region_key: "ybd", period_label: "2026-Q3", value: 1.19, unit: "%" },
    ];
    const mockSupabase = {
      from: (table: string) => ({
        select: () => ({
          in: () => ({
            order: () => ({
              limit: async () => ({ data: table === "market_macro_series" ? fakeRows : [], error: null }),
            }),
          }),
          gte: () => ({
            order: () => ({
              limit: async () => ({ data: [], error: null }),
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;
    const stories = await buildPublicDataCreStories(mockSupabase, {
      preferredRegions: ["여의도·영등포"],
      cadence: "daily",
      includeAllMajorRegions: false,
    });
    const ybdOff = stories.find((s) => s.id.startsWith("pub-rone-office-ybd"));
    // Rule 74 note: 한국부동산원(REB) 2026년 3분기 상업용부동산 임대동향 공식 보도일(2026-10-29, REB 보도자료 nttSn=118007) 반영
    expect(ybdOff?.publishedAt).toBe("2026-10-29T11:00:00+09:00");

    const l0Check = lintNewsletterRecordV2({
      id: "l0-fresh-check",
      category: "newsletter",
      title: "test",
      subtitle: "",
      auditFocus: "",
      cadence: "daily",
      toneStance: "neutral",
      voicePreset: "calm_advisor",
      audienceRole: "buyer",
      defaultFontScale: "normal",
      issueDate: "2026-12-16",
      preferredRegions: ["여의도·영등포"],
      preferredChannels: ["real_estate", "economy_finance", "commercial_trend"],
      brokerName: "빌딩파트너",
      brokerOffice: "빌딩파트너중개",
      brokerPhone: "02-0000-0000",
      rawCandidateArticles: [
        {
          id: "pub-rone-office-ybd-2026-Q3",
          title: "여의도 오피스 공실 1.19%",
          summary: "",
          channel: "real_estate",
          source: "공공데이터 분석 · 한국부동산원 R-ONE",
          publishedAt: "2026-10-28T00:00:00+09:00",
          fetchOrigin: "supabase_db",
        },
        {
          id: "press-stale-1",
          title: "여의도 사옥 노후 기사",
          summary: "",
          channel: "economy_finance",
          source: "매일경제",
          publishedAt: "2026-11-20T09:00:00+09:00",
          fetchOrigin: "supabase_db",
        },
      ],
      monthlyCharts: [],
      headline: "여의도 오피스 공실 1.19%",
      briefingBody: "• 여의도 오피스 공실은 1.19%입니다.\n• 기준금리는 연 3.25%입니다.\n• 임대 조건을 비교합니다.",
      unitIssues: [
        {
          id: "pub-rone-office-ybd-2026-Q3",
          channel: "real_estate",
          memoTone: "sky",
          title: "여의도 오피스 공실 1.19%",
          brief: "한국부동산원 3분기 여의도 오피스 공실률은 1.19%입니다. 임차 현황을 확인해 두셔야 합니다.",
          sources: ["공공데이터 분석 · 한국부동산원 R-ONE"],
          publishedAt: "2026-10-28T00:00:00+09:00",
        },
        {
          id: "press-stale-1",
          channel: "economy_finance",
          memoTone: "amber",
          title: "여의도 사옥 노후 기사",
          brief: "여의도 사옥 자금 조달 여건 변화가 관찰됐습니다. 대출 금리를 미리 비교해 보시길 권합니다.",
          sources: ["매일경제"],
          publishedAt: "2026-11-20T09:00:00+09:00",
        },
      ],
      selectedDeals: [],
      dealComments: {},
      clusterUsedFallback: false,
      modelSlug: "test",
      latencyMs: 100,
      warnings: [],
      oracles: [],
    });
    const l0FreshViolations = l0Check.filter((v) => v.ruleId === "L0-NL-01" && v.slotId.includes("publishedAt"));
    expect(l0FreshViolations.some((v) => v.slotId === "issue[0].publishedAt")).toBe(false);
    expect(l0FreshViolations.some((v) => v.slotId === "issue[1].publishedAt")).toBe(true);
  });

  it("v10.1.2: '2026 Q3' 공백 파싱 · songpa/mapo 분리 · seoul_all 라벨 · 월간 금리 INV-10/INV-03 교정", async () => {
    const fakeRows = [
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "seoul", period_label: "2026 Q3", value: 9.90, unit: "%" },
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "songpa_gangdong", period_label: "2026 Q3", value: 16.05, unit: "%" },
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "gangdong_cheonho", period_label: "2026 Q3", value: 9.49, unit: "%" },
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "yongsan_station", period_label: "2026 Q3", value: 11.2, unit: "%" },
    ];
    const mockSupabase = {
      from: (table: string) => ({
        select: () => ({
          in: () => ({
            order: () => ({
              limit: async () => ({ data: table === "market_macro_series" ? fakeRows : [], error: null }),
            }),
          }),
          gte: () => ({
            order: () => ({
              limit: async () => ({ data: [], error: null }),
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    const stories = await buildPublicDataCreStories(mockSupabase, {
      preferredRegions: ["강남·서초", "송파·강동", "마포·용산"],
      cadence: "monthly",
      includeAllMajorRegions: true,
    });
    const spStory = stories.find((s) => s.id.startsWith("pub-rone-retail-ys-sp"));
    // Rule 74 note: 한국부동산원(REB) 2026년 3분기 상업용부동산 임대동향 공식 보도일(2026-10-29, REB 보도자료 nttSn=118007) 반영
    expect(spStory?.publishedAt).toBe("2026-10-29T11:00:00+09:00");
    expect(spStory?.regions).toEqual(["songpa_gangdong"]);

    // multi-region 태그가 남아 있어도 잠실·송파 언급 원자는 mapo에서 격리됨
    const contaminatedAtom = makeAtom({
      id: "a-songpa-in-mapo",
      regions: ["songpa_gangdong", "mapo_yongsan"],
      channel: "commercial_trend",
      title: "잠실·송파 중대형 상가 공실 부담",
      factLine: "한국부동산원의 3분기 잠실·송파 중대형 상가 공실률은 16.05%입니다.",
    });
    const cleanMapoAtom = makeAtom({
      id: "a-mapo-pure",
      regions: ["mapo_yongsan"],
      channel: "commercial_trend",
      title: "마포권 중대형 상가 공실 격차",
      factLine: "한국부동산원의 3분기 마포 홍대·합정 중대형 상가 공실률은 8.39%입니다.",
    });
    const mapoSelected = selectRegionAtoms(
      [contaminatedAtom, cleanMapoAtom],
      "mapo",
      3,
      "monthly",
      "buyer",
    );
    expect(mapoSelected.some((a) => a.id === "a-songpa-in-mapo")).toBe(false);
    expect(mapoSelected.some((a) => a.id === "a-mapo-pure")).toBe(true);

    // seoul_all 라벨 포함 확인
    expect(toPreferredRegionLabelsForV10Key("seoul_all")).toContain("서울 전체");

    // 월간 브리핑 INV-10/INV-03 교정
    const fixedLoan = cleanV10Orthography(
      "한국은행의 10월 신규 기업대출금리는 잠정 연 4.55%, 11월 인상 전입니다.",
      "buyer",
    );
    expect(fixedLoan).toContain("예금은행의 10월 신규 기업대출금리");
    expect(fixedLoan).not.toMatch(/한국은행의\s*10월\s*신규/);
    expect(fixedLoan).toMatch(/인상\s*전\s*수치입니다\.$/);
  });

  it("v10.1.3: fixInv07AssetTypeInText 분당·판교 상가 9.90% 오매칭 차단 & INV-07 자산유형-수치 모순 S0 차단", () => {
    const retailFixed = fixInv07AssetTypeInText(
      "한국부동산원의 2026년 3분기 분당·판교 중대형 상가 공실률은 0.60%이고, 서울 평균은 9.90%입니다.",
    );
    expect(retailFixed).toContain("서울 상가 평균은 9.90%");
    expect(retailFixed).not.toContain("서울 오피스 평균");

    const officeFixed = fixInv07AssetTypeInText(
      "판교테크노밸리 오피스 공실률은 4.10%이고, 서울 평균은 5.38%입니다.",
    );
    expect(officeFixed).toContain("서울 오피스 평균은 5.38%");

    const invCheck = checkV9SymmetricInvariants({
      cadence: "daily",
      audienceRole: "owner",
      toneStance: "positive",
      preferredRegions: ["분당·판교"],
      headline: "분당·판교 상가 0.60%, 입지별 격차",
      briefingBody:
        "• 분당·판교 중대형 상가 공실률은 0.60%입니다.\n• 국고채 3년물 금리는 연 3.5% 미만입니다.\n• 분당역세권 오피스 공실률은 10.91%입니다.",
      unitIssues: [
        {
          id: "u-bad-inv07",
          channel: "commercial_trend",
          memoTone: "mint",
          title: "분당·판교 상가 극저공실",
          brief:
            "한국부동산원의 2026년 3분기 분당·판교 중대형 상가 공실률은 0.60%이고, 서울 오피스 평균은 9.90%입니다. 매각 시점을 비교하는 편이 안전합니다.",
          sources: ["한국부동산원"],
        },
      ],
      groundingContext: "분당·판교 중대형 상가 공실률 0.60%, 서울 상가 평균 9.90%",
    });
    expect(invCheck.some((v) => v.invariantId === "INV-07" && v.severity === "S0")).toBe(true);
  });

  it("v10.2 / R2.4: Round 2 프론티어 위원회 7대 지적(신분당선 오태깅·국고채 최종금리·분당역세권 상가·예정처 조사·범위 전도·3회 반복·월간 차트) 완전 폐쇄", async () => {
    // 1) 신분당선/수인분당선 노선명으로 인한 강남 논현동 기사의 분당 오태깅 차단
    expect(
      detectStandardRegions("신분당선 논현역 인근 서울시 논현동 20층 업무복합시설 수정가결"),
    ).toEqual(["gbd"]);

    const leakedNonhyeonAtom = makeAtom({
      id: "a-nonhyeon-multi",
      regions: ["gbd", "bundang_pangyo"],
      licenseKind: "gov_notice_fact",
      channel: "real_estate",
      title: "서울시 논현동 20층 업무복합시설 수정가결",
      factLine: "서울시는 12월 10일 논현동 20층 업무복합시설 지구단위계획을 수정가결했습니다.",
    });
    const leakedMuseumAtom = makeAtom({
      id: "a-museum-award",
      regions: ["songpa_gangdong"],
      licenseKind: "publisher_link_only",
      channel: "culture_lifestyle",
      title: "서울 건축문화대상 수상",
      factLine: "서서울미술관과 고덕 풍경채 어바니티가 한국건축문화대상 대통령상을 받았습니다.",
    });
    const cleanBundangOffice = makeAtom({
      id: "a-bbd-off",
      regions: ["bundang_pangyo"],
      channel: "real_estate",
      title: "판교테크노밸리 오피스 저공실",
      factLine: "한국부동산원의 3분기 판교테크노밸리 오피스 공실률은 4.10%, 분당역세권은 10.91%입니다.",
    });
    expect(
      selectRegionAtoms([leakedNonhyeonAtom, cleanBundangOffice], "bundang", 3, "daily", "owner").map(
        (a) => a.id,
      ),
    ).toEqual(["a-bbd-off"]);
    expect(
      selectRegionAtoms([leakedMuseumAtom], "songpa", 3, "weekly", "owner"),
    ).toHaveLength(0);
    expect(
      evaluateCreNewsworthiness({
        title: "서서울미술관·고덕 풍경채 어바니티 한국건축문화대상 대통령상",
        summary: "금천구 서서울미술관과 강동구 고덕 풍경채 어바니티가 수상했다.",
        channel: "culture_lifestyle",
      }).passed,
    ).toBe(false);

    // 2) KST 달력일 엄격 신선도(12월 1일 기사는 12월 16일 주간 14일 창 초과 차단) 및 무비교 배수 차단
    expect(
      isArticleFreshForCadence(
        "2026-12-01T18:00:00+09:00",
        "weekly",
        Date.parse("2026-12-16T09:00:00+09:00"),
      ),
    ).toBe(false);
    expect(hasUnanchoredMultiplierClaim("한국은행은 보험사의 PF 대출 축소 충격이 2배라고 밝혔습니다.")).toBe(
      true,
    );

    // 3) 언론사 섹션 접미어 정규화 & 오피스 거래대금('큰손들 뭉칫돈') 채널 오분류 차단
    expect(normalizePublisherSource({ source: "매일경제 경제" })).toBe("매일경제");
    expect(normalizePublisherSource({ source: "아시아경제 부동산" })).toBe("아시아경제");
    expect(
      resolveNewsChannel({
        channel: "economy_finance",
        title: "큰손들 뭉칫돈…10월 서울 오피스 빌딩 거래 2.3조 돌파",
        summary: "도심·강남권 비중이 90% 이상을 차지했다.",
      }),
    ).toBe("real_estate");

    // 4) 분당역세권 중대형 상가 0.60% & OECD 2024년 기준 / 예정처는 조사 보존 / owner '실행 전에'
    const fakeMacroRows = [
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "seoul", period_label: "2026 Q3", value: 9.90, unit: "%" },
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "bundang_pangyo", period_label: "2026 Q3", value: 0.60, unit: "%" },
    ];
    const mockSb = {
      from: (table: string) => ({
        select: () => ({
          in: () => ({
            order: () => ({
              limit: async () => ({ data: table === "market_macro_series" ? fakeMacroRows : [], error: null }),
            }),
          }),
          gte: () => ({
            order: () => ({
              limit: async () => ({ data: [], error: null }),
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;
    const pubStories = await buildPublicDataCreStories(mockSb, {
      preferredRegions: ["분당·판교"],
      cadence: "daily",
      includeAllMajorRegions: true,
    });
    const bbdRetail = pubStories.find((s) => s.id.startsWith("pub-rone-retail-bbd"));
    expect(bbdRetail?.title).toContain("분당역세권 중대형 상가");
    expect(bbdRetail?.summary).toContain("서울 중대형 상가 평균");
    const oecdTax = pubStories.find((s) => s.id.startsWith("pub-oecd-inheritance-tax"));
    expect(oecdTax?.summary).toContain("2024년 기준");
    expect(oecdTax?.summary).toContain("38개국 중 1위");

    const naboCompressed = compressBriefingBulletToBudget(
      "국회예산정책처는 개정세법으로 5년간 세수 11조 7,427억 원 순증을 추계했습니다.",
      44,
    );
    expect(naboCompressed).toContain("예정처는 개정세법으로");
    expect(cleanV10Orthography("공실 기간과 인수 금리를 따져 보실 때입니다.", "buyer")).toContain(
      "인수 대출 금리",
    );
    expect(cleanV10Orthography("보유 건물의 대출 조건을 계약 전에 따져 보실 때입니다.", "owner")).toContain(
      "실행 전에",
    );

    // 5) 대칭 불변식: 국고채 최종금리(S0), 언론사 예상치(S0), 범위 전도(S0), 3회 수치 반복(briefing S1)
    const r24Violations = checkV9SymmetricInvariants({
      cadence: "monthly",
      audienceRole: "owner",
      toneStance: "neutral",
      preferredRegions: ["여의도·영등포"],
      headline: "여의도 오피스 공실 1.19%, 조달 점검",
      briefingBody:
        "• 여의도 통건물 거래는 영등포 포함 10월 6건입니다.\n• 연합뉴스의 16일 국고채 3년물 최종금리 예상치는 연 3.50%입니다.\n• 여의도 오피스 공실은 1.19%입니다.",
      unitIssues: [
        {
          id: "u-ybd",
          channel: "real_estate",
          memoTone: "sky",
          title: "여의도 오피스 초저공실",
          brief:
            "한국부동산원의 3분기 여의도 오피스 공실률은 1.19%입니다. 만기 임차인의 재계약 조건을 미리 살피실 때입니다.",
          sources: ["한국부동산원"],
        },
      ],
      groundingContext: "여의도 오피스 공실률 1.19%, 연 3.50%",
    });
    expect(r24Violations.some((v) => v.invariantId === "INV-01" && v.exactQuote.includes("최종금리"))).toBe(true);
    expect(r24Violations.some((v) => v.invariantId === "INV-02" && v.exactQuote.includes("예상치"))).toBe(true);
    expect(r24Violations.some((v) => v.invariantId === "INV-02" && v.exactQuote.includes("영등포 포함"))).toBe(true);
    expect(
      r24Violations.some(
        (v) => v.invariantId === "INV-15" && v.severity === "S2" && v.slotId === "briefing[2]" && v.exactQuote === "1.19%",
      ),
    ).toBe(true);

    // 6) 월간 차트 2: '10월 기준금리' 중복 제거, 출처 부제 정돈, 순임대수입 운영비 이중차감 해소
    const buyerCharts = hydrateMonthlyChartsFromRpcRows({
      regionKey: "gbd",
      yearMonth: "2026-11",
      audienceRole: "buyer",
      rpcRows: [
        { ym: "2026-09", tx_count: 19, gfa_median_manwon: 4364, gfa_sample_count: 19, land_median_manwon: 8000, land_sample_count: 19 },
        { ym: "2026-10", tx_count: 23, gfa_median_manwon: 5210, gfa_sample_count: 23, land_median_manwon: 8500, land_sample_count: 23 },
      ],
      bokLoanRates: [
        { ym: "202609", periodLabel: "26.09", corporateLoanRatePct: 4.49 },
        { ym: "202610", periodLabel: "26.10", corporateLoanRatePct: 4.55 },
      ],
      bokBaseRates: [
        { ym: "202609", ratePct: 3.00 },
        { ym: "202610", ratePct: 3.00 },
        { ym: "202611", ratePct: 3.25 },
      ],
    });
    const bokBuyerChart = buyerCharts.find((c) => c.chartType === "bok_loan_rate_cap_spread")!;
    // Rule 74 note (v10.6.2 / R2.8): ChatGPT R6-6 권고('차트 2의 축약 출처를 한국은행 경제통계시스템(ECOS)으로 통일') 반영으로 키를 정식 기관명으로 갱신
    expect(bokBuyerChart.subtitle).toContain("한국은행 경제통계시스템(ECOS)");
    expect(bokBuyerChart.highlightMetric?.value).not.toContain("10월 기준금리");
    expect(bokBuyerChart.buyerImplication).toContain("운영비를 뺀 순임대수입으로 대출 이자를");

    // 7) v10.2.2 월간 금리 '연' 단위 보존·'3.25% 인상' 수준/변동 교정·OECD 44자·NABO 64자·평어 과거형 교정
    const rateCompressed = compressBriefingBulletToBudget(
      "10월 기업대출 잠정 4.55%, 11월 기준금리는 3.25%로 올랐습니다.",
      44,
    );
    expect(rateCompressed).toContain("연 4.55%");
    expect(rateCompressed).toContain("연 3.25%");
    expect(rateCompressed.length).toBeLessThanOrEqual(44);

    const levelDistortionFixed = cleanV10Orthography("11월 기준금리 연 3.25% 인상 전 수치입니다.");
    expect(levelDistortionFixed).toContain("0.25%p 인상(연 3.25%)");
    expect(levelDistortionFixed).not.toMatch(/3\.25%\s*인상/);

    const oecd42 = compressBriefingBulletToBudget(
      "한국 총조세 대비 상속·증여세는 2024년 기준 OECD 38개국 중 1위입니다.",
      44,
    );
    expect(oecd42.length).toBeLessThanOrEqual(44);
    expect(oecd42).toContain("2024년");
    expect(oecd42).toContain("OECD 38개국 중 1위");

    const nabo61 = compressBriefingBulletToBudget(
      "예정처는 개정세법으로 2027~2031년 5년간 세수가 11조 7,427억 원 순증하고 종부세는 약 10.5조 원 증가할 것으로 추계했습니다.",
      64,
    );
    expect(nabo61.length).toBeLessThanOrEqual(64);
    expect(nabo61).toContain("11조 7,427억 원 순증");
    expect(nabo61).toContain("종부세 약 10.5조 원");

    expect(
      cleanV10FactOrthography("한국부동산원의 2026년 3분기 중대형 상가 공실률은 성수(뚝섬) 4.37%·서울 9.90%였다."),
    ).toMatch(/9\.90%였습니다\.$/);

    // 8) v10.2.3 CBD 월간 브리핑 주어('종로·중구') 및 분당역세권 중대형 상가(0.60%) 카드 INV-16 오탐 방지
    const cbdAndBbdCheck = checkV9SymmetricInvariants({
      cadence: "monthly",
      audienceRole: "owner",
      toneStance: "positive",
      preferredRegions: ["종로·중구"],
      headline: "도심 상가 공실 11.59%, 서울 평균 상회",
      briefingBody:
        "• 종로·중구 통건물 10월 거래는 9건이며 평당가는 4,820만 원입니다.\n• 10월 기업대출 잠정 연 4.55%, 11월 기준금리 연 3.25%입니다.\n• 도심 중대형 상가 공실은 서울 중대형 상가 평균 9.90%보다 높습니다.",
      unitIssues: [
        {
          id: "u-cbd",
          channel: "commercial_trend",
          memoTone: "mint",
          title: "도심 중대형 상가 공실 격차",
          brief:
            "2026년 3분기 중대형 상가 공실률은 도심 11.59%, 서울 중대형 상가 평균 9.90%입니다. 만기 임차인의 재계약 조건을 미리 살피실 때입니다.",
          sources: ["한국부동산원"],
        },
      ],
      groundingContext: "종로·중구 통건물 9건, 도심 11.59%, 서울 중대형 상가 평균 9.90%",
    });
    expect(cbdAndBbdCheck.some((v) => v.slotId === "briefing[0]" && v.invariantId === "INV-10")).toBe(
      false,
    );

    const bbdRetailWithOfficeCtx = checkV9SymmetricInvariants({
      cadence: "monthly",
      audienceRole: "owner",
      toneStance: "positive",
      preferredRegions: ["분당·판교"],
      headline: "분당역세권 상가 공실 0.60% 초저공실",
      briefingBody:
        "• 분당구(판교 포함) 통건물 10월 거래는 4건입니다.\n• 10월 기업대출 잠정 연 4.55%, 11월 기준금리 연 3.25%입니다.\n• 판교테크노밸리 오피스 공실은 4.10%, 분당역세권은 10.91%입니다.",
      unitIssues: [
        {
          id: "u-bbd-retail",
          channel: "commercial_trend",
          memoTone: "mint",
          title: "분당역세권 상가 극저공실",
          brief:
            "2026년 3분기 중대형 상가 공실률은 분당역세권이 0.60%, 서울 중대형 상가 평균이 9.90%입니다. 인근 임대료와 갱신 일정을 확인해 보시면 좋겠습니다.",
          sources: ["한국부동산원"],
        },
      ],
      groundingContext: "분당역세권 중대형 상가 0.60%, 판교테크노밸리 4.10%, 분당역세권 오피스 10.91%",
    });
    expect(
      bbdRetailWithOfficeCtx.some((v) => v.slotId === "issues[0].factLine" && v.invariantId === "INV-16"),
    ).toBe(false);
  });

  it("v10.3 / R2.5: Round 3 프론티어 위원회 전수 지적(영등포신촌 8.06% 차단·분당 상가 표지 S0·NBSP 결합·참고값 제거·채널별 CTA·미근거 변화 제목·익명 출처 차단) 완전 폐쇄", () => {
    // 1) NBSP 고아 줄바꿈 가드: 붙여 쓴 종결 어절('8152억 원입니다.', '1위입니다.', '낮습니다.')에도 NBSP 100% 결합 & 글자수 불변
    const nbsp1 = applyKoreanOrphanNbspGuard("리츠 자산규모는 129조 8152억 원입니다.");
    const nbsp2 = applyKoreanOrphanNbspGuard("한국 상속·증여세 비중은 2024년 OECD 38개국 중 1위입니다.");
    const nbsp3 = applyKoreanOrphanNbspGuard("압구정 중대형 상가 공실은 4.87%로 청담보다 낮습니다.");
    expect(nbsp1.includes("\u00A0")).toBe(true);
    expect(nbsp2.includes("\u00A0")).toBe(true);
    expect(nbsp3.includes("\u00A0")).toBe(true);
    expect(countNfcCodepoints(nbsp1)).toBe(countNfcCodepoints("리츠 자산규모는 129조 8152억 원입니다."));

    // 2) 제목 메타 태그(', 참고값') 제거 및 '33층 안' -> '33층 계획안', '분당역세권 중대형 상가' 보존
    expect(compressHeadlineToBudget("성동구 통건물 잠정 5건, 참고값", 23)).toBe("성동구 통건물 잠정 5건");
    expect(compressHeadlineToBudget("풍납 33층 안 수정가결", 26)).toBe("풍납 33층 계획안 수정가결");
    expect(compressHeadlineToBudget("분당역세권 중대형 상가 공실 0.60%", 23)).toBe(
      "분당역세권 중대형 상가 공실 0.60%",
    );

    // 3) 국토부 공개자료 자체 집계 귀속 정정, '서울 상가 평균 9.90%' -> '서울 중대형 상가 평균', bp(%p) 병기, '기업대출 잠정' -> '기업대출금리'
    expect(cleanV10FactOrthography("국토부 집계로 최근 45일간 잠정 8건이 신고됐고 스프레드는 17bp였습니다.")).toContain(
      "국토부 공개자료 자체 집계 기준",
    );
    expect(cleanV10FactOrthography("스프레드는 17bp였습니다.")).toContain("17bp(0.17%p)");
    expect(
      cleanV10Orthography("분당역세권 중대형 상가 공실은 0.60%로 서울 상가 평균 9.90%보다 낮습니다."),
    ).toContain("서울 중대형 상가 평균 9.90%");
    expect(
      compressBriefingBulletToBudget("10월 기업대출 잠정 연 4.55%, 11월 기준금리 연 3.25%입니다.", 44),
    ).toContain("기업대출금리 잠정 연 4.55%");

    // 4) 채널별 짧은 결정론적 자문: 세제(tax_wealth) 카드에 임차/운영비 대신 부속토지·보유세·승계 자문 생성
    const taxBuyerAdvice = buildShortDeterministicAdvice("buyer", "tax_wealth", 0);
    const taxOwnerAdvice = buildShortDeterministicAdvice("owner", "tax_wealth", 1);
    expect(taxBuyerAdvice).toMatch(/부속토지|보유세|세후/);
    expect(taxOwnerAdvice).toMatch(/부속토지|승계|보유세/);

    // 5) 익명 출처('경제·업계 보도') 및 리츠 공시 조회 단신 차단
    expect(
      evaluateCreNewsworthiness({
        id: "anon-1",
        title: "한미 금리차 축소와 환율 영향",
        summary: "한국은행 기준금리 인상으로 한미 금리차가 17bp 축소됐다.",
        source: "경제·업계 보도",
        channel: "economy_finance",
        licenseKind: "publisher_link_only",
      }).passed,
    ).toBe(false);
    expect(
      evaluateCreNewsworthiness({
        id: "reits-portal-1",
        title: "국토부 리츠 정보 시스템 공시·자산 위치 확인",
        summary: "국토부는 리츠 정보 시스템에서 리츠 공시와 자산 위치를 확인할 수 있다고 안내했다.",
        source: "연합뉴스",
        channel: "real_estate",
        licenseKind: "publisher_link_only",
      }).passed,
    ).toBe(false);

    // 6) R3 Tier-A 대칭 불변식: '영등포·여의도 소규모 상가 8.06%', 표지 '분당 상가 공실 0.60%', 미근거 변화 제목, 2-% 표지 '공실' 누락 차단
    const r3Defects = checkV9SymmetricInvariants({
      cadence: "monthly",
      audienceRole: "owner",
      toneStance: "negative",
      preferredRegions: ["여의도·영등포"],
      headline: "압구정 상가 4.87%, 청담 26.40% 격차",
      briefingBody:
        "• 영등포구(여의도 포함) 통건물 10월 거래는 7건입니다.\n• 10월 기업대출금리 잠정 연 4.55%, 11월 기준금리 연 3.25%입니다.\n• 여의도 오피스 공실률은 상가보다 낮습니다.",
      unitIssues: [
        {
          id: "bad-ybd-806",
          channel: "commercial_trend",
          memoTone: "mint",
          title: "여의도·영등포 상가 공실, 참고값",
          brief:
            "한국부동산원의 2026년 3분기 영등포·여의도 소규모 상가 공실률은 8.06%입니다. 만기 임차인의 갱신 의향과 주변 임대료를 확인해 두셔야 합니다.",
          sources: ["한국부동산원"],
        },
        {
          id: "bad-trend-title",
          channel: "economy_finance",
          memoTone: "amber",
          title: "국고채 금리 하락과 대환 조건",
          brief:
            "한국은행의 2026년 11월 국고채 3년물 금리는 연 3.68%입니다. 기존 대출 대환 금리와 고정 비중을 먼저 확인해 두셔야 합니다.",
          sources: ["한국은행"],
        },
      ],
      groundingContext: "압구정 4.87%, 청담 26.40%, 영등포·여의도 소규모 상가 8.06%, 국고채 3년물 연 3.68%",
    });
    expect(r3Defects.some((v) => v.invariantId === "INV-07" && v.severity === "S0")).toBe(true);
    expect(r3Defects.some((v) => v.slotId === "issues[0].title" && v.invariantId === "INV-15" && v.severity === "S0")).toBe(true);
    expect(r3Defects.some((v) => v.slotId === "issues[1].title" && v.invariantId === "INV-16" && v.severity === "S0")).toBe(true);
    expect(r3Defects.some((v) => v.slotId === "headline" && v.invariantId === "INV-16")).toBe(true);
    expect(r3Defects.some((v) => v.slotId === "briefing[2]" && v.invariantId === "INV-15")).toBe(true);

    const bbdCoverOverbroad = checkV9SymmetricInvariants({
      cadence: "daily",
      audienceRole: "owner",
      toneStance: "positive",
      preferredRegions: ["분당·판교"],
      headline: "분당 상가 공실 0.60%, 운영 주목",
      briefingBody:
        "• 분당역세권 중대형 상가 공실은 0.60%로 서울 중대형 상가 평균 9.90%보다 낮습니다.\n• 11월 기준금리는 0.25%p 인상된 연 3.25%입니다.\n• 한국 상속·증여세 비중은 2024년 OECD 38개국 중 1위입니다.",
      unitIssues: [
        {
          id: "bbd-ret",
          channel: "commercial_trend",
          memoTone: "mint",
          title: "분당역세권 중대형 상가 저공실",
          brief:
            "한국부동산원의 2026년 3분기 분당역세권 중대형 상가 공실률은 0.60%로 서울 중대형 상가 평균(9.90%)을 밑돌았습니다. 인근 임대료와 갱신 일정을 확인해 보시면 좋겠습니다.",
          sources: ["한국부동산원"],
        },
      ],
      groundingContext: "분당역세권 중대형 상가 0.60%, 서울 중대형 상가 평균 9.90%, 기준금리 연 3.25%, 2024년 OECD 38개국 중 1위",
    });
    expect(
      bbdCoverOverbroad.some((v) => v.slotId === "headline" && v.invariantId === "INV-07" && v.severity === "S0"),
    ).toBe(true);
  });

  it("v10.4 / R2.6: Round 4 프론티어 위원회 3모델 전수 지적(R-ONE 10/29·채권 월평균 11/30·정밀 45일 구간·풍납동 7건 중 6건·판교테크노밸리 표지·경기 상가 평균·보여줍니다 NBSP·쉼표 숫자 공백·무수치 브리핑·positive 기회 어조) 완전 폐쇄", async () => {
    // 1) NBSP 가드: '보여줍니다.' 동사 어미 결합 및 숫자 앞 쉼표 띄어쓰기('4.55%,11월' -> '4.55%, 11월', '11조 7,427억' 보존)
    const nbspShow = applyKoreanOrphanNbspGuard("한국은행 통계는 10월 기업대출금리 잠정 연 4.55%를 보여줍니다.");
    expect(nbspShow.includes("\u00A0보여줍니다.")).toBe(true);

    const commaFixed = compressBriefingBulletToBudget(
      "10월 기업대출금리는 잠정 연 4.55%,11월 기준금리는 연 3.25%입니다.",
      44,
    );
    expect(commaFixed).toContain("4.55%, 11월");
    expect(countNfcCodepoints(commaFixed)).toBeLessThanOrEqual(44);
    expect(cleanV10FactOrthography("5년간 세수 11조 7,427억 원 순증,11월 기준입니다.")).toContain(
      "11조 7,427억 원 순증, 11월",
    );

    // 2) R-ONE 10/29 발표일, BOK 10월 대출 11/25, BOK 11월 국고채 월평균 11/30, 분당 경기 평균(11.97%), 송파 순수 권역 격리
    const macroRows = [
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "seoul", period_label: "2026 Q3", value: 9.9, unit: "%" },
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "gyeonggi", period_label: "2026 Q3", value: 11.97, unit: "%" },
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "bundang_pangyo", period_label: "2026 Q3", value: 0.6, unit: "%" },
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "songpa_gangdong", period_label: "2026 Q3", value: 16.05, unit: "%" },
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "gangdong_cheonho", period_label: "2026 Q3", value: 9.49, unit: "%" },
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "yongsan_station", period_label: "2026 Q3", value: 11.2, unit: "%" },
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "ybd_dangsan", period_label: "2026 Q3", value: 7.92, unit: "%" },
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "ybd_yeongdeungpo", period_label: "2026 Q3", value: 17.45, unit: "%" },
      { provider: "reb_rone", series_code: "RONE_SMALL_RETAIL_VACANCY", region_key: "ybd_yeongdeungpo", period_label: "2026 Q3", value: 6.61, unit: "%" },
      { provider: "bok_ecos", series_code: "BOK_CORP_LOAN_NEW", region_key: "national", period_label: "202610", value: 4.55, unit: "%" },
      { provider: "bok_ecos", series_code: "BOK_CORP_LOAN_NEW", region_key: "national", period_label: "202609", value: 4.49, unit: "%" },
      { provider: "bok_ecos", series_code: "BOK_KTB_3Y", region_key: "national", period_label: "2026-11", value: 3.683, unit: "%" },
      { provider: "bok_ecos", series_code: "BOK_KTB_3Y", region_key: "national", period_label: "2026-10", value: 3.861, unit: "%" },
      { provider: "bok_ecos", series_code: "BOK_CORP_BOND_AA3Y", region_key: "national", period_label: "2026-11", value: 4.364, unit: "%" },
      { provider: "bok_ecos", series_code: "BOK_CORP_BOND_AA3Y", region_key: "national", period_label: "2026-10", value: 4.549, unit: "%" },
    ];
    const mockSb = {
      from: (table: string) => ({
        select: () => ({
          in: () => ({
            order: () => ({
              limit: async () => ({ data: table === "market_macro_series" ? macroRows : [], error: null }),
            }),
          }),
          gte: () => ({
            order: () => ({
              limit: async () => ({ data: [], error: null }),
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    const stories = await buildPublicDataCreStories(mockSb, {
      preferredRegions: ["분당·판교", "송파·강동", "마포·용산", "여의도·영등포"],
      cadence: "monthly",
      includeAllMajorRegions: false,
    });
    const bbdStory = stories.find((s) => s.id.startsWith("pub-rone-retail-bbd"));
    expect(bbdStory?.publishedAt).toBe("2026-10-29T11:00:00+09:00");
    expect(bbdStory?.summary).toContain("경기 중대형 상가 평균(11.97%)");

    const spStory = stories.find((s) => s.id.startsWith("pub-rone-retail-ys-sp"));
    expect(spStory?.regions).toEqual(["songpa_gangdong"]);

    const ybdStory = stories.find((s) => s.id.startsWith("pub-rone-retail-ybd"));
    expect(ybdStory?.summary).toContain("당산역 7.92%");
    expect(ybdStory?.summary).toContain("6.61%");

    const loanStory = stories.find((s) => s.id.startsWith("pub-bok-curve-"));
    expect(loanStory?.publishedAt).toBe("2026-11-25T11:00:00+09:00");

    const bondStory = stories.find((s) => s.id.startsWith("pub-bok-bond-spread-"));
    expect(bondStory?.publishedAt).toBe("2026-11-30T16:30:00+09:00");
    expect(bondStory?.summary).toContain("월평균");

    // 3) 국토부 실거래 정확히 45일([11/3~12/17] 45일 vs 직전 [9/19~11/2] 45일, 11/2 경계일이 직전 45일로 분리되는지 검증)
    const txRows = [
      { sigungu_code: "11200", transaction_date: "2026-11-23", transaction_price: 85_000, building_type: "일반", cdeal_type: "", share_dealing_type: "" },
      { sigungu_code: "11200", transaction_date: "2026-11-03", transaction_price: 90_000, building_type: "일반", cdeal_type: "", share_dealing_type: "" },
      { sigungu_code: "11200", transaction_date: "2026-11-02", transaction_price: 75_000, building_type: "일반", cdeal_type: "", share_dealing_type: "" },
      { sigungu_code: "11200", transaction_date: "2026-09-19", transaction_price: 70_000, building_type: "일반", cdeal_type: "", share_dealing_type: "" },
    ];
    const txMockSb = {
      from: () => ({
        select: () => ({
          gte: () => ({
            order: () => ({
              limit: async () => ({ data: txRows, error: null }),
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;
    const txStories = await buildRecentRegionalTxEventStories(txMockSb, {
      asOfMs: Date.parse("2026-12-17T09:00:00+09:00"),
    });
    const seongsuTx = txStories.find((s) => s.regions?.includes("seongsu"));
    expect(seongsuTx?.title).toBe("성동구 통건물 45일 계약 잠정 2건");
    expect(seongsuTx?.summary).toContain("(11/3~12/17 계약 조회)");
    // Rule 74 note: ChatGPT·Claude R5 감사 지적 반영 — '최근 11/23'·'최근 계약 11/23'을 '최근 계약일 11/23'으로 명확화하고 출처를 '국토교통부 실거래가 공개시스템 공개자료 자체 집계'로 표기
    expect(seongsuTx?.summary).toContain("잠정 2건(직전 45일[9/19~11/2] 2건, 최근 계약일 11/23)");
    expect(seongsuTx?.source).toBe("국토교통부 실거래가 공개시스템 공개자료 자체 집계");

    // 4) 무수치 정책 안내 스텁 차단 및 positive 관점 기회형 CTA 보장
    expect(
      evaluateCreNewsworthiness({
        id: "stub-policy-1",
        title: "2026 종부세, 세율은 그대로인데 왜 늘었을까? 공시가격부터 납부 지원까지",
        summary: "정책브리핑 세제·금융 공식 발표는 2026년 종부세가 세율 유지에도 늘어난 이유를 공시가격과 납부 지원 측면에서 설명했습니다.",
        source: "대한민국 정책브리핑",
        channel: "tax_wealth",
        licenseKind: "gov_notice_fact",
      }).passed,
    ).toBe(false);

    for (let i = 0; i < 4; i += 1) {
      expect(buildShortDeterministicAdvice("buyer", "commercial_trend", i, "positive")).not.toContain("편이 안전합니다");
      expect(buildShortDeterministicAdvice("owner", "commercial_trend", i, "positive")).not.toContain("편이 안전합니다");
      expect(buildShortDeterministicAdvice("buyer", "tax_wealth", i, "positive")).toContain("관심 건물");
    }

    // 5) 표지 정규화 및 R4 대칭 불변식: '판교 오피스 4.10%' S0, '전체 6건 중 풍납동' S0, 무수치 브리핑 S1 차단
    expect(compressHeadlineToBudget("청담 대비 압구정 상가 4.87% 공실", 23)).toBe(
      "압구정 중대형 상가 공실 4.87%",
    );
    expect(compressHeadlineToBudget("판교 오피스 4.10%, 분당은 선별", 23)).toBe(
      "판교테크노밸리 오피스 4.10%",
    );

    const r4Violations = checkV9SymmetricInvariants({
      cadence: "weekly",
      audienceRole: "owner",
      toneStance: "negative",
      preferredRegions: ["송파·강동"],
      headline: "판교 오피스 4.10%, 분당은 선별",
      briefingBody:
        "• 한국부동산원의 2026년 3분기 잠실·송파 중대형 상가 공실은 컸습니다.\n• 한국은행 통계는 2026년 10월 기업의 신규 차입 비용을 보여줍니다.\n• 2024년 한국 총조세에서 상속·증여세가 차지한 비중은 2.4%입니다.",
      unitIssues: [
        {
          id: "u-pungnap-bad",
          channel: "real_estate",
          memoTone: "sky",
          title: "풍납동 공동주택 계획 수정가결",
          brief:
            "서울시 도시·건축공동위는 12월 9일 전체 6건 중 풍납동 33층 공동주택안을 수정가결했습니다. 보유 건물 주변의 구역 고시를 확인해 두셔야 합니다.",
          sources: ["매일일보"],
        },
      ],
      groundingContext:
        "판교테크노밸리 오피스 공실률 4.10%, 잠실·송파 중대형 상가 16.05%, 2024년 상속·증여세 2.4% OECD 38개국 중 1위",
    });
    expect(r4Violations.some((v) => v.slotId === "headline" && v.invariantId === "INV-07" && v.severity === "S0")).toBe(true);
    expect(r4Violations.some((v) => v.slotId === "issues[0].factLine" && v.invariantId === "INV-01" && v.severity === "S0")).toBe(true);
    expect(r4Violations.some((v) => v.slotId === "briefing[0]" && v.invariantId === "INV-15" && v.severity === "S1")).toBe(true);
    expect(r4Violations.some((v) => v.slotId === "briefing[1]" && v.invariantId === "INV-15" && v.severity === "S1")).toBe(true);
    expect(r4Violations.some((v) => v.slotId === "briefing[2]" && v.invariantId === "INV-07" && v.severity === "S1")).toBe(true);
  });

  it("v10.5 / R2.7: R5 3대 위원회 지적 전항목 — 일별 BOK 채권·자치구 폴백 정합·% 종결/매달린 꼬리 S0·동월 금리·차트 제목/AsOf 정밀 게이트", async () => {
    // 1) sigungu_code 누락 행도 자치구명(강남구 역삼동)으로 포착해 월간 차트 RPC와 100% 동일한 건수를 반환하고 일별 BOK 국고채 시계열을 생성
    const macroAndTxSb = {
      from: (table: string) => ({
        select: () => ({
          in: () => ({
            order: () => ({
              limit: async () => ({
                data:
                  table === "market_macro_series"
                    ? [
                        { provider: "bok_ecos", series_code: "BOK_KTB_3Y_DAILY", region_key: "national", period_label: "2026-12-17", value: 3.51, unit: "%" },
                        { provider: "bok_ecos", series_code: "BOK_KTB_3Y_DAILY", region_key: "national", period_label: "2026-12-10", value: 3.628, unit: "%" },
                        { provider: "bok_ecos", series_code: "BOK_CD_91D_DAILY", region_key: "national", period_label: "2026-12-17", value: 3.42, unit: "%" },
                        { provider: "bok_ecos", series_code: "BOK_BASE_RATE", region_key: "national", period_label: "2026-11", value: 3.25, unit: "%" },
                      ]
                    : [],
                error: null,
              }),
            }),
          }),
          gte: () => ({
            order: () => ({
              limit: async () => ({
                data:
                  table === "external_transactions"
                    ? [
                        { sigungu_code: "11650", district: "서초구", address: "서초구 서초동", transaction_date: "2026-12-04", transaction_price: 11_900_000_000, building_type: "일반", cdeal_type: "", share_dealing_type: "" },
                        { sigungu_code: null, district: "강남구", address: "강남구 역삼동 6**", transaction_date: "2026-11-26", transaction_price: 6_250_000_000, building_type: null, cdeal_type: null, share_dealing_type: null },
                      ]
                    : [],
                error: null,
              }),
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    const dailyPubStories = await buildPublicDataCreStories(macroAndTxSb, {
      preferredRegions: ["강남·서초"],
      cadence: "daily",
      asOfIso: "2026-12-17T18:00:00+09:00",
    });
    const ktbDaily = dailyPubStories.find((s) => s.id === "pub-bok-daily-ktb3y-2026-12-17");
    expect(ktbDaily?.source).toBe("한국은행 경제통계시스템(ECOS)");
    expect(ktbDaily?.title).toContain("3.510%");
    expect(ktbDaily?.summary).toContain("3.628%");

    const gbdTx = dailyPubStories.find((s) => s.id.startsWith("pub-molit-recent-gbd-"));
    expect(gbdTx?.title).toBe("강남·서초 통건물 45일 계약 잠정 2건");
    expect(gbdTx?.source).toBe("국토교통부 실거래가 공개시스템 공개자료 자체 집계");

    // 2) 표지 정규화: '주목' 제거, '저공실 X%' 어순 교정, ', 상가 부담' 매달린 꼬리 제거
    expect(compressHeadlineToBudget("압구정 중대형 상가 공실 4.87% 주목", 23)).toBe(
      "압구정 중대형 상가 공실 4.87% 양호",
    );
    expect(compressHeadlineToBudget("여의도 오피스 공실 1.19%, 상가 부담", 26)).not.toContain("상가 부담");

    // 3) 월간 차트: YBD 차트1 제목 '영등포구 통건물 실거래·평당가', 차트1·2 YYYY-MM AsOf 통일 및 11월 25일 공표·월말 기준 표기
    const ybdMonthlyCharts = hydrateMonthlyChartsFromRpcRows({
      regionKey: "ybd",
      yearMonth: "2026-11",
      audienceRole: "owner",
      includeConstructionCostChart: false,
      rpcRows: [
        { ym: "2026-09", tx_count: 7, gfa_sample_count: 7, land_sample_count: 7, gfa_median_manwon: 3638, land_median_manwon: 8100 },
        { ym: "2026-10", tx_count: 6, gfa_sample_count: 6, land_sample_count: 6, gfa_median_manwon: 2528, land_median_manwon: 7400 },
        { ym: "2026-11", tx_count: 4, gfa_sample_count: 4, land_sample_count: 4, gfa_median_manwon: 2910, land_median_manwon: 7900 },
      ],
      bokLoanRates: [
        { ym: "202609", periodLabel: "26.09", corporateLoanRatePct: 4.49 },
        { ym: "202610", periodLabel: "26.10", corporateLoanRatePct: 4.55 },
      ],
      bokBaseRates: [
        { ym: "202609", ratePct: 3.0 },
        { ym: "202610", ratePct: 3.0 },
        { ym: "202611", ratePct: 3.25 },
      ],
    });
    expect(ybdMonthlyCharts[0]?.title).toBe("영등포구 통건물 실거래·평당가");
    expect(ybdMonthlyCharts[0]?.asOf).toBe("2026-10 마감 (2026-11 잠정)");
    expect(ybdMonthlyCharts[1]?.asOf).toBe("2026-10 잠정 (2026-11-25 공표)");
    expect(ybdMonthlyCharts[1]?.authorityLabel).toContain("월말 기준금리");

    // 4) 대칭 불변식: '%' 종결 표지 S0, ', 상가 부담' S0, 성수 표지 평균 단독 S0, '판교보다' S0, 월간 이월 금리 병치 S0
    const r5Inv = checkV9SymmetricInvariants({
      cadence: "monthly",
      audienceRole: "owner",
      toneStance: "neutral",
      preferredRegions: ["여의도·영등포"],
      headline: "여의도 오피스 공실 1.19%, 상가 부담",
      briefingBody:
        "• 영등포구 통건물 10월 거래는 6건입니다.\n• 10월 기업대출금리 잠정 연 4.55%, 11월 기준금리 연 3.25%입니다.\n• 여의도 오피스 공실률은 1.19%입니다.",
      unitIssues: [
        {
          id: "u-ybd-1",
          channel: "real_estate",
          memoTone: "sky",
          title: "여의도·서울 오피스 공실률 비교",
          brief:
            "한국부동산원의 2026년 3분기 오피스 공실률은 여의도 1.19%, 서울 오피스 평균 5.38%입니다. 낮은 공실 여건을 반영해 재계약 임대 조건을 조율해 보실 때입니다.",
          sources: ["한국부동산원 R-ONE"],
        },
      ],
      groundingContext: "여의도 오피스 공실률 1.19%, 서울 오피스 평균 5.38%, 10월 기업대출금리 4.55%, 기준금리 3.25%",
    });
    expect(r5Inv.some((v) => v.slotId === "headline" && v.invariantId === "INV-16" && v.severity === "S0")).toBe(true);
    expect(r5Inv.some((v) => v.slotId === "briefing[1]" && v.invariantId === "INV-07" && v.severity === "S0")).toBe(true);

    // 5) negative 관점 단언: 부드러운 안심형 어미('충분합니다'/'좋겠습니다') 및 '부속토지 세후 수지' 오류 원천 배제
    for (let i = 0; i < 4; i += 1) {
      expect(buildShortDeterministicAdvice("buyer", "tax_wealth", i, "negative")).not.toMatch(/충분합니다|좋겠습니다|부속토지\s*세후\s*수지/);
      expect(buildShortDeterministicAdvice("owner", "real_estate", i, "negative")).not.toMatch(/충분합니다|좋겠습니다/);
    }

    // 6) v10.5.1 R6 자체 검수 단언: 27자 표지 자동 압축(<=26자), 단일 수치 '% 격차'->'% 집계', '중대형 상가' 문장 내 '서울 평균' 보존
    const pangyo27 = compressHeadlineToBudget("판교테크노밸리 오피스 공실 4.10%, 선별 매입", 26);
    expect(pangyo27).toBe("판교테크노밸리 오피스 공실 4.10% 양호");
    expect(countNfcCodepoints(pangyo27)).toBeLessThanOrEqual(23);

    // Rule 74 note (v10.6 / R2.8): Round 6 Claude가 단일 수치 꼬리 '% 집계'를 방향 없는 빈 꼬리로 지적했다.
    // 17.45%는 공실률 9% 이상이므로 사실에 맞는 판단어 '고공실'로 키를 갱신한다(<=5% 양호, 5~9% 보합). 제품 결함을 키 완화로 통과시킨 것이 아님.
    const ydpSingleGap = compressHeadlineToBudget("영등포역 중대형 상가 공실 17.45% 격차", 26);
    expect(ydpSingleGap).toBe("영등포역 중대형 상가 공실 17.45% 고공실");

    const preservedMidRetail = cleanV10FactOrthography(
      fixInv07AssetTypeInText(
        "한국부동산원의 2026년 3분기 중대형 상가 공실률은 잠실·송파 16.05%, 서울 평균 9.90%입니다.",
      ),
    );
    expect(preservedMidRetail).not.toContain("서울 상가 평균");
    expect(preservedMidRetail).toContain("서울 중대형 상가 평균 9.90%");
  });
});
