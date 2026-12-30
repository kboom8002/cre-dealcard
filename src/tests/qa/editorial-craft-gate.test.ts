/**
 * @file src/tests/qa/editorial-craft-gate.test.ts
 * @description 3-LLM(Claude · ChatGPT · Gemini) 3/3 합의 비보상 Craft 4.0 게이트 & 4대 산출물 카피 수술 회귀 테스트.
 *
 * 보정(Calibration) 검증:
 *  1) Gold-10 Round 4 Before 저품질 실물(의문형 표지, 인턴 보고투 브리핑, '~확인해 보십시오' 복붙, 마포 1면 한남 침범,
 *     시장동향 이중 괄호·무근거 기저효과, 딜카드 '업종분산 임대형'·'방문 주차 여유', IM '포괄 승계'·'양면 접도 기반'·명사 토막)은
 *     100% 결정론 하드 블록으로 반려된다.
 *  2) 3-LLM 합의 After 모범 실물 및 업그레이드된 결정론 폴백·시황 조립기는 모두 0건 결함으로 통과한다.
 *  3) 비보상(Non-Compensatory) 4축 심사 규칙: 가중평균이 4.5여도 한 축이 3.5이면 무조건 REJECT된다.
 *  4) JSON-LD 짧은 요약(120자) 뒤 본문 `<p>`에 숨은 돈의 인과(170억 대출·홍대 33%)가 유실 없이 추출된다.
 */

import { describe, expect, it } from "vitest";
import {
  classifyRegionSovereignty,
  evaluateCraftJudgeVerdict,
  evaluateEditorialCraftHardBlocks,
  extractHomeRegionFragments,
} from "@/domain/editorial";
import { extractReadableSnippet } from "@/domain/magazine/v11/article-fact-enricher";
import { buildLiveTrendAnalyses } from "@/domain/trends/analysis-engine";
import { composePbKakaoBrief } from "@/domain/trends/asset-composer";
import type { TrendRawTransaction } from "@/domain/trends/tx-ledger";
import { finalizeDealCardCopyLine } from "@/lib/deal-card/ai-copy-finalize";
import { resolveBrokerCopyAndDefaultPoints } from "@/lib/im-lite/quick-generate/card4-and-markdown-builder";
import {
  buildAuthoritativeImFactSheet,
  buildDeterministicImPointsFallback,
} from "@/domain/building/mobile-im/workspace-ai-enhancer";
import {
  computeRentFreeAdjustedYieldPct,
  computeRentFreeAnnualDeductionFromRentRoll,
  detectStaleHighlightNumbers,
} from "@/app/(broker)/broker/w/im/_lib/im-math-and-copy-helpers";
import { llmWholeEditionOutputSchema } from "@/domain/magazine/v11/whole-edition-writer";

describe("3-LLM 합의 Craft 4.0 게이트 — Gold-10 Round 4 Before 반려 vs After 통과 보정", () => {
  it("Round 4 뉴스레터 저품질 실물(의문형 표지, '~확인했습니다' 브리핑, '~확인해 보십시오' 복붙, 마포호 한남 1면 침범)을 정확히 차단한다", () => {
    const r4MapoBefore = evaluateEditorialCraftHardBlocks({
      kind: "newsletter",
      regionKey: "mapo",
      hasHomeRegionCandidate: true,
      coverTitle: "한남 상권의 업종 집중, 매입 건물 임대차는 어떨까",
      coverLead: "한남 상권의 업종 구성과 거래를 살펴봅니다.",
      briefing: [
        "한남은 소매업이 매출의 주력입니다. 상권 분석과 함께 근린생활시설 거래 사례를 확인했습니다.",
      ],
      cards: [
        {
          headline: "한남 상권, 소매업이 전체 매출의 62% 차지",
          zoneA: "용산구 한남 상권의 소매업 매출 비중이 62.3%였습니다.",
          zoneB: "임대차표에서 월세 입금이 없는 층이 공실인지 무상임대 기간인지 확인해 보십시오.",
        },
        {
          headline: "홍대·합정 상가 공실률 8.39%",
          zoneA: "마포구 홍대·합정 중대형 상가 공실률은 8.39%였습니다.",
          zoneB: "계약 전 관리비 연체 여부를 확인해 보십시오.",
        },
      ],
    });

    expect(r4MapoBefore.passed).toBe(false);
    const codes = r4MapoBefore.defects.map((d) => d.code);
    expect(codes).toContain("CRAFT_QUESTION_HEADLINE_CLICHE");
    expect(codes).toContain("CRAFT_REGION_SOVEREIGNTY_VIOLATION");
    expect(codes).toContain("CRAFT_META_REPORT_BRIEFING");
    expect(codes).toContain("CRAFT_CLONED_PROMPT_EXAMPLE");
    expect(codes).toContain("CRAFT_MONOTONOUS_POINT_ENDING");
  });

  it("3-LLM 합의 뉴스레터 After 모범본(본권역 1면 주권·단정형 표지·서로 다른 서류 종결)은 0건 결함으로 통과한다", () => {
    const r5MapoAfter = evaluateEditorialCraftHardBlocks({
      kind: "newsletter",
      regionKey: "mapo",
      hasHomeRegionCandidate: true,
      coverTitle: "외국인 지갑 열린 홍대 33%, 마포 상가 공실은 양극화",
      coverLead: "홍대가 외국인 소비 핵심 상권으로 부상했으나 망원·연남과 신촌의 소규모 상가 공실 격차는 크게 벌어졌습니다.",
      briefing: [
        "홍대 상권 매출의 3분의 1이 외국인 결제에서 나오며 서교·연남 근생 수요를 뒷받침하고 있습니다.",
        "망원·연남 소규모 상가는 빈 점포가 드문 반면 신촌은 공실이 두 자릿수로 벌어져 골목별 임대 체력이 갈렸습니다.",
      ],
      cards: [
        {
          headline: "홍대 외국인 매출 비중 33%, 서교·연남 근생 매수 유입",
          zoneA:
            "올해 1~9월 서울 외국인 카드 소비액이 약 8조 8,000억 원으로 전년 대비 58% 늘어나며 홍대 상권의 외국인 매출 비중이 33%에 달했습니다. 마포구에서는 노고산동 33억 원 확정 거래에 이어 연남동 63억 원·서교동 50억 5,000만 원 근린생활시설 계약이 잠정 집계됐습니다. 인접 한남 상권 역시 외국인 매출 비중 27%를 기록했습니다.",
          zoneB:
            "홍대·연남 근생 빌딩은 저층 임차인의 계약 만기 분포와 통장 월세 입금 이력을 먼저 대조해야 합니다.",
        },
        {
          headline: "망원 소규모 공실률 2.27% 대 신촌 22.35% 분화",
          zoneA:
            "2026년 3분기 소규모 상가 공실률은 망원 2.27%, 연남 2.98%로 낮게 유지된 반면 신촌은 22.35%까지 치솟았습니다. 같은 분기 상가 임대가격지수도 망원 100.03 대비 신촌은 99.66에 머물며 블록별 임대료 방어력이 엇갈렸습니다.",
          zoneB:
            "신촌 일대 매물은 명목 임대료보다 최근 1년간 1층 점포가 실제로 비어 있던 공백 기간을 임대인에게 먼저 물으십시오.",
        },
      ],
    });

    expect(r5MapoAfter.passed).toBe(true);
    expect(r5MapoAfter.defects).toHaveLength(0);
  });

  it("비보상(Non-Compensatory) 4축 심사 규칙: 가중평균이 4.4여도 한 축이 3.5이면 무조건 반려한다", () => {
    const draftText = "청담동 빌딩 월세 2,850만 원 적자 추산. 해당 건물의 임대차표를 확인해 보십시오.";
    const verdict = evaluateCraftJudgeVerdict({
      deterministicDefects: [],
      serializedDraftForQuoteCheck: draftText,
      judgeOutput: {
        scores: {
          C1_headlineHookAndSpecificity: 4.5,
          C2_causalDensityAndMoneyLogic: 4.5,
          C3_naturalKoreanRhythmAndZeroCliche: 3.5,
          C4_clientReadySendability: 5.0,
        },
        weakestEvidence: [
          {
            axis: "C3_naturalKoreanRhythmAndZeroCliche",
            slot: "cards[0].zoneB",
            quote: "해당 건물의 임대차표를 확인해 보십시오.",
            reason: "만능 일반론 조언",
            suggestedPattern: "자금수지표 RTI 역산 행동으로 구체화",
          },
        ],
      },
    });

    expect(verdict.weightedAverage).toBeGreaterThanOrEqual(4.3);
    expect(verdict.minScore).toBe(3.5);
    expect(verdict.passed).toBe(false);
    expect(verdict.failedAxes).toContain("C3_naturalKoreanRhythmAndZeroCliche");
    expect(verdict.defects).toHaveLength(1);
  });
});

describe("원문 인과 문단 보강기 & 권역 주권 3계층 판정", () => {
  it("JSON-LD description이 120자로 짧아도 본문 <p> 뒤쪽의 대출 170억·홍대 33% 핵심 인과 문단을 버리지 않고 복원한다", () => {
    const sampleHtml = `
      <html><head>
        <script type="application/ld+json">
          {"@context":"https://schema.org","@type":"NewsArticle","description":"청담동 도산대로 빌딩 매입 사례를 두고 임대수익 대비 이자 부담을 우려하는 목소리가 나왔다."}
        </script>
      </head><body><article>
        <p>서울 강남구 청담동 도산대로 이면의 한 건물을 추가 매입한 사례를 놓고 고금리 차입 매수의 경고등이 켜졌다.</p>
        <p>인근 중개업계에서는 외관 리모델링 이후 임차인 재구성이 진행 중이라고 설명했다.</p>
        <p>전문가 추산에 따르면 매달 2,850만 원의 월세를 받아도 이자를 빼면 월 2,800만 원 적자가 나며, 170억 원 대출 기준 금리가 0.5%p 오르면 월 적자는 3,500만 원으로 불어난다.</p>
      </article></body></html>
    `;
    const snippet = extractReadableSnippet(sampleHtml, 1800);
    expect(snippet).toContain("170억 원 대출");
    expect(snippet).toContain("3,500만 원");
  });

  it("마포 호에서 홍대 언급 기사는 home(1.0), 한남 단독 기사는 adjacent(0.55)로 판정하고 본권역 문장을 추출한다", () => {
    const cbreBody =
      "강남 상권은 의료·뷰티 비중이 59%에 달했다. 한남 상권은 소매업 매출이 62%를 차지했다. 반면 홍대 상권은 외국인 카드 매출 비중이 33%로 명동(53%)에 이어 서울 2위를 기록했다.";
    const hannamOnly = "용산구 한남동 대로변 근생 빌딩이 75억 원에 거래됐다.";

    const cbreSov = classifyRegionSovereignty({ targetRegionKey: "mapo", factRegionKey: "mapo", text: cbreBody });
    const hannamSov = classifyRegionSovereignty({ targetRegionKey: "mapo", factRegionKey: "mapo", text: hannamOnly });
    expect(cbreSov.status).toBe("home");
    expect(hannamSov.status).toBe("adjacent");
    expect(cbreSov.weight).toBeGreaterThan(hannamSov.weight);

    const frag = extractHomeRegionFragments("mapo", cbreBody);
    expect(frag).toContain("홍대 상권은 외국인 카드 매출 비중이 33%");
  });
});

describe("시장동향·딜카드·제안서(IM) 결정론 Craft 정합성", () => {
  it("시장동향 PB 카톡 브리프에서 이중 괄호와 무근거 '대형 거래 기저효과'가 완전히 제거되고 Craft 게이트를 통과한다", () => {
    const txRows: TrendRawTransaction[] = [
      // 직전 30일 1건 300억 -> 확정 30일 2건 합계 200억 (총액 감소 + 건수 증가)
      { sigungu_code: "11680", transaction_date: "2026-10-05", transaction_price: 30_000_000_000, land_area: 330.58, building_area: 991.74, building_type: "일반" },
      { sigungu_code: "11680", transaction_date: "2026-11-05", transaction_price: 11_000_000_000, land_area: 330.58, building_area: 991.74, building_type: "일반" },
      { sigungu_code: "11680", transaction_date: "2026-11-12", transaction_price: 9_000_000_000, land_area: 330.58, building_area: 991.74, building_type: "일반" },
    ];
    const details = buildLiveTrendAnalyses({
      regionKey: "gbd",
      asOfIso: "2026-12-24T00:00:00.000Z",
      windowMode: "settled_30d",
      transactionsOverride: txRows,
      macroRows: [
        { series_code: "BOK_CORP_LOAN_NEW", period_label: "202610", value: 4.55 },
        { series_code: "BOK_CORP_LOAN_NEW", period_label: "202609", value: 4.49 },
        { series_code: "BOK_BASE_RATE", period_label: "202610", value: 3.0 },
      ],
      rentalRows: [{ region: "gbd", quarter: "2026Q3", vacancy_rate: 5.61, rental_index: 100.44, series_code: "RONE_OFFICE_VACANCY" }],
      seoulRentalRows: [{ region: "seoul", quarter: "2026Q3", vacancy_rate: 5.38, rental_index: 100.2 }],
      syntheticFallbackAllowed: false,
    });
    const brief = composePbKakaoBrief("강남·서초", details);
    expect(brief).not.toContain("대형 거래 기저효과");
    expect(brief).toContain("건당 거래 규모가 작아");

    const craft = evaluateEditorialCraftHardBlocks({
      kind: "trends",
      expectedRegionLabel: "강남·서초",
      cardHeadlines: details.map((d) => d.headline),
      pbKakaoBrief: brief,
    });
    expect(craft.passed).toBe(true);
  });

  it("딜카드 후처리가 '당산역 4분 업종분산 임대형'과 미근거 '방문 주차 여유'를 교정하고 '도보'와 중심 명사 '빌딩'을 복원한다", () => {
    const memoA = "서울 영등포구 당산동1가 72-1 금강빌딩 / 매매 98억 / 1층 카페 월세 650만 / 당산역 도보 4분";
    const fixedHeadline = finalizeDealCardCopyLine("당산역 4분 업종분산 임대형", {
      isHeadline: true,
      region: "영등포구 당산동1가",
      use: "업무시설",
      factContext: memoA,
    });
    expect(fixedHeadline.line).toBe("당산역 도보 4분 다층 임대수익형 빌딩");

    const memoB = "서울 강남구 역삼동 832-7 한빛타워 / 잔금 시 전층 명도 / 강남역 도보 6분 / 주차 12대";
    const fixedParking = finalizeDealCardCopyLine("주차 10대 이상, 방문 주차 여유", {
      isHeadline: false,
      region: "강남구 역삼동",
      use: "사옥형 빌딩",
      factContext: memoB,
    });
    expect(fixedParking.line).not.toContain("방문");
    expect(fixedParking.line).toContain("주차 10대 이상");

    const craft = evaluateEditorialCraftHardBlocks({
      kind: "dealcard",
      factContext: memoA,
      headline: fixedHeadline.line,
      points: ["계약 월세 합계 1,500만 원대", "카페·학원·의원·사무실 층별 임차", "전세 층 전환 여지, 연 1개월 무상임대"],
    });
    expect(craft.passed).toBe(true);
  });

  it("제안서(IM) 결정론 폴백 및 quick-generate 기본 문장이 공문서 개조식('포괄 승계', '양면 접도 기반') 없이 완결 경어체와 헌법 §2 수익률 명칭으로 Craft 게이트를 통과한다", () => {
    const devResolved = resolveBrokerCopyAndDefaultPoints({
      body: { label: "역세권 코너 신축부지" },
      posture: "development",
      linkedMemoText: "마포구 대흥동 역세권 코너 신축부지",
      brokerExtras: undefined,
      safeRentRoll: [],
      derivedRegion: "마포구 대흥동",
      totalMonthlyRentManwon: 0,
      effectiveMonthlyRentManwon: 0,
      effectiveDepositManwon: 0,
      effectiveLandSqm: 330.6,
      effectiveGfaSqm: 198.3,
      effectiveFloorsAbove: 2,
      effectiveFloorsBelow: 0,
      priceNum: 780000,
    });

    const devHighlights = devResolved.defaultPoints.map((pt) => {
      const [title, ...rest] = pt.split(/\s+—\s+/);
      return { title: title ?? pt, body: rest.join(", ") };
    });
    const devCraft = evaluateEditorialCraftHardBlocks({
      kind: "im",
      highlights: devHighlights,
    });
    expect(devCraft.passed).toBe(true);

    const factInput = {
      address: "서울특별시 영등포구 당산동1가 72-1",
      title: "금강빌딩",
      posture: "income",
      askingPriceManwon: 980000,
      landAreaSqm: 479.3,
      gfaSqm: 1719.0,
      totalDepositManwon: 61000,
      totalRentManwon: 1550,
      rentRollSummary: "1층 카페 보증금 1억 월세 650만 연 1개월 렌트프리 / 2층 학원 월세 420만 / 3층 의원 전세 4억 / 4~5층 사무실 월세 480만",
      nearbyStationText: "당산역 도보 4분",
      floorsAbove: 5,
      floorsBelow: 1,
    };
    const sheet = buildAuthoritativeImFactSheet(factInput);
    expect(sheet.netYieldPct).toBe(2.02);
    expect(sheet.grossYieldPct).toBe(1.9);
    expect(sheet.rentFreeAdjustedYieldPct).toBe(1.95);

    const fbPoints = buildDeterministicImPointsFallback(factInput, sheet);
    const imCraft = evaluateEditorialCraftHardBlocks({
      kind: "im",
      highlights: fbPoints,
    });
    expect(imCraft.passed).toBe(true);
    expect(fbPoints[1]!.body).toContain("실투자 수익률은 2.02%입니다");
    expect(fbPoints[1]!.body).toContain("렌트프리 반영 시 1.95%입니다");
  });

  it("헌법 §2 수익률 3종(실투자 수익률 1.33% · 렌트프리 반영 시 1.27% · 총수익률 1.26%)이 IM_STALE_HIGHLIGHT_NUMBERS 검증기에서 오탐 없이 통과한다", () => {
    const seogyoRentRoll = [
      { floor: "1층", status: "occupied", depositManwon: 10000, monthlyRentManwon: 600, note: "렌트프리 1개월" },
      { floor: "2층", status: "occupied", depositManwon: 5000, monthlyRentManwon: 400 },
      { floor: "3층", status: "jeonse", depositManwon: 35000, monthlyRentManwon: 0 },
      { floor: "4층", status: "vacant", depositManwon: 0, monthlyRentManwon: 0 },
    ];
    const rfDeduction = computeRentFreeAnnualDeductionFromRentRoll(seogyoRentRoll);
    expect(rfDeduction).toBe(600);
    const rfYield = computeRentFreeAdjustedYieldPct({
      askingPriceManwon: 950000,
      totalDepositManwon: 50000,
      totalRentManwon: 1000,
      rentFreeAnnualDeductionManwon: rfDeduction,
    });
    expect(Number(rfYield.toFixed(2))).toBe(1.27);

    const check = detectStaleHighlightNumbers(
      {
        headline: "실투자 수익률 1.33% 현금흐름",
        brief:
          "실투자금을 기준으로 한 실투자 수익률은 1.33%(렌트프리 반영 시 1.27%)이며, 매매가 대비 총수익률은 1.26%입니다. 1층 연 1개월 무상임대(월세 600만 원 차감)가 반영되어 있습니다.",
      },
      {
        askingPriceManwon: 950000,
        totalDepositManwon: 50000,
        totalRentManwon: 1000,
        calculatedYield: 1.3333,
        rentFreeAnnualDeductionManwon: rfDeduction,
        rentFreeAdjustedYieldPct: rfYield,
        unitFacts: [
          { floor: "1층", unit: "", monthlyRentManwon: 600, depositManwon: 10000 },
          { floor: "2층", unit: "", monthlyRentManwon: 400, depositManwon: 5000 },
        ],
      },
    );
    expect(check.unresolvedStale).toBe(false);
    expect(check.staleTokens).toEqual([]);
  });

  it("4카드 주간·월간 뉴스레터에서 briefing/teaser 4원소 및 빈 deskPrompt가 스키마 오류 없이 안전하게 정규화된다", () => {
    const parsed = llmWholeEditionOutputSchema.parse({
      cards: [
        { id: "c1", eventId: "e1", leadFactId: "f1", headline: "제목1", zoneA: "본문1", zoneB: "포인트1" },
      ],
      cover: { title: "표지 제목", lead: "리드 문장" },
      briefing: ["줄1", "줄2", "줄3", "줄4"],
      teaser: { title: "티저", bullets: ["b1", "b2", "b3", "b4"] },
      deskPrompt: { question: "", chips: [] },
    });
    expect(parsed.briefing).toEqual(["줄1", "줄2", "줄3"]);
    expect(parsed.teaser.bullets).toEqual(["b1", "b2", "b3"]);
    expect(parsed.deskPrompt).toBeUndefined();
  });

  it("CRAFT_THIRD_PARTY_DOC_REQUEST는 타사 비공개 계약서·자금 일정 요청만 차단하고 본인 검토 매물 점검은 통과시킨다", () => {
    const blocked = evaluateEditorialCraftHardBlocks({
      kind: "newsletter",
      coverTitle: "성수 업무시설 거래, 61억 9,000만 원 인수 추진",
      briefing: ["법인 사옥 매각 계약이 성수·마곡 권역에서 연이어 체결됐습니다."],
      cards: [
        {
          id: "c1",
          headline: "제놀루션 마곡 사옥, 237억 5,000만 원 매각",
          kpiItems: ["양도금액 237억 5,000만 원"],
          zoneA: "제놀루션은 마곡 사옥을 237억 5,000만 원에 매각하는 계약을 체결했습니다.",
          zoneB: "분당 후보 자산과 비교할 때 마곡 사옥 매매계약서의 양도금액과 3월 양도 일정을 대조하십시오.",
        },
        {
          id: "c2",
          headline: "갤러리아 부지 투자, 순차입금 1조 원 늘었다",
          kpiItems: ["부동산 투자 4,502억 원"],
          zoneA: "갤러리아는 두 부지에 4,502억 원을 투입했고 순차입금은 1조 원으로 늘었습니다.",
          zoneB: "자금수지표와 내년부터 약 9,000억 원 자금 집행 일정을 요청하십시오.",
        },
      ],
    });
    expect(blocked.passed).toBe(false);
    const hitSlots = blocked.defects
      .filter((d) => d.code === "CRAFT_THIRD_PARTY_DOC_REQUEST")
      .map((d) => d.slot);
    expect(hitSlots).toEqual(["cards[0].zoneB", "cards[1].zoneB"]);

    const allowed = evaluateEditorialCraftHardBlocks({
      kind: "newsletter",
      coverTitle: "성수 업무시설 거래, 61억 9,000만 원 인수 추진",
      briefing: ["법인 사옥 매각 계약이 이어지며 현금흐름 점검이 중요해졌습니다."],
      cards: [
        {
          id: "c1",
          headline: "제놀루션 마곡 사옥, 237억 5,000만 원 매각",
          kpiItems: ["양도금액 237억 5,000만 원"],
          zoneA: "제놀루션은 마곡 사옥을 237억 5,000만 원에 매각하는 계약을 체결했습니다.",
          zoneB: "검토 중인 매물의 임대차계약서와 대출 제안서로 월 이자 대비 순수입을 대조하십시오.",
        },
      ],
    });
    expect(
      allowed.defects.filter((d) => d.code === "CRAFT_THIRD_PARTY_DOC_REQUEST"),
    ).toEqual([]);
  });
});
