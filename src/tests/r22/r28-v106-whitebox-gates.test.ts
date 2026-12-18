import { describe, expect, it } from "vitest";
import {
  buildShortDeterministicAdvice,
  compressHeadlineToBudget,
  countNfcCodepoints,
  fitAdviceToRemainingBudget,
} from "@/domain/magazine/r22-contracts";
import { findVerbatimCopyOverlap } from "@/domain/magazine/fact-atoms";
import { validateClaimTupleIntegrity } from "@/domain/external/fact-card-extractor";
import { ensureFactAtomsOnPool } from "@/domain/magazine/newsroom-engine";
import { hydrateMonthlyChartsFromRpcRows } from "@/domain/magazine/monthly-stats-hydration";
import { applyVoicePresetDeterministically } from "@/domain/magazine/v10-realtime-assembler";
import { checkV9SymmetricInvariants } from "@/lib/qa/v9-symmetric-invariants";
import { lintNewsletterRecordV2 } from "@/lib/qa/live-pipeline-v2-linter";

function coverViolations(headline: string) {
  return checkV9SymmetricInvariants({
    cadence: "monthly",
    audienceRole: "owner",
    toneStance: "neutral",
    preferredRegions: ["여의도·영등포"],
    headline,
    briefingBody: [
      "• 영등포구 5억 원 이상 통건물 10월 거래는 소표본 6건(전월 7건)입니다.",
      "• 10월 기업대출금리는 잠정 연 4.55%(동월 기준금리 연 3.00%)입니다.",
      "• 3분기 영등포역 중대형 상가 공실률은 17.45%로 당산역보다 높습니다.",
    ].join("\n"),
    unitIssues: [
      {
        id: "chk-0",
        title: "영등포구 당산·영등포역 중대형 상가 공실",
        brief:
          "한국부동산원의 2026년 3분기 중대형 상가 공실률은 당산역 7.92%, 영등포역 17.45%입니다. 유지비와 임대 조건 조정 폭을 따져 보시길 권합니다.",
        channel: "commercial_trend",
        memoTone: "mint",
      },
    ],
    groundingContext:
      "사실: 한국부동산원의 2026년 3분기 중대형 상가 공실률은 당산역 7.92%, 영등포역 17.45%입니다.",
  } as never).filter(
    (v) => v.slotId === "headline" && v.invariantId === "INV-16" && v.severity === "S0" && /꼬리/.test(v.message),
  );
}

describe("CREDEAL v10.6 / R2.8: Round 6 프론티어 위원회 지적 폐쇄", () => {
  it("의미 없는 표지 꼬리('%의 운영 기준'·'권역 격차'·'서울과 격차')를 INV-16 S0로 차단한다", () => {
    expect(coverViolations("당산역 중대형 상가 공실 7.92%의 운영 기준").length).toBeGreaterThan(0);
    expect(coverViolations("청담 중대형 상가 공실 26.40%, 권역 격차").length).toBeGreaterThan(0);
    expect(coverViolations("성수 중대형 상가 공실 4.37%, 서울과 격차").length).toBeGreaterThan(0);
    expect(coverViolations("잠실·송파 중대형 상가 공실 16.05%, 방어").length).toBeGreaterThan(0);
    expect(coverViolations("청담 중대형 상가 공실 26.40%의 부담").length).toBeGreaterThan(0);
    expect(coverViolations("여의도 오피스 공실 1.19%, 입지별 운영").length).toBeGreaterThan(0);
    expect(coverViolations("강남 오피스 공실 3.90%와 9.28% 부담").length).toBeGreaterThan(0);
    expect(coverViolations("여의도 오피스 공실 1.19%, 서울 평균 하회")).toHaveLength(0);
  });

  it("단일 수치 격차 꼬리는 '집계'가 아니라 방향이 있는 판단어로 완결한다", () => {
    const high = compressHeadlineToBudget("잠실·송파 중대형 상가 공실 16.05%와 격차", 26);
    expect(high).toMatch(/16\.05% 고공실$/);
    expect(high).not.toMatch(/집계$/);
    const low = compressHeadlineToBudget("압구정 중대형 상가 공실 4.87%와 격차", 26);
    expect(low).toMatch(/4\.87% 양호$/);
    expect(countNfcCodepoints(high)).toBeLessThanOrEqual(26);
  });

  it("폴백 자문에 '세원' 같은 과세당국식 용어가 없고 150종 모두 32자 이내(63자 사실문 + 1 + 32 = 96)다", () => {
    const channels = ["real_estate", "commercial_trend", "economy_finance", "tax_wealth", "culture_lifestyle"];
    for (const role of ["buyer", "owner"] as const) {
      for (const stance of ["positive", "neutral", "negative"] as const) {
        for (const ch of channels) {
          for (let i = 0; i < 5; i += 1) {
            const advice = buildShortDeterministicAdvice(role, ch, i, stance);
            expect(advice).not.toMatch(/세원/);
            expect(countNfcCodepoints(advice)).toBeLessThanOrEqual(32);
          }
        }
      }
    }
  });

  it("목소리 어미 은행이 과세 근거를 '조율'하라는 권유로 바꾸지 않는다", () => {
    for (let idx = 0; idx < 5; idx += 1) {
      const out = applyVoicePresetDeterministically(
        "보유 빌딩 승계 분할과 감정평가 기준을 살피실 때입니다.",
        "calm_advisor",
        idx,
        new Set(["E2"]),
        "positive",
      );
      expect(out).not.toMatch(/조율해 두시면/);
    }
  });

  it("v10.6.2: 월간 차트 평당가/ECOS/월 표기 통일 및 이자 절감 여지 문구 정합을 검증한다", () => {
    const charts = hydrateMonthlyChartsFromRpcRows({
      regionKey: "ybd",
      yearMonth: "2026-11",
      audienceRole: "owner",
      includeConstructionCostChart: false,
      rpcRows: [
        { ym: "2026-09", tx_count: 7, gfa_sample_count: 7, land_sample_count: 7, gfa_median_manwon: 3638, land_median_manwon: 8100 },
        { ym: "2026-10", tx_count: 6, gfa_sample_count: 6, land_sample_count: 6, gfa_median_manwon: 2528, land_median_manwon: 7400 },
        { ym: "2026-11", tx_count: 4, gfa_sample_count: 4, land_sample_count: 4, gfa_median_manwon: 2165, land_median_manwon: 7900 },
      ],
      bokLoanRates: [
        { ym: "202605", periodLabel: "26.05", corporateLoanRatePct: 4.13 },
        { ym: "202609", periodLabel: "26.09", corporateLoanRatePct: 4.49 },
        { ym: "202610", periodLabel: "26.10", corporateLoanRatePct: 4.55 },
      ],
      bokBaseRates: [
        { ym: "202605", ratePct: 2.5 },
        { ym: "202609", ratePct: 3.0 },
        { ym: "202610", ratePct: 3.0 },
        { ym: "202611", ratePct: 3.25 },
      ],
    });
    expect(charts[0]?.highlightMetric?.label).toContain("연면적 평당가 중앙값");
    expect(charts[1]?.subtitle).toContain("한국은행 경제통계시스템(ECOS)");
    expect(charts[1]?.authorityLabel).toContain("한국은행 경제통계시스템(ECOS)");
    expect(charts[1]?.series?.every((pt) => /^\d{1,2}월$/.test(pt.label))).toBe(true);
    expect(charts[1]?.highlightMetric?.label).not.toContain("월말 기준");
    expect(charts[1]?.highlightMetric?.value).not.toContain("월말 기준");
    expect(charts[1]?.highlightMetric?.deltaText).not.toContain("기준비");
    expect(charts[1]?.buyerImplication).not.toMatch(/만기 전[^.\n]{0,40}미리/);
    expect(charts[1]?.buyerImplication).not.toMatch(/26\.\d{2}/);

    for (let i = 0; i < 5; i += 1) {
      expect(buildShortDeterministicAdvice("owner", "economy_finance", i, "positive")).not.toContain("이자 절감을 보시길");
    }
  });

  it("v10.6.3: 국고채 3년물 owner_positive 97자 초과 차단 및 신선 지역 CRE 보도 3종 무결성·저작권 정합", () => {
    const ktbFact = "한국은행 ECOS 기준 12월 17일 국고채 3년물은 연 3.510%로 전주 말(11일 3.555%)보다 내렸습니다.";
    expect(countNfcCodepoints(ktbFact)).toBeLessThanOrEqual(65);
    const ktbActions = [
      "고정·변동 인수 대출 금리를 비교하실 때입니다.",
      "은행별 고정·변동 인수 금리를 보시길 권합니다.",
      "금리 변동에 맞춰 이자 한도를 살피셔야 합니다.",
      "고정·변동 대환 우대 금리를 비교하실 때입니다.",
      "만기 대출의 고정·변동 대환을 보시길 권합니다.",
      "만기 대출 대환과 고정 비중을 살피셔야 합니다.",
    ];
    for (const act of ktbActions) {
      const fitted = fitAdviceToRemainingBudget({
        factLine: ktbFact,
        preferredAdvice: act,
        fallbackAdvices: [buildShortDeterministicAdvice("owner", "economy_finance", 0, "positive")],
        maxTotalChars: 96,
      });
      expect(fitted.ok).toBe(true);
      expect(fitted.totalChars).toBeLessThanOrEqual(96);
    }
    const ownerPosBudget = fitAdviceToRemainingBudget({
      factLine: "한국은행 ECOS 기준 12월 17일 국고채 3년물은 연 3.510%로 전주 말(11일 연 3.555%)보다 내렸습니다.",
      preferredAdvice: "너무 길어서 96자를 초과하는 임시 조언 문장을 넣어 폴백이 동작하는지 검증합니다.",
      fallbackAdvices: [
        buildShortDeterministicAdvice("owner", "economy_finance", 0, "positive"),
        buildShortDeterministicAdvice("owner", "economy_finance", 1, "positive"),
      ],
      maxTotalChars: 96,
    });
    expect(ownerPosBudget.ok).toBe(true);
    expect(ownerPosBudget.totalChars).toBeLessThanOrEqual(96);

    const pressCases = [
      {
        rawSummary:
          "매매시장에선 고금리 기조에도 대형 거래가 이어질 전망이다. 내년 서울·분당 오피스의 확인 및 잠재 매물을 기준으로 추산한 예상 거래액은 15조9000억원이다. 매각 추진 배경으로는 펀드 만기(49%)와 기업의 사옥 유동화가 꼽힌다.",
        factLine: "한국경제 보도 내년 서울·분당 오피스 예상 거래액은 15조 9,000억 원(펀드 만기 49%)입니다.",
        actions: [
          "펀드 만기 출회 일정에 맞춰 우량 빌딩을 선별하실 때입니다.",
          "만기 출회 매물의 입지와 수익률을 비교해 보시길 권합니다.",
          "대형 매물 공급 증가에 따른 가격 조정을 확인하셔야 합니다.",
          "만기 매물 출회 일정에 맞춰 자산 제고안을 보실 때입니다.",
          "대형 매물 출회 일정과 보유 건물 경쟁력을 보시길 권합니다.",
          "경쟁 매물 공급에 대비해 임차인 유지 조건을 확인하셔야 합니다.",
        ],
      },
      {
        rawSummary:
          "서울 오피스 거래가격도 상승세를 이어갔다. 올해 1~3분기 서울 오피스 평균 거래가격은 3.3㎡당 3227만원으로 지난해보다 6.6% 상승했다. 강남업무권역은 4152만원으로 주요 업무권역 가운데 가장 높았다.",
        factLine: "올해 1~3분기 오피스 평균 거래가는 강남업무권역 3.3㎡당 4,152만 원(서울 3,227만 원)입니다.",
        actions: [
          "관심 건물 단가와 권역 거래 시세를 비교해 보실 때입니다.",
          "관심 건물의 연면적 단가와 권역 시세를 비교해 보시길 권합니다.",
          "고점 단가 부담에 대비해 실질 수익률을 따지셔야 합니다.",
          "권역 시세 흐름에 맞춰 자산 가치와 임대료를 보실 때입니다.",
          "최근 권역 단가와 보유 빌딩 가치를 비교해 보시길 권합니다.",
          "매물 증가에 대비해 매각·보유 전략을 살피셔야 합니다.",
        ],
      },
      {
        rawSummary:
          "성수동 빌딩값은 강남권 주요 지역과 달리 상승세를 보이고 있다. 부동산 데이터 기업 디비리츠에 따르면 최근 1년간 성수동1가의 상업·업무용 건물 매매가격은 대지면적 기준 3.3㎡당 1억5975만원(중앙값)으로 직전 기간 대비 상승했다.",
        factLine: "디비리츠 집계 최근 1년 성수동1가 상업·업무용 매매가 중앙값은 대지 3.3㎡당 1억 5,975만 원입니다.",
        actions: [
          "대지·연면적 단가를 구분해 입지별 매입가를 보실 때입니다.",
          "대지·연면적 단가를 구분해 인근 거래와 비교하실 때입니다.",
          "대지 단가 급등에 대비해 실질 수익률부터 확인하셔야 합니다.",
          "최근 1년 중앙값과 보유 건물 입지 가치를 비교하실 때입니다.",
          "대지 시세와 보유 건물 임대 수익을 비교해 보시길 권합니다.",
          "고가 사례만 보고 매도 기대를 높이지 않도록 살피셔야 합니다.",
        ],
      },
    ];
    for (const pc of pressCases) {
      expect(countNfcCodepoints(pc.factLine)).toBeLessThanOrEqual(60);
      expect(findVerbatimCopyOverlap(pc.rawSummary, pc.factLine, 10)).toBeNull();
      for (const act of pc.actions) {
        expect(countNfcCodepoints(`${pc.factLine} ${act}`)).toBeLessThanOrEqual(96);
      }
    }

    const withAtoms = ensureFactAtomsOnPool([
      {
        id: "f01cba29",
        title: "내년 오피스 매물 16조원 육박…10건 중 4건은 사옥 유동화",
        summary: pressCases[1].rawSummary,
        source: "아주경제",
        channel: "real_estate",
        regions: ["gbd"],
        licenseKind: "publisher_link_only",
      },
      {
        id: "eda53eee",
        title: "성수동 1167억원 건물주 이승엽..국민타자의 홈런 투자비법",
        summary: pressCases[2].rawSummary,
        source: "땅집고",
        channel: "real_estate",
        regions: ["seongsu"],
        licenseKind: "publisher_link_only",
      },
    ]);
    for (const item of withAtoms) {
      expect(validateClaimTupleIntegrity(item)).toEqual({
        valid: true,
        routeAsLinkCard: false,
      });
    }
  });

  it("v10.6.4: 강남업무권역 4,152만 원 최고 L0-NL-09 해소 및 6건 중 풍납동·당산역 보합·성수1억5975 S0 차단", () => {
    const l0 = lintNewsletterRecordV2({
      id: "v1064-gbd-title-check",
      category: "newsletter",
      title: "gbd daily",
      subtitle: "",
      auditFocus: "",
      cadence: "daily",
      toneStance: "positive",
      voicePreset: "calm_advisor",
      audienceRole: "buyer",
      defaultFontScale: "normal",
      issueDate: "2026-12-18",
      preferredRegions: ["강남·서초"],
      preferredChannels: ["real_estate"],
      brokerName: "빌딩파트너",
      brokerOffice: "빌딩파트너중개",
      brokerPhone: "02-0000-0000",
      rawCandidateArticles: [],
      monthlyCharts: [],
      headline: "압구정 중대형 상가 공실 4.87% 양호",
      briefingBody: "• 한국은행 ECOS 기준 12월 17일 국고채 3년물 금리는 연 3.510%입니다.",
      unitIssues: [
        {
          id: "gbd-1",
          channel: "real_estate",
          memoTone: "sky",
          title: "강남업무권역 3.3㎡당 4,152만 원 최고",
          brief:
            "올해 1~3분기 오피스 평균 거래가는 강남업무권역 3.3㎡당 4,152만 원(서울 3,227만 원)입니다. 관심 건물 단가와 권역 거래 시세를 비교해 보실 때입니다.",
          sources: ["아주경제"],
        },
      ],
      selectedDeals: [],
      dealComments: {},
      clusterUsedFallback: false,
      oracles: [],
    });
    expect(
      l0.filter((v) => v.ruleId === "L0-NL-09" && v.slotId === "issue[0].title" && v.severity === "P0"),
    ).toHaveLength(0);

    const songpaDenomInvs = checkV9SymmetricInvariants({
      cadence: "weekly",
      audienceRole: "owner",
      toneStance: "negative",
      preferredRegions: ["송파·강동"],
      headline: "송파 중대형 상가 공실 16.05%, 서울 상회",
      briefingBody: [
        "• 서울시는 6건 중 풍납동 최고 33층 공동주택안을 9일 수정가결했습니다.",
        "• 12월 17일 국고채 3년물 금리는 연 3.510%로 전주 말보다 내렸습니다.",
        "• 2024년 총조세 대비 상속·증여세 2.4%는 OECD 38개국 1위입니다.",
      ].join("\n"),
      unitIssues: [
        {
          id: "sp-1",
          title: "송파 풍납동 최고 33층 공동주택 수정가결",
          brief:
            "서울시는 12월 9일 심의에서 풍납동 최고 33층 공동주택 계획안 등 6건을 수정가결했습니다. 임대차 만기 분산과 유지비 부담을 살피는 편이 안전합니다.",
          channel: "real_estate",
          memoTone: "sky",
        },
      ],
      groundingContext:
        "사실: 서울시는 12월 9일 심의에서 풍납동 최고 33층 공동주택 계획안 등 6건을 수정가결했습니다.",
    } as never);
    expect(
      songpaDenomInvs.some((v) => v.invariantId === "INV-01" && v.severity === "S0"),
    ).toBe(true);

    const invHeadlineOnly = (h: string, region: "ybd" | "seongsu" = "ybd") =>
      checkV9SymmetricInvariants({
        cadence: region === "ybd" ? "monthly" : "weekly",
        audienceRole: region === "ybd" ? "owner" : "buyer",
        toneStance: "neutral",
        preferredRegions: [region === "ybd" ? "여의도·영등포" : "성수·서울숲"],
        headline: h,
        briefingBody:
          region === "ybd"
            ? [
                "• 영등포구 5억 원 이상 통건물 10월 거래는 소표본 6건(전월 7건)입니다.",
                "• 10월 기업대출금리는 잠정 연 4.55%(동월 기준금리 연 3.00%)입니다.",
                "• 3분기 영등포역 중대형 상가 공실률은 17.45%로 당산역보다 높습니다.",
              ].join("\n")
            : [
                "• 한국부동산원의 2026년 3분기 성수 중대형 상가 공실률은 4.37%입니다.",
                "• 12월 17일 국고채 3년물 금리는 연 3.510%로 전주 말보다 내렸습니다.",
                "• 예정처는 2027~2031년 종부세 약 10.5조 원 순증을 추계했습니다.",
              ].join("\n"),
        unitIssues: [
          region === "ybd"
            ? {
                id: "chk-0",
                title: "영등포구 당산·영등포역 중대형 상가 공실",
                brief:
                  "한국부동산원의 2026년 3분기 중대형 상가 공실률은 당산역 7.92%, 영등포역 17.45%입니다. 유지비와 임대 조건 조정 폭을 따져 보시길 권합니다.",
                channel: "commercial_trend",
                memoTone: "mint",
              }
            : {
                id: "chk-0",
                title: "성수(뚝섬)·서울 중대형 상가 공실 비교",
                brief:
                  "한국부동산원의 2026년 3분기 중대형 상가 공실률은 성수(뚝섬) 4.37%, 서울 중대형 평균 9.90%입니다. 임차 조건과 렌트프리 관행을 비교해 보시길 권합니다.",
                channel: "commercial_trend",
                memoTone: "mint",
              },
        ],
        groundingContext:
          region === "ybd"
            ? "사실: 한국부동산원의 2026년 3분기 중대형 상가 공실률은 당산역 7.92%, 영등포역 17.45%입니다."
            : "사실: 한국부동산원의 2026년 3분기 중대형 상가 공실률은 성수(뚝섬) 4.37%, 서울 중대형 평균 9.90%입니다.",
      } as never).filter(
        (v) => v.slotId === "headline" && v.invariantId === "INV-16" && v.severity === "S0",
      );

    expect(invHeadlineOnly("당산역 중대형 상가 공실 7.92% 보합", "ybd").length).toBeGreaterThan(0);
    expect(invHeadlineOnly("성수 상가·업무 대지 평당 1억5975만원 변수", "seongsu").length).toBeGreaterThan(0);
    expect(invHeadlineOnly("당산역 중대형 상가 7.92%, 영등포역 하회", "ybd")).toHaveLength(0);
    expect(invHeadlineOnly("성수 중대형 상가 공실 4.37%, 서울 하회", "seongsu")).toHaveLength(0);
  });
});
