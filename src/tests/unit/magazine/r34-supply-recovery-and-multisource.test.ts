import { describe, expect, it } from "vitest";
import {
  inferPublisherFromTextByline,
  inferPublisherFromUrl,
  type NewsPoolItem,
} from "@/domain/magazine/news-channels";
import {
  normalizePublisherSource,
  validateClaimTupleIntegrity,
} from "@/domain/external/fact-card-extractor";
import { extractOfficialLeadFromHtml } from "@/domain/external/market-crawlers";
import { mapDbRowToNewsPoolItem } from "@/domain/magazine/external-news-loader";
import { enrichPoolWithEventDossiers } from "@/domain/magazine/event-dossier";
import { evaluateCreNewsworthiness } from "@/domain/magazine/newsworthiness-gate";
import { demoteStaleIssueAtoms } from "@/domain/magazine/v10-ensemble-repository";
import {
  pickBalancedAtomCandidates,
  validateAtomAllVariants,
} from "@/domain/magazine/v10-ensemble-batch";

describe("r34: News supply recovery (publisher restoration, KOGL-1 lead, multi-source dossier, 68c ceiling, hot CRE slots)", () => {
  it("recovers real publishers for anonymous '경제·업계 보도' URLs/bylines and strips RSS section suffixes", () => {
    const urlCases: Array<[string, string]> = [
      ["https://www.dailian.co.kr/news/view/1729018/?sc=Naver", "데일리안"],
      ["https://www.sejungilbo.com/news/articleView.html?idxno=61615", "세정일보"],
      ["https://www.joongangenews.com/news/articleView.html?idxno=572119", "중앙이코노미뉴스"],
      ["http://mbnmoney.mbn.co.kr/news/view?news_no=MM1005987142", "매일경제TV"],
      ["https://www.seoul.co.kr/news/economy/2026/12/18/1", "서울신문"],
      ["https://www.ebn.co.kr/news/articleView.html?idxno=1", "EBN"],
      ["https://www.hansbiz.co.kr/news/articleView.html?idxno=1", "한스경제"],
    ];
    for (const [url, expected] of urlCases) {
      expect(inferPublisherFromUrl(url)).toBe(expected);
      expect(
        normalizePublisherSource({
          source: "경제·업계 보도",
          url,
          title: "상업용 빌딩 거래 동향",
        }),
      ).toBe(expected);
    }

    expect(inferPublisherFromTextByline("매일경제TV 현연수 기자입니다.")).toBe("매일경제TV");
    expect(normalizePublisherSource({ source: "매일경제 부동산" })).toBe("매일경제");
    expect(normalizePublisherSource({ source: "연합뉴스 경제" })).toBe("연합뉴스");
    expect(normalizePublisherSource({ source: "아시아경제 부동산" })).toBe("아시아경제");
    expect(normalizePublisherSource({ source: "파이낸셜뉴스 부동산" })).toBe("파이낸셜뉴스");

    const loaded = mapDbRowToNewsPoolItem({
      id: "row-emart-1",
      title: "이마트, 계열사 부동산 1조원대 매입…동서울터미널 복합개발",
      url: "https://www.joongangenews.com/news/articleView.html?idxno=572119",
      source: "경제·업계 보도",
      summary:
        "기존 보유 지분 5%를 더하면 거래 이후 이마트의 지분율은 95%까지 오른다. 동서울터미널 개발은 서울 광진구 구의동 터미널 부지를 오피스와 상업시설 복합공간으로 조성하는 사업이다.",
      topic: "development",
      channel: "real_estate",
      regions: ["seongsu"],
      published_at: new Date().toISOString(),
    });
    expect(loaded).not.toBeNull();
    expect(loaded?.source).toBe("중앙이코노미뉴스");
    expect(evaluateCreNewsworthiness(loaded!, { cadence: "daily" }).passed).toBe(true);
  });

  it("extracts numeric/decision lead sentences from official KOGL-1 HTML while stripping chrome and title echoes", () => {
    const html = `
      <html>
        <head><style>.nav{display:none}</style><script>var x=1;</script></head>
        <body>
          <nav>전체메뉴 본문 바로가기 로그인</nav>
          <h1>논현동 역세권 복합시설 지구단위계획 수정가결</h1>
          <p>서울시는 제19차 도시·건축공동위원회에서 강남구 논현동 일대 지상 20층 규모(용적률 798%) 복합개발 계획안을 수정가결했다고 12월 10일 밝혔습니다.</p>
          <p>이번 사업에는 공공임대오피스 1,200㎡와 개방형 녹지 조성이 포함됩니다.</p>
          <footer>Copyright Seoul Metropolitan Government. 개인정보처리방침</footer>
        </body>
      </html>
    `;
    const lead = extractOfficialLeadFromHtml(html, "논현동 역세권 복합시설 지구단위계획 수정가결");
    expect(lead).toContain("지상 20층");
    expect(lead).toContain("798%");
    expect(lead).not.toContain("전체메뉴");
    expect(lead).not.toContain("Copyright");
  });

  it("merges multi-source cluster metrics via EventDossier to rescue thin single snippets", () => {
    const nowIso = new Date().toISOString();
    const thinCushman: NewsPoolItem = {
      id: "cushman-suseo",
      title: "수서동 로즈데일빌딩 매각 자문 완료",
      summary: "쿠시먼앤드웨이크필드는 12월 9일 수서동 로즈데일빌딩 매각 자문 완료를 알렸습니다.",
      source: "Cushman & Wakefield",
      url: "https://www.cushmanwakefield.com/ko-kr/news/2026/12/suseo",
      channel: "real_estate",
      topic: "transaction",
      regions: ["gbd"],
      licenseKind: "publisher_link_only",
      eventClusterId: "evt_suseo_rosedale",
      publishedAt: nowIso,
    };
    const mkFull: NewsPoolItem = {
      id: "mk-suseo",
      title: "수서동 로즈데일빌딩 2,700억 원 매각 완료",
      summary: "매일경제는 12월 9일 스틱얼터너티브자산운용이 강남구 수서동 로즈데일빌딩을 2,700억 원에 인수했다고 보도했습니다.",
      source: "매일경제",
      url: "https://www.mk.co.kr/news/realestate/12230001",
      channel: "real_estate",
      topic: "transaction",
      regions: ["gbd"],
      licenseKind: "publisher_link_only",
      eventClusterId: "evt_suseo_rosedale",
      publishedAt: nowIso,
    };
    const enriched = enrichPoolWithEventDossiers([thinCushman, mkFull]);
    expect(enriched).toHaveLength(2);
    const rescued = enriched[0] as NewsPoolItem & { dossierMemo?: string };
    expect(rescued.dossierMemo).toBeTruthy();
    expect(rescued.dossierMemo).toContain("2,700억");
    const integrity = validateClaimTupleIntegrity({
      ...rescued,
      summary: `${rescued.summary ?? ""}\n${rescued.dossierMemo ?? ""}`,
    });
    expect(integrity.valid).toBe(true);
  });

  it("logs explicit reasons in demoteStaleIssueAtoms, allows 66c press factLines (<=96 total), and reserves hot CRE press slots", async () => {
    const updatedPayloads: Array<Record<string, unknown>> = [];
    const fakeSupabase = {
      from() {
        return {
          update(payload: Record<string, unknown>) {
            updatedPayloads.push(payload);
            return this;
          },
          eq() {
            return this;
          },
          in(_col: string, chunk: string[]) {
            return {
              select: async () => ({ data: chunk.map((id) => ({ id })), error: null }),
            };
          },
        };
      },
    };

    const res = await demoteStaleIssueAtoms(
      fakeSupabase as unknown as Parameters<typeof demoteStaleIssueAtoms>[0],
      {
        cadence: "daily",
        periodKey: "2026-12-18",
        ids: ["a1", "a2"],
        reasonsById: { a1: "STALE_FACT_OVERFLOW(70>68)", a2: "STALE_EXPIRED_FRESHNESS" },
      },
    );
    expect(res.purgedCount).toBe(2);
    expect(updatedPayloads).toHaveLength(2);
    expect(updatedPayloads[0]).toMatchObject({
      quality_status: "rejected",
      invariant_summary: {
        staleDemoted: true,
        messages: ["STALE_FACT_OVERFLOW(70>68)"],
      },
    });

    const fact65 = "매일경제는 12월 17일 한국은행 세종 이전비 최소 9,600억 원과 본점 신축 8년을 전했습니다."; // 54c.. let's test explicit 66c
    const exact65Fact = "중앙이코노미뉴스는 12월 18일 이마트가 계열사 부동산 1조원대 매입과 동서울터미널 복합개발을 추진한다고 전했습니다.";
    expect(exact65Fact.length).toBe(65);
    const validation = validateAtomAllVariants({
      cadence: "daily",
      title: "이마트 1조 부동산 매입·동서울 개발",
      factLine: exact65Fact,
      actionVariants: {
        buyer: {
          positive: "대형 복합개발 인접 상권을 보실 때입니다.",
          neutral: "인근 상권 수혜 여부를 살펴두셔야 합니다.",
          negative: "개발 일정을 보수적으로 확인하셔야 합니다.",
        },
        owner: {
          positive: "인근 상권 가치 변화를 보실 때입니다.",
          neutral: "보유 건물 주변 개발 일정을 보시길 권합니다.",
          negative: "단기 공실 변수를 먼저 확인하셔야 합니다.",
        },
      },
      channel: "real_estate",
      sources: ["중앙이코노미뉴스"],
      groundingContext: exact65Fact + " 이마트 1조원대 동서울터미널 복합개발.",
      rawSummaryForCopyright: "",
      licenseKind: "publisher_link_only",
    });
    expect(validation.ok).toBe(true);
    expect(fact65.length).toBeGreaterThan(20);

    const nowIso = new Date().toISOString();
    const statItems: NewsPoolItem[] = Array.from({ length: 12 }, (_, idx) => ({
      id: `pub-rone-stat-${idx}`,
      title: `서울 상권 ${idx} 공실 통계`,
      summary: `한국부동산원 2026년 3분기 서울 ${idx} 공실률 5.${idx}%입니다.`,
      source: "한국부동산원 R-ONE",
      channel: idx % 2 === 0 ? "commercial_trend" : "real_estate",
      regions: ["gbd"],
      licenseKind: "public_stat_open",
      publishedAt: nowIso,
    }));
    const hotEmart: NewsPoolItem = {
      id: "hot-emart-1jo",
      title: "이마트 계열사 부동산 1조원대 매입",
      summary: "이마트가 동서울터미널 복합개발 부지 등 1조원대 부동산 매입에 나섰습니다.",
      source: "중앙이코노미뉴스",
      channel: "real_estate",
      regions: ["seongsu"],
      licenseKind: "publisher_link_only",
      coverageCount: 3,
      publishedAt: nowIso,
    };
    const picked = pickBalancedAtomCandidates([...statItems, hotEmart], 10, "daily");
    expect(picked.some((p) => p.id === "hot-emart-1jo")).toBe(true);
  });
});
