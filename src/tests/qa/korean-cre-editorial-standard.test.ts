/**
 * 한국 중소형 빌딩(30억~300억) 3/3 합의 모범 편집·구조 표준 v1.0 8대 회귀 불변식 테스트
 * 기준 문서: docs/korean-cre-editorial-standard-v1.md · .agents/rules/00-domain-constitution.md (v1.1)
 */
import { describe, expect, it } from "vitest";
import {
  buildTopicCandidatesFromPack,
  isHighValueCreNews,
  selectCadenceBlueprintFacts,
} from "@/domain/magazine/v11/v11-live-batch";
import { isCreRelevantArticle } from "@/domain/magazine/news-channels";
import { buildFactPackFromRows } from "@/domain/magazine/v11/fact-pack-builder";
import { rankAndSelectTopics } from "@/domain/magazine/v11/topic-ranker";
import { evaluateGateG11 } from "@/domain/magazine/v11/gate-g11-editorial-honesty";
import type { DraftV115, FactPackV11 } from "@/domain/magazine/v11/types";
import { buildLiveTrendAnalyses } from "@/domain/trends/analysis-engine";
import { composePbKakaoBrief } from "@/domain/trends/asset-composer";
import type { TrendRawTransaction } from "@/domain/trends/tx-ledger";
import {
  extractMemoStructuredFacts,
  parseMemoIntoCard4,
  sumMemoMonthlyRentManwon,
} from "@/lib/deal-card/memo-pairing";
import { finalizeDealCardCopyLine } from "@/lib/deal-card/ai-copy-finalize";
import {
  computeCanonicalLandPricePerPyeongManwon,
  resolveBrokerCopyAndDefaultPoints,
  stripLotNumbersSafe,
} from "@/lib/im-lite/quick-generate/card4-and-markdown-builder";
import { resolveCanonicalDealSummary } from "@/lib/deal-card/canonical-summary";
import { extractPureBuildingFacts } from "@/domain/building/im-core/facts";

const AS_OF = "2026-12-24T00:00:00.000Z";

function makeBasePack(): FactPackV11 {
  return {
    id: "pack-3way-std",
    mode: "fixture",
    cutoff: "2026-12-25T00:00:00.000Z",
    packHash: "h-std",
    sources: [],
    facts: [],
    rules: [],
  };
}

function makeBaseDraft(overrides: Partial<DraftV115> = {}): DraftV115 {
  return {
    cadence: "daily",
    packHash: "h-std",
    audience: "buyer",
    region: "gbd",
    period: ["2026-12-23", "2026-12-25"],
    factTable: [],
    cover: {
      title: { text: "강남 빌딩, 월세로 대출 이자를 다 낼 수 있을까", slots: [], claims: [] },
      lead: { text: "청담 매입 사례와 기업대출 금리를 점검했습니다.", slots: [], claims: [] },
    },
    briefing: [
      { text: "청담동 빌딩은 월세 2,850만 원을 받아도 이자 차감 후 매달 2,800만 원 적자 추산입니다.", slots: [], claims: [] },
    ],
    cards: [
      {
        id: "c1",
        eventId: "ev1",
        leadFactId: "f1",
        memoTone: "amber",
        headline: { text: "청담동 빌딩, 월세 2,850만 원 받아도 월 2,800만 원 적자 추산", slots: [], claims: [] },
        strip: [],
        kpiItems: [{ text: "월 임대수입 2,850만 원", tone: "neutral", factIds: ["f1"] }],
        zoneA: { text: "청담동 매입 빌딩은 월세로 2,850만 원을 받지만 대출 이자를 내면 매달 2,800만 원이 부족하다는 계산이 나왔습니다.", slots: [], claims: [] },
        zoneB: { text: "검토 중인 매물의 월세표에서 은행 제시 월 이자를 빼면 얼마가 남는지 대조해 보십시오.", slots: [], claims: [] },
        pointLabel: "매수 포인트",
        notes: [],
        sourceRefs: [],
      },
    ],
    charts: [],
    l3: [],
    sourceRefs: [],
    teaser: {
      title: { text: "강남 빌딩, 월세로 대출 이자를 다 낼 수 있을까", slots: [], claims: [] },
      bullets: [{ text: "청담 매입 사례 이자 수지 점검", slots: [], claims: [] }],
    },
    ...overrides,
  };
}

describe("불변식 1 — 부동산뉴스 비관련 기사 하드 차단·가변 편성 및 G11 AI 냄새 차단", () => {
  it("저축은행 서민 중금리 대출·비거주 1주택 종부세·미 PCE 단신을 하드 차단하고 상업용 빌딩 기사는 통과시킨다", () => {
    const personalCredit = {
      title: "내년 저축은행 중금리 대출 상한 15.97%…서민 금리 부담 커지나",
      summary: "금융위가 내년 상반기 민간 중금리 신용대출 금리 요건을 공시했다.",
    };
    const housingTax = {
      title: "비거주 1주택 종부세 강화 검토…고가 아파트 보유자 긴장",
      summary: "실거주하지 않는 1주택자의 종합부동산세 공제 축소가 거론된다.",
    };
    const foreignPce = {
      title: "미국 11월 근원 개인소비지출 미 PCE 물가 예상 부합",
      summary: "미국 소비자물가 흐름이 완만해졌다.",
    };
    const validCre = {
      title: "역삼동 중소형 오피스 빌딩 185억 매각…사옥 실수요 법인 인수",
      summary: "강남권 역세권 사옥 매입 수요가 이어지고 있다.",
    };

    for (const bad of [personalCredit, housingTax, foreignPce]) {
      expect(isHighValueCreNews(bad)).toBe(false);
      expect(isCreRelevantArticle(bad)).toBe(false);
    }
    expect(isHighValueCreNews(validCre)).toBe(true);
    expect(isCreRelevantArticle(validCre)).toBe(true);
  });

  it("적격 뉴스가 1건뿐이고 나머지가 세종 지엽 상가 기사일 때 억지 3장 채우기 없이 1장만 편성한다", () => {
    const pack = buildFactPackFromRows({
      id: "pack-var",
      mode: "live",
      cutoffIso: "2026-12-25T00:00:00.000Z",
      region: "all",
      newsRows: [
        {
          id: "n-seoul",
          title: "강남 역삼동 사옥용 빌딩 210억 원 매입…IT 법인 실사용",
          summary: "강남구 역삼동 빌딩 거래",
          published_at: "2026-12-24T03:00:00Z",
          regions: ["gbd"],
          event_cluster_id: "ev-seoul-1",
        },
        {
          id: "n-sejong",
          title: "세종시 한솔동 첫마을 상가 공실 장기화…임대료 반값",
          summary: "세종 한솔동 상가 임대 시장",
          published_at: "2026-12-24T04:00:00Z",
          regions: ["provincial"],
          event_cluster_id: "ev-sejong-1",
        },
      ],
    });
    const ranked = rankAndSelectTopics(buildTopicCandidatesFromPack(pack, "all"), { targetCount: 10 });
    const chosen = selectCadenceBlueprintFacts(ranked.selected, "daily", "all");
    expect(chosen).toHaveLength(1);
    expect(chosen[0]?.eventId).toBe("ev-seoul-1");
  });

  it("G11이 추상 명사 종결(간극/대조)·표지=카드1 중복·보도됐습니다/매체명·별개입니다 변명·반영할 수 있습니다를 모두 BLOCK한다", () => {
    const clean = evaluateGateG11(makeBaseDraft(), makeBasePack());
    expect(clean.blockCount).toBe(0);

    const dirty = evaluateGateG11(
      makeBaseDraft({
        cover: {
          title: { text: "청담 빌딩 매입…강남 입지와 이자 부담의 대조", slots: [], claims: [] },
          lead: { text: "강남 시장을 점검했습니다.", slots: [], claims: [] },
        },
        cards: [
          {
            ...makeBaseDraft().cards[0]!,
            headline: { text: "청담 빌딩 매입…강남 입지와 이자 부담의 대조", slots: [], claims: [] },
            zoneA: {
              text: "조선비즈는 청담동 빌딩 매입 사례가 보도됐습니다. 이 상한은 빌딩 담보대출 금리와는 별개입니다.",
              slots: [],
              claims: [],
            },
            zoneB: {
              text: "대출 금리와 공실을 대조해 진입가에 반영할 수 있습니다.",
              slots: [],
              claims: [],
            },
          },
        ],
      }),
      makeBasePack(),
    );

    const codes = dirty.findings.filter((f) => f.severity === "BLOCK").map((f) => f.code);
    expect(codes).toContain("G11_AI_ABSTRACT_HEADLINE_ENDING");
    expect(codes).toContain("G11_COVER_CARD1_HEADLINE_DUP");
    expect(codes).toContain("G11_INLINE_MEDIA_OR_REPORTED_PASSIVE");
    expect(codes).toContain("G11_SELF_NEGATING_DISCLAIMER");
    expect(codes).toContain("G11_BOILERPLATE_CAN_REFLECT");
  });
});

describe("불변식 2 & 3 — 시장동향 무거래 순차 번호·수집지연 분리·표본 5건 기준·공실 계열 명시", () => {
  const macroRows = [
    { series_code: "BOK_CORP_LOAN_NEW", period_label: "202610", value: 4.55 },
    { series_code: "BOK_CORP_LOAN_NEW", period_label: "202609", value: 4.49 },
    { series_code: "BOK_BASE_RATE", period_label: "202610", value: 3.0 },
  ];

  it("송파 확정 30일 무거래(no_data) 시 브리프가 '1)'부터 순차 시작하고 '표본 0건으로는...' 에러 문구가 없으며 수집 지연과 구분된다", () => {
    const songpaZero = buildLiveTrendAnalyses({
      regionKey: "songpa",
      asOfIso: AS_OF,
      windowMode: "settled_30d",
      transactionsOverride: [],
      macroRows,
      rentalRows: [{ region: "songpa", quarter: "2026Q3", vacancy_rate: 16.05, rental_index: 100.36, series_code: "RONE_MEDIUM_LARGE_RETAIL_VACANCY" }],
      seoulRentalRows: [{ region: "seoul", quarter: "2026Q3", vacancy_rate: 9.9, rental_index: 100.1 }],
      syntheticFallbackAllowed: false,
    });
    const serialized = JSON.stringify(songpaZero);
    expect(serialized).not.toContain("표본 0건으로는 평당가 변화를 판단하기 어렵습니다");

    const brief = composePbKakaoBrief("송파·잠실·문정", songpaZero);
    expect(brief).toContain("1) [공실·임대]");
    expect(brief).toContain("중대형 상가 공실률 16.05%");
    expect(brief).toContain("2) [금리·자금]");
    expect(brief).toContain("3) [거래] 확정 30일 동안 집계된 통건물 거래 없음");
    expect(brief.split("\n")[1]).toMatch(/^1\)\s/); // 첫 번호 줄은 반드시 1)부터 시작

    const delayed = buildLiveTrendAnalyses({
      regionKey: "songpa",
      asOfIso: AS_OF,
      windowMode: "settled_30d",
      transactionsOverride: [],
      delayedUpstream: true,
      macroRows: [],
      rentalRows: [],
      syntheticFallbackAllowed: false,
    });
    expect(delayed[0]?.availabilityState).toBe("delayed");
    const delayedBrief = composePbKakaoBrief("송파·잠실·문정", delayed);
    expect(delayedBrief).toContain("집계 대기 중");
    expect(delayedBrief).not.toContain("통건물 거래 없음");
  });

  it("유효 대지 단가 표본 1건(단일)·3건(범위)·5건(중앙값) 분기 및 '평당가 1.4억/평' 중복 단위 차단·오피스 계열 표기를 지킨다", () => {
    const makeTx = (n: number): TrendRawTransaction[] =>
      Array.from({ length: n }, (_, i) => ({
        id: `g-${i}`,
        sigungu_code: "11680",
        transaction_date: `2026-11-${String(5 + i).padStart(2, "0")}`,
        transaction_price: (12 + i * 2) * 1_000_000_000,
        land_area: 330.5785, // 100평 -> 평당 1.2억, 1.4억, 1.6억, 1.8억, 2.0억
        building_area: 991.7355,
        building_type: "일반",
      }));

    const one = buildLiveTrendAnalyses({
      regionKey: "gbd",
      asOfIso: AS_OF,
      windowMode: "settled_30d",
      transactionsOverride: makeTx(1),
      macroRows,
      rentalRows: [{ region: "gbd", quarter: "2026Q3", vacancy_rate: 5.61, rental_index: 100.44, series_code: "RONE_OFFICE_VACANCY" }],
      seoulRentalRows: [{ region: "seoul", quarter: "2026Q3", vacancy_rate: 5.38, rental_index: 100.2 }],
      syntheticFallbackAllowed: false,
    });
    expect(one[1]?.kpis[0]?.value).toContain("단일 1건");
    expect(one[1]?.kpis[0]?.value).not.toContain("~");
    expect(one[1]?.kpis[0]?.value).not.toContain("중앙값");

    const three = buildLiveTrendAnalyses({
      regionKey: "gbd",
      asOfIso: AS_OF,
      windowMode: "settled_30d",
      transactionsOverride: makeTx(3),
      macroRows,
      syntheticFallbackAllowed: false,
    });
    expect(three[1]?.kpis[0]?.value).toContain("3건 범위");
    expect(three[1]?.kpis[0]?.value).not.toContain("중앙값");

    const five = buildLiveTrendAnalyses({
      regionKey: "gbd",
      asOfIso: AS_OF,
      windowMode: "settled_30d",
      transactionsOverride: makeTx(5),
      macroRows,
      rentalRows: [{ region: "gbd", quarter: "2026Q3", vacancy_rate: 5.61, rental_index: 100.44, series_code: "RONE_OFFICE_VACANCY" }],
      seoulRentalRows: [{ region: "seoul", quarter: "2026Q3", vacancy_rate: 5.38, rental_index: 100.2 }],
      syntheticFallbackAllowed: false,
    });
    expect(five[1]?.kpis[0]?.value).toContain("중앙값");
    expect(five[1]?.kpis[0]?.value).toContain("표본 5건");
    const gbdBrief = composePbKakaoBrief("강남·서초", five);
    expect(gbdBrief).not.toContain("평당가 1.4억/평");
    expect(gbdBrief).not.toContain("평당가 1.6억/평");
    expect(gbdBrief).toContain("대지 평당가 중앙값");
    expect(gbdBrief).toContain("오피스 공실률 5.61%");
  });
});

describe("불변식 4, 5, 6 — 블라인드 딜카드 다층 묶음 월세 합산·전세 비환산·명도 시제·역 도보 분 보존", () => {
  const MEMO_A =
    "서울 영등포구 당산동1가 72-1 금강빌딩 / 매매 98억 / 대지 145평 연면적 520평 / 지하1층~지상5층 / 1층 카페 보증금 1억 월세 650만 렌트프리 1개월 / 2층 학원 보증금 5천 월세 420만 / 3층 의원 전세 4억 / 4~5층 사무실 보증금 6천 월세 480만 / 당산역 도보 4분 / 소유주 010-7777-1212";
  const MEMO_B =
    "서울 강남구 역삼동 832-7 한빛타워 / 매매 230억 / 대지 210평 연면적 980평 / 지하2층~지상8층 / 잔금 시 전층 명도 / 사옥용 즉시 입주 가능 / 강남역 도보 6분 / 주차 12대 / 소유주 010-5555-3434";

  it("4~5층 묶음 월세(480만)는 1회만 더하고 3층 전세(4억)는 월세에 더하지 않아 정확히 1,550만 원(1,500만원대)으로 합산하며 당산역 도보 4분을 보존한다", () => {
    const rent = sumMemoMonthlyRentManwon(MEMO_A);
    expect(rent.clauseCount).toBe(3);
    expect(rent.totalMonthlyRentManwon).toBe(1550);

    const card4 = parseMemoIntoCard4(MEMO_A);
    const allCopy = [card4.headline, ...card4.points].join(" ");
    expect(allCopy).toContain("1,500만원대");
    expect(allCopy).not.toContain("600만원대");
    expect(allCopy).toContain("당산역 도보 4분");
    expect(allCopy).not.toContain("72-1");
    expect(allCopy).not.toContain("금강빌딩");
    expect(allCopy).not.toContain("010-7777-1212");

    // AI 후처리(finalizeDealCardCopyLine) 경로에서도 원문 역 도보 분과 합산 월세 구간이 깎이지 않는다
    const fin = finalizeDealCardCopyLine("당산역 도보 4분 임대수익형 근생빌딩", {
      isHeadline: true,
      region: "영등포구 당산동1가",
      use: "근린생활시설",
      factContext: MEMO_A,
    });
    expect(fin.line).toContain("당산역 도보 4분");
  });

  it("'잔금 시 전층 명도 / 사옥용 즉시 입주 가능'을 절대 '전층 명도 완료'로 왜곡하지 않고 강남역 도보 6분·주차 10대 이상을 보존한다", () => {
    const facts = extractMemoStructuredFacts(MEMO_B);
    expect(facts.occupancyStatus).toContain("잔금 시 전층 명도");
    expect(facts.occupancyStatus).not.toContain("명도 완료");

    const card4 = parseMemoIntoCard4(MEMO_B);
    const allCopy = [card4.headline, ...card4.points].join(" ");
    expect(allCopy).not.toContain("명도 완료");
    expect(allCopy).toContain("잔금 시 전층 명도");
    expect(allCopy).toContain("강남역 도보 6분");
    expect(allCopy).toContain("10대 이상");
    expect(allCopy).not.toContain("832-7");
    expect(allCopy).not.toContain("한빛타워");
    expect(allCopy).not.toContain("010-5555-3434");

    const finTense = finalizeDealCardCopyLine("전층 명도 완료 단독 사옥", {
      isHeadline: false,
      region: "강남구 역삼동",
      use: "사옥형 빌딩",
      factContext: MEMO_B,
    });
    expect(finTense.line).not.toContain("명도 완료");
    expect(finTense.line).toContain("잔금 시 전층 명도");
  });
});

describe("불변식 7 & 8 — Basic IM 대지 평당가 단일 SSOT(10,952만 원/평) 및 3유형(수익·사옥·신축부지) 완전 분리", () => {
  it("대지 210평(694.2㎡)·매매가 230억 원에서 im-core 원장과 빌더가 동일하게 10,952만 원/평을 산출한다(10,953 불일치 제거)", () => {
    const landSqm = Math.round(210 * 3.305785 * 10) / 10; // 694.2
    const pureFacts = extractPureBuildingFacts({
      title: "한빛타워",
      address: "서울특별시 강남구 역삼동 832-7",
      posture: "owner_occupied",
      asking_price_manwon: 2300000,
      land_area_sqm: landSqm,
      gross_floor_area_sqm: Math.round(980 * 3.305785 * 10) / 10,
    });
    const coverPerPy = Math.round(pureFacts.transaction.pricePerPyeongLandWon / 10000);
    const helperPerPy = computeCanonicalLandPricePerPyeongManwon({
      askingPriceManwon: 2300000,
      landAreaSqm: landSqm,
    });
    expect(coverPerPy).toBe(10952);
    expect(helperPerPy).toBe(10952);
  });

  it("수익형·사옥형·신축부지형 하이라이트에서 '주요 도로 인접 입지'·'사옥·가치개선 활용 검토 가능'이 0건이고 신축부지 표지가 '근생빌딩'으로 오분류되지 않는다", () => {
    const devSummary = resolveCanonicalDealSummary({
      posture: "development",
      region: "마포구 대흥동",
      landSqm: 330.6,
      gfaSqm: 198.3,
    });
    expect(devSummary.use).toBe("신축부지");
    expect(devSummary.headline).toBe("마포구 대흥동 신축부지");

    const ownerPts = resolveBrokerCopyAndDefaultPoints({
      body: {},
      posture: "owner_occupied",
      linkedMemoText: "잔금 시 전층 명도 / 강남역 도보 6분 / 주차 12대",
      brokerExtras: undefined,
      safeRentRoll: [],
      derivedRegion: "강남구 역삼동",
      totalMonthlyRentManwon: 0,
      effectiveMonthlyRentManwon: 0,
      effectiveDepositManwon: 0,
      effectiveLandSqm: 694.2,
      effectiveGfaSqm: 3239.7,
      effectiveFloorsAbove: 8,
      effectiveFloorsBelow: 2,
      parkingSpaces: 12,
      priceNum: 2300000,
    }).defaultPoints;

    const devPts = resolveBrokerCopyAndDefaultPoints({
      body: { label: "역세권 코너 신축부지" },
      posture: "development",
      linkedMemoText: "역세권 코너 신축부지",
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
    }).defaultPoints;

    for (const pts of [ownerPts, devPts]) {
      const joined = pts.join(" ");
      expect(joined).not.toContain("주요 도로 인접 입지");
      expect(joined).not.toContain("사옥·가치개선 활용 검토 가능");
      expect(joined).not.toContain("10,953");
    }
    expect(ownerPts.join(" ")).toContain("잔금");
    expect(ownerPts.join(" ")).toContain("980평");
    expect(ownerPts.join(" ")).toContain("12대");
    expect(devPts.join(" ")).toContain("코너");
    expect(devPts.join(" ")).toContain("330.6㎡");
    expect(devPts.join(" ")).toContain("198.3㎡");

    const stripped = stripLotNumbersSafe(
      "서울 영등포구 당산동1가 72-1 및 832-7 대지 330.6㎡(약 100평) 연면적 198.3㎡ 주차 12대",
    );
    expect(stripped).not.toContain("72-1");
    expect(stripped).not.toContain("832-7");
    expect(stripped).toContain("330.6㎡(약 100평)");
    expect(stripped).toContain("198.3㎡");
    expect(stripped).toContain("주차 12대");
  });
});
