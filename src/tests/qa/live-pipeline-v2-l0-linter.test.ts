import { describe, expect, it } from "vitest";
import { finalizeDealCardCopyLine } from "@/lib/deal-card/ai-copy-finalize";
import { parseMemoIntoCard4 } from "@/lib/deal-card/memo-pairing";
import {
  clusterArticlesIntoFiveIssues,
  formatAxiosTwoLineBrief,
  formatShortIssueSource,
  humanizeBuyerCopy,
  isBodylessNewsStub,
} from "@/domain/magazine/issue-clustering";
import {
  buildDefaultMonthlyGraphicPair,
  hydrateMonthlyChartsFromDbRows,
  hydrateMonthlyChartsFromRpcRows,
  resolveMonthlyTxWindowEndDateExclusive,
  resolveMonthlyTxWindowStartDate,
} from "@/domain/magazine/monthly-stats-hydration";
import { classifyEventCategory } from "@/domain/magazine/event-taxonomy-c1-c8";
import { deriveDashboardRowsFromIssues } from "@/domain/magazine/monthly-dashboard";
import { evaluateCreNewsworthiness } from "@/domain/magazine/newsworthiness-gate";
import { finalizeV7HolisticEdition } from "@/ai/prompts/magazine-newsroom-v7";
import { scrubPublicNewsTextForEgress } from "@/lib/qa/live-14-council";
import {
  hasUnanchoredMultiplierClaim,
  isCreRelevantArticle,
  isFactlessOrUnderSpecifiedStub,
} from "@/domain/magazine/news-channels";
import {
  ensureTwoSentenceAxiosBrief,
  normalizeMagazineEditorialCopy,
  repairAxiosClusterOutputBlock,
  repairCommentOutputBlock,
  repairDraftOutputBlock,
  repairExtrinsicEntityAndPartialScope,
} from "@/ai/prompts/magazine-taskflow";
import {
  finalizeNewsletterDealCommentSSOT,
  normalizeNewsletterDealAreaLabel,
} from "@/domain/magazine/deal-bridge-composer";
import type {
  Live14CaseShowcaseDataset,
  LiveDealCardCaseRecord,
  LiveNewsletterCaseRecord,
} from "@/lib/qa/live-14case-showcase-types";
import {
  classifyNewsLicenseKind,
  detectCompetitorPrArticle,
  extractStructuredFactAtoms,
  findVerbatimCopyOverlap,
  formatFactAtomsForLlm,
} from "@/domain/magazine/fact-atoms";
import { filterPoolForExternalLlmInput } from "@/domain/magazine/publish-rights-gate";
import {
  lintDealCardRecordV2,
  lintLiveDatasetV2,
  lintNewsletterRecordV2,
  selectSmartCouncilSubset,
} from "@/lib/qa/live-pipeline-v2-linter";

function makeCleanDeal(id = "DC-GEN2-01", overrides: Partial<LiveDealCardCaseRecord> = {}): LiveDealCardCaseRecord {
  return {
    id,
    category: "dealcard",
    title: "신사동 근생",
    subtitle: "만실 수익형",
    auditFocus: "블라인드 검증",
    rawWildMemo: "강남구 신사동 612-8 청담빌딩 / 25m 대로변 / 2016년 준공 / 월세 3,450만 / 자주식 주차 6대 / 매가 135억",
    forbiddenBlindTokens: ["612-8", "청담빌딩"],
    parsedBaselineCard4: {
      region: "강남구 신사동",
      use: "근린생활시설",
      area: "연면적 200평대",
      priceBand: "130억대",
      headline: "가로수길 인접 수익형 근생",
      posture: "income",
      points: [
        "월 임대료 3,400만원대 확보",
        "2010년대 준공·상태 양호",
        "자주식 주차 5대 이상 확보",
      ],
      provenance: { points: ["public", "broker", "ai"] },
      card4_version: 1,
    },
    finalCard4: {
      region: "강남구 신사동",
      use: "근린생활시설",
      area: "연면적 200평대",
      priceBand: "130억대",
      headline: "신사 가로수길 이면 만실 근생",
      posture: "income",
      points: [
        "월 임대료 3,400만원대 확보",
        "2010년대 준공, 외관 관리 양호",
        "자주식 주차 5대 이상 확보",
      ],
      provenance: { points: ["public", "broker", "ai"] },
      card4_version: 1,
    },
    pointCandidates: [],
    aiSource: "llm",
    modelSlug: "gpt-5.4-mini",
    latencyMs: 500,
    warnings: [],
    oracles: [{ id: "DC-OR-01", label: "직출", passed: true, detail: "ok", severity: "S0" }],
    ...overrides,
  };
}

function makeCleanNewsletter(
  id = "NL-GEN2-M1",
  overrides: Partial<LiveNewsletterCaseRecord> = {},
): LiveNewsletterCaseRecord {
  const deals = [makeCleanDeal("DC-GEN2-01")];
  return {
    id,
    category: "newsletter",
    title: "월간 브리핑",
    subtitle: "실측 + 차트",
    auditFocus: "제목 호응 및 차트",
    cadence: "monthly",
    toneStance: "neutral",
    voicePreset: "calm_advisor",
    audienceRole: "buyer",
    defaultFontScale: "normal",
    yearMonthLabel: "2026년 12월",
    issueDate: "2026-12-12",
    monthlyRegion: "ybd",
    preferredRegions: ["여의도"],
    preferredChannels: ["real_estate", "economy_finance", "tax_wealth", "culture_lifestyle", "commercial_trend"],
    brokerName: "박중개",
    brokerOffice: "테스트중개법인",
    brokerPhone: "02-555-0101",
    rawCandidateArticles: [],
    monthlyCharts: [
      {
        id: "c1",
        regionKey: "ybd",
        regionLabel: "여의도권",
        chartType: "molit_tx_price_trend",
        title: "여의도권 통건물 월별 실거래 건수 추이",
        subtitle: "월별 통건물 실거래 추이",
        authorityLabel: "국토교통부 실거래가 공개시스템",
        asOf: "2026 하반기 참고",
        unit: "만원/평",
        highlightMetric: {
          label: "RC조 참고 공사비",
          value: "RC조 기준 평당 980만 원",
          deltaText: "골조+기본마감 기준 · 실견적 별도",
          tone: "neutral",
        },
        series: [
          { label: "철골조", primaryValue: 1100, displayPrimary: "1,100만" },
          { label: "RC조", primaryValue: 980, displayPrimary: "980만" },
        ],
        buyerImplication: "수선비 사전 반영",
      },
      {
        id: "c2",
        regionKey: "ybd",
        regionLabel: "여의도권",
        chartType: "bok_loan_rate_cap_spread",
        title: "여의도권 금리·수익률 비교 참고치",
        subtitle: "금리 vs 수익률 비교",
        authorityLabel: "한은 기준금리(26.11.26) · 당사 기준 참고표",
        asOf: "시장 기준 참고치 기준",
        unit: "%",
        highlightMetric: {
          label: "예시 대출금리 · 여의도권 예상 임대수익률",
          value: "대출금리 연 4.20% · 임대수익률 연 3.80%",
          deltaText: "예시 대출금리가 임대수익률보다 0.40%p 높음",
          tone: "neutral",
        },
        series: [
          { label: "대출금리", primaryValue: 4.2, displayPrimary: "4.20%" },
          { label: "수익률", primaryValue: 3.8, displayPrimary: "3.80%" },
        ],
        buyerImplication: "대출 조건 보수 점검",
      },
    ],
    headline: "연준 금리 기조 속 여의도 프라임 임차 안정 주목",
    briefingBody: [
      "• 여의도권 중소형 빌딩 거래액이 전월의 약 2배 수준으로 집계됐습니다.",
      "• 기업대출 금리 변동에 따라 자기자본 비중별 수익률 차이를 따져봐야 합니다.",
      "• 법인 임차 비율이 높은 건물 중심으로 매수 문의가 이어집니다.",
    ].join("\n"),
    unitIssues: [
      {
        id: "i1",
        title: "여의도 오피스빌딩 거래액 4,230억 원 기록",
        brief: "여의도 권역 오피스 거래액이 전월의 약 2배로 증가했습니다. 차입 비용과 임차 구조를 함께 비교해 볼 수 있습니다.",
        memoTone: "sky",
        channel: "real_estate",
        sentiment: "neutral",
        sources: ["경제신문"],
      },
      {
        id: "i2",
        title: "기준금리 연 3.25% 유지, 신규 대출 여건 점검",
        brief: "한국은행 기준금리가 연 3.25%로 유지되며 금융권 조달 여건이 엇갈렸습니다. 신규 담보대출 시 이자 부담을 먼저 살필 필요가 있습니다.",
        memoTone: "amber",
        channel: "economy_finance",
        sentiment: "neutral",
        sources: ["금융일보"],
      },
      {
        id: "i3",
        title: "상증세법 제60조 감정평가 평가기간 기준 안내",
        brief: "상증세법 제60조 기준 평가기간은 증여일 전 6개월·후 3개월입니다. 기간 밖 사후 감정가 인정 요건도 함께 확인해야 합니다.",
        memoTone: "peach",
        channel: "tax_wealth",
        sentiment: "neutral",
        sources: ["조세경제"],
      },
      {
        id: "i4",
        title: "한강 수변 야간 개방 문화공간 방문 증가",
        brief: "한강 수변 문화시설이 밤 11시까지 여는 프로그램을 확대했습니다. 저녁 시간대 역세권 상권 유동 변화를 가늠할 사례입니다.",
        memoTone: "lavender",
        channel: "culture_lifestyle",
        sentiment: "bullish",
        sources: ["문화일보"],
      },
      {
        id: "i5",
        title: "성수 무신사 매장 조성 비용 예산 대비 10% 절감",
        brief: "무신사 매장 조성 비용은 예산 대비 10% 절감됐다고 밝혔습니다. 리모델링 검토 시 초기 설계 단계의 예산 검증이 중요합니다.",
        memoTone: "mint",
        channel: "commercial_trend",
        sentiment: "bullish",
        sources: ["유통뉴스"],
      },
    ],
    selectedDeals: [
      {
        id: deals[0].id,
        title: deals[0].finalCard4.headline || "신사 근생",
        address: "서울특별시 강남구 신사동",
        areaSignal: "강남구 신사동",
        assetType: "근린생활시설",
        price: "130억대",
        priceBand: "130억대",
        areaLabel: "연면적 200평대",
        yield: "연 3.8%",
        photoUrl: "",
      },
    ],
    dealComments: {
      "DC-GEN2-01": "신사동 대로변에서 월 3,400만원대 임대료가 확인되는 만실 근생입니다. 자주식 주차 5대 이상으로 임차 선호도가 높습니다.",
    },
    clusterUsedFallback: false,
    modelSlug: "gpt-5.4-mini",
    latencyMs: 900,
    warnings: [],
    oracles: [{ id: "NL-OR-01", label: "직출", passed: true, detail: "ok", severity: "S0" }],
    ...overrides,
  };
}

describe("Wave 1 SSOT: finalizeDealCardCopyLine & L0 Pre-LLM Linter", () => {
  it("finalizeDealCardCopyLine: 리모델링 연도 구간화·프랜차이즈 중립화·협의 기회 실격을 일관 적용한다", () => {
    const remodeled = finalizeDealCardCopyLine("2022년 외관 리모델링 완료", {
      isHeadline: false,
      region: "마포구 서교동",
      use: "근린생활시설",
      factContext: "2022년 외관 리모델링 2020년대",
    });
    expect(remodeled.line).toContain("2020년대 외관 리모델링");
    expect(remodeled.line).not.toContain("2022년");

    const franchise = finalizeDealCardCopyLine("1층 대형 프랜차이즈가 임차 중", {
      isHeadline: false,
      region: "강남구 신사동",
      use: "근린생활시설",
      factContext: "1층 대형 프랜차이즈",
    });
    expect(franchise.line).toContain("대형 브랜드 매장이 입점");
    expect(franchise.line).not.toContain("대형 프랜차이즈");

    const opportunity = finalizeDealCardCopyLine("합리적 매입 조건 협의 기회", {
      isHeadline: false,
      region: "강동구 천호동",
      use: "근린생활시설",
      factContext: "매입 조건 협의",
    });
    expect(opportunity.line).toBe("");

    const trophyHeadline = finalizeDealCardCopyLine("국회의사당역 지상 임대층 만실 빌딩", {
      isHeadline: true,
      region: "여의도권",
      use: "업무시설",
      factContext: "여의도권 국회의사당역 법인 임차 오피스",
    });
    expect(trophyHeadline.line).not.toContain("국회의사당역");
    expect(trophyHeadline.line).toContain("여의도권");
  });

  it("lintDealCardRecordV2 & lintNewsletterRecordV2: 정상 v2 레코드는 P0 위반 0건으로 통과한다", () => {
    const dc = makeCleanDeal();
    const dealMap = new Map([[dc.id, dc]]);
    const nl = makeCleanNewsletter();

    const dcViolations = lintDealCardRecordV2(dc).filter((v) => v.severity === "P0");
    const nlViolations = lintNewsletterRecordV2(nl, dealMap).filter((v) => v.severity === "P0");
    expect(dcViolations).toEqual([]);
    expect(nlViolations).toEqual([]);
  });

  it("L0 Linter: 경품/스탬프투어·v2026-H2·60조 약칭·정밀연도·자주식 창작 결함을 각각 해당 ruleId로 적발한다", () => {
    const badDeal = makeCleanDeal("DC-BAD", {
      rawWildMemo: "서초구 양재동 110-5 / 기계식 주차 14대 / 공실 포함",
      forbiddenBlindTokens: ["110-5"],
      finalCard4: {
        region: "서초구 양재동",
        use: "근린생활시설",
        area: "연면적 200평대",
        priceBand: "95억",
        headline: "양재동 110-5 전 층 만실 빌딩",
        posture: "income",
        points: [
          "2022년 외관 리모델링 완료",
          "자주식 주차 14대 확보",
          "매입 조건 협의 기회",
        ],
        provenance: { points: ["public", "broker", "ai"] },
        card4_version: 1,
      },
    });
    const dcRuleIds = new Set(lintDealCardRecordV2(badDeal).map((v) => v.ruleId));
    expect(dcRuleIds.has("L0-DC-01")).toBe(true);
    expect(dcRuleIds.has("L0-DC-03")).toBe(true);
    expect(dcRuleIds.has("L0-DC-04")).toBe(true);
    expect(dcRuleIds.has("L0-DC-06")).toBe(true);

    const badNl = makeCleanNewsletter("NL-BAD", {
      monthlyCharts: [
        {
          id: "bad-c",
          regionKey: "ybd",
          regionLabel: "여의도권",
          chartType: "bok_loan_rate_cap_spread",
          title: "금리 비교",
          subtitle: "비교",
          authorityLabel: "당사 기준표 v2026-H2",
          asOf: "참고",
          unit: "%",
          highlightMetric: {
            label: "비교",
            value: "연 4.2%",
            deltaText: "대출금리가 0.40%p 높음 (가정치)",
            tone: "neutral",
          },
          series: [
            { label: "A", primaryValue: 4.2, displayPrimary: "4.20%" },
          ],
          buyerImplication: "점검",
        },
      ],
      unitIssues: [
        {
          id: "bad-1",
          title: "서울윈터페스티벌 스탬프 투어 경품 증정",
          brief: "60조 관련 평가기간 전후 6개월 기준이며 치킨 등 경품 이벤트가 열립니다. 참고 가능합니다",
          memoTone: "sky",
          channel: "economy_finance", // wrong tone for economy_finance
          sentiment: "neutral",
          sources: ["https://example.com/news"],
        },
      ],
    });
    const nlRuleIds = new Set(lintNewsletterRecordV2(badNl).map((v) => v.ruleId));
    expect(nlRuleIds.has("L0-NL-01")).toBe(true);
    expect(nlRuleIds.has("L0-NL-02")).toBe(true);
    expect(nlRuleIds.has("L0-NL-03")).toBe(true);
    expect(nlRuleIds.has("L0-NL-05")).toBe(true);
    expect(nlRuleIds.has("L0-NL-06")).toBe(true);
    expect(nlRuleIds.has("L0-NL-07")).toBe(true);
    expect(nlRuleIds.has("L0-NL-09")).toBe(true);
  });

  it("lintLiveDatasetV2 & selectSmartCouncilSubset: 14종에서 <=12건 고위험/경계 샘플을 선별한다", () => {
    const dealCardCases = Array.from({ length: 8 }, (_, idx) =>
      makeCleanDeal(`DC-GEN2-0${idx + 1}`),
    );
    const newsletterCases = [
      makeCleanNewsletter("NL-GEN2-D1", { cadence: "daily", monthlyCharts: [], unitIssues: makeCleanNewsletter().unitIssues.slice(0, 3) }),
      makeCleanNewsletter("NL-GEN2-D2", { cadence: "daily", monthlyCharts: [], unitIssues: makeCleanNewsletter().unitIssues.slice(0, 3), selectedDeals: [], dealComments: {} }),
      makeCleanNewsletter("NL-GEN2-W1", { cadence: "weekly", monthlyCharts: [] }),
      makeCleanNewsletter("NL-GEN2-W2", { cadence: "weekly", monthlyCharts: [] }),
      makeCleanNewsletter("NL-GEN2-M1", { cadence: "monthly" }),
      makeCleanNewsletter("NL-GEN2-M2", { cadence: "monthly", defaultFontScale: "xlarge", headline: "성동 여의도 임대수익률 동향 점검" }),
    ];
    const ds: Live14CaseShowcaseDataset = {
      generatedAt: "2026-12-12T00:00:00Z",
      generatorCommand: "test",
      modelSlug: "gpt-5.4-mini",
      liveNewsFetchedCount: 50,
      naverApiCount: 20,
      rssCount: 20,
      dbPoolCount: 10,
      newsletterCases,
      dealCardCases,
    };

    const lint = lintLiveDatasetV2(ds);
    expect(lint.passed).toBe(true);
    expect(lint.p0Count).toBe(0);

    const subset = selectSmartCouncilSubset(ds, { maxCases: 12 });
    expect(subset.selectedNewsletterIds).toHaveLength(6);
    expect(subset.selectedDealCardIds).toHaveLength(6);
    expect(subset.selectedAllIds.length).toBeLessThanOrEqual(12);
  });

  it("SSOT 보강 회귀: ensureTwoSentenceAxiosBrief · 표지 이번 주 제거 · 0.25%포인트 비오탐 · 구간화 숫자 인정", () => {
    const twoSent = ensureTwoSentenceAxiosBrief(
      "빌딩온부동산중개의 국토교통부 실거래가 분석에서 서울 꼬마빌딩은 약세로 돌아선 반면 중대형 빌딩은 상대적 강세를 보였습니다.",
      "real_estate",
    );
    expect(twoSent.split(/(?<=[.!?])\s+/).filter(Boolean).length).toBeGreaterThanOrEqual(2);
    expect(twoSent.length).toBeLessThanOrEqual(96);

    const draft = repairDraftOutputBlock(
      {
        headline: "이번 주 서울 꼬마빌딩 약세, 중대형과 온도차",
        briefingBody: "• 서울 꼬마빌딩 거래가 약세를 보였습니다.",
      },
      "서울 꼬마빌딩 약세 중대형 빌딩 상대적 강세",
      { monthLabel: "2026년 12월", preferredRegions: ["여의도"] },
    );
    expect(draft.result.headline.startsWith("이번 주 ")).toBe(false);

    // Fed 0.25%포인트 must NOT trigger L0-NL-10 value_add 0.x% violation
    const devDeal = makeCleanDeal("DC-GEN2-04", {
      rawWildMemo: "성수동1가 656-18 신축부지 대지 140평 용적률 400% 매가 168억",
      finalCard4: {
        region: "성동구 성수동1가",
        use: "신축부지",
        area: "대지 100평대",
        priceBand: "160억대",
        headline: "성수동1가 명도 협의 완료 신축부지",
        posture: "value_add",
        points: ["대지 100평대 정방형 코너", "용적률 400% 신축 적지", "기존 건물 명도 협의 완료"],
        provenance: { points: ["public", "broker", "ai"] },
        card4_version: 1,
      },
    });
    const nlWithFedRate = makeCleanNewsletter("NL-GEN2-M2", {
      headline: "한미 금리차 1%포인트, 이자 부담",
      unitIssues: makeCleanNewsletter().unitIssues.map((u, idx) =>
        idx === 0 ? { ...u, title: "미 연준 금리 0.25%포인트 인상", brief: "연준이 금리를 0.25%포인트 올렸습니다. 대출 이자를 살펴야 합니다." } : u,
      ),
      selectedDeals: [
        {
          id: "DC-GEN2-04",
          title: "서울숲 신축부지",
          address: "성동구 성수동1가",
          areaSignal: "성동구 성수동1가",
          assetType: "신축부지",
          price: "160억대",
          priceBand: "160억대",
          areaLabel: "대지 100평대",
          yield: "-",
          photoUrl: "",
        },
      ],
      dealComments: {
        "DC-GEN2-04": "성수동1가 160억대 신축부지는 명도 협의도 완료됐습니다. 보유 건물 가치를 가늠할 사례입니다.",
      },
    });
    const violations = lintNewsletterRecordV2(nlWithFedRate, new Map([[devDeal.id, devDeal]]));
    expect(violations.filter((v) => v.ruleId === "L0-NL-10")).toEqual([]);

    // Broad zone station leak protection in recommendation comments
    const trophyComment = repairCommentOutputBlock(
      "국회의사당역 도보 5분의 390억대 건물입니다. 지상 임대층 만실입니다.",
      "주력 권역/지역: 여의도권\n가격대: 390억대\n대상 매물명: 여의도권 법인 임차 빌딩 도보 5분",
    );
    expect(trophyComment.comment).not.toContain("국회의사당역");
    expect(trophyComment.comment).toContain("여의도권");

    // Truncated percent-unit headline guard (both repair & linter catch)
    const truncatedDraft = repairDraftOutputBlock(
      { headline: "미 금리 0.25%포인트", briefingBody: "• 미 연준이 금리를 0.25%포인트 인상했습니다." },
      "미 금리 0.25%포인트 인상",
      { monthLabel: "2026년 12월", preferredRegions: ["성수"], maxHeadlineChars: 24 },
    );
    expect(truncatedDraft.result.headline).not.toMatch(/%포인트$/);
    const badPctRule = lintNewsletterRecordV2(makeCleanNewsletter("NL-TRUNC", { headline: "미 금리 0.25%포인트" }));
    expect(badPctRule.some((v) => v.ruleId === "L0-NL-08")).toBe(true);
  });

  it("Round 2 SSOT 방어: 지하 창고 오탐 차단 · 오피스/임대형 용도 정직화 · 사옥 연면적 우선 · 양면도로/현금흐름/어절중복 정제", () => {
    const dc1 = parseMemoIntoCard4(
      "강남구 대치동 912-14 청솔타워 / 1층 블루보틀, 2~5층 입시학원·의원 (B1 기계실·창고) / 대지 98평 연면적 310평 / 매가 108억",
    );
    expect(dc1.use).not.toBe("창고시설");

    const dc7 = parseMemoIntoCard4(
      "영등포구 여의도동 25-11 한강파이낸스타워 (CA 체결 후 상세 자료 제공) / 대지 290평 연면적 1,850평 B4~12F / 1층 시중은행, 2~12층 대기업 계열사 및 증권·자산운용사 법인 만실 / 매가 395억",
    );
    expect(dc7.use).toMatch(/오피스|업무시설/);
    expect(dc7.points.join(" ")).not.toContain("임차 임차");
    expect(dc7.points.join(" ")).not.toContain("국회의사당역");

    const dc2 = parseMemoIntoCard4(
      "마포구 서교동 441-6 / 1층 카페, 3~4층 디자인 스튜디오 임대중 / 대지 105평 연면적 290평 / 매가 92억",
    );
    expect(dc2.use).toBe("임대형 빌딩");

    const dc3 = parseMemoIntoCard4(
      "서초구 반포동 732-11 / 대지 130평 연면적 480평 B2~7F / 1~3층 한의원·치과·약국, 4~7층 매도 법인 사용(잔금일 명도) / 매가 185억",
    );
    expect(dc3.area).toMatch(/연면적 400평(?:대|\s*이상\s*500평\s*미만)/);

    const roadAndCash = finalizeDealCardCopyLine("12m·8m 코너 · 월 임대료 4,900만원대 현금흐름", {
      isHeadline: false,
      region: "송파구 문정동",
      use: "임대형 빌딩",
      factContext: "월세 4900만 4,900만원대 코너",
    });
    expect(roadAndCash.line).not.toMatch(/\d+m[·×]\d+m/);
    expect(roadAndCash.line).not.toContain("현금흐름");

    const dupZone = repairCommentOutputBlock(
      "390억대 여의도권 빌딩으로 여의도권입니다. 지상 임대층은 만실입니다.",
      "주력 권역/지역: 여의도권\n가격대: 390억대",
    );
    expect(dupZone.comment).not.toContain("여의도권 빌딩으로 여의도권입니다");

    const compoundRent = finalizeDealCardCopyLine("월 임대료 1억 1,000만", {
      isHeadline: false,
      region: "여의도권",
      use: "오피스 빌딩",
      factContext: "월세 1억 1,500만",
    });
    expect(compoundRent.line).toBe("월 임대료 1억원대");

    const exactAskLine = finalizeDealCardCopyLine("58억선 매매가 협의 가능", {
      isHeadline: false,
      region: "강동구 천호동",
      use: "근린생활시설",
      factContext: "매가 58억선 50억대 협의",
    });
    expect(exactAskLine.line).not.toContain("58억");
    expect(exactAskLine.line).toContain("50억대");

    const dongComment = repairCommentOutputBlock(
      "문정역 도보 4분 임대형 빌딩입니다.",
      "주력 권역/지역: 송파구 문정동\n가격대: 150억대",
    );
    expect(dongComment.comment).toContain("문정역");
    expect(dongComment.comment).not.toContain("송파구이며");

    const scopeFixed = repairExtrinsicEntityAndPartialScope(
      "스틱얼터너티브자산운용이 서울 강남구 수서동 로즈데일빌딩을 약 2700억원에 인수했습니다.",
      "서울 강남구 수서동 로즈데일빌딩의 오피스·상가 부문이 약 2700억원에 새 주인을 찾았다.",
    );
    expect(scopeFixed).not.toContain("스틱얼터너티브자산운용");
    expect(scopeFixed).toContain("오피스·상가 부문");
    expect(scopeFixed).toContain("매각됐습니다");
  });

  it("v3 6대 구조 결함 방어: 이중 연대 복원 · 조사 포함 복합금액 밴딩 · 출처 불변 잠금 · 법정 평가기간(전6/후3) · 차주 중복 제거 · 노후 기사 적발", () => {
    // 1) Dual-decade restoration when LLM drops remodel decade
    const dualDecade = finalizeDealCardCopyLine("1990년대 준공·외관 개선", {
      isHeadline: false,
      region: "마포구 서교동",
      use: "임대형 빌딩",
      factContext: "1996년 준공, 2023년 외관 리모델링, 승강기 유",
    });
    expect(dualDecade.line).toBe("1990년대 준공, 2020년대 외관 개선");

    // 2) Particle-aware compound monthly rent banding in DealBridge SSOT
    const bandedBridge = finalizeNewsletterDealCommentSSOT(
      "여의도권 35m 대로변 오피스입니다. 지상 임대층 만실이며 현재 월 임대료는 1억 1,500만원대입니다.",
      {
        region: "여의도권",
        gfaPyung: 1850,
        isCaGatedPrimeAsset: true,
        audienceRole: "buyer",
      },
    );
    expect(bandedBridge).toMatch(/1억\s*원대/);
    expect(bandedBridge).not.toContain("1,500만원대");
    expect(normalizeNewsletterDealAreaLabel("규모 상세확인")).toBe("면적 확인 중");

    // 3) Statutory tax period & duplicate noun stem repair
    const fixedCopy = normalizeMagazineEditorialCopy(
      "꼬마빌딩 증여세는 증여일 전 ·후 3개월 평가기간에 따라 달라지며 취약 차주에게 차주의 자금 부담이 커질 수 있습니다.",
    );
    expect(fixedCopy).toContain("증여일 전 6개월·후 3개월");
    expect(fixedCopy).not.toContain("차주에게 차주의");

    // 4) Source immutability in repairAxiosClusterOutputBlock
    const locked = repairAxiosClusterOutputBlock(
      [
        {
          id: "art-1",
          title: "수서 로즈데일빌딩 오피스·상가 부문 약 2700억원 매각",
          brief: "강남구 수서동 로즈데일빌딩 오피스·상가 부문이 약 2700억원에 매각됐습니다. 수서권 중대형 거래 기준 사례입니다.",
          channel: "real_estate",
          sources: ["매일경제 부동산"], // LLM fabricated press name
        },
      ],
      [
        {
          id: "art-1",
          title: "수서 로즈데일빌딩 오피스·상가 2700억원에 팔렸다",
          brief: "서울 강남구 수서동 로즈데일빌딩의 오피스·상가 부문이 약 2700억원에 새 주인을 찾았다.",
          channel: "real_estate",
          memoTone: "sky",
          sentiment: "bullish",
          sources: ["경제·업계 보도"],
        },
      ],
      "서울 강남구 수서동 로즈데일빌딩의 오피스·상가 부문이 약 2700억원에 새 주인을 찾았다.",
    );
    expect(locked.unitIssues[0].sources).toEqual(["경제·업계 보도"]);

    // 5) L0 catches stale article, fabricated source, dropped remodel decade, and '전·후 3개월'
    const badStaleNl = makeCleanNewsletter("NL-V3-BAD", {
      cadence: "daily",
      issueDate: "2026-12-12",
      monthlyCharts: [],
      rawCandidateArticles: [
        {
          id: "r1",
          title: "여의도 오피스빌딩 거래액 4,230억 원 기록",
          summary: "여의도 거래액 집계",
          source: "경제·업계 보도",
          publishedAt: "2026-04-22T00:00:00Z",
          channel: "real_estate",
          fetchOrigin: "naver_api",
        },
      ],
      unitIssues: [
        {
          id: "r1",
          title: "여의도 오피스빌딩 거래액 4,230억 원 기록",
          brief: "증여일 전·후 3개월 평가기간 기준이며 현재 월 임대료는 1억 1,500만원대입니다. 차입 조건을 함께 살펴야 합니다.",
          memoTone: "sky",
          channel: "real_estate",
          sentiment: "neutral",
          sources: ["매일경제 부동산"],
          publishedAt: "2026-04-22T00:00:00Z",
        },
        makeCleanNewsletter().unitIssues[1],
      ],
    });
    const nlV3Violations = lintNewsletterRecordV2(badStaleNl);
    const nlV3Rules = new Set(nlV3Violations.map((v) => v.ruleId));
    expect(nlV3Rules.has("L0-NL-01")).toBe(true); // stale 2026-04-22 in daily
    expect(nlV3Rules.has("L0-NL-03")).toBe(true); // 전·후 3개월
    expect(nlV3Rules.has("L0-NL-07")).toBe(true); // fabricated 매일경제 부동산 + 1억 1,500만원대

    const droppedDecadeDeal = makeCleanDeal("DC-DROP-DECADE", {
      rawWildMemo: "마포구 서교동 441-6 / 1996년 준공, 2023년 외관 리모델링 / 월세 2,100만 / 매가 92억",
      finalCard4: {
        ...makeCleanDeal().finalCard4,
        region: "마포구 서교동",
        use: "임대형 빌딩",
        priceBand: "90억대",
        points: ["현재 월 임대료 2,100만원대", "10m 도로변 접근성 확보", "1990년대 준공·외관 개선"],
      },
    });
    expect(lintDealCardRecordV2(droppedDecadeDeal).some((v) => v.ruleId === "L0-DC-03")).toBe(true);
  });

  it("v3 Round 2 회귀: Policy 1-A/2-A/3-A · 스텁/무기준 배수 차단 · 부문 조사 복원 · 입주/살피십시오 교정", () => {
    // 1) Title+URL bodyless RSS stub detection
    expect(
      isBodylessNewsStub({
        title: "한국은행, 기준금리 3.25% 인상…올해 세 번째 인상",
        summary: "한국은행, 기준금리 3.25% 인상…올해 세 번째 인상 https://www.thedailyeconomy.kr/",
      }),
    ).toBe(true);

    // 2) Unanchored multiplier claim blocked, anchored claim allowed
    expect(hasUnanchoredMultiplierClaim("10월 서울 오피스 거래액 10배 껑충 뛰었습니다")).toBe(true);
    expect(
      isCreRelevantArticle({
        title: "10월 서울 오피스 거래액 10배 껑충",
        summary: "부동산플래닛 분석에 따르면 서울 오피스 거래액은 10배 껑충 뛰었습니다.",
      }),
    ).toBe(false);
    expect(
      hasUnanchoredMultiplierClaim("10월 서울 오피스빌딩 거래액이 전월의 약 11.8배로 늘었습니다"),
    ).toBe(false);

    // 3) repairExtrinsicEntityAndPartialScope preserves object particle '을'
    const scopeObj = repairExtrinsicEntityAndPartialScope(
      "서울 강남구 수서동 로즈데일빌딩을 스틱얼터너티브자산운용이 약 2700억원에 인수했습니다.",
      "스틱얼터너티브자산운용이 서울 강남구 수서동 로즈데일빌딩의 오피스·상가 부문을 약 2700억원에 인수했습니다.",
    );
    expect(scopeObj).toContain("오피스·상가 부문을 스틱얼터너티브자산운용이");

    // 4) Policy 1-A DealCard: station name stripping, dev-site pyung-price suppression, CA 35m removal, 법무법인 입주
    const dc2Headline = finalizeDealCardCopyLine("망원역 준주거 승강기 임대 빌딩", {
      isHeadline: true,
      region: "마포구 서교동",
      use: "임대형 빌딩",
      factContext: "서교동 준주거 승강기 2층 공실",
    });
    expect(dc2Headline.line).not.toContain("망원역");
    expect(dc2Headline.line).toContain("서교동");

    const dc4PyungDrop = finalizeDealCardCopyLine("평당 1억 2천만원대", {
      isHeadline: false,
      region: "성동구 성수동1가",
      use: "신축부지",
      posture: "value_add",
      isDevSite: true,
      factContext: "성수동1가 준공업지역 신축부지 용적률 400%",
    });
    expect(dc4PyungDrop.line).toBe("");

    const dc6Tenant = finalizeDealCardCopyLine("2~7층 법무법인·세무법인 입점", {
      isHeadline: false,
      region: "송파구 문정동",
      use: "임대형 빌딩",
      factContext: "2~7층 법무법인·세무법인 임대 중",
    });
    expect(dc6Tenant.line).toContain("입주");
    expect(dc6Tenant.line).not.toContain("입점");

    const dc7Road = finalizeDealCardCopyLine("35m 대로변 건물 노출", {
      isHeadline: false,
      region: "여의도권",
      use: "오피스 빌딩",
      isCaGatedPrimeAsset: true,
      factContext: "여의도권 대로변 오피스 빌딩 가시성",
    });
    expect(dc7Road.line).not.toContain("35m");

    // 5) DealBridge SSOT normalization
    const bridgeClean = finalizeNewsletterDealCommentSSOT(
      "망원역 도보 4분 서교동 건물로 2층 공실 이자 부담도 살피십시오.",
      { region: "마포구 서교동", audienceRole: "buyer" },
    );
    expect(bridgeClean).not.toContain("망원역");
    expect(bridgeClean).not.toContain("살피십시오");

    // 6) Policy 3-A: daily omits culture_lifestyle
    const dailyIssues = clusterArticlesIntoFiveIssues(
      [
        {
          id: "art-c",
          title: "262억 원 바스키아 작품, 아트바젤 마이애미비치서 판매",
          summary: "아트바젤 마이애미비치에서 바스키아 작품이 팔렸습니다.",
          channel: "culture_lifestyle",
          publishedAt: "2026-12-11T00:00:00Z",
          importance_score: 9,
        },
        {
          id: "art-re",
          title: "강남 꼬마빌딩 공실에도 임대료 유지 흐름",
          summary: "강남권 중소형 빌딩 임대 시장 동향입니다.",
          channel: "real_estate",
          publishedAt: "2026-12-11T00:00:00Z",
          importance_score: 8,
        },
        {
          id: "art-ec",
          title: "미 연준 금리 0.25%포인트 인상, 한미 금리차 1%포인트",
          summary: "연준이 금리를 0.25%포인트 인상했습니다.",
          channel: "economy_finance",
          publishedAt: "2026-12-11T00:00:00Z",
          importance_score: 8,
        },
      ],
      {
        cadence: "daily",
        preferredRegions: ["강남구"],
        allowVariableCount: true,
      },
    );
    expect(dailyIssues.some((u) => u.channel === "culture_lifestyle")).toBe(false);

    // 7) Policy 2-A & seongsu label fix
    const buyerRentalCharts = buildDefaultMonthlyGraphicPair("seongsu", "molit_bok", "buyer", {
      includeConstructionCostChart: false,
    });
    expect(buyerRentalCharts).toHaveLength(1);
    expect(buyerRentalCharts[0].regionLabel).toContain("성수·성동");
    expect(buyerRentalCharts[0].regionLabel).not.toContain("광진");

    // 8) L0 catches Policy 1-A / 3-A / grammar defects
    const r2BadDeal = makeCleanDeal("DC-R2-BAD", {
      rawWildMemo: "송파구 문정동 644-2 법조인프라자 / 문정역 도보 4분 25m 코너 / 법무법인 임대 중",
      forbiddenBlindTokens: ["644-2"],
      finalCard4: {
        ...makeCleanDeal().finalCard4,
        region: "송파구 문정동",
        headline: "문정역 법무법인 빌딩",
        points: ["현재 월 임대료 4,900만원대", "2~7층 법무·세무법인 입점", "25m 대로변 코너, 가시성 우수"],
      },
    });
    const r2DcRules = new Set(lintDealCardRecordV2(r2BadDeal).map((v) => v.ruleId));
    expect(r2DcRules.has("L0-DC-01")).toBe(true);
    expect(r2DcRules.has("L0-DC-04")).toBe(true);
  });

  it("v3 Round 3: L0가 상투 어미·금리차 비문·무근거 전층 승강기·서술형 표지 제목·표준평균 차트를 차단한다", () => {
    const baseNl = makeCleanNewsletter();
    const r3BadNl = makeCleanNewsletter("NL-R3-BAD", {
      headline: "한미 금리차 1%포인트 확대 부담됩니다",
      monthlyCharts: [
        {
          id: "c-bad",
          regionKey: "ybd",
          regionLabel: "여의도권",
          chartType: "reference_cost_financing",
          title: "착공·설계 참고 건축비 (표준 평균)",
          subtitle: "구조별 참고 단가",
          authorityLabel: "국토부·건축시세",
          asOf: "2026년 4분기",
          unit: "만원/평",
          highlightMetric: {
            label: "RC조 참고 단가",
            value: "평당 980만 원",
            deltaText: "실견적 별도",
            tone: "neutral",
          },
          series: [
            { label: "표준 평균", primaryValue: 720, displayPrimary: "720만" },
            { label: "S구조", primaryValue: 680, displayPrimary: "680만" },
          ],
          buyerImplication: "수선비 반영",
        },
      ],
      unitIssues: [
        baseNl.unitIssues[0],
        {
          ...baseNl.unitIssues[1],
          brief: "금리 인상 기조 속에 임대인들의 자금 부담이 커졌습니다. 매수 예정자는 금융 조건을 참고할 수 있습니다.",
        },
      ],
      dealComments: {
        "DC-GEN2-01": "역삼동 건물로 역삼동 건물에 즉시 입주가 가능하며 수익률을 참고할 만합니다.",
      },
    });
    const nlRules = new Set(lintNewsletterRecordV2(r3BadNl).map((v) => v.ruleId));
    expect(nlRules.has("L0-NL-02")).toBe(true);
    expect(nlRules.has("L0-NL-08")).toBe(true);
    expect(nlRules.has("L0-NL-09")).toBe(true);
    expect(nlRules.has("L0-NL-10")).toBe(true);

    const baseDeal = makeCleanDeal();
    const r3BadDeal = makeCleanDeal("DC-R3-BAD", {
      rawWildMemo: "서초구 반포동 빌딩 B2~7F 승강기 유 / 15m 도로 접면",
      finalCard4: {
        ...baseDeal.finalCard4,
        region: "서초구 반포동",
        points: ["전 층 승강기 운행", "15m 도로 접면 코너, 검토 기준 양호", "즉시 입주 가능"],
      },
    });
    const dcRules = new Set(lintDealCardRecordV2(r3BadDeal).map((v) => v.ruleId));
    expect(dcRules.has("L0-DC-04")).toBe(true);
  });

  it("v3 Round 4: L0가 ~부터 절단·잔금일 명도 변조·동+역 접합·역세권 용적률·신축부지 임시월세를 차단한다", () => {
    const baseNl = makeCleanNewsletter();
    const baseDeal = makeCleanDeal("DC-GEN2-01", {
      rawWildMemo: "서초구 반포동 732-11 / 4~7층 잔금일 명도 조건 / 준공업지역 용적률 400%",
    });
    const dealMap = new Map([[baseDeal.id, baseDeal]]);
    const r4BadNl = makeCleanNewsletter("NL-R4-BAD", {
      headline: "기준금리 연 3.25%, 대출 이자율과 구분",
      unitIssues: [
        {
          ...baseNl.unitIssues[0],
          title: "아트바젤 판매작, 262억 원 바스키아부터 98년생",
          brief: "연준 긴축 속 고금리 재조달 우려가 나왔습니다. 취약 차주는 돈을 구하기 어려워질 수 있습니다.",
        },
        baseNl.unitIssues[1],
      ],
      dealComments: {
        "DC-GEN2-01": "서교동 역 도보 4분 거리로 4~7층은 잔금 지급 후 명도받아 역세권 용적률 400%를 보유 건물의 개발 기준으로 살펴보시기 바랍니다.",
      },
    });
    const nlRules = new Set(lintNewsletterRecordV2(r4BadNl, dealMap).map((v) => v.ruleId));
    expect(nlRules.has("L0-NL-08")).toBe(true);
    expect(nlRules.has("L0-NL-09")).toBe(true);
    expect(nlRules.has("L0-NL-10")).toBe(true);

    const r4BadDev = makeCleanDeal("DC-R4-DEV", {
      rawWildMemo: "성동구 성수동1가 준공업지역 신축부지 용적률 400% 단기 임시 월세 600만 매가 168억",
      finalCard4: {
        ...baseDeal.finalCard4,
        region: "성동구 성수동1가",
        posture: "value_add",
        use: "신축부지",
        area: "토지 100평대",
        priceBand: "160억대",
        points: ["역세권 용적률 400%, 신축 적지", "정방형 대지, 신축 설계 유리", "단기 임시 임대, 월 임대료 600만원대"],
      },
    });
    const devRules = new Set(lintDealCardRecordV2(r4BadDev).map((v) => v.ruleId));
    expect(devRules.has("L0-DC-04")).toBe(true);
    expect(devRules.has("L0-DC-06")).toBe(true);
  });

  it("v3 Round 5: L0가 발행일<기사일 시간역전·말줄임 단정·미근거 대로변/간판/근생·계열사 탈락·부분공실 월세 누락을 차단한다", () => {
    const baseNl = makeCleanNewsletter();
    const baseDeal = makeCleanDeal("DC-GEN2-01", {
      rawWildMemo: "마포구 서교동 준주거지역 12m×8m 코너 / 1층 카페, 3~4층 임대중(보증금 4억 월 2,100만) 2층 공실 / 대기업 계열사 입주",
      finalCard4: {
        ...makeCleanDeal().finalCard4,
        posture: "income",
        region: "마포구 서교동",
        headline: "서교동 금융·대기업 임차 빌딩",
        points: [
          "양면 도로 코너, 신축 대로변 가시성 우수",
          "사옥형 빌딩, 간판 노출 유리",
          "2층 공실, 임차 시 수익 개선 기대",
        ],
      },
    });
    const dcRules = new Set(lintDealCardRecordV2(baseDeal).map((v) => v.ruleId));
    expect(dcRules.has("L0-DC-04")).toBe(true);
    expect(dcRules.has("L0-DC-06")).toBe(true);

    const dealMap = new Map([[baseDeal.id, baseDeal]]);
    const r5BadNl = makeCleanNewsletter("NL-R5-BAD", {
      issueDate: "2026-12-12",
      rawCandidateArticles: [
        {
          id: "trunc-1",
          title: "쿠시먼앤드웨이크필드, 북촌·서촌 보고서 발간…소매 매출 비중 두 배...",
          summary: "쿠시먼앤드웨이크필드가 북촌·서촌 상권 보고서를 발간했다.",
          source: "한국경제",
          url: "https://www.hankyung.com/article/202612130001",
          publishedAt: "2026-12-13T02:00:00.000Z",
          channel: "commercial_trend",
          fetchOrigin: "naver_api",
        },
      ],
      briefingBody: "• 북촌·서촌의 소매 매출 비중이 두 배로 늘었습니다.\n• 여의도 삼부 최고 59층에 주거·업무·상업이 계획됐습니다.",
      unitIssues: [
        {
          ...baseNl.unitIssues[0],
          publishedAt: "2026-12-13T02:00:00.000Z",
          title: "아트바젤 바스키아 262억 원 거래, 98년생 신인 완판",
          brief: "북촌·서촌의 소매 매출 비중이 두 배로 늘었습니다. 소매 매출 비중은 상가 임차 수요 지표입니다.",
        },
        baseNl.unitIssues[1],
      ],
      dealComments: {
        "DC-GEN2-01": "간판 노출이 유리한 서교동 근생 빌딩으로 대기업이 입주해 있으며 대로변 가시성이 좋습니다.",
      },
    });
    const nlRules = new Set(lintNewsletterRecordV2(r5BadNl, dealMap).map((v) => v.ruleId));
    expect(nlRules.has("L0-NL-11")).toBe(true);
    expect(nlRules.has("L0-NL-04")).toBe(true);
    expect(nlRules.has("L0-NL-09")).toBe(true);
    expect(nlRules.has("L0-NL-10")).toBe(true);
  });

  it("v5 구조 업그레이드: 4522e5ee 분모 탈락 스텁 차단·본PF 원어 보존·2문장 132자 보존·원문 2-팩트 합성·2층(52평) 블라인드 차단", () => {
    // 1) 94자 분모 탈락 압구정 12% 스텁 차단
    expect(
      isFactlessOrUnderSpecifiedStub(
        '압구정 12%·역삼 9% 뚝…"사두면 오른다" 빌딩 투자공식 깨졌다',
        "압구정은 12%, 역삼은 9% 하락하며 ‘사두면 오른다’는 빌딩 투자공식이 깨졌습니다. 강남역 매출의 65.7%, 외국인 매출의 80.1%는 의료·뷰티 부문이었습니다.",
      ),
    ).toBe(true);

    // 2) 본PF 원어 보존 (본 개발사업 대출 치환 회귀 원천 차단)
    expect(humanizeBuyerCopy("용산 전자상가 2,600억 본PF 마무리")).toContain("본PF");
    expect(humanizeBuyerCopy("용산 전자상가 2,600억 본PF 마무리")).not.toContain("본 개발사업 대출");
    expect(normalizeMagazineEditorialCopy("2,600억 원 본 개발사업 대출 마무리")).toContain("본PF");

    // 3) formatAxiosTwoLineBrief 132자 2문장 보존 (96자 절단으로 2문장 삭제 버그 해결)
    const richTwoSent =
      "업무·상업시설 경매가 처음으로 1만 건을 넘었습니다. 한국부동산원 기준 전국 일반 상가 공실률은 13.7%를 기록했습니다.";
    const formatted = formatAxiosTwoLineBrief(richTwoSent, { maxTotalChars: 132 });
    expect(formatted).toContain("13.7%");
    expect(formatted.split(/(?<=[.!?])\s+/).length).toBeGreaterThanOrEqual(2);

    // 4) ensureTwoSentenceAxiosBrief 원문 2-팩트 합성 (인허가 상투 꼬리·부동산 증권거래세 제거)
    const rosedale2 = ensureTwoSentenceAxiosBrief(
      "서울 강남구 수서동 로즈데일빌딩 오피스·상가 부문을 스틱얼터너티브자산운용이 약 2,700억 원에 인수했습니다.",
      "real_estate",
      "buyer",
      "수서동 로즈데일빌딩 오피스·상가 부문은 2019년 인수 이후 7년 만에 약 2,700억 원에 매각됐다.",
    );
    expect(rosedale2).not.toContain("인허가·건축 조건");
    expect(rosedale2).toContain("7년");

    const oecd2 = ensureTwoSentenceAxiosBrief(
      "한국의 재산 관련 세수 비중이 OECD 회원국 중 3년 연속 1위를 기록했습니다.",
      "tax_wealth",
      "buyer",
      "재산 관련 세금에는 취득세·증권거래세 등 거래세와 상속·증여세가 포함된다.",
    );
    expect(oecd2).not.toContain("부동산 취득세·증권거래세");
    expect(oecd2).toContain("취득세·증권거래세 같은 거래세");

    // 5) Deal-Bridge 2층(52평) 정확 평수 차단 + DC-GEN2-07 W1/M1 일관성 + L0 exact pyeong 차단
    const seogyoComment = finalizeNewsletterDealCommentSSOT(
      "1990년대 준공·2020년대 외관 리모델링을 마친 서교동 준주거 빌딩입니다. 2층(52평)은 공실이며 월 2,100만원대입니다.",
      {
        region: "마포구 서교동",
        audienceRole: "buyer",
        sourceContext: "마포구 서교동 준주거지역 / 1996년 준공, 2023년 외관 리모델링 / 2층(52평) 공실 / 월세 2,100만",
      },
    );
    expect(seogyoComment).not.toContain("52평");
    expect(seogyoComment).not.toContain("준공·2020년대 외관 리모델링을 마친");
    expect(seogyoComment).toMatch(/2,100만\s*원대/);

    const yeouidoComment = finalizeNewsletterDealCommentSSOT(
      "여의도권 대로변 오피스로 지상층에 금융사와 대기업 계열사가 입주해 만실 운영 중입니다.",
      {
        region: "영등포구 여의도권",
        gfaPyung: 1450,
        isCaGatedPrimeAsset: true,
        audienceRole: "buyer",
        sourceContext: "여의도권 오피스 / 2021년 로비 리모델링 / 1층 시중은행, 2~12층 법인 만실 (B1~B4 임대 내역 미확인) / CA 필수 / 월 1.4억",
      },
    );
    expect(yeouidoComment).not.toContain("만실");
    expect(yeouidoComment).toContain("미확인");
    expect(yeouidoComment).not.toMatch(/CA[^.]*확인할\s*수/);
    expect(yeouidoComment).toContain("비밀유지계약(CA)");

    // L0-NL-10 정확 평수(52평) 차단 검증
    const baseDeal = makeCleanDeal("DC-GEN2-02");
    const dealMap = new Map([[baseDeal.id, baseDeal]]);
    const badPyeongNl = makeCleanNewsletter("NL-V5-PYEONG", {
      selectedDeals: [{ ...makeCleanNewsletter().selectedDeals[0], id: "DC-GEN2-02" }],
      dealComments: {
        "DC-GEN2-02": "서교동 준주거 빌딩입니다. 2층(52평)은 공실이며 현재 월 임대료는 2,100만원대입니다.",
      },
    });
    const pyeongViolations = lintNewsletterRecordV2(badPyeongNl, dealMap);
    expect(pyeongViolations.some((v) => v.ruleId === "L0-NL-10" && v.message.includes("52평"))).toBe(true);
  });

  it("v5 R2 졸업 회귀: DC-GEN2-06 지하 미확인 공시 통일 · DC-GEN2-04 서울숲권 격상 · 국토부/PM 귀속 교정 · 48% 부동산플래닛 분모 보존", () => {
    // 1) DC-GEN2-06 (문정동) 지하 B1~B2 미확인 자동 공시 + L0 차단
    const munjeongComment = finalizeNewsletterDealCommentSSOT(
      "역세권 대로변 코너 빌딩으로 1층 금융기관과 상층부 전문직 법인이 입주해 있습니다. 현재 월 임대료는 4,900만원대입니다.",
      {
        region: "송파구 문정동",
        audienceRole: "buyer",
        sourceContext: "송파구 문정동 / 1층 시중은행, 2~7층 법무법인·세무법인 임대 중(지하 B1~B2 임대 내역 미확인) / 보증금 12억 월세 4,900만",
      },
    );
    expect(munjeongComment).toContain("지하층 임대 현황");
    expect(munjeongComment).toMatch(/4,900만\s*원대/);
    expect(munjeongComment).not.toContain("안정적입니다");
    expect(munjeongComment).not.toContain("지상층 월 임대료");

    const badMunjeongDeal = makeCleanDeal("DC-GEN2-06", {
      rawWildMemo: "송파구 문정동 / 2~7층 법무법인·세무법인 임대 중(지하 B1~B2 임대 내역 미확인) / 월세 4,900만",
    });
    const badMunjeongNl = makeCleanNewsletter("NL-V5R2-UNCONFIRMED", {
      selectedDeals: [{ ...makeCleanNewsletter().selectedDeals[0], id: "DC-GEN2-06" }],
      dealComments: {
        "DC-GEN2-06": "역세권 대로변 코너 빌딩으로 1층 금융기관과 상층부 전문직 법인이 입주해 있습니다. 현재 월 임대료는 4,900만원대입니다.",
      },
    });
    const unconfViolations = lintNewsletterRecordV2(badMunjeongNl, new Map([[badMunjeongDeal.id, badMunjeongDeal]]));
    expect(unconfViolations.some((v) => v.ruleId === "L0-NL-10" && v.message.includes("지하층 미확인"))).toBe(true);

    // 2) DC-GEN2-04 (owner) 서울숲권 권역 격상 + DC-GEN2-01 (owner) 건물주 비교 관점
    const devOwner = finalizeNewsletterDealCommentSSOT("성수동1가 신축부지입니다.", {
      region: "성동구 성수동1가",
      isDevSite: true,
      audienceRole: "owner",
      sourceContext: "성동구 성수동1가 준공업지역 용적률 400% 신축 적지 / 기존 건물 명도 협의 완료",
    });
    expect(devOwner).toContain("서울숲권");
    expect(devOwner).not.toContain("성수동1가");
    expect(devOwner).not.toContain("필지 요건");

    const daechiOwner = finalizeNewsletterDealCommentSSOT("대치동 임대형 빌딩은 지상층 만실입니다.", {
      region: "강남구 대치동",
      audienceRole: "owner",
      sourceContext: "강남구 대치동 / 1층 리테일, 2~5층 학원·의원 지상 전 층 임대중 / 월세 3,450만",
    });
    expect(daechiOwner).toContain("대치동 빌딩");
    expect(daechiOwner).toContain("보유 건물");

    // 3) 국토부·PM 귀속 교정 및 48% 부동산플래닛 분모 보존
    expect(normalizeMagazineEditorialCopy("국토교통부 실거래가 집계 분석에서 서울 꼬마빌딩은 약세였습니다.")).toContain(
      "업계가 국토교통부 실거래가를 분석한 결과",
    );
    expect(
      normalizeMagazineEditorialCopy("무신사 메가스토어 성수는 매장 조성 비용을 예산 대비 10% 줄인 것으로 집계됐습니다."),
    ).toContain("쿠시먼앤드웨이크필드 코리아");
    expect(
      normalizeMagazineEditorialCopy("10월 브이플렉스 매각액은 서울 오피스 거래액의 48%였습니다."),
    ).toContain("부동산플래닛 집계 10월 서울 오피스빌딩 거래액(8,815억 원)의 48%");
    expect(normalizeMagazineEditorialCopy("강남구 20층 업무복합시설 수정가결", { isHeadline: true })).toBe(
      "논현동 20층 개발안 수정가결",
    );
    expect(normalizeMagazineEditorialCopy("서울 집합건물 고령 매도 40% 돌파", { isHeadline: true })).toBe(
      "서울 집합건물 매도자 60세 이상, 첫 40% 돌파",
    );
    // v5 R3: 표지 전용 정규식은 본문(isHeadline=false)에서 절대 실행되지 않아 "60세 이상를" 비문을 유발하지 않음
    const d2Body = normalizeMagazineEditorialCopy(
      "올해 서울 집합건물 60세 이상 매도자 비중이 40%를 넘었습니다.",
      { isHeadline: false },
    );
    expect(d2Body).not.toContain("이상를");
    expect(d2Body).toContain("40%를 넘었습니다");

    // v5 R3: L0 한국어 받침-조사(을/를) P0 차단 검증
    const badParticleNl = makeCleanNewsletter("NL-V5R3-PARTICLE", {
      briefingBody: "• 서울 집합건물 매도자 40%가 60세 이상를 넘었습니다.\n• 정상적인 두 번째 문장입니다.",
    });
    const particleViolations = lintNewsletterRecordV2(badParticleNl);
    expect(particleViolations.some((v) => v.ruleId === "L0-NL-09" && v.excerpt === "이상를")).toBe(true);

    // v5 R3: OECD 11.5% 세목 축소("재산세·상속세") 교정 검증
    expect(
      normalizeMagazineEditorialCopy("한국의 재산세·상속세 비중은 전체 세수의 11.5%로 OECD 1위입니다."),
    ).toContain("재산 관련 세수 비중은");
  });

  it("v6 저작권 방화벽(Fact-Atom)·경쟁사 PR 격리·R3 S0 차단·브리핑 비복제(L0-NL-12)·원문 직복제(L0-NL-13)", () => {
    // 1) Competitor brokerage/PM PR quarantine vs neutral market research
    expect(
      detectCompetitorPrArticle({
        title: "쿠시먼앤드웨이크필드, '무신사 메가스토어 성수' PM으로 비용 10% 절감",
        summary: "쿠시먼앤드웨이크필드 코리아는 프로젝트 매니지먼트(PM)를 맡아 예산 대비 10% 절감에 성공했다고 밝혔다.",
      }),
    ).toBe(true);
    expect(
      detectCompetitorPrArticle({
        title: "부동산플래닛: 10월 서울 오피스빌딩 거래액 8,815억 원 집계",
        summary: "부동산플래닛이 국토교통부 실거래가를 분석한 결과 10월 서울 오피스빌딩 거래액은 8,815억 원으로 집계됐다.",
      }),
    ).toBe(false);

    // 2) License classification & Fact-Atom extraction
    expect(
      classifyNewsLicenseKind({
        source: "서울특별시 보도자료",
        url: "https://mediahub.seoul.go.kr/archives/2012345",
      }),
    ).toBe("gov_notice_fact");
    expect(
      classifyNewsLicenseKind({
        source: "한국경제",
        url: "https://www.hankyung.com/article/202612130001",
      }),
    ).toBe("publisher_link_only");

    const atoms = extractStructuredFactAtoms({
      title: "서울시, 강남구 논현동 지상 20층 업무복합시설 계획 수정가결",
      summary: "서울시 도시건축공동위원회는 강남구 논현동 역세권 부지 2,843㎡에 지상 20층 업무복합시설을 짓는 지구단위계획을 수정가결했다.",
      source: "매일경제",
      publishedAt: "2026-12-13T01:00:00Z",
      channel: "real_estate",
    });
    expect(atoms.version).toBe(1);
    expect(atoms.metrics.length).toBeGreaterThan(0);
    const formattedAtoms = formatFactAtomsForLlm(atoms, {
      clusterSources: [
        { source: "매일경제", url: "https://mk.co.kr/1" },
        { source: "한국경제", url: "https://hankyung.com/1" },
      ],
    });
    expect(formattedAtoms).toContain("교차보도(2건)");

    // 3) filterPoolForExternalLlmInput: strips competitor PR, passes Fact-Atoms when present, keeps T01 empty when absent
    const filtered = filterPoolForExternalLlmInput([
      {
        id: "pr-1",
        title: "쿠시먼앤드웨이크필드, 성수 매장 PM 비용 10% 절감",
        summary: "프로젝트 매니지먼트(PM)를 수행해 비용을 줄였다.",
        source: "뉴스1",
        publishedAt: "2026-12-13T00:00:00Z",
        isCompetitorPr: true,
      },
      {
        id: "atom-1",
        title: "서울시, 논현동 20층 수정가결",
        summary: "원문 긴 기사 복제 문장입니다.",
        source: "매일경제",
        url: "https://www.mk.co.kr/news/1",
        publishedAt: "2026-12-13T00:00:00Z",
        licenseKind: "publisher_link_only",
        factAtoms: atoms,
      },
      {
        id: "t01-1",
        title: "언론사 제목",
        summary: "원문 요약은 비워야 함",
        source: "한국경제",
        url: "https://www.hankyung.com/article/1",
        publishedAt: "2026-12-13T00:00:00Z",
        licenseKind: "publisher_link_only",
      },
    ]);
    expect(filtered.map((x) => x.id)).toEqual(["atom-1", "t01-1"]);
    expect(filtered[0].summary).toContain("검증수치=");
    expect(filtered[0].summary).not.toContain("원문 긴 기사 복제");
    expect(filtered[1].summary).toBe("");

    // 4) Verbatim 10-word copy overlap detector
    const rawPressSummary =
      "서울 강남구 수서동 로즈데일빌딩의 오피스 및 상가 부문이 약 2700억원 규모의 거래로 국내 자산운용사에 최종 매각됐다고 업계가 전했다";
    expect(findVerbatimCopyOverlap(rawPressSummary, `브리핑: ${rawPressSummary}.`, 10)).not.toBeNull();
    expect(
      findVerbatimCopyOverlap(
        rawPressSummary,
        "강남권 오피스·상가 부문 대형 거래가 성사되며 수익형 자산의 가격 기준점이 새로 형성됐습니다.",
        10,
      ),
    ).toBeNull();

    // 5) Deal-Bridge v6 R3 S0 fixes: DC-GEN2-02 drops '외관만', DC-GEN2-01 owner drops '수익'
    const seogyoV6 = finalizeNewsletterDealCommentSSOT(
      "1990년대 준공, 2020년대 외관만 리모델링한 서교동 준주거 빌딩입니다. 2층은 공실이며 월 2,100만원대입니다.",
      {
        region: "마포구 서교동",
        audienceRole: "buyer",
        sourceContext: "마포구 서교동 / 1996년 준공, 2023년 외관 리모델링 / 2층(52평) 공실 / 월세 2,100만",
      },
    );
    expect(seogyoV6).not.toContain("외관만");
    expect(seogyoV6).toContain("외관을 리모델링");
    expect(seogyoV6).toMatch(/월 임대료는 2,100만\s*원대/);
    expect(seogyoV6).toContain("1·3·4층");
    expect(seogyoV6).not.toContain("나머지 층");

    const daechiOwnerV6 = finalizeNewsletterDealCommentSSOT("대치동 임대형 빌딩은 지상층 만실입니다.", {
      region: "강남구 대치동",
      audienceRole: "owner",
      sourceContext: "강남구 대치동 / 1층 리테일, 2~5층 학원·의원 지상 전 층 임대중 / 월세 3,450만",
    });
    expect(daechiOwnerV6).not.toContain("수익");
    expect(daechiOwnerV6).toContain("비교해 볼 사례");

    // 6) Policy 3-B: off-region foreign-subzone articles capped at max 1 after minVariableCount
    const policy3bIssues = clusterArticlesIntoFiveIssues(
      [
        {
          id: "in-1",
          title: "여의도 삼부아파트 최고 59층 재건축 정비계획 가결",
          summary: "서울시가 여의도 삼부아파트 최고 59층 1,735가구 정비계획을 수정가결했다.",
          channel: "real_estate",
          publishedAt: "2026-12-13T00:00:00Z",
          importance_score: 9,
        },
        {
          id: "in-2",
          title: "용산 전자상가 본PF 2,600억 원 조달 착공",
          summary: "블리츠자산운용이 용산 전자상가 부지 2,600억 원 본PF를 마무리했다.",
          channel: "economy_finance",
          publishedAt: "2026-12-13T00:00:00Z",
          importance_score: 9,
        },
        {
          id: "in-3",
          title: "한국 재산 관련 세수 비중 OECD 3년 연속 1위",
          summary: "OECD 통계 기준 한국 재산 관련 세수 비중은 전체 세수의 11.5%로 1위다.",
          channel: "tax_wealth",
          publishedAt: "2026-12-13T00:00:00Z",
          importance_score: 8,
        },
        {
          id: "off-1",
          title: "종로 북촌·서촌 외국인 방문객 증가 상권 분석",
          summary: "종로구 북촌과 서촌 일대 상권에 외국인 방문객이 꾸준히 유입되고 있다.",
          channel: "commercial_trend",
          publishedAt: "2026-12-13T00:00:00Z",
          importance_score: 7,
        },
        {
          id: "off-2",
          title: "종로 경희궁길 오래된 공간 전시 2주간 수천 명 방문",
          summary: "종로구 경희궁길 일대 노후 공간에서 열린 전시가 2주간 수천 명을 모았다.",
          channel: "culture_lifestyle",
          publishedAt: "2026-12-13T00:00:00Z",
          importance_score: 7,
        },
      ],
      {
        cadence: "weekly",
        preferredRegions: ["여의도", "송파", "용산"],
        allowVariableCount: true,
      },
    );
    const jongnoCount = policy3bIssues.filter((u) => /종로|북촌|서촌|경희궁/.test(`${u.title} ${u.brief}`)).length;
    expect(jongnoCount).toBeLessThanOrEqual(1);

    // 7) L0 v6 guards: chart 'vs', '40% 차지', '59층안에', '외관만', '지하층 CA 확인', L0-NL-12 briefing dup, L0-NL-13 verbatim & atom leak
    const baseNl = makeCleanNewsletter();
    const deal2 = makeCleanDeal("DC-GEN2-02", {
      rawWildMemo: "마포구 서교동 / 1996년 준공, 2023년 외관 리모델링 / 2층(52평) 공실 / 월세 2,100만",
    });
    const deal7 = makeCleanDeal("DC-GEN2-07", {
      rawWildMemo: "영등포구 여의도동 / 1층 은행, 2~12층 법인 만실 (지하 B1~B4 임대 내역 미확인) / CA 필수 / 월 1.4억",
    });
    const v6BadNl = makeCleanNewsletter("NL-V6-BAD", {
      headline: "서울 집합건물 매도 60세 이상 40% 차지",
      monthlyCharts: [
        {
          ...baseNl.monthlyCharts[1],
          title: "여의도권 예시 대출금리 vs 임대수익률",
        },
      ],
      rawCandidateArticles: [
        {
          id: "src-1",
          title: "서울 집합건물 매도자 60세 이상 40% 돌파",
          summary: rawPressSummary,
          source: "한국경제",
          url: "https://www.hankyung.com/article/202612130002",
          publishedAt: "2026-12-12T00:00:00Z",
          channel: "real_estate",
          fetchOrigin: "naver_api",
        },
      ],
      briefingBody: [
        "• 여의도 오피스빌딩 거래액이 전월의 약 2배로 증가했습니다.",
        "• 여의도 삼부 최고 59층안에 주거와 업무가 들어섭니다.",
        "• 주체=서울시 검증수치=40% 돌파가 확인됐습니다.",
      ].join("\n"),
      unitIssues: [
        {
          ...baseNl.unitIssues[0],
          brief: `${rawPressSummary}. 차입 조건을 함께 따져봐야 합니다.`,
        },
        {
          ...baseNl.unitIssues[1],
          brief: "여의도 오피스빌딩 거래액이 전월의 약 2배로 증가했습니다. 금융 여건도 함께 점검해야 합니다.",
        },
        baseNl.unitIssues[2],
      ],
      selectedDeals: [
        { ...baseNl.selectedDeals[0], id: "DC-GEN2-02" },
        { ...baseNl.selectedDeals[0], id: "DC-GEN2-07" },
      ],
      dealComments: {
        "DC-GEN2-02": "서교동 준주거 빌딩은 2020년대 외관만 리모델링했으며 월 2,100만원대입니다.",
        "DC-GEN2-07": "여의도권 오피스로 지하층 임대 현황은 CA 체결 후 확인할 수 있습니다.",
      },
    });
    const v6Violations = lintNewsletterRecordV2(v6BadNl, new Map([[deal2.id, deal2], [deal7.id, deal7]]));
    const v6Rules = new Set(v6Violations.map((v) => v.ruleId));
    expect(v6Rules.has("L0-NL-02")).toBe(true); // chart vs
    expect(v6Rules.has("L0-NL-08")).toBe(true); // 40% 차지
    expect(v6Rules.has("L0-NL-09")).toBe(true); // 59층안에
    expect(v6Rules.has("L0-NL-10")).toBe(true); // 외관만 리모델링 & 지하층 CA 확인할 수
    expect(v6Rules.has("L0-NL-12")).toBe(true); // briefing[0] == issue[1] firstSent
    expect(v6Rules.has("L0-NL-13")).toBe(true); // verbatim 10-word copy & factAtomLeak
  });

  it("v7 Newsroom: 뉴스가치 게이트·Rich Fact-Dossier 범위보존·Holistic 정제·M2 산술분리·신사역 보존·L0-NL-14 전수 검증", () => {
    // 1) Newsworthiness Gate: 장난감/가챠숍·무신사 뷰티 18억 즉시 차단, R-ONE/ECOS/CRE 대형 이슈 통과
    expect(
      evaluateCreNewsworthiness({
        title: "홍대 연남동 장난감 가게·가챠숍이 다시 번진다",
        summary: "비주류 취향과 서브컬처 피규어 매장이 소규모 상가에 늘고 있다.",
        channel: "commercial_trend",
        publishedAt: "2026-12-13T00:00:00Z",
      }).passed,
    ).toBe(false);
    expect(
      evaluateCreNewsworthiness({
        title: "무신사 뷰티 성수 오프라인 매장 개점 한 달 매출 18억",
        summary: "무신사 뷰티 매장이 개점 한 달 만에 18억 원을 기록했다.",
        channel: "commercial_trend",
        publishedAt: "2026-12-13T00:00:00Z",
      }).passed,
    ).toBe(false);
    expect(
      evaluateCreNewsworthiness(
        {
          title: "여의도 오피스 공실 1.19%로 서울 최저, 영등포 상가(17.45%)와 대비",
          summary: "한국부동산원 R-ONE 2026년 3분기 조사에서 여의도 오피스 공실률은 1.19%로 집계됐다.",
          source: "공공데이터 분석 · 한국부동산원 R-ONE",
          channel: "real_estate",
          licenseKind: "public_stat_open",
          publishedAt: "2026-12-14T00:00:00Z",
        },
        { preferredRegions: ["여의도", "송파구"], audienceRole: "buyer", cadence: "monthly" },
      ).passed,
    ).toBe(true);

    // 2) Rich Fact-Dossier: 연준 4.00~4.25% 범위 + 콤마 없는 4자리 숫자(1735가구) 무손실 보존 + 지방 상권 차단
    const fedAtom = extractStructuredFactAtoms({
      title: "미 연준 기준금리 0.25%p 인상해 연 4.00~4.25%, 한미 금리차 1%p 확대",
      summary: "연준이 기준금리를 연 4.00~4.25%로 0.25%p 올리며 내년 2~3차례 추가 인상을 시사했다.",
      source: "연합인포맥스",
      channel: "economy_finance",
    });
    expect(fedAtom.eventProposition).toContain("4.00~4.25%");
    expect(fedAtom.metrics.some((m) => /4\.00~4\.25%/.test(m.raw))).toBe(true);
    expect(fedAtom.scopeNotes.some((s) => /4\.00~4\.25%/.test(s))).toBe(true);

    const sambuAtom = extractStructuredFactAtoms({
      title: "여의도 삼부아파트, 최고 59층 1735가구로 재건축",
      summary: "서울 영등포구 여의도 삼부아파트가 최고 59층, 1735가구 규모로 재건축된다.",
      source: "아시아경제 부동산",
      channel: "real_estate",
    });
    expect(sambuAtom.metrics.some((m) => m.raw === "1735가구")).toBe(true);
    expect(sambuAtom.metrics.some((m) => m.raw === "735가구")).toBe(false);

    expect(
      evaluateCreNewsworthiness(
        {
          title: "임대료 깎아주고 싶어도 문의가 없다",
          summary: "전남대 상권 중대형 상가 공실률 39.6%, 전남광주 평균 16.2% 초과",
          channel: "commercial_trend",
        },
        { preferredRegions: ["여의도", "송파구"] },
      ).passed,
    ).toBe(false);

    // 3) finalizeV7HolisticEdition: 연준 범위 복원 + bare 금액 완성 + 비분리 공백 + 관련 중복 제거
    const baseIssue = makeCleanNewsletter().unitIssues[0];
    const v7Out = finalizeV7HolisticEdition(
      {
        headline: "서울 오피스 거래액 2.3조 원",
        briefingBullets: [
          "미 연준이 기준금리를 0.25%p 올려 연 4.25%로 인상했습니다.",
          "서울 오피스 거래대금은 한 달 만에 2조3,000억 원을 넘겼습니다.",
          "고정금리 전환 조건과 LTV 한도를 사전 점검해야 합니다.",
        ],
        issues: [
          {
            id: baseIssue.id,
            title: "재산 관련 세수 관련 3년 연속 1위",
            factLine: "미 연준이 기준금리를 연 4.25%로 올려 조달 부담이 커졌습니다.",
            actionLine: "만기 도래 건물주는 차환 스프레드를 미리 비교해 고정금리 비중을 늘려야 합니다.",
          },
        ],
      },
      [baseIssue],
      {
        coverMax: 24,
        groundingContext: "연준 기준금리 연 4.00~4.25% 목표범위 0.25%p 인상",
      },
    );
    expect(v7Out.headline).toContain("기록");
    expect(v7Out.briefingBody).toContain("4.00~4.25%");
    expect(v7Out.briefingBody).toContain("한\u00A0달");
    expect(v7Out.unitIssues[0].title).not.toMatch(/관련.*관련/);
    expect(v7Out.unitIssues[0].brief).toContain("4.00~4.25%");

    // 4) M2 RPC Chart Arithmetic Separation: 전월(9월 8건) 대비 -7건 · 6월~9월 월평균 11.8건
    const m2Charts = hydrateMonthlyChartsFromRpcRows({
      regionKey: "seongsu",
      yearMonth: "2026-11",
      audienceRole: "owner",
      rpcRows: [
        { ym: "2026-06", tx_count: 15, gfa_sample_count: 15, land_sample_count: 15, gfa_median_manwon: 7000, land_median_manwon: 9000 },
        { ym: "2026-07", tx_count: 13, gfa_sample_count: 13, land_sample_count: 13, gfa_median_manwon: 7100, land_median_manwon: 9100 },
        { ym: "2026-08", tx_count: 11, gfa_sample_count: 11, land_sample_count: 11, gfa_median_manwon: 7200, land_median_manwon: 9200 },
        { ym: "2026-09", tx_count: 8, gfa_sample_count: 8, land_sample_count: 8, gfa_median_manwon: 7300, land_median_manwon: 9300 },
        { ym: "2026-10", tx_count: 1, gfa_sample_count: 1, land_sample_count: 1, gfa_median_manwon: null, land_median_manwon: null },
        { ym: "2026-11", tx_count: 5, gfa_sample_count: 5, land_sample_count: 5, gfa_median_manwon: 7400, land_median_manwon: 9400 },
      ],
    });
    const m2Delta = m2Charts[0].highlightMetric?.deltaText ?? "";
    expect(m2Delta).toContain("전월(9월 8건) 대비 -7건");
    expect(m2Delta).toContain("6월~9월 월평균 11.8건");
    expect(m2Delta).not.toContain("월평균 11.8건 대비 저점(-7건)");

    // 5) scrubPublicNewsTextForEgress: 신사역·도산대로 보존 (강림역 왜곡 0건) + PII/사유건물만 마스킹
    const scrubbed = scrubPublicNewsTextForEgress(
      "신사역 일대 120m 완화 및 도산대로 공실 17.40%, 문의 010-1234-5678 웰빙프라자",
    );
    expect(scrubbed).toContain("신사역");
    expect(scrubbed).toContain("도산대로");
    expect(scrubbed).not.toContain("강림역");
    expect(scrubbed).not.toContain("010-1234-5678");
    expect(scrubbed).not.toContain("웰빙프라자");

    // 6) DealBridge v7: DC-GEN2-07 대로변 오피스(프라임 과장 제거), DC-GEN2-05 주차 8대·DC-GEN2-01 주차 6대 보존
    const ybdComment = finalizeNewsletterDealCommentSSOT("여의도권 오피스 빌딩", {
      region: "여의도권",
      gfaPyung: 1850,
      isCaGatedPrimeAsset: true,
      audienceRole: "buyer",
      sourceContext: "영등포구 여의도동 25-11 (CA 체결 후 제공) / 2021년 로비 리모델링 / B1~B4 임대 내역 미확인 / 월세 1억 1,500만",
    });
    expect(ybdComment).toContain("여의도권 대로변 오피스");
    expect(ybdComment).not.toContain("프라임 오피스");

    const hannamComment = finalizeNewsletterDealCommentSSOT("한남동 단독 사옥", {
      region: "용산구 한남동",
      hasSelfParking: true,
      audienceRole: "buyer",
      sourceContext: "용산구 한남동 / 승강기 유, 자주식 주차 8대 / 전 층 명도 완료로 잔금 후 즉시 사옥 입주 가능",
    });
    expect(hannamComment).toContain("자주식 주차시설");

    // 7) L0-NL-14: 관료체 어미·연준 4.25% 축약·뉴스없는 집합건물 통계·14일간 10건 미출처·관련 중복·프라임 과장 차단
    const baseNl = makeCleanNewsletter();
    const deal7 = makeCleanDeal("DC-GEN2-07", {
      rawWildMemo: "영등포구 여의도동 / 연면적 1,850평 / 1층 은행, 2~12층 법인 만실 (B1~B4 임대 내역 미확인) / CA 체결 후 제공",
    });
    const v7BadNl = makeCleanNewsletter("NL-V7-BAD", {
      rawCandidateArticles: [
        {
          id: "fed-1",
          title: "미 연준 0.25%p 인상해 연 4.00~4.25%",
          summary: "미 연준이 기준금리를 연 4.00~4.25%로 인상했다.",
          source: "연합뉴스",
          publishedAt: "2026-12-12T00:00:00Z",
          channel: "economy_finance",
          fetchOrigin: "naver_api",
        },
      ],
      briefingBody: [
        "• 최근 14일간 10건의 거래가 집계됐습니다.",
        "• 미 연준이 기준금리를 연 4.25%로 인상했습니다.",
        "• 임대차 계약 갱신 조건을 미리 점검해야 합니다.",
      ].join("\n"),
      unitIssues: [
        {
          ...baseNl.unitIssues[0],
          title: "집합건물 통계, 상가와 주거시설 함께 집계",
          brief: "집합건물 통계는 아파트와 상가를 함께 집계하는 구조입니다. 보유 건물 여건을 확인할 필요가 있습니다.",
        },
        {
          ...baseNl.unitIssues[1],
          title: "재산 관련 세수 관련 OECD 1위",
          brief: "미 연준이 기준금리를 연 4.25%로 인상했습니다. 자금 조달 부담을 살펴볼 필요가 있습니다.",
        },
      ],
      selectedDeals: [{ ...baseNl.selectedDeals[0], id: "DC-GEN2-07" }],
      dealComments: {
        "DC-GEN2-07": "여의도권 프라임 오피스로 월 임대료는 1억원대이며 지하층 임대 현황은 미확인입니다.",
      },
    });
    const v7Violations = lintNewsletterRecordV2(v7BadNl, new Map([[deal7.id, deal7]]));
    const l14Count = v7Violations.filter((v) => v.ruleId === "L0-NL-14").length;
    expect(l14Count).toBeGreaterThanOrEqual(5);
  });

  it("v7 Round 2 회귀: 3.5%로 12위/38개국 스크러버 무손실 보존 · 승계세/수익률역전/단위충돌/주택단독귀속 L0 차단 · 명동 권역외 배제 · 짧은 출처 1행화", () => {
    // 1) UNMASKED_ROAD_BLDG_RE 오치환('중심로 위'/'중심로 국') 영구 봉쇄
    const oecdText = "한국의 부동산 보유세 비중은 3.5%로 38개국 중 12위이며, 보유세 비중은 3.5%로 12위입니다. 테헤란로 123 건물번호는 가립니다.";
    const scrubbed = scrubPublicNewsTextForEgress(oecdText);
    expect(scrubbed).toContain("3.5%로 38개국");
    expect(scrubbed).toContain("3.5%로 12위");
    expect(scrubbed).not.toContain("중심로 위");
    expect(scrubbed).not.toContain("중심로 국");
    expect(scrubbed).not.toContain("테헤란로 123");

    // 2) 공공데이터 짧은 출처 1행 통일
    expect(formatShortIssueSource({ sources: ["공공데이터 분석 · 한국은행 ECOS"] })).toBe("한은 ECOS");
    expect(formatShortIssueSource({ sources: ["공공데이터 분석 · 한국부동산원 R-ONE"] })).toBe("R-ONE 공식");

    // 3) 쿠시먼앤드웨이크필드 '코리아' 임의 창작 제거
    const cushAtom = extractStructuredFactAtoms({
      title: "명동 세계 주요 상권 임대료 9위",
      summary: "쿠시먼앤드웨이크필드 조사에서 명동이 9위를 기록했다.",
      source: "매일경제",
    });
    expect(cushAtom.actor).toBe("쿠시먼앤드웨이크필드");

    // 4) 권역 밖 명동(제목=명동, 요약에 강남·성수 언급)은 강남·성수 commercial_trend에서 차단
    const clusteredM2 = clusterArticlesIntoFiveIssues(
      [
        {
          id: "myeongdong-foreign",
          title: "명동 세계 주요 상권 임대료 9위 기록",
          summary: "강남·성수·명동 등 서울 리테일 조사에서 명동이 세계 9위를 기록했다.",
          source: "매일경제",
          channel: "commercial_trend",
          importance_score: 10,
          publishedAt: new Date().toISOString(),
        },
        {
          id: "pub-rone-retail-gbd",
          title: "강남권 상가 공실 양극화, 압구정 4.87% 대비 청담 26.40%",
          summary: "한국부동산원 R-ONE 조사에서 압구정 4.87%, 청담 26.40%, 신사역 17.64%로 격차가 컸다.",
          source: "공공데이터 분석 · 한국부동산원 R-ONE",
          channel: "commercial_trend",
          importance_score: 10,
          licenseKind: "public_stat_open",
          publishedAt: new Date().toISOString(),
        },
      ],
      {
        cadence: "monthly",
        preferredRegions: ["성수·서울숲", "강남구"],
        preferredChannels: ["commercial_trend"],
        toneStance: "negative",
        audienceRole: "owner",
        allowVariableCount: true,
      },
    );
    expect(clusteredM2.some((c) => c.title.includes("명동"))).toBe(false);
    expect(clusteredM2.some((c) => c.title.includes("강남권"))).toBe(true);

    // 5) L0 v7 R2 신규 P0 가드: 승계세, 성수 수익률 역전, 주택 세제 단독 11조7,427억, 기타 세목, 금리 vs 순임대수익(원), 무생물 주어, 100.58 누락
    const baseNl = makeCleanNewsletter();
    const r2BadNl = makeCleanNewsletter("NL-V7-R2-BAD", {
      headline: "기업대출 4.55%, 성수 수익률 역전",
      briefingBody: [
        "• 서울 평균 공실률은 5.38%, 상속·증여세 비중은 OECD 평균의 6배입니다.",
        "• 종부세 10.5조 원 증가 외 기타 세목도 합산한 추계입니다.",
        "• 대출 만기 전 차환 금리와 순임대수익을 대조하고 승계세 재원을 계산해야 합니다.",
      ].join("\n"),
      unitIssues: [
        {
          ...baseNl.unitIssues[0],
          title: "주택 세제 개편에 5년 세수 11조7,427억 원 순증",
          brief: "개정세법으로 세수가 11조7,427억 원 순증합니다. 건물은 낮은 공실률에 안주하지 말고 대비해야 합니다.",
        },
        {
          ...baseNl.unitIssues[1],
          title: "여의도 오피스 임대지수 100.58, 상가 공실 8.06%",
          brief: "영등포 소규모 상가 공실률이 8.06%로 서울 평균을 웃돌았습니다. 공실기 이자까지 자금계획에 넣어야 합니다.",
        },
      ],
    });
    const r2Violations = lintNewsletterRecordV2(r2BadNl).filter((v) => v.severity === "P0");
    const r2Msgs = r2Violations.map((v) => v.message).join(" | ");
    expect(r2Msgs).toContain("승계세");
    expect(r2Msgs).toContain("수익률 역전");
    expect(r2Msgs).toContain("주택 세제 개편 단독");
    expect(r2Msgs).toContain("기타 세목");
    expect(r2Msgs).toContain("단위가 불일치");
    expect(r2Msgs).toContain("무생물 주어");
    expect(r2Msgs).toContain("100.58");
    expect(r2Msgs).toContain("억지 병합");

    // 6) DealBridge v7 R3: 서교동 2층 공실 명시 + 임대 여지, 여의도 서술어 보강 + CA 체결, 대치동 서술어 호응
    const seogyo = finalizeNewsletterDealCommentSSOT("서교동 빌딩", {
      region: "마포구 서교동",
      audienceRole: "buyer",
      sourceContext: "마포구 서교동 455-12 / 1995년 준공 / 2023년 외관 리모델링 / 2층 공실 / 월세 2,150만원",
    });
    expect(seogyo).toContain("현재 2층은 공실");
    expect(seogyo).not.toContain("임대 여력");
    expect(seogyo).toContain("1·3·4층");
    expect(seogyo).toContain("지하층 현황");

    const ybd = finalizeNewsletterDealCommentSSOT("여의도 오피스", {
      region: "여의도권",
      gfaPyung: 1850,
      isCaGatedPrimeAsset: true,
      audienceRole: "buyer",
      sourceContext: "영등포구 여의도동 / 2021년 로비 리모델링 / B1~B4 임대 내역 미확인 / 월세 1억 1,500만 / CA 체결 후 제공",
    });
    expect(ybd).toMatch(/1억\s*원대입니다\. 지하층 임대 현황은 미확인이며/);
    expect(ybd).toContain("비밀유지계약(CA) 체결 후 제공해 드립니다.");

    // 7) v7 Round 3 L0 P0 가드: buyer 차환 금지, negative 선방 금지, ~동향 목차표지 금지, 기반시설 검토안 창작 금지, 당사 예시 누락 금지, 보유세 12위 누락 금지, 2층 공실 생략 금지
    const seogyoDeal = makeCleanDeal("DC-GEN2-02", {
      rawWildMemo: "마포구 서교동 455-12 / 1995년 준공 / 2023년 외관 리모델링 / 1층 카페·3~4층 스튜디오 월세 2,150만 / 2층(52평) 공실",
    });
    const r3BadNl = makeCleanNewsletter("NL-V7-R3-BAD", {
      cadence: "monthly",
      audienceRole: "buyer",
      toneStance: "negative",
      headline: "성수 상가 공실 4.37% 선방",
      rawCandidateArticles: [
        {
          id: "ss-1",
          title: "성수동2가 11층 IT 업무시설 조건부 가결",
          summary: "서울시는 1289㎡ 부지의 계획 변경안을 조건부 가결했으며 용적률 560%가 적용된다.",
          source: "파이낸셜뉴스",
          publishedAt: "2026-12-12T00:00:00Z",
          channel: "real_estate",
          fetchOrigin: "supabase_db",
        },
        {
          id: "tax-1",
          title: "개정세법 5년간 세수 11조7,427억 원 순증",
          summary: "종부세 10.5조원 증가, 소득세·법인세 6조원 감소, 전체 11조7,427억원 순증 추계.",
          source: "매일경제",
          publishedAt: "2026-12-12T00:00:00Z",
          channel: "tax_wealth",
          fetchOrigin: "supabase_db",
        },
      ],
      briefingBody: [
        "• 신규 기업대출 잠정금리는 당사 총임대료 참고치보다 0.25%p 높습니다.",
        "• 매수 전에는 차환 금리와 순임대수익률을 비교해야 합니다.",
        "• 공실 기간 이자를 자금 계획에 반영해야 합니다.",
      ].join("\n"),
      unitIssues: [
        {
          ...baseNl.unitIssues[0],
          title: "성수동2가 11층 업무시설, 기반시설 검토안 조건부 가결",
          brief: "서울시가 기반시설 검토안을 조건부 가결했습니다. 용적률을 확인해야 합니다.",
        },
        {
          ...baseNl.unitIssues[1],
          title: "개정세법 세수 11조7,427억 원 순증",
          brief: "국회예산정책처는 개정세법 전체로 세수가 11조7,427억 원 순증한다고 추계했습니다. 보유세 비중은 3.5%입니다.",
        },
      ],
      selectedDeals: [{ ...baseNl.selectedDeals[0], id: "DC-GEN2-02" }],
      dealComments: {
        "DC-GEN2-02": "2020년대에 외관 리모델링을 마친 서교동 빌딩입니다. 현재 월세는 2,100만원대이며 2층 신규 임대 여지를 점검하세요.",
      },
    });
    const r3Msgs = lintNewsletterRecordV2(r3BadNl, new Map([[seogyoDeal.id, seogyoDeal]]))
      .filter((v) => v.severity === "P0")
      .map((v) => v.message)
      .join(" | ");
    expect(r3Msgs).toContain("낙관 표제어");
    expect(r3Msgs).toContain("기반시설 검토안");
    expect(r3Msgs).toContain("총임대료 참고치");
    expect(r3Msgs).toContain("차환");
    expect(r3Msgs).toContain("12위");
    expect(r3Msgs).toContain("10.5조");
    expect(r3Msgs).toContain("현재 2층은 공실");
  });

  it("v7 Round 4 회귀: 누적 0.75%p 기간 보존 · 세수 '이 가운데' 차단 · 표지 5.38%p 충돌 · 평당가 분모/기록 · 잠정금리/이자버퍼/갱신앞당김/관건·점검 반복 차단", () => {
    const baseNl = makeCleanNewsletter("NL-V7-R4-BASE");
    const r4BadNl = makeCleanNewsletter("NL-V7-R4-BAD", {
      cadence: "monthly",
      audienceRole: "buyer",
      toneStance: "negative",
      preferredRegions: ["여의도·영등포", "송파구"],
      headline: "영등포 통건물 평당 중앙값 2,528만원 기록",
      rawCandidateArticles: [
        {
          id: "bok-cum",
          title: "한국은행 기준금리 연 3.25% 인상",
          summary: "7월과 8월에 이어 올해 세 번째 인상으로, 넉 달여 만에 0.75%포인트가 올랐다.",
          source: "업계 보도",
          publishedAt: "2026-12-12T00:00:00Z",
          channel: "economy_finance",
          fetchOrigin: "supabase_db",
        },
        {
          id: "tax-cum",
          title: "개정세법 5년간 세수 11조7,427억 원 순증",
          summary: "종부세 10.5조원 증가, 소득세·법인세 6조원 감소, 전체 11조7,427억원 순증 추계.",
          source: "매일경제",
          publishedAt: "2026-12-12T00:00:00Z",
          channel: "tax_wealth",
          fetchOrigin: "supabase_db",
        },
      ],
      briefingBody: [
        "• 지난 11월 기준금리는 연 3.25%로, 인상 폭은 0.75%p였습니다.",
        "• 10월 기업대출 잠정금리 연 4.55%는 당사 예시 수익률보다 높습니다.",
        "• 이자 버퍼를 점검하고 승계 재원 관건과 대출 관건을 점검해야 합니다.",
      ].join("\n"),
      unitIssues: [
        {
          ...baseNl.unitIssues[0],
          channel: "real_estate",
          memoTone: "sky",
          title: "풍납동 33층·신사역 120m, 주변 입지 점검",
          brief: "한국부동산원 2026년 3분기 오피스 공실률은 서울 평균 5.38%였습니다. 건물주는 임차인 갱신 일정을 앞당기고 임대 조건을 점검해야 합니다.",
        },
        {
          ...baseNl.unitIssues[1],
          channel: "tax_wealth",
          memoTone: "peach",
          title: "5년 세수 11.7조 원 순증, 종부세 10.5조 원 증가",
          brief: "개정세법으로 2027~2031년 세수는 11조7,427억 원 순증하고, 이 가운데 종부세가 10.5조 원 증가할 전망입니다. 보유세 비중을 확인해야 합니다.",
        },
      ],
    });
    const r4Msgs = lintNewsletterRecordV2(r4BadNl)
      .filter((v) => v.severity === "P0")
      .map((v) => v.message)
      .join(" | ");
    expect(r4Msgs).toContain("누적 기간·횟수가 생략");
    expect(r4Msgs).toContain("이 가운데 종부세");
    expect(r4Msgs).toContain("전망/추계");
    expect(r4Msgs).toContain("연면적");
    expect(r4Msgs).toContain("평당가");
    expect(r4Msgs).toContain("신사역");
    expect(r4Msgs).toContain("관건");
    expect(r4Msgs).toContain("점검");
    expect(r4Msgs).toContain("잠정금리");

    const d1CollisionNl = makeCleanNewsletter("NL-V7-R4-D1", {
      headline: "강남 오피스 공실률 5.38%p 격차",
      unitIssues: [
        {
          ...baseNl.unitIssues[0],
          title: "테헤란로 3.90%·논현 9.28% 오피스 공실 격차",
          brief: "한국부동산원의 2026년 3분기 조사에서 서울 평균 5.38%였습니다. 매수 전 공실 기간을 반영해야 합니다.",
        },
      ],
    });
    const d1Msgs = lintNewsletterRecordV2(d1CollisionNl).map((v) => v.message).join(" | ");
    expect(d1Msgs).toContain("서울 평균 5.38%");

    const daechiOwnerR4 = finalizeNewsletterDealCommentSSOT("대치동 임대 빌딩", {
      region: "강남구 대치동",
      audienceRole: "owner",
      sourceContext: "강남구 대치동 / 1층 리테일, 2~5층 학원·의원 지상 전 층 임대중 / 월세 3,450만",
    });
    expect(daechiOwnerR4).not.toContain("보증금 5억 원");
    expect(daechiOwnerR4).toMatch(/3,400만\s*원대/);
    expect(daechiOwnerR4).toContain("보유 건물의 임대 조건");
  });

  it("v8 Round 5 졸업 회귀: 월초 경계(YYYY-MM-01)·차트02 동월 기준금리(+1.55%p)·대시보드 C2 분류·L0 v8 R5 가드 전수 검증", () => {
    // 1) 월초 경계 산출 (6월 1~12일 절단 버그 영구 봉쇄)
    expect(resolveMonthlyTxWindowStartDate("2026-11", 6)).toBe("2026-06-01");
    expect(resolveMonthlyTxWindowEndDateExclusive("2026-11")).toBe("2026-12-01");

    // 2) 차트 02: 10월 기업대출금리(4.55%) vs 10월 당시 기준금리(3.00%) -> +1.55%p & 11.26(3.25%) 반영 전
    const bokCharts = hydrateMonthlyChartsFromDbRows({
      regionKey: "ybd",
      yearMonth: "2026-11",
      audienceRole: "owner",
      bokLoanRates: [
        { ym: "202605", periodLabel: "26.05", corporateLoanRatePct: 4.13 },
        { ym: "202606", periodLabel: "26.06", corporateLoanRatePct: 4.27 },
        { ym: "202607", periodLabel: "26.07", corporateLoanRatePct: 4.2 },
        { ym: "202608", periodLabel: "26.08", corporateLoanRatePct: 4.3 },
        { ym: "202609", periodLabel: "26.09", corporateLoanRatePct: 4.49 },
        { ym: "202610", periodLabel: "26.10", corporateLoanRatePct: 4.55 },
      ],
      bokBaseRates: [
        { ym: "2026-05", ratePct: 2.5 },
        { ym: "2026-07", ratePct: 2.75 },
        { ym: "2026-10", ratePct: 3.0 },
        { ym: "2026-11", ratePct: 3.25 },
      ],
    });
    const bokChart = bokCharts.find((c) => c.chartType === "bok_loan_rate_cap_spread")!;
    expect(bokChart.highlightMetric?.value).toContain("10월 기준금리 연 3.00%");
    expect(bokChart.highlightMetric?.deltaText).toContain("+1.55%p");
    expect(bokChart.highlightMetric?.deltaText).toContain("11.26 인상(연 3.25%) 반영 전");
    expect(bokChart.highlightMetric?.deltaText).not.toContain("+1.30%p");
    expect(bokChart.series[0].secondaryValue).toBe(2.5);
    expect(bokChart.series[2].secondaryValue).toBe(2.75);
    expect(bokChart.series[5].secondaryValue).toBe(3.0);

    // 3) 이메일 대시보드 C2 vs C7 분류: 상가 공실 기사에 '관리비'가 포함돼도 C2(임대·상권) 유지
    expect(
      classifyEventCategory("잠실·송파 상가 공실 16.05%, 공실 기간 관리비와 이자를 점검하세요"),
    ).toBe("C2");
    const dashRows = deriveDashboardRowsFromIssues({
      issues: [
        {
          title: "잠실·송파 상가 공실 16.05%, 서울 평균 상회",
          brief: "잠실·송파 중대형 상가 공실률은 16.05%입니다. 공실 기간 이자·관리비를 계산해야 합니다.",
          sentiment: "bearish",
        },
      ],
    });
    expect(dashRows.C2).toBeDefined();
    expect(dashRows.C7).toBeUndefined();

    // 4) DealBridge v8 R5: 반포동 '비워 받는'/이중 '임대수입' 제거 + 천호동 50억대 훅 유지
    const banpoR5 = finalizeNewsletterDealCommentSSOT("반포동 사옥형 빌딩", {
      region: "서초구 반포동",
      audienceRole: "buyer",
      sourceContext: "서초구 반포동 사옥형 / 1~3층 한의원·치과·약국 월세 2,400만, 4~7층 잔금일 명도 조건 / 기계식 주차 14대",
    });
    expect(banpoR5).not.toContain("비워 받는");
    expect((banpoR5.match(/임대수입/g) ?? []).length).toBeLessThanOrEqual(1);

    const cheonhoR5 = finalizeNewsletterDealCommentSSOT("천호동 근생", {
      region: "강동구 천호동",
      audienceRole: "buyer",
      sourceContext: "강동구 천호동 근생 급매 / 매가 58억 협의가능 / 면적은 건축물대장 확인 후 안내",
    });
    expect(cheonhoR5).toContain("50억대");
    expect(cheonhoR5).not.toContain("급매");
    expect(cheonhoR5).not.toContain("협의");

    // 5) L0 v8 R5 P0 가드: 1.30%p 시점혼용 · 미완결 표지 · actionLine 복붙 · '연결된' · '관심 건물'(owner) · '미산출됐습니다' · 'OECD 총조세 대비' · 21px 볼드벽
    const baseNl = makeCleanNewsletter();
    const r5BadNl = makeCleanNewsletter("NL-V8-R5-BAD", {
      cadence: "monthly",
      audienceRole: "owner",
      defaultFontScale: "xlarge",
      headline: "여의도 오피스 공실률 1.19%와 상가 대비",
      briefingBody: [
        "• 서울 중대형 상가 평균 공실률은 9.90%로 천호와 비슷합니다.",
        "• 10월 기업대출금리(잠정)는 연 4.55%로 기준금리보다 1.30%p 높아 차환 점검이 필요합니다.",
        "• 10월 분당·판교 통건물 평당가는 표본 부족으로 미산출됐습니다.",
      ].join("\n"),
      unitIssues: [
        {
          ...baseNl.unitIssues[0],
          channel: "real_estate",
          memoTone: "sky",
          title: "풍납동 33층 아파트, 지구단위계획 등 결정·변경안",
          brief:
            "국회예산정책처는 개정세법의 2027~2031년 세수 순증을 11조7,427억 원으로 추계했으며 종부세는 약 10.5조 원 늘고 소득·법인세는 약 6조 원 줄 것으로 봤습니다. 연결된 여의도 매물과 관심 건물의 대출 만기를 챙겨야 합니다.",
        },
        {
          ...baseNl.unitIssues[1],
          channel: "tax_wealth",
          memoTone: "peach",
          title: "상속·증여세 비중 OECD 1위",
          brief: "OECD 총조세 대비 상속·증여세 비중은 2.4%로 1위입니다. 풍납동 일대 매물은 용적률을 확인해야 하며 세금도 계산해야 합니다.",
        },
      ],
    });
    const r5Msgs = lintNewsletterRecordV2(r5BadNl)
      .filter((v) => v.severity === "P0")
      .map((v) => v.message)
      .join(" | ");
    expect(r5Msgs).toContain("1.30%p");
    expect(r5Msgs).toContain("1.19%와 상가 대비");
    expect(r5Msgs).toContain("관심 건물");
    expect(r5Msgs).toContain("연결된 OO 매물");
    expect(r5Msgs).toContain("미산출됐습니다");
    expect(r5Msgs).toContain("결정·변경안");
    expect(r5Msgs).toContain("68자를 초과");
  });
});
