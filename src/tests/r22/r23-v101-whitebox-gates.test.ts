import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import {
  extractVerifiedNumericFacts,
  normalizePublisherSource,
  validateClaimTupleIntegrity,
} from "@/domain/external/fact-card-extractor";
import { detectStandardRegionsWithMacroSplit } from "@/domain/external/collector-regions";
import { extractStructuredFactAtoms } from "@/domain/magazine/fact-atoms";
import { buildSafeFactAtomFallbackBrief } from "@/domain/magazine/newsroom-engine";
import { buildPublicDataCreStories } from "@/domain/magazine/public-data-stories";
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
import { cleanV10Orthography, selectRegionAtoms } from "@/domain/magazine/v10-ensemble-batch";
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
    expect(ybdOff?.publishedAt).toBe("2026-10-28T00:00:00+09:00");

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
    expect(spStory?.publishedAt).toBe("2026-10-28T00:00:00+09:00");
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
});
