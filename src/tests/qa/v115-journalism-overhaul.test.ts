import { describe, expect, it, vi, afterEach } from "vitest";
import { buildRegionalAnchorFacts } from "@/domain/magazine/v11/regional-anchor-facts";
import { buildFactPackFromRows } from "@/domain/magazine/v11/fact-pack-builder";
import { computeMyMoneyImpact } from "@/domain/magazine/v11/my-money-calculator";
import { rankAndSelectTopics } from "@/domain/magazine/v11/topic-ranker";
import {
  buildTopicCandidatesFromPack,
  selectCadenceBlueprintFacts,
} from "@/domain/magazine/v11/v11-live-batch";
import {
  extractReadableSnippet,
  fetchHtmlFollowingSafeRedirects,
  isSafePublicHttpsUrl,
} from "@/domain/magazine/v11/article-fact-enricher";
import { buildExternalNewsRowsFromPrimaryEvents } from "@/domain/external/primary-events-persister";
import { evaluateGateG11 } from "@/domain/magazine/v11/gate-g11-editorial-honesty";
import { normalizeKoreanNumberCommas } from "@/domain/magazine/v11/whole-edition-writer";
import {
  assembleBrokerEditionFromEnsemble,
  isV115MasterEnsemble,
} from "@/domain/magazine/v10-realtime-assembler";
import type { DraftV115, FactPackV11 } from "@/domain/magazine/v11/types";
import type { V10IssueAtomRecord, V10MasterEnsembleRecord } from "@/domain/magazine/v10-ensemble-types";

const CUTOFF = "2026-12-24T09:00:00.000Z";

function makeAnchorAndNewsPack(regionKey = "gbd") {
  const myMoney = computeMyMoneyImpact({ annualRatePct: 4.55, ltvRatio: 0.6, rtiTarget: 1.5 });
  const anchors = buildRegionalAnchorFacts({
    regionKey,
    cadence: "daily",
    cutoffIso: CUTOFF,
    txRows: [
      { id: "t1", district: "강남구", dong: "역삼동", sigungu_code: "11680", transaction_date: "2026-12-10", transaction_price: 20_000_000_000, land_area: 1200, usage_type: "근린생활시설" },
      { id: "t2", district: "강남구", dong: "논현동", sigungu_code: "11680", transaction_date: "2026-12-08", transaction_price: 15_000_000_000, land_area: 900, usage_type: "업무시설" },
    ],
    macroRows: [
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "gbd_cheongdam", period_label: "2026 Q3", value: 26.4, fetched_at: CUTOFF },
      { provider: "reb_rone", series_code: "RONE_RETAIL_VACANCY", region_key: "gbd_apgujeong", period_label: "2026 Q3", value: 4.87, fetched_at: CUTOFF },
      { provider: "bok_ecos", series_code: "BOK_KTB_3Y_DAILY", region_key: "national", period_label: "2026-12-23", value: 3.475, fetched_at: CUTOFF },
      { provider: "bok_ecos", series_code: "BOK_KTB_3Y_DAILY", region_key: "national", period_label: "2026-12-22", value: 3.485, fetched_at: CUTOFF },
      { provider: "bok_ecos", series_code: "BOK_CORP_LOAN_NEW", region_key: "national", period_label: "2026-10", value: 4.55, fetched_at: CUTOFF },
    ],
    myMoneyImpact: myMoney,
  });

  const pack = buildFactPackFromRows({
    id: "pack-journalism-test",
    mode: "live",
    cutoffIso: CUTOFF,
    region: regionKey,
    newsRows: [
      { id: "n1", title: "SK하이닉스, 강남에 신사옥 짓는다…역삼동 3135평 부지 매입", summary: "SK하이닉스가 역삼동 대규모 부지를 확보했습니다.", published_at: "2026-12-24T01:00:00Z", regions: ["gbd"], event_cluster_id: "ev-hynix" },
      { id: "n2", title: "공공기관 지방 줄이전에…내년 오피스 매물 15.9조 쏟아진다", summary: "공공기관 이전 계획으로 오피스 매물 15.9조 원이 시장에 나옵니다.", published_at: "2026-12-24T02:00:00Z", regions: ["gbd", "bundang_pangyo"], event_cluster_id: "ev-public-office" },
      { id: "n3", title: "PF대출 대신 회사채… HUG, 임대리츠 금리부담 낮춘다", summary: "HUG가 임대리츠 조달금리 완화에 나섰습니다.", published_at: "2026-12-24T03:00:00Z", regions: ["all"], event_cluster_id: "ev-hug-reits" },
      { id: "n4", title: "BOJ, 추가 긴축 시사…금리 변동성 확대", summary: "일본은행 의사록 공개 후 채권금리가 출렁였습니다.", published_at: "2026-12-24T04:00:00Z", regions: ["all"], event_cluster_id: "ev-boj" },
    ],
    extraSources: anchors.sources,
    extraFacts: anchors.facts,
  });

  return { pack, anchors };
}

describe("Track 1 — Sub-1억/평 Source Format & News-First Blueprint", () => {
  it("formats sub-1억 land unit prices as 만 원/평 at source (never 0.53억/평)", () => {
    const { anchors } = makeAnchorAndNewsPack("gbd");
    const txAnchor = anchors.facts.find((f) => f.asset === "regional_anchor_tx")!;
    expect(txAnchor.metric).not.toMatch(/0\.\d+\s*억/);
    expect(txAnchor.metric).toContain("만 원/평");
    expect(txAnchor.metric).toContain("범위"); // n=2 < 5 preserves G04 range rule

    // 헌법 §3 · R6 §0-4 대표 승인 (2026-12-26): 1억 미만은 만 원, 10억 이상은 소수점 억 금지(9,221억 1,000만 원)
    expect(normalizeKoreanNumberCommas("대지 평당 0.53억/평, 총 9221.1억 원")).toBe(
      "대지 평당 5,300만 원/평, 총 9,221억 1,000만 원",
    );
  });

  it("assigns at least 2/3 real news in daily and 3/4 real news in weekly (never 100% stat anchors)", () => {
    const { pack } = makeAnchorAndNewsPack("gbd");
    const ranked = rankAndSelectTopics(buildTopicCandidatesFromPack(pack, "gbd"), { targetCount: 20 });

    const daily = selectCadenceBlueprintFacts(ranked.selected, "daily", "gbd");
    const dailyNewsCount = daily.filter((c) => !String(c.leadFact.asset ?? "").startsWith("regional_anchor_")).length;
    expect(daily.length).toBe(3);
    expect(dailyNewsCount).toBeGreaterThanOrEqual(2);
    expect(daily[0].eventId).toBe("ev-hynix");

    const weekly = selectCadenceBlueprintFacts(ranked.selected, "weekly", "gbd");
    const weeklyNewsCount = weekly.filter((c) => !String(c.leadFact.asset ?? "").startsWith("regional_anchor_")).length;
    expect(weekly.length).toBe(4);
    expect(weeklyNewsCount).toBeGreaterThanOrEqual(3);
  });
});

describe("Track 2 — SSRF-Safe Multi-Hop Enricher & Primary Collector Persister", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("blocks private/loopback/http hosts and follows valid HTTPS redirects safely", async () => {
    expect(isSafePublicHttpsUrl("http://example.com/a")).toBe(false);
    expect(isSafePublicHttpsUrl("https://127.0.0.1/secret")).toBe(false);
    expect(isSafePublicHttpsUrl("https://169.254.169.254/latest/meta-data")).toBe(false);
    expect(isSafePublicHttpsUrl("https://10.0.0.5/internal")).toBe(false);
    expect(isSafePublicHttpsUrl("https://news.example.com/article")).toBe(true);

    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: "https://media.example.com/final-article" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          `<html><head><script type="application/ld+json">{"articleBody":"SK하이닉스가 강남구 역삼동 일대 3,135평 규모 업무용 부지를 확보하며 사옥 확장에 나섰습니다. 이번 결정은 판교와 강남을 잇는 R&D·비즈니스 거점 강화 전략의 일환입니다."}</script></head><body></body></html>`,
          { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
        ),
      );

    const html = await fetchHtmlFollowingSafeRedirects("https://redirect.example.com/news/1", 3000, 3);
    expect(html).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const snippet = extractReadableSnippet(html!, 800);
    expect(snippet).toContain("SK하이닉스");
    expect(snippet).toContain("3,135평");

    // Redirect to private IP must be blocked immediately
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { location: "https://127.0.0.1/admin" } }),
    );
    const blocked = await fetchHtmlFollowingSafeRedirects("https://redirect.example.com/evil", 3000, 3);
    expect(blocked).toBeNull();
  });

  it("maps OpenDART and Seoul Urban Plan events into structured external_news rows", () => {
    const rows = buildExternalNewsRowsFromPrimaryEvents({
      openDartEvents: [
        {
          rceptNo: "20261224000123",
          corpName: "테스트리츠",
          reportName: "유형자산양수결정(역삼동 오피스)",
          publishedAtYmd: "2026-12-24",
          structure: "assetDeal",
          stage: "resolution",
          sourceUrl: "https://dart.fss.or.kr/dsaf001/main.do?rcpNo=20261224000123",
        },
      ],
      seoulPlanEvents: [
        {
          datasetId: "OA-22869",
          title: "테헤란로 지구단위계획 변경안",
          district: "강남구",
          decisionStatus: "수정가결",
          stage: "committee",
          meetingDateYmd: "2026-12-23",
          summary: "강남구 테헤란로 지구단위계획 변경안 (수정가결)",
          sourceUrl: "https://data.seoul.go.kr/dataList/OA-22869/S/1/datasetView.do",
          attribution: "서울특별시 열린데이터광장 (공공누리 제1유형)",
        },
      ],
    });
    expect(rows).toHaveLength(2);
    expect(rows[0].title).toContain("[공시]");
    expect(rows[0].regions).toContain("gbd");
    expect(rows[1].title).toContain("[서울시 심의]");
    expect(rows[1].summary).toContain("수정가결");
    expect(rows[1].summary).toContain("보완 조건 이행");
  });
});

describe("Track 4 — v11.5 Clean Passthrough Bypasses Legacy v10 Atoms & 96-Char Chop", () => {
  it("preserves full v115 2-Zone body and ignores legacy v10 atomPool", () => {
    const longZoneA =
      "SK하이닉스가 강남구 역삼동 일대 3,135평 규모 부지 매입에 나서며 도심권 대형 사옥 수요가 다시 부각됐습니다. 최근 강남·서초 통건물 실거래 단가 흐름과 맞물려 우량 기업 실수요가 가격 하단을 지지하는 양상입니다. 다만 조달금리 연 4.55% 구간에서는 중소형 임대용 빌딩의 수익률 방어력이 별도 검증 대상으로 꼽힙니다.";
    const longZoneB =
      "역삼·테헤란로 일대 매물을 검토할 때는 인근 대기업 실수요 흡수 효과보다 실제 임대차 만기와 렌트프리 차감 후 실수령 임대료를 우선 대조해야 합니다.";

    const ensemble: V10MasterEnsembleRecord = {
      id: "ens-v115-1",
      cadence: "weekly",
      periodKey: "W52-2026",
      regionKey: "gbd",
      audienceRole: "buyer",
      toneStance: "neutral",
      headline: "SK하이닉스 역삼 3,135평 매입…강남 사옥 수요 재점화",
      alternativeHeadlines: [],
      briefingBullets: [
        "대기업 사옥 실수요가 강남 핵심지 가격 하단을 다시 확인시켜 줬습니다.",
        "금리 부담이 이어지는 만큼 임대료 여력과 자금조달 구조를 함께 따져야 합니다.",
        "매수 전 공실 리스크와 대환 조건을 분리해 실사하는 접근이 유리합니다.",
      ],
      defaultAtomIds: [],
      unitIssuesSnapshot: [
        {
          id: "c1",
          channel: "real_estate",
          memoTone: "sky",
          title: "SK하이닉스 역삼동 부지 매입, 실수요 신호",
          brief: `${longZoneA} ${longZoneB}`,
          canonicalBody: longZoneA,
          sources: ["뉴데일리 (2026-12-24)"],
          eventClusterId: "ev-hynix",
          v115: {
            headlineChunks: ["SK하이닉스 역삼동 부지 매입,", "실수요 신호"],
            kpiItems: [
              { text: "매입 부지 3,135평", tone: "blue" },
              { text: "기준 금리 연 4.55%", tone: "neutral" },
            ],
            zoneABody: longZoneA,
            zoneBPoint: longZoneB,
            pointLabel: "매수 포인트",
            sourceRefs: [],
          },
        },
      ],
      monthlyCharts: null,
      monthlyDashboard: null,
      groundingContext: JSON.stringify({ engine: "v11.5" }),
      qualityStatus: "verified",
      s0Violations: 0,
      s1Violations: 0,
      batchRunId: null,
      verifiedAt: CUTOFF,
    };

    const legacyAtom: V10IssueAtomRecord = {
      id: "legacy-atom-1",
      cadence: "weekly",
      periodKey: "W52-2026",
      eventClusterId: "legacy-ev",
      channel: "real_estate",
      memoTone: "amber",
      regions: ["gbd"],
      licenseKind: "public_stat_open",
      sources: [{ source: "구버전", licenseKind: "public_stat_open" }],
      claimIr: {},
      title: "덮어쓰면 안 되는 레거시 원자",
      factLine: "구버전 v10 단문입니다.",
      actionVariants: {
        buyer: { positive: "확인하세요.", neutral: "확인하세요.", negative: "확인하세요." },
        owner: { positive: "확인하세요.", neutral: "확인하세요.", negative: "확인하세요." },
      },
      endingTags: {},
      qualityStatus: "verified",
      invariantSummary: {},
      sourcePublishedAt: CUTOFF,
    };

    expect(isV115MasterEnsemble(ensemble)).toBe(true);
    const assembled = assembleBrokerEditionFromEnsemble({
      ensemble,
      atomPool: [legacyAtom],
      preferredRegions: ["강남·서초"],
      preferredChannels: ["real_estate"],
      voicePreset: "calm_advisor",
    });

    expect(assembled.unitIssues).toHaveLength(1);
    expect(assembled.unitIssues[0].id).toBe("c1");
    expect(assembled.unitIssues[0].v115?.zoneABody).toBe(longZoneA);
    expect(assembled.unitIssues[0].brief.length).toBeGreaterThan(150);
    expect(assembled.unitIssues[0].brief).not.toContain("차분히 확인해 두셔야");
    expect(assembled.meta.s0Violations).toBe(0);
    expect(assembled.meta.fallbackToDefaultIssues).toBe(false);
  });
});

describe("Track 5 — G11_NEWS_RATIO_FLOOR & G11_ROBOTIC_PROSE Hard Gates", () => {
  it("blocks stat-anchor-only editions when real news exist in FactPack", () => {
    const { pack } = makeAnchorAndNewsPack("gbd");
    const badDraft: DraftV115 = {
      cadence: "daily",
      packHash: pack.packHash,
      audience: "buyer",
      region: "gbd",
      period: ["2026-12-21", "2026-12-24"],
      factTable: [],
      cover: {
        title: { text: "강남 공실률 26.40% vs 압구정 4.87%", slots: [], claims: [] },
        lead: { text: "강남 상권 지표를 정리했습니다.", slots: [], claims: [] },
      },
      briefing: [
        { text: "강남 상권 공실 격차를 확인했습니다.", slots: [], claims: [] },
        { text: "조달금리 부담을 함께 따져봐야 합니다.", slots: [], claims: [] },
        { text: "대환과 임차 조건을 점검하는 구간입니다.", slots: [], claims: [] },
      ],
      cards: pack.facts
        .filter((f) => String(f.asset ?? "").startsWith("regional_anchor_"))
        .slice(0, 3)
        .map((f, idx) => ({
          id: `c${idx + 1}`,
          eventId: f.eventId,
          leadFactId: f.id,
          memoTone: "sky" as const,
          headline: { text: `강남 지표 브리핑 ${idx + 1}`, slots: [], claims: [] },
          strip: [],
          kpiItems: [{ text: "비교 지표", tone: "neutral" as const, factIds: [f.id] }],
          zoneA: {
            text: "강남 지표가 집계되었습니다. 수치가 높았습니다. 변동 폭이 컸습니다.",
            slots: [],
            claims: [],
          },
          zoneB: { text: "해당 조건을 차분히 확인해 두셔야 합니다.", slots: [], claims: [] },
          pointLabel: "매수 포인트" as const,
          notes: [],
          sourceRefs: [],
        })),
      charts: [],
      l3: [],
      sourceRefs: [],
      teaser: { title: { text: "강남 지표", slots: [], claims: [] }, bullets: [] },
    };

    const report = evaluateGateG11(badDraft, pack as FactPackV11);
    expect(report.status).toBe("BLOCK");
    expect(report.findings.some((f) => f.code === "G11_NEWS_RATIO_FLOOR")).toBe(true);
    expect(report.findings.some((f) => f.code === "G11_ROBOTIC_PROSE")).toBe(true);
  });
});
