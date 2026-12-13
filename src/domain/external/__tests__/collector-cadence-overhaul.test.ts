import { describe, expect, it } from "vitest";
import {
  detectStandardRegions,
  mapPreferredRegionsToStandardCodes,
} from "@/domain/external/collector-regions";
import {
  normalizeMolitWholeBuildingItem,
  parseMolitPagePayload,
} from "@/domain/external/molit-tx-etl";
import {
  buildEventClusterId,
  evaluateArticleFactCard,
  isCleanCreResearchReport,
  isTruncatedHeadline,
} from "@/domain/external/fact-card-extractor";
import { loadStratifiedExternalNewsPoolFromDb } from "@/domain/magazine/external-news-loader";
import { finalizeNewsletterDealCommentSSOT } from "@/domain/magazine/deal-bridge-composer";
import { buildDefaultMonthlyGraphicPair } from "@/domain/magazine/monthly-stats-hydration";
import { detectEditorialSelfCriticDefects } from "@/domain/magazine/edition-pipeline-v3";
import { selectNonRedundantDealCardPoints } from "@/lib/deal-card/ai-copy-finalize";
import type { MagazineDbClient } from "@/domain/magazine/types";

describe("Collector & Cadence Architecture Overhaul (Phase 1~3)", () => {
  it("detects all 8 standard CRE regions and blocks non-Seoul Jung-gu false positives", () => {
    expect(detectStandardRegions("마포 서교동 홍대 상권 꼬마빌딩 매매")).toContain("mapo_yongsan");
    expect(detectStandardRegions("용산 한남동 단독 사옥 거래")).toContain("mapo_yongsan");
    expect(detectStandardRegions("종로 광화문 을지로 오피스 공실률")).toContain("cbd");
    expect(detectStandardRegions("송파 문정동 지식산업센터·강동 천호 상권")).toContain("songpa_gangdong");
    expect(detectStandardRegions("성남 분당 판교 오피스 임대료")).toContain("bundang_pangyo");
    expect(detectStandardRegions("부산 중구 상가 매매 동향")).toEqual(["all"]);

    expect(mapPreferredRegionsToStandardCodes(["성수·서울숲", "마포구", "강동구"])).toEqual([
      "seongsu",
      "mapo_yongsan",
      "songpa_gangdong",
    ]);
  });

  it("filters MOLIT RTMSDataSvcNrgTrade strictly to non-cancelled, non-strata, non-share whole buildings", () => {
    const sampleJson = JSON.stringify({
      response: {
        header: { resultCode: "000", resultMsg: "OK" },
        body: {
          totalCount: 4,
          items: {
            item: [
              // 1) 정상 통건물 (논현동 업무 550억)
              {
                buildYear: 2020,
                buildingAr: 2642.4,
                plottageAr: 610.8,
                buildingType: "일반",
                buildingUse: "업무",
                cdealType: " ",
                shareDealingType: " ",
                dealAmount: "5,500,000",
                dealYear: 2026,
                dealMonth: 10,
                dealDay: 28,
                sggNm: "강남구",
                umdNm: "논현동",
                jibun: "2**",
                landUse: "제3종일반주거",
              },
              // 2) 지분 거래 (반드시 배제!)
              {
                buildYear: 1994,
                buildingAr: 125.42,
                plottageAr: 52.92,
                buildingType: "일반",
                buildingUse: "제1종근린생활",
                cdealType: " ",
                shareDealingType: "지분",
                dealAmount: "173,790",
                dealYear: 2026,
                dealMonth: 10,
                dealDay: 4,
                sggNm: "강남구",
                umdNm: "역삼동",
                jibun: "6**",
              },
              // 3) 집합건물 구분호실 (반드시 배제!)
              {
                buildYear: 2000,
                buildingAr: 137.13,
                plottageAr: " ",
                buildingType: "집합",
                buildingUse: "제2종근린생활",
                cdealType: " ",
                shareDealingType: " ",
                dealAmount: "80,709",
                dealYear: 2026,
                dealMonth: 10,
                dealDay: 5,
                sggNm: "강남구",
                umdNm: "역삼동",
                jibun: "242-21",
              },
              // 4) 계약 해제 거래 (반드시 배제!)
              {
                buildYear: 2015,
                buildingAr: 500,
                plottageAr: 200,
                buildingType: "일반",
                buildingUse: "근린생활",
                cdealType: "O",
                shareDealingType: " ",
                dealAmount: "1,200,000",
                dealYear: 2026,
                dealMonth: 10,
                dealDay: 12,
                sggNm: "강남구",
                umdNm: "대치동",
                jibun: "1**",
              },
            ],
          },
        },
      },
    });

    const parsed = parseMolitPagePayload(sampleJson);
    expect(parsed?.items).toHaveLength(4);

    const results = parsed!.items.map((it) =>
      normalizeMolitWholeBuildingItem(it, "11680", "202610", { todayIso: "2026-11-15" }),
    );
    expect(results[0].tx).not.toBeNull();
    expect(results[0].tx?.transactionPrice).toBe(55_000_000_000);
    expect(results[0].tx?.isProvisional).toBe(true); // 10-28 → 11-15 (18일차 < 35일)
    expect(results[0].tx?.regionKey).toBe("gbd");
    expect(results[1].rejectReason).toBe("share");
    expect(results[2].rejectReason).toBe("strata");
    expect(results[3].rejectReason).toBe("cancelled");
  });

  it("enforces Fact-Card truncation gate, official KOGL1 tiering, and research anti-gossip filter", () => {
    expect(isTruncatedHeadline("10월 서울 상업·업무용 빌딩 거래액 연중 최대...")).toBe(true);
    expect(isTruncatedHeadline("서울시 논현동 지상 20층 업무복합시설 지구단위계획 수정가결")).toBe(false);

    const officialCard = evaluateArticleFactCard({
      title: "서울시, 논현동 지상 20층 업무복합시설 지구단위계획 가결",
      summary:
        "서울시는 논현동 일대 대지 2,840㎡에 지상 20층 규모 업무복합시설 건립을 포함한 지구단위계획안을 수정가결했다고 10일 밝혔습니다.",
      source: "서울시 도시계획 공식",
      url: "https://news.seoul.go.kr/citybuild/archives/12345",
      publishedAt: "2026-12-10T09:00:00+09:00",
    });
    expect(officialCard.sourceTier).toBe("official_kogl1");
    expect(officialCard.regions).toContain("gbd");
    expect(officialCard.completenessScore).toBeGreaterThanOrEqual(80);
    expect(officialCard.verifiedNumbers.length).toBeGreaterThanOrEqual(2);

    expect(
      isCleanCreResearchReport({
        title: "서장훈이 IMF 때 28억에 낙찰받은 빌딩을 '이 금액'에 내놨다... 입이 떡...",
        summary: "부동산플래닛 추정 시세",
      }),
    ).toBe(false);
    expect(
      isCleanCreResearchReport({
        title: "[부동산 먼데이 시그널] 한남3구역 착공·서울 청약은 소형에",
        summary: "주간 종합 브리핑",
      }),
    ).toBe(false);
    expect(
      isCleanCreResearchReport({
        title: "CBRE 코리아 3분기 서울 오피스 시장 보고서 발간",
        summary: "3분기 서울 A급 오피스 공실률이 2.9%를 기록했습니다.",
      }),
    ).toBe(true);

    const c1 = buildEventClusterId("수서 로즈데일빌딩 오피스·상가 2700억 매각", "2026-12-10T09:00:00Z");
    const c2 = buildEventClusterId("[단독] 수서 로즈데일빌딩 2700억 오피스·상가 매각 완료", "2026-12-10T11:00:00Z");
    expect(c1).toBe(c2);
  });

  it("loadStratifiedExternalNewsPoolFromDb prioritizes preferredRegions, blocks truncated titles & gossip reports, and excludes prior cluster IDs", async () => {
    const nowIso = new Date().toISOString();
    const todayIso = nowIso.slice(0, 10);
    const fakeNews = [
      {
        id: "n-trunc",
        title: "성수동 상권 소매 매출 비중 두 배...",
        summary: "잘린 제목 기사는 차단돼야 합니다. 길이를 채우기 위한 충분한 본문 텍스트입니다.",
        source: "테스트매체",
        url: "https://example.com/trunc",
        importance_score: 9,
        regions: ["seongsu"],
        topic: "commercial_trend",
        published_at: nowIso,
      },
      {
        id: "n-seongsu",
        title: "성수동 서울숲 일대 리테일 빌딩 임대료 12% 상승",
        summary:
          "성동구 성수동과 서울숲 상권의 중소형 근린생활시설 임대료가 전년 대비 12% 오르며 팝업·플래그십 임차 수요가 이어졌습니다.",
        source: "서울시 경제 공식",
        url: "https://news.seoul.go.kr/economy/archives/999",
        importance_score: 8,
        regions: ["seongsu"],
        topic: "commercial_trend",
        published_at: nowIso,
      },
      {
        id: "n-gbd",
        title: "강남 테헤란로 대형 오피스 거래량 15% 증가",
        summary:
          "강남구 테헤란로 일대 상업용 오피스 빌딩 매매 거래액이 전분기 대비 15% 늘어나며 법인 사옥 수요가 유지됐습니다.",
        source: "한국경제",
        url: "https://hankyung.com/gbd1",
        importance_score: 9,
        regions: ["gbd"],
        topic: "transaction",
        published_at: nowIso,
      },
    ];
    const fakeReports = [
      {
        id: "rep-gossip",
        institution: "부동산플래닛",
        title: "연세 900만원 제주 살림 권유리, 논현동 230억 빌딩의 반전",
        summary: "연예인 빌딩 가십",
        url: "https://example.com/gossip",
        published_date: todayIso,
      },
      {
        id: "rep-clean",
        institution: "알스퀘어",
        title: "알스퀘어 4분기 서울 오피스 공실률 3.1% 리포트",
        summary: "서울 주요 업무지구 오피스 평균 공실률이 3.1%로 안정세를 유지했습니다.",
        url: "https://example.com/rsquare-q4",
        published_date: todayIso,
      },
    ];

    const makeBuilder = (rows: unknown[]) => {
      const chain: Record<string, unknown> = {};
      chain.select = () => chain;
      chain.order = () => chain;
      chain.limit = () => Promise.resolve({ data: rows, error: null });
      return chain;
    };

    const fakeDb = {
      from: (table: string) =>
        table === "external_reports" ? makeBuilder(fakeReports) : makeBuilder(fakeNews),
    } as unknown as MagazineDbClient;

    const pool = await loadStratifiedExternalNewsPoolFromDb(fakeDb, {
      cadence: "weekly",
      preferredRegions: ["성수·서울숲", "마포구"],
      limit: 20,
    });

    // 절단 제목 차단 + 연예인 가십 리포트 차단 + 성수 권역 공식 출처 최우선 배치 + 정화 리포트 합류
    expect(pool.some((p) => p.id === "n-trunc")).toBe(false);
    expect(pool.some((p) => p.title.includes("권유리"))).toBe(false);
    expect(pool[0]?.id).toBe("n-seongsu");
    expect(pool.some((p) => p.id === "report-rep-clean")).toBe(true);

    // 직전 호 사건 제외(Anti-Repeat) 검증
    const seongsuCluster = pool[0]?.eventClusterId;
    expect(seongsuCluster).toBeTruthy();
    const poolNext = await loadStratifiedExternalNewsPoolFromDb(fakeDb, {
      cadence: "weekly",
      preferredRegions: ["성수·서울숲"],
      excludeEventClusterIds: [seongsuCluster!],
      limit: 20,
    });
    expect(poolNext.some((p) => p.id === "n-seongsu")).toBe(false);
  });
});

describe("R5 Tier A & DealCard Graduation Regression Guards", () => {
  it("prevents '지상층 만실' overclaim when 1F only lists tenant and removes '여의도권 업무권역' duplication", () => {
    const fixed = finalizeNewsletterDealCommentSSOT(
      "여의도권 업무권역 대로변에 금융사와 대기업 계열사가 입주해 있습니다. 지상층 만실이며 월 임대료는 1억원대입니다.",
      {
        region: "여의도권",
        gfaPyung: 1450,
        sourceContext:
          "1층 시중은행, 2~12층 대기업 계열사 및 증권·자산운용사 법인 만실 (B1~B4 임대 내역 미확인), 35m 대로변",
      },
    );
    expect(fixed).not.toContain("여의도권 업무권역");
    expect(fixed).not.toContain("지상층 만실");
    expect(fixed).toContain("1억원대");
  });

  it("separates simulated office yield label cleanly from official BOK base rate without double parentheses", () => {
    const charts = buildDefaultMonthlyGraphicPair("ybd", "molit_bok", "buyer", {
      includeConstructionCostChart: false,
    });
    const bokChart = charts.find((c) => c.chartType === "bok_loan_rate_cap_spread");
    expect(bokChart).toBeDefined();
    expect(bokChart!.series.some((s) => s.label === "오피스 수익률")).toBe(false);
    expect(bokChart!.series.some((s) => s.label.includes("가정 수익률"))).toBe(true);
    expect(bokChart!.highlightMetric?.deltaText ?? "").not.toMatch(/\([^)]*\(/);
  });

  it("catches R5 Tier A newsletter copy defects in Stage 3 Self-Critic", () => {
    const f1 = detectEditorialSelfCriticDefects("여의도 삼부 1735가구 재건축, 업무 복합", "headline", {
      sourceContext: "여의도 삼부 복합단지 재건축",
    });
    expect(f1.some((f) => f.ruleId === "SC-DANGLING-COMPOUND-TITLE")).toBe(true);

    const f2 = detectEditorialSelfCriticDefects(
      "북촌·서촌 소매 매출 비중은 개별 상가 매출과 다릅니다.",
      "briefing",
      { sourceContext: "북촌·서촌 보고서 발간" },
    );
    expect(f2.some((f) => f.ruleId === "SC-META-DISCLAIMER-BRIEFING")).toBe(true);

    const f3 = detectEditorialSelfCriticDefects(
      "보고서는 두 지역의 소매 매출 비중과 상권별 매출 구성을 담았습니다.",
      "issue_brief",
      { sourceContext: "북촌·서촌 보고서 발간…소매 매출 비중 두 배" },
    );
    expect(f3.some((f) => f.ruleId === "SC-UNGROUNDED-RETAIL-COMPOSITION")).toBe(true);
  });

  it("deduplicates repeated location clauses and dual '~편리' endings in DealCard points", () => {
    const res = selectNonRedundantDealCardPoints(
      [
        { text: "월 임대료 1억원대", axis: "yield", preferredRec: true },
        { text: "일반상업지역 대로변, 역 도보 5분", axis: "location", preferredRec: true },
        { text: "금융사·대기업 계열사 입주, 일반상업지역 대로변", axis: "tenant", preferredRec: true },
        { text: "2020년대 로비 개선, 주차 30대 이상", axis: "building", preferredRec: false },
      ],
      "여의도권 금융사 입주 임대형 오피스",
    );
    const texts = res.recommendedList.map((r) => r.text);
    const mainRoadDupCount = texts.filter((t) => t.includes("일반상업지역 대로변")).length;
    expect(mainRoadDupCount).toBe(1);
    expect(texts).toContain("2020년대 로비 개선, 주차 30대 이상");
  });
});
