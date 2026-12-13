import { describe, expect, it } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CURATED_CHANNEL_POOL,
  NEWS_CHANNELS,
  enrichNewsPoolWithChannels,
  isArticleFreshForCadence,
  isCreRelevantArticle,
  recommendBalancedNewsMix,
  resolveNewsChannel,
} from "@/domain/magazine/news-channels";
import {
  buildDefaultMonthlyGraphicPair,
  buildReferenceChartByType,
} from "@/domain/magazine/monthly-stats-hydration";
import { NewsCurationPanel } from "@/components/magazine-editor/NewsCurationPanel";
import { SimpleNewsPicker } from "@/components/magazine-editor/simple/SimpleNewsPicker";
import { NewsSection } from "@/components/magazine/viewer-sections";
import { pickTopNews } from "@/lib/magazine/view-helpers";

const noop = () => {};

describe("5대 매수자 관심 뉴스 채널 분류 및 큐레이션 (news-channels.ts)", () => {
  it("5대 핵심 채널(부동산·경제·절세·문화·상권)이 정의되어 있고 기본 풀이 모든 채널을 포함한다", () => {
    const channelIds = NEWS_CHANNELS.map((c) => c.id);
    expect(channelIds).toEqual([
      "all",
      "real_estate",
      "economy_finance",
      "tax_wealth",
      "culture_lifestyle",
      "commercial_trend",
    ]);

    const poolChannels = new Set(CURATED_CHANNEL_POOL.map((item) => item.channel));
    expect(poolChannels.has("real_estate")).toBe(true);
    expect(poolChannels.has("economy_finance")).toBe(true);
    expect(poolChannels.has("tax_wealth")).toBe(true);
    expect(poolChannels.has("culture_lifestyle")).toBe(true);
    expect(poolChannels.has("commercial_trend")).toBe(true);
  });

  it("resolveNewsChannel: 명시적 채널·토픽·제목 키워드로 5대 채널을 정확히 판별한다", () => {
    expect(
      resolveNewsChannel({
        title: "한국은행 기준금리 동결…코픽스·주담대 금리 향방은",
        topic: "interest_rate",
      })
    ).toBe("economy_finance");

    expect(
      resolveNewsChannel({
        title: "꼬마빌딩 가족법인 증여·가업상속공제 절세 체크포인트",
        topic: "tax",
      })
    ).toBe("tax_wealth");

    expect(
      resolveNewsChannel({
        title: "프리즈 서울·국립현대미술관 가을 컬렉터 특별전 개막",
        summary: "건축가 설계 갤러리 투어와 클래식 공연",
      })
    ).toBe("culture_lifestyle");

    expect(
      resolveNewsChannel({
        title: "성수·한남 플래그십 스토어와 스페셜티 로스터리 팝업 트렌드",
        summary: "리테일 테넌트 유입으로 골목상권 체류시간 증가",
      })
    ).toBe("commercial_trend");

    expect(
      resolveNewsChannel({
        title: "강남·서초 중소형 빌딩 매매 실거래가 회복세",
        topic: "transaction",
      })
    ).toBe("real_estate");
  });

  it("enrichNewsPoolWithChannels: 부동산 편중 DB 뉴스만 있어도 5대 채널 기사를 보충한다", () => {
    const dbOnlyRealEstate = [
      {
        id: "db-1",
        title: "역삼동 오피스 빌딩 매매 거래 증가",
        summary: "수익형 빌딩 매수 문의 확대",
        source: "한국경제",
        topic: "transaction",
      },
    ];
    // W1 계약: 오프라인 정적 예시 보충은 콜드스타트 UI 전용 opt-in(`includeCuratedFallback = true`)
    const enriched = enrichNewsPoolWithChannels(dbOnlyRealEstate, true);
    expect(enriched.length).toBeGreaterThan(dbOnlyRealEstate.length);

    const byChannel = new Set(enriched.map((item) => resolveNewsChannel(item)));
    expect(byChannel.size).toBe(5);
  });

  it("recommendBalancedNewsMix: 간편 모드(3건)와 상세 모드(5건)에서 다채널 황금배합을 자동 선별한다", () => {
    const pool = enrichNewsPoolWithChannels([], true);

    const simplePickIds = recommendBalancedNewsMix(pool, 3);
    expect(simplePickIds).toHaveLength(3);
    const simpleChannels = new Set(
      simplePickIds.map((id) => {
        const found = pool.find((n) => String(n.id) === id)!;
        return resolveNewsChannel(found);
      })
    );
    // 3건을 뽑으면 최소 3개 서로 다른 채널(부동산 + 경제 + 문화/절세)이 섞여야 한다
    expect(simpleChannels.size).toBe(3);

    const fullPickIds = recommendBalancedNewsMix(pool, 5);
    expect(fullPickIds).toHaveLength(5);
    const fullChannels = new Set(
      fullPickIds.map((id) => {
        const found = pool.find((n) => String(n.id) === id)!;
        return resolveNewsChannel(found);
      })
    );
    expect(fullChannels.size).toBeGreaterThanOrEqual(4);
  });
});

describe("NewsCurationPanel & SimpleNewsPicker & NewsSection 다채널 UI 렌더링", () => {
  const pool = enrichNewsPoolWithChannels([], true);

  it("NewsCurationPanel: 6개 채널 탭, 황금배합 자동 선별 버튼, 최신 뉴스 불러오기, 직접 기사 추가 버튼을 렌더한다", () => {
    const selected = new Set(recommendBalancedNewsMix(pool, 4));
    const html = renderToStaticMarkup(
      React.createElement(NewsCurationPanel, {
        allNews: pool,
        selectedNewsIds: selected,
        toggleNews: noop,
        onReplaceSelection: noop,
        onAppendNews: noop,
      })
    );

    expect(html).toContain("(4/6 선택)");
    expect(html).toContain("매수자 관심 황금배합 자동 선별");
    expect(html).toContain("최신 뉴스 불러오기");
    expect(html).toContain("직접 기사 추가");
    // 5대 채널 탭 확인
    expect(html).toContain("부동산·빌딩");
    expect(html).toContain("경제·금리");
    expect(html).toContain("절세·상속");
    expect(html).toContain("문화·라이프");
    expect(html).toContain("상권·트렌드");
    expect(html).toContain('data-testid="selected-channel-mix-bar"');
  });

  it("SimpleNewsPicker: 간편 모드에서 선택된 뉴스의 채널 배지와 황금배합 3선 버튼을 표시한다", () => {
    const selected = new Set(recommendBalancedNewsMix(pool, 3));
    const html = renderToStaticMarkup(
      React.createElement(SimpleNewsPicker, {
        allNews: pool,
        selectedNewsIds: selected,
        toggleNews: noop,
        onReplaceSelection: noop,
      })
    );

    expect(html).toContain("3 / 최대 3건 선택됨");
    expect(html).toContain("부동산·경제·문화 황금배합 3선 자동 맞춤");
    expect(html).toContain("5대 채널에서 다른 뉴스 고르기");
    expect(html).toContain('data-testid="simple-selected-news-preview"');
  });

  it("NewsSection(독자 뷰어): 채널 배지와 원문 보기 링크를 안전하게 렌더링한다", () => {
    const topNews = pickTopNews({
      topNews: [
        {
          id: "n-culture",
          title: "건축가가 설계한 성수·한남 복합문화공간 투어",
          summary: "도심 속 갤러리와 건축 재생 공간 소개",
          source: "한국경제 아르떼",
          sentiment: "positive",
          topic: "culture",
          channel: "culture_lifestyle",
          url: "https://www.arte.co.kr/sample",
        },
      ],
    });

    expect(topNews[0].channel).toBe("culture_lifestyle");
    expect(topNews[0].url).toBe("https://www.arte.co.kr/sample");

    const html = renderToStaticMarkup(React.createElement(NewsSection, { items: topNews }));
    expect(html).toContain('data-testid="viewer-news-channel-badge"');
    expect(html).toContain("문화·라이프");
    expect(html).not.toContain("ISSUE 01");
    expect(html).toContain("원문 보기 ↗");
    expect(html).toContain('href="https://www.arte.co.kr/sample"');
  });

  it("isCreRelevantArticle: 스탬프투어·경품 증정·서울윈터페스티벌 등 행사 홍보 노이즈를 차단하고 CRE 기사는 통과시킨다", () => {
    expect(
      isCreRelevantArticle({
        title: "서울윈터페스티벌 야간 명소 안내 캠페인…스탬프 투어 참여 시 치킨 등 경품 증정",
        summary: "오늘밤 서울은 보드게임 참여 고객 대상 100명 경품 추첨 이벤트를 진행합니다.",
      })
    ).toBe(false);
    expect(
      isCreRelevantArticle({
        title: "서울 야간 테마코스 안내와 스탬프 투어 경품 이벤트",
        summary: "시민 참여형 행사 안내",
      })
    ).toBe(false);
    expect(
      isCreRelevantArticle({
        title: "성수동 연무장길 꼬마빌딩 매각가 평당 1억 8천만 원 거래",
        summary: "상업용 부동산 오피스·근생 건물 거래 동향",
      })
    ).toBe(true);
    // v3 B2B 적합도 하드 게이트: 묶음 단신·1인 공유오피스·셀럽 부부 가십·반도체 투톱 차단
    expect(
      isCreRelevantArticle({
        title: "[유통소식] GS25, 겨울 제철 딸기 디저트 출시",
        summary: "르메르 국내 첫 플래그십 스토어 한남점 운영 소식 포함",
      })
    ).toBe(false);
    expect(
      isCreRelevantArticle({
        title: "AI로 사무실 구하기…계속 조건 추가하고 질문해도 ‘글쎄!’ [AI Nexus]",
        summary: "혼자 쓸 사무실을 구하기로 했지만 공유 오피스 1인용은 공간이 좁고 가격도 비쌌습니다.",
      })
    ).toBe(false);
    expect(
      isCreRelevantArticle({
        title: "120억 주택서 '가난 코스프레' 논쟁 부른 장윤정 부부의 부동산 투자공식",
        summary: "2024년 6월 서울 용산구 이태원동 꼬마빌딩을 개인 명의로 매입",
      })
    ).toBe(false);
    expect(
      isCreRelevantArticle({
        title: "김진일 한은 금통위원 서브프라임 모기지 실수 반복 안 돼",
        summary: "반도체 투톱인 삼성전자·SK하이닉스의 선방으로 한국은행 기준금리 결정",
      })
    ).toBe(false);
  });

  it("isArticleFreshForCadence: 주기별(일간 7일 · 주간 14일 · 월간 35일) 신선도 하드 컷오프를 강제한다", () => {
    const refMs = Date.parse("2026-12-12T00:00:00Z");
    expect(isArticleFreshForCadence("2026-12-08T00:00:00Z", "daily", refMs)).toBe(true);
    expect(isArticleFreshForCadence("2026-04-22T00:00:00Z", "daily", refMs)).toBe(false);
    expect(isArticleFreshForCadence("2026-11-30T00:00:00Z", "daily", refMs)).toBe(false);
    expect(isArticleFreshForCadence("2026-11-30T00:00:00Z", "weekly", refMs)).toBe(true);
    expect(isArticleFreshForCadence("2026-11-10T00:00:00Z", "weekly", refMs)).toBe(false);
    expect(isArticleFreshForCadence("2026-11-10T00:00:00Z", "monthly", refMs)).toBe(true);
    expect(isArticleFreshForCadence("2026-04-22T00:00:00Z", "monthly", refMs)).toBe(false);
  });

  it("monthly-stats-hydration: 고객 노출 라벨에서 v2026-H2 및 deltaText (가정치)를 제거하고 참고치 기준은 보존한다", () => {
    const financingChart = buildReferenceChartByType("gangnam", "molit_tx_price_trend");
    const bokChart = buildReferenceChartByType("gangnam", "bok_loan_rate_cap_spread");
    const pairCharts = buildDefaultMonthlyGraphicPair("gangnam");

    expect(financingChart.authorityLabel).not.toContain("v2026-H2");
    expect(financingChart.title).toContain("참고치");
    expect(bokChart.authorityLabel).not.toContain("v2026-H2");
    expect(bokChart.highlightMetric?.deltaText).not.toContain("(가정치)");
    for (const ch of pairCharts) {
      expect(ch.authorityLabel).not.toContain("v2026-H2");
      expect(ch.highlightMetric?.deltaText ?? "").not.toContain("(가정치)");
    }
  });
});
