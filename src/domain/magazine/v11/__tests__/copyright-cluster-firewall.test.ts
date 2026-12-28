import { afterEach, describe, expect, it, vi } from "vitest";
import {
  evaluateCreArticleEligibility,
  evaluateCreStoryNewsworthiness,
} from "@/domain/editorial/cre-news-relevance-ssot";
import {
  classifyClusterCopyrightClearance,
  synthesizeEventDossiers,
} from "@/domain/magazine/event-dossier";
import { isPublicRecordOrResearchEventFact } from "@/domain/magazine/fact-atoms";
import {
  enrichTopNewsSummaries,
  extractFullArticleBodyFromUrls,
  isAllowedFullBodyFetchUrl,
} from "@/domain/magazine/v11/article-fact-enricher";
import {
  buildFactPackFromRows,
  resolveNewsFactRegions,
} from "@/domain/magazine/v11/fact-pack-builder";
import { hydrateClusterWithPrimaryLedgers } from "@/domain/magazine/v11/cluster-ledger-hydrator";
import { evaluateGateG13CopyrightFirewall } from "@/domain/magazine/v11/gate-g13-copyright-firewall";
import type { DraftV115, FactPackV11 } from "@/domain/magazine/v11/types";

describe("V-CR-01 ~ V-CR-05 Copyright-Safe Multi-Source Cluster & Primary Ledger Firewall", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("V-CR-01: blocks outbound HTML fetch for commercial news & portal inlinks while allowing official KOGL-1 domains", async () => {
    expect(isAllowedFullBodyFetchUrl("https://www.hankyung.com/article/202612220001")).toBe(false);
    expect(isAllowedFullBodyFetchUrl("https://n.news.naver.com/mnews/article/015/0005071234")).toBe(false);
    expect(isAllowedFullBodyFetchUrl("https://www.mk.co.kr/news/realestate/11200000")).toBe(false);
    expect(isAllowedFullBodyFetchUrl("https://news.seoul.go.kr/citybuild/archives/520000")).toBe(true);
    expect(isAllowedFullBodyFetchUrl("https://www.bok.or.kr/portal/bbs/B0000245/view.do?nttId=1001")).toBe(true);
    expect(isAllowedFullBodyFetchUrl("https://www.reb.or.kr/r-one/portal/bbs/view.do")).toBe(true);
    expect(isAllowedFullBodyFetchUrl("https://dart.fss.or.kr/dsaf001/main.do?rcpNo=20261224000123")).toBe(true);

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("<html><body><article><p>상업 언론사 본문 1,000자 테스트</p></article></body></html>", {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      }),
    );

    const commercialResult = await extractFullArticleBodyFromUrls([
      "https://www.hankyung.com/article/202612220001",
      "https://n.news.naver.com/mnews/article/015/0005071234",
    ]);
    expect(commercialResult).toBe("");
    expect(fetchSpy).not.toHaveBeenCalled();

    const enriched = await enrichTopNewsSummaries([
      {
        id: "comm-1",
        title: "수서역세권 오피스 두 동 매물로",
        summary: "공식 API 160자 요약 스니펫입니다.",
        url: "https://www.sedaily.com/NewsView/2DI9999999",
        source: "서울경제",
      },
    ]);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(enriched.size).toBe(0);
  });

  it("V-CR-02: ignores commercial row.content in FactPack builder while linking up to 3 cluster_sources onto fact.sourceIds", () => {
    const pack = buildFactPackFromRows({
      id: "pack-vcr02",
      mode: "live",
      cutoffIso: "2026-12-26T00:00:00.000Z",
      region: "gbd",
      newsRows: [
        {
          id: "comm-cluster-1",
          title: "수서역세권 오피스 두 동 매물로",
          summary: "공식 API 단문 메타",
          content: "절대 LLM에 들어가면 안 되는 민간 신문사 크롤링 장문 본문 잔재 데이터",
          dossier_override: "수서역세권 오피스 두 동 매물로\n복수 매체 확인 수치: 9만 5,200㎡, 3,000만~3,500만 원",
          url: "https://www.hankyung.com/article/2026122201",
          source: "한국경제",
          license_kind: "publisher_link_only",
          published_at: "2026-12-22T06:00:00.000Z",
          regions: ["gbd"],
          event_cluster_id: "evt-suseo",
          cluster_sources: [
            { source: "한국경제", url: "https://www.hankyung.com/article/2026122201", publishedAt: "2026-12-22T06:00:00.000Z" },
            { source: "서울경제", url: "https://www.sedaily.com/NewsView/2026122202", publishedAt: "2026-12-22T07:00:00.000Z" },
            { source: "매일경제", url: "https://www.mk.co.kr/news/realestate/2026122203", publishedAt: "2026-12-22T08:00:00.000Z" },
          ],
        },
      ],
    });

    const leadFact = pack.facts.find((f) => f.id === "fact-news-comm-cluster-1")!;
    expect(leadFact.metric).not.toContain("절대 LLM에 들어가면 안 되는");
    expect(leadFact.metric).toContain("복수 매체 확인 수치");
    expect(leadFact.sourceIds).toHaveLength(3);
    const linkedPubs = leadFact.sourceIds.map(
      (sid) => pack.sources.find((s) => s.id === sid)?.publisher,
    );
    expect(linkedPubs).toEqual(["한국경제", "서울경제", "매일경제"]);
  });

  it("V-CR-03: merges complementary facts from N>=2 outlets without copying prose and quarantines N=1/[단독] commercial scoops", () => {
    const dossiers = synthesizeEventDossiers([
      {
        id: "n1",
        eventClusterId: "evt-suseo-office",
        title: "수서역세권 오피스 두 동 매물로…대기업 사옥 수요 겨냥",
        summary: "강남구 수서동 일대 합산 연면적 9만 5,200㎡ 규모 업무복합 오피스 두 동이 선매각 매물로 나왔다.",
        source: "한국경제",
        url: "https://www.hankyung.com/article/2026122201",
        publishedAt: "2026-12-22T06:00:00.000Z",
        regions: ["gbd"],
        licenseKind: "publisher_link_only",
      },
      {
        id: "n2",
        eventClusterId: "evt-suseo-office",
        title: "수서역 업무복합 선매각 추진…평당 3000만~3500만원 거론",
        summary: "2028년 준공 목표인 수서동 오피스 개발 사업지에 대해 업계에서는 연면적 3.3㎡당 3,000만~3,500만 원 수준이 거론된다.",
        source: "서울경제",
        url: "https://www.sedaily.com/NewsView/2026122202",
        publishedAt: "2026-12-22T07:00:00.000Z",
        regions: ["gbd"],
        licenseKind: "publisher_link_only",
      },
      {
        id: "n3",
        eventClusterId: "evt-exclusive-1",
        title: "[단독] 청담동 꼬마빌딩 185억 급매 협상 돌입",
        summary: "청담동 명품거리 인근 근린생활 빌딩이 185억 원에 매각 협상 중인 것으로 단독 확인됐다.",
        source: "아시아경제",
        url: "https://view.asiae.co.kr/article/2026122399",
        publishedAt: "2026-12-23T05:00:00.000Z",
        regions: ["gbd"],
        licenseKind: "publisher_link_only",
      },
      {
        id: "n4",
        eventClusterId: "evt-seoul-official-1",
        title: "[서울시 심의] 서초구 반포동 고속터미널역 역세권 활성화 수정가결",
        summary: "서울특별시 도시·건축공동위원회 심의 결과 서초구 반포동 59-3번지 일대 지상 20층 복합시설 건립안이 수정가결 처리됐습니다.",
        source: "서울특별시",
        url: "https://news.seoul.go.kr/citybuild/archives/520111",
        publishedAt: "2026-12-24T01:00:00.000Z",
        regions: ["gbd"],
        licenseKind: "gov_notice_fact",
      },
    ]);

    const multiDossier = dossiers.find((d) => d.clusterId === "evt-suseo-office")!;
    expect(multiDossier.sourceCount).toBeGreaterThanOrEqual(2);
    expect(multiDossier.allMetrics.join(" ")).toMatch(/9만\s*5,?200㎡|3,?000/);
    const multiClearance = classifyClusterCopyrightClearance(multiDossier);
    expect(multiClearance.clearance).toBe("MULTI_OUTLET_CONSENSUS");
    expect(multiClearance.cardLeadAllowed).toBe(true);

    const exclusiveDossier = dossiers.find((d) => d.clusterId === "evt-exclusive-1")!;
    const exclusiveClearance = classifyClusterCopyrightClearance(exclusiveDossier);
    expect(exclusiveClearance.clearance).toBe("SINGLE_OUTLET_OUTLINK_ONLY");
    expect(exclusiveClearance.cardLeadAllowed).toBe(false);

    const officialDossier = dossiers.find((d) => d.clusterId === "evt-seoul-official-1")!;
    const officialClearance = classifyClusterCopyrightClearance(officialDossier);
    expect(officialClearance.clearance).toBe("OFFICIAL_PRIMARY");
    expect(officialClearance.cardLeadAllowed).toBe(true);

    // Multi-outlet 160-char snippet with distinctPublisherCount >= 2 passes story eligibility without 420-char HTML scraping
    const worth = evaluateCreStoryNewsworthiness(
      {
        title: multiDossier.representativeTitle,
        summary: multiDossier.dossierMemo,
        url: "https://www.hankyung.com/article/2026122201",
      },
      { distinctPublisherCount: multiDossier.sourceCount },
    );
    expect(worth.isStoryEligible).toBe(true);
  });

  it("V-CR-04: cross-hydrates dong-level MOLIT settled transactions, submarket R-ONE vacancy, and LTV/RTI cashflow math", () => {
    const hydrated = hydrateClusterWithPrimaryLedgers({
      clusterId: "evt-banpo-20f",
      regionKey: "gbd",
      cutoffIso: "2026-12-26T00:00:00.000Z",
      textHint: "서초구 반포동 고속터미널역 지상 20층 업무·근린생활 복합개발 수정가결",
      txRows: [
        {
          id: "tx-bp-1",
          district: "서초구",
          dong: "반포동",
          transaction_price: 9_200_000_000,
          land_area: 280.5,
          building_area: 890.0,
          transaction_date: "2026-11-12",
          usage_type: "제2종근린생활시설",
          sigungu_code: "11650",
        },
        {
          id: "tx-bp-2",
          district: "서초구",
          dong: "반포동",
          transaction_price: 14_500_000_000,
          land_area: 330.6,
          building_area: 1210.0,
          transaction_date: "2026-11-18",
          usage_type: "업무시설",
          sigungu_code: "11650",
        },
      ],
      macroRows: [
        {
          provider: "reb_rone",
          series_code: "RONE_OFFICE_VACANCY",
          region_key: "gangnam",
          period_label: "2026Q3",
          value: 2.31,
          unit: "%",
          source_citation: "한국부동산원 R-ONE",
        },
      ],
      corpLoanRatePct: 4.55,
    });

    expect(hydrated.facts.length).toBeGreaterThanOrEqual(2);
    expect(hydrated.summaryBlock).toContain("반포동");
    // n=2 (<5) must follow Constitution §3 range + sample count, never median!
    expect(hydrated.summaryBlock).toContain("2건");
    expect(hydrated.summaryBlock).not.toContain("중앙값");
    expect(hydrated.summaryBlock).toContain("4.55%");
  });

  it("V-CR-05: Gate G13 blocks >=6 consecutive content-eojeol verbatim copy and single-outlet commercial leads", () => {
    const pack: FactPackV11 = {
      id: "pack-test-g13",
      mode: "fixture",
      cutoff: "2026-12-26T00:00:00.000Z",
      packHash: "hash-g13",
      sources: [
        {
          id: "src-news-1",
          url: "https://www.hankyung.com/article/2026122201",
          publisher: "한국경제",
          publishedAt: "2026-12-22T06:00:00.000Z",
          fetchedAt: "2026-12-26T00:00:00.000Z",
          locator: "수서역세권 오피스 두 동 매물로",
          snapshotHash: "s1",
          rights: "facts-only",
          attribution: "한국경제",
        },
      ],
      facts: [
        {
          id: "fact-news-1",
          sourceIds: ["src-news-1"],
          eventId: "evt-single-1",
          region: "gbd",
          asset: "real_estate",
          stage: "observation",
          structure: "other",
          metric: "수서역세권 오피스 매물",
          denominator: "보도 사실",
          sample: { kind: "event" },
          status: "final",
          eventAt: "2026-12-22T06:00:00.000Z",
          firstPublicAt: "2026-12-22T06:00:00.000Z",
          asOf: "2026-12-22T06:00:00.000Z",
        },
      ],
      rules: [],
    };

    const draft: DraftV115 = {
      cadence: "daily",
      packHash: "hash-g13",
      audience: "buyer",
      region: "gbd",
      period: ["2026-12-25", "2026-12-26"],
      factTable: [],
      teaser: { title: { text: "요약", slots: [], claims: [] }, bullets: [] },
      cover: {
        title: { text: "수서역세권 오피스 매물 출회, 강남 사옥 수요 시험대", slots: [], claims: [] },
        lead: { text: "강남 동남권 업무시설 공급이 본격화됩니다.", slots: [], claims: [] },
      },
      briefing: [{ text: "수서역세권 대형 오피스가 선매각 매물로 나왔습니다.", slots: [], claims: [] }],
      cards: [
        {
          id: "card-1",
          eventId: "evt-single-1",
          leadFactId: "fact-news-1",
          memoTone: "sky",
          pointLabel: "매수 포인트",
          headline: { text: "수서역세권 오피스 선매각 추진…강남 사옥 수요 이동", slots: [], claims: [] },
          strip: [],
          kpiItems: [],
          zoneA: {
            text: "강남구 수서동 일대 대형 오피스 두 동이 준공 전 선매각 매물로 시장에 등장하며 대기업 사옥 수요를 겨냥하고 있습니다.",
            slots: [],
            claims: [],
          },
          zoneB: {
            text: "인근 유사 규모 사옥 실거래 단가와 공실 추이를 함께 비교하십시오.",
            slots: [],
            claims: [],
          },
          notes: [],
          sourceRefs: [
            {
              code: "S01",
              publisher: "한국경제",
              publishedAtYmd: "2026-12-22",
              title: "수서역세권 오피스 두 동 매물로",
              url: "https://www.hankyung.com/article/2026122201",
              rights: "facts-only",
            },
          ],
        },
      ],
      charts: [],
      l3: [],
      sourceRefs: [],
    };

    const report = evaluateGateG13CopyrightFirewall(draft, pack, {
      rawPublisherSnippets: [
        {
          source: "한국경제",
          licenseKind: "publisher_link_only",
          text: "강남구 수서동 일대 대형 오피스 두 동이 준공 전 선매각 매물로 시장에 등장하며 업계의 이목이 집중됐다.",
        },
      ],
    });

    expect(report.status).toBe("BLOCK");
    expect(report.findings.map((f) => f.code)).toContain("G13_VERBATIM_EXPRESSION_OVERLAP");
    expect(report.findings.map((f) => f.code)).toContain("G13_SINGLE_OUTLET_COMMERCIAL_LEAD");

    // Multi-outlet backing + non-verbatim transformative copy with statutory proper nouns MUST PASS
    const multiPack: FactPackV11 = {
      ...pack,
      sources: [
        ...pack.sources,
        {
          id: "src-news-2",
          url: "https://www.sedaily.com/NewsView/2026122202",
          publisher: "서울경제",
          publishedAt: "2026-12-22T07:00:00.000Z",
          fetchedAt: "2026-12-26T00:00:00.000Z",
          locator: "수서역 업무복합 선매각 추진",
          snapshotHash: "s2",
          rights: "facts-only",
          attribution: "서울경제",
        },
      ],
      facts: [
        {
          ...pack.facts[0]!,
          sourceIds: ["src-news-1", "src-news-2"],
        },
      ],
    };
    const cleanDraft: DraftV115 = {
      ...draft,
      cards: [
        {
          ...draft.cards[0]!,
          zoneA: {
            text: "서울특별시 도시·건축공동위원회 심의 이후 수서역세권 합산 연면적 9만 5,200㎡ 업무시설이 선매각에 나섰으며, 국토교통부 실거래가 공개시스템 기준 인근 강남권 중소형 빌딩 단가 대비 사옥 이전 수요 분산 여부가 핵심입니다.",
            slots: [],
            claims: [],
          },
          sourceRefs: [
            ...draft.cards[0]!.sourceRefs,
            {
              code: "S02",
              publisher: "서울경제",
              publishedAtYmd: "2026-12-22",
              title: "수서역 업무복합 선매각 추진",
              url: "https://www.sedaily.com/NewsView/2026122202",
              rights: "facts-only",
            },
          ],
        },
      ],
    };
    const passReport = evaluateGateG13CopyrightFirewall(cleanDraft, multiPack, {
      rawPublisherSnippets: [
        {
          source: "한국경제",
          licenseKind: "publisher_link_only",
          text: "서울특별시 도시·건축공동위원회와 국토교통부 실거래가 공개시스템 자료에 이어 수서동 대형 오피스 두 동이 시장에 매물로 나왔다.",
        },
      ],
    });
    expect(passReport.status).toBe("PASS");
    expect(passReport.blockCount).toBe(0);
  });

  it("blocks retail bond promos & student officetel complaints, scopes headline region strictly, and clears public-record/research dossiers only", () => {
    // 1) Off-topic hard blocks
    const bondPromo = evaluateCreArticleEligibility(
      {
        title: "iM증권, 연 5% 국고채 300억 한도 특판 행사",
        summary: "개인 투자자 대상 연 5% 국고채 300억 원 한도 특판 행사를 진행한다.",
      },
      { requireHighSignal: true },
    );
    expect(bondPromo.eligible).toBe(false);

    const studentOfficetel = evaluateCreArticleEligibility(
      {
        title: "“엄마, 돈 좀 더 보내줄 수 있을까”…자취생들 ‘비명’ 지르게 만든 오피스텔 월세",
        summary: "대학가 오피스텔 월세 부담이 커지며 자취생 주거비가 상승했다.",
      },
      { requireHighSignal: true },
    );
    expect(studentOfficetel.eligible).toBe(false);

    const overseasSf = evaluateCreArticleEligibility(
      {
        title: "AI가 살린 샌프란시스코…사무실 공실 줄고 상권 회복",
        summary: "CBRE에 따르면 올해 3분기 샌프란시스코의 사무실 공실률은 27.7%로 하락했다.",
      },
      { requireHighSignal: true },
    );
    expect(overseasSf.eligible).toBe(false);

    // 2) Headline region takes precedence over incidental body mention
    expect(
      resolveNewsFactRegions({
        title: "SK하이닉스, 강남에 신사옥 짓는다…11년 만 복귀 추진",
        summary: "분당 본사 인력 일부도 강남구 역삼동 신사옥 이전 검토 대상이다.",
        regions: ["gbd", "bundang_pangyo", "cbd"],
      }),
    ).toEqual(["gbd"]);

    // 3) Public-record municipal zoning & CRE research-house stats pass non-prose dossier clearance,
    //    while single-outlet private commercial articles and [단독] scoops remain blocked.
    expect(
      isPublicRecordOrResearchEventFact({
        title: "잠실 방이동 상업·업무 기능 강화…건폐율·높이 규제 완화",
        summary: "서울시 지구단위계획 변경으로 건폐율 60% 완화와 최고 높이 상향이 추진된다.",
        source: "서울신문",
        url: "https://www.seoul.co.kr/news/2026122801",
      }),
    ).toBe(true);

    expect(
      isPublicRecordOrResearchEventFact({
        title: "'K뷰티 성지' 된 홍대 큰길··· 뒷골목 상가 공실률은 3배 '눈물'",
        summary: "홍대 상권 소규모 상가 공실률 격차가 3배로 벌어졌다.",
        source: "Cushman & Wakefield",
        url: "https://www.cushmanwakefield.com/ko-kr/insights/20261228",
      }),
    ).toBe(true);

    expect(
      isPublicRecordOrResearchEventFact({
        title: "지방이전 난리통에…기보 480억 여의도 사옥 매입",
        summary: "기술보증기금이 480억 원 규모 여의도 사옥 매입을 추진한다.",
        source: "딜사이트",
        url: "https://dealsite.co.kr/articles/2026122801",
      }),
    ).toBe(true);

    expect(
      isPublicRecordOrResearchEventFact({
        title: "수서역세권 오피스 두 동 매물로",
        summary: "연면적 9만 5,200㎡ 규모 오피스 두 동이 매물로 나왔다.",
        source: "한국경제",
        url: "https://www.hankyung.com/article/2026122201",
      }),
    ).toBe(false);

    expect(
      isPublicRecordOrResearchEventFact({
        title: "[단독] 잠실 방이동 지구단위계획 건폐율 60% 완화",
        summary: "단독 입수한 계획안에 따르면 건폐율 60% 완화가 포함됐다.",
        source: "아시아경제",
        url: "https://view.asiae.co.kr/article/2026122899",
      }),
    ).toBe(false);

    const zoningDossiers = synthesizeEventDossiers([
      {
        id: "z-1",
        eventClusterId: "evt-bangi-zoning",
        title: "잠실 방이동 상업·업무 기능 강화…건폐율·높이 규제 완화",
        summary: "서울시 지구단위계획 변경으로 건폐율 60% 완화와 최고 높이 상향이 추진된다.",
        source: "서울신문",
        url: "https://www.seoul.co.kr/news/2026122801",
        publishedAt: "2026-12-28T06:00:00.000Z",
        regions: ["songpa"],
        licenseKind: "publisher_link_only",
      },
    ]);
    expect(classifyClusterCopyrightClearance(zoningDossiers[0]!).clearance).toBe("OFFICIAL_PRIMARY");
    expect(classifyClusterCopyrightClearance(zoningDossiers[0]!).cardLeadAllowed).toBe(true);
  });
});
