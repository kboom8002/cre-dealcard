import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  mockLoadVerifiedMasterEnsemble,
  mockLoadVerifiedIssueAtoms,
  mockListVerifiedEnsembleCombos,
  mockRunUnifiedNewsroomEdition,
} = vi.hoisted(() => ({
  mockLoadVerifiedMasterEnsemble: vi.fn(),
  mockLoadVerifiedIssueAtoms: vi.fn(),
  mockListVerifiedEnsembleCombos: vi.fn(),
  mockRunUnifiedNewsroomEdition: vi.fn(),
}));

vi.mock("@/lib/auth-guard", () => ({
  requireBroker: vi.fn(async () => ({ user: { id: "broker-u1" }, error: null })),
}));

vi.mock("@/lib/ai-quota-guard", () => ({
  enforceBrokerAiQuota: vi.fn(async () => null),
  AI_SERVER_UNAVAILABLE_KO: "AI unavailable",
  isLLMMockNotAllowedError: vi.fn(() => false),
}));

vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: vi.fn(() => ({})),
}));

vi.mock("@/domain/magazine/broker-style-memory", () => ({
  loadBrokerStyleProfile: vi.fn(async () => null),
}));

vi.mock("@/lib/magazine/external-news-service", () => ({
  loadCadenceDigestContext: vi.fn(async () => ({ summaryLines: [] })),
  loadStratifiedExternalNewsPool: vi.fn(async () => []),
}));

vi.mock("@/domain/magazine/newsroom-engine", () => ({
  loadBrokerRecentEventClusterIds: vi.fn(async () => []),
  runUnifiedNewsroomEdition: mockRunUnifiedNewsroomEdition,
}));

vi.mock("@/domain/magazine/v10-ensemble-repository", () => ({
  loadVerifiedMasterEnsemble: mockLoadVerifiedMasterEnsemble,
  loadVerifiedIssueAtoms: mockLoadVerifiedIssueAtoms,
  listVerifiedEnsembleCombos: mockListVerifiedEnsembleCombos,
}));

import { POST as aiEditionPost } from "@/app/api/broker/studio/ai-edition/route";
import { POST as aiDraftPost } from "@/app/api/broker/studio/ai-draft/route";
import { requestAiNewsClusterIssues } from "@/app/(broker)/broker/magazine-editor/_lib/edition-helpers";
import { checkV9SymmetricInvariants } from "@/lib/qa/v9-symmetric-invariants";
import {
  cleanV10Orthography,
  selectRegionAtoms,
} from "@/domain/magazine/v10-ensemble-batch";
import { hydrateMonthlyChartsFromRpcRows } from "@/domain/magazine/monthly-stats-hydration";
import {
  compressHeadlineToBudget,
  evaluateNewEditionApprovalContract,
} from "@/domain/magazine/r22-contracts";
import {
  CHANNEL_SEARCH_QUERIES,
  OFFICIAL_GOV_GOOGLE_QUERIES,
} from "@/domain/magazine/news-channels";

const SAMPLE_VERIFIED_ENSEMBLE = {
  id: "ens-gbd-daily-1",
  cadence: "daily" as const,
  periodKey: "2026-12-18",
  regionKey: "gbd" as const,
  audienceRole: "buyer" as const,
  toneStance: "positive" as const,
  headline: "강남 오피스 평당 4,152만 원, 서울 1위",
  alternativeHeadlines: ["국고채 3년물 연 3.51% 주간 하락"],
  briefingBullets: [
    "올해 1~3분기 강남 오피스는 3.3㎡당 평균 4,152만 원입니다.",
    "12월 17일 국고채 3년물은 연 3.510%로 전주 말보다 내렸습니다.",
    "상권별 공실 격차가 커 우량 임차인 동선 비교가 먼저입니다.",
  ],
  defaultAtomIds: ["a1", "a2", "a3"],
  unitIssuesSnapshot: [
    {
      id: "a1",
      channel: "real_estate" as const,
      memoTone: "sky" as const,
      title: "강남 오피스 평당 4,152만 원 서울 1위",
      brief:
        "한국경제 보도 올해 1~3분기 강남 오피스는 3.3㎡당 평균 4,152만 원입니다. 권역 시세를 비교하실 때입니다.",
    },
    {
      id: "a2",
      channel: "economy_finance" as const,
      memoTone: "amber" as const,
      title: "국고채 3년물 연 3.51% 주간 하락",
      brief:
        "한국은행 ECOS 12월 17일 국고채 3년물은 연 3.510%로 내렸습니다. 두 곳 이상 은행 금리를 비교해 보시길 권합니다.",
    },
    {
      id: "a3",
      channel: "commercial_trend" as const,
      memoTone: "mint" as const,
      title: "압구정 4.87%·청담 26.40% 상가 공실 격차",
      brief:
        "한국부동산원 3분기 중대형 상가 공실률은 압구정 4.87%, 청담 26.40%입니다. 우량 임차인 동선을 챙겨 두셔야 합니다.",
    },
  ],
  monthlyCharts: null,
  monthlyDashboard: null,
  groundingContext:
    "강남 오피스 4,152만 원 국고채 3년물 12월 17일 연 3.510% 압구정 4.87% 청담 26.40%",
  qualityStatus: "verified" as const,
  s0Violations: 0,
  s1Violations: 0,
  batchRunId: null,
  verifiedAt: "2026-12-18T01:00:00Z",
};

describe("R30: 1단계 스튜디오 UI↔v10 연결 + 2단계 주기 분리·원천 확충·훅 가드", () => {
  const prevV10Flag = process.env.V10_ENSEMBLE_ASSEMBLE_ENABLED;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.V10_ENSEMBLE_ASSEMBLE_ENABLED = "true";
    mockLoadVerifiedIssueAtoms.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (prevV10Flag === undefined) {
      delete process.env.V10_ENSEMBLE_ASSEMBLE_ENABLED;
    } else {
      process.env.V10_ENSEMBLE_ASSEMBLE_ENABLED = prevV10Flag;
    }
  });

  it("1-1: ai-edition은 v10 검증본 존재 시 LLM 0회로 표지·브리핑·이슈를 일괄 반환하고, 미검증 시 구형 생성으로 폴백하지 않는다", async () => {
    mockLoadVerifiedMasterEnsemble.mockResolvedValueOnce(SAMPLE_VERIFIED_ENSEMBLE);
    const req1 = new NextRequest("http://localhost/api/broker/studio/ai-edition", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cadence: "daily",
        preferredRegions: ["강남·서초"],
        preferredChannels: ["real_estate", "economy_finance", "commercial_trend"],
        audienceRole: "buyer",
        toneStance: "positive",
      }),
    });
    const res1 = await aiEditionPost(req1);
    const j1 = await res1.json();
    expect(res1.status).toBe(200);
    expect(j1.assembled).toBe(true);
    expect(j1.tokens).toBe(0);
    expect(j1.model).toBe("v10-master-ensemble");
    expect(j1.headline).toContain("4,152만");
    expect(j1.alternativeHeadlines).toContain("국고채 3년물 연 3.51% 주간 하락");
    expect(j1.unitIssues).toHaveLength(3);
    expect(mockRunUnifiedNewsroomEdition).not.toHaveBeenCalled();

    mockLoadVerifiedMasterEnsemble.mockResolvedValueOnce(null);
    mockListVerifiedEnsembleCombos.mockResolvedValueOnce([
      { audienceRole: "buyer", toneStance: "neutral" },
    ]);
    const req2 = new NextRequest("http://localhost/api/broker/studio/ai-edition", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cadence: "daily",
        preferredRegions: ["잠실·송파·강동"],
        audienceRole: "owner",
        toneStance: "positive",
      }),
    });
    const res2 = await aiEditionPost(req2);
    const j2 = await res2.json();
    expect(res2.status).toBe(200);
    expect(j2.assembled).toBe(false);
    expect(j2.reason).toBe("NO_VERIFIED_ENSEMBLE");
    expect(j2.alternatives[0]?.label).toBe("매수자 · 중립");
    expect(mockRunUnifiedNewsroomEdition).not.toHaveBeenCalled();
  });

  it("1-2: ai-draft는 기존 제목(currentHeadline)이 있고 attemptSeed>=1이어도 v10 대안 제목을 로테이션한다", async () => {
    mockLoadVerifiedMasterEnsemble.mockResolvedValueOnce(SAMPLE_VERIFIED_ENSEMBLE);
    const req = new NextRequest("http://localhost/api/broker/studio/ai-draft", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        monthLabel: "2026년 12월",
        cadence: "daily",
        preferredRegions: ["강남·서초"],
        audienceRole: "buyer",
        toneStance: "positive",
        currentHeadline: "옛날 구형 제목",
        attemptSeed: 1,
      }),
    });
    const res = await aiDraftPost(req);
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.assembled).toBe(true);
    expect(json.result.headline).toBe("국고채 3년물 연 3.51% 주간 하락");
    expect(json.result.alternativeHeadlines).toContain("강남 오피스 평당 4,152만 원, 서울 1위");
  });

  it("1-3: requestAiNewsClusterIssues는 assemble-edition의 headline·briefingBody·monthlyCharts를 버리지 않고 세트로 반환한다", async () => {
    const sampleCharts = [{ id: "chart-1", chartType: "molit_tx_price_trend", title: "거래 추이", series: [] }];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            ok: true,
            assembled: true,
            edition: {
              headline: "강남 오피스 평당 4,152만 원, 서울 1위",
              alternativeHeadlines: ["대안 제목 1"],
              briefingBody: "• 1번 줄\n• 2번 줄\n• 3번 줄",
              unitIssues: SAMPLE_VERIFIED_ENSEMBLE.unitIssuesSnapshot,
              monthlyCharts: sampleCharts,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    const out = await requestAiNewsClusterIssues({
      cadence: "monthly",
      preferredRegions: ["강남·서초"],
      preferredChannels: ["real_estate", "economy_finance", "commercial_trend"],
      dealTitles: [],
      newsPool: [],
      toneStance: "positive",
      audienceRole: "buyer",
    });

    expect(out.isAi).toBe(true);
    expect(out.headline).toBe("강남 오피스 평당 4,152만 원, 서울 1위");
    expect(out.alternativeHeadlines).toEqual(["대안 제목 1"]);
    expect(out.briefingBody).toContain("1번 줄");
    expect(out.monthlyCharts).toHaveLength(1);
    expect(out.unitIssues).toHaveLength(3);
  });

  it("2-1/2-3: INV-17은 일간 신선 사건이 있는데도 분기 공실률 단독 표지나 '~양호/~주목/~집계' 꼬리를 쓰면 S1로 차단한다", () => {
    const base = {
      cadence: "daily" as const,
      audienceRole: "buyer" as const,
      toneStance: "positive" as const,
      preferredRegions: ["강남·서초"],
      briefingBody:
        "• 올해 1~3분기 강남 오피스는 3.3㎡당 평균 4,152만 원입니다.\n• 12월 17일 국고채 3년물은 연 3.510%로 내렸습니다.\n• 압구정 중대형 상가 공실률은 4.87%로 청담보다 낮습니다.",
      unitIssues: SAMPLE_VERIFIED_ENSEMBLE.unitIssuesSnapshot,
      groundingContext: SAMPLE_VERIFIED_ENSEMBLE.groundingContext,
    };

    const staleCoverViolations = checkV9SymmetricInvariants({
      ...base,
      hasFreshDailyLead: true,
      headline: "압구정 중대형 상가 공실 4.87% 저공실",
    } as never).filter((v) => v.invariantId === "INV-17");
    expect(staleCoverViolations.length).toBeGreaterThanOrEqual(1);

    const weakTailViolations = checkV9SymmetricInvariants({
      ...base,
      hasFreshDailyLead: true,
      headline: "강남 오피스 거래 반등 주목",
    } as never).filter((v) => v.invariantId === "INV-17");
    expect(weakTailViolations.length).toBeGreaterThanOrEqual(1);

    const freshCoverViolations = checkV9SymmetricInvariants({
      ...base,
      hasFreshDailyLead: true,
      headline: "강남 오피스 평당 4,152만 원, 서울 1위",
    } as never).filter((v) => v.invariantId === "INV-17");
    expect(freshCoverViolations).toHaveLength(0);

    // 주말 등 신선 기사가 없는 날(hasFreshDailyLead: false)에는 분기 공실률 단독 표지도 허용
    const fallbackAllowed = checkV9SymmetricInvariants({
      ...base,
      hasFreshDailyLead: false,
      headline: "압구정 4.87%·청담 26.40% 상가 공실 격차",
    } as never).filter((v) => v.invariantId === "INV-17");
    expect(fallbackAllowed).toHaveLength(0);
  });

  it("2-1/2-2: selectRegionAtoms는 일간호에서 72h 신선 기사를 R-ONE 분기 공실률보다 앞세우고 분기 공실 카드를 최대 1장으로 제한하며, 신규 세무·상권·심의 쿼리가 등록돼 있다", () => {
    const refMs = Date.parse("2026-12-18T12:00:00+09:00");
    const atomTemplate = {
      periodKey: "2026-12-18",
      cadence: "daily" as const,
      claimIr: {},
      actionVariants: {
        buyer: { positive: "확인하실 때입니다.", neutral: "확인하실 때입니다.", negative: "점검하셔야 합니다." },
        owner: { positive: "검토하실 때입니다.", neutral: "검토하실 때입니다.", negative: "점검하셔야 합니다." },
      },
      endingTags: {},
      qualityStatus: "verified" as const,
      invariantSummary: {},
    };
    const pool = [
      {
        ...atomTemplate,
        id: "rone-office",
        eventClusterId: "pub-rone-office-gbd",
        channel: "real_estate" as const,
        regions: ["gbd"],
        licenseKind: "public_stat_open" as const,
        sources: [{ source: "한국부동산원 R-ONE", url: null, licenseKind: "public_stat_open" as const }],
        title: "테헤란로·논현 오피스 공실 격차",
        factLine: "한국부동산원 3분기 오피스 공실률은 테헤란로 3.90%, 논현 9.28%입니다.",
        sourcePublishedAt: "2026-10-29T02:00:00Z",
      },
      {
        ...atomTemplate,
        id: "rone-retail",
        eventClusterId: "pub-rone-retail-gbd",
        channel: "commercial_trend" as const,
        regions: ["gbd"],
        licenseKind: "public_stat_open" as const,
        sources: [{ source: "한국부동산원 R-ONE", url: null, licenseKind: "public_stat_open" as const }],
        title: "압구정·청담 상가 공실 격차",
        factLine: "한국부동산원 3분기 중대형 상가 공실률은 압구정 4.87%, 청담 26.40%입니다.",
        sourcePublishedAt: "2026-10-29T02:00:00Z",
      },
      {
        ...atomTemplate,
        id: "fresh-press-re",
        eventClusterId: "evt_fresh_gbd_1",
        channel: "real_estate" as const,
        regions: ["gbd"],
        licenseKind: "publisher_link_only" as const,
        sources: [{ source: "한국경제", url: "https://example.com/1", licenseKind: "publisher_link_only" as const }],
        title: "논현동 20층 업무복합 수정가결",
        factLine: "서울시는 12월 17일 논현동 20층 업무복합시설 안건을 수정가결했습니다.",
        sourcePublishedAt: "2026-12-17T06:00:00Z",
      },
      {
        ...atomTemplate,
        id: "fresh-bok-ktb",
        eventClusterId: "pub-bok-daily-ktb3y-2026-12-17",
        channel: "economy_finance" as const,
        regions: ["all"],
        licenseKind: "public_stat_open" as const,
        sources: [{ source: "한국은행 ECOS", url: null, licenseKind: "public_stat_open" as const }],
        title: "국고채 3년물 연 3.51% 하락",
        factLine: "한국은행 ECOS 12월 17일 국고채 3년물은 연 3.510%로 내렸습니다.",
        sourcePublishedAt: "2026-12-17T08:00:00Z",
      },
      {
        ...atomTemplate,
        id: "fresh-tax",
        eventClusterId: "evt_fresh_tax_1",
        channel: "tax_wealth" as const,
        regions: ["all"],
        licenseKind: "publisher_link_only" as const,
        sources: [{ source: "매일경제", url: "https://example.com/2", licenseKind: "publisher_link_only" as const }],
        title: "국세청 비주거용 감정평가 대상 확대",
        factLine: "국세청은 12월 17일 비주거용 부동산 감정평가 검증 기준을 발표했습니다.",
        sourcePublishedAt: "2026-12-17T09:00:00Z",
      },
    ];

    const picked = selectRegionAtoms(pool as never, "gbd", 3, "daily", "buyer", refMs);
    expect(picked).toHaveLength(3);
    expect(picked[0]?.id).toBe("fresh-press-re");
    const roneCount = picked.filter((a) => String(a.eventClusterId).includes("pub-rone-")).length;
    expect(roneCount).toBeLessThanOrEqual(1);

    expect(OFFICIAL_GOV_GOOGLE_QUERIES.some((q) => q.label.includes("도시건축공동위원회"))).toBe(true);
    expect(OFFICIAL_GOV_GOOGLE_QUERIES.some((q) => q.channel === "tax_wealth")).toBe(true);
    expect(OFFICIAL_GOV_GOOGLE_QUERIES.some((q) => q.channel === "commercial_trend")).toBe(true);
    expect(CHANNEL_SEARCH_QUERIES.real_estate.length).toBeGreaterThanOrEqual(5);
    expect(CHANNEL_SEARCH_QUERIES.tax_wealth.length).toBeGreaterThanOrEqual(4);
    expect(CHANNEL_SEARCH_QUERIES.commercial_trend.length).toBeGreaterThanOrEqual(4);
  });

  it("P0-1: hydrateMonthlyChartsFromRpcRows('seoul_all')은 강남·서초로 폴백하지 않고 서울 전체 25개구 차트를 생성하며, 승인 계약은 차트 권역 불일치를 차단한다", () => {
    const rpcRows = [
      { ym: "2026-09", tx_count: 139, gfa_sample_count: 120, land_sample_count: 139, gfa_median_manwon: 3559, land_median_manwon: 6100 },
      { ym: "2026-10", tx_count: 123, gfa_sample_count: 110, land_sample_count: 123, gfa_median_manwon: 3959, land_median_manwon: 6400 },
    ];
    const charts = hydrateMonthlyChartsFromRpcRows({
      regionKey: "seoul_all",
      yearMonth: "2026-10",
      audienceRole: "buyer",
      rpcRows,
      bokLoanRates: [
        { ym: "2026-09", periodLabel: "26.09", corporateLoanRatePct: 4.49, spreadPct: 1.49, capRateRefPct: 3.0 },
        { ym: "2026-10", periodLabel: "26.10", corporateLoanRatePct: 4.55, spreadPct: 1.55, capRateRefPct: 3.0 },
      ],
      bokBaseRates: [
        { ym: "2026-09", baseRatePct: 3.0 },
        { ym: "2026-10", baseRatePct: 3.0 },
      ],
    });
    expect(charts).toHaveLength(2);
    expect(charts[0]?.id).toBe("seoul_all-molit_tx_price_trend");
    expect(charts[0]?.regionKey).toBe("seoul_all");
    expect(charts[0]?.title).toContain("서울 전체");
    expect(charts[0]?.authorityLabel).toContain("서울특별시 25개 자치구 전체");
    expect(charts[0]?.buyerImplication).toContain("서울 전체");
    expect(charts[0]?.buyerImplication).not.toContain("강남·서초");

    const mismatchedCharts = [{ ...charts[0]!, regionKey: "gbd" as const }, charts[1]!];
    const validIssues = [
      { id: "i1", channel: "real_estate", memoTone: "sky", title: "서울 10월 거래", brief: "국토부 집계 10월 서울 통건물은 123건입니다. 시세를 비교하실 때입니다." },
      { id: "i2", channel: "economy_finance", memoTone: "amber", title: "기준금리 인상", brief: "한국은행은 기준금리를 연 3.25%로 인상했습니다. 조건을 보실 때입니다." },
      { id: "i3", channel: "commercial_trend", memoTone: "mint", title: "망원 상가 공실", brief: "한국부동산원 3분기 망원역 중대형 상가 공실률은 1.25%입니다. 동선을 보실 때입니다." },
      { id: "i4", channel: "tax_wealth", memoTone: "peach", title: "세수 추계", brief: "국회예산정책처는 5년 세수 11조 7,427억 원 순증을 추계했습니다. 명의를 보실 때입니다." },
    ];
    const blocked = evaluateNewEditionApprovalContract({
      cadence: "monthly",
      headline: "서울 10월 통건물 거래 123건, 감소",
      briefingLines: [
        "서울 5억 원 이상 통건물 10월 거래는 123건입니다.",
        "10월 기업대출금리는 잠정 연 4.55%입니다.",
        "3분기 망원역 중대형 상가 공실률은 1.25%입니다.",
      ],
      unitIssues: validIssues,
      monthlyCharts: mismatchedCharts,
      expectedRegionKey: "seoul_all",
      actualRegionKey: "seoul_all",
    });
    expect(blocked.readyForApproval).toBe(false);
    expect(blocked.reasons.some((r) => r.code === "CONTEXT_MISMATCH")).toBe(true);

    const passed = evaluateNewEditionApprovalContract({
      cadence: "monthly",
      headline: "서울 10월 통건물 거래 123건, 감소",
      briefingLines: [
        "서울 5억 원 이상 통건물 10월 거래는 123건입니다.",
        "10월 기업대출금리는 잠정 연 4.55%입니다.",
        "3분기 망원역 중대형 상가 공실률은 1.25%입니다.",
      ],
      unitIssues: validIssues,
      monthlyCharts: charts,
      expectedRegionKey: "seoul_all",
      actualRegionKey: "seoul_all",
    });
    expect(passed.readyForApproval).toBe(true);
  });

  it("P0-RCA/P1: INV-REG-01은 '서울 공통' 브로커에서 서울 권역을 허용하고, cleanV10Orthography는 '살펴...살펴보시길' 중복을 교정한다", () => {
    const violations = checkV9SymmetricInvariants({
      cadence: "monthly",
      audienceRole: "buyer",
      toneStance: "positive",
      preferredRegions: ["서울 공통"],
      headline: "서울 10월 통건물 거래 123건, 감소",
      briefingBody:
        "• 서울 5억 원 이상 통건물 10월 거래는 123건(전월 139건)입니다.\n• 10월 기업대출금리는 잠정 연 4.55%(동월 기준금리 연 3.00%)입니다.\n• 중대형 상가 공실률은 망원역 1.25%로 홍대·합정보다 낮습니다.",
      unitIssues: [
        {
          id: "u1",
          channel: "commercial_trend",
          memoTone: "mint",
          title: "망원·홍대 중대형 상가 공실 격차",
          brief: "한국부동산원의 2026년 3분기 중대형 상가 공실률은 망원역 1.25%, 홍대·합정 8.39%입니다. 우량 업종을 보실 때입니다.",
        },
        {
          id: "u2",
          channel: "real_estate",
          memoTone: "sky",
          title: "강남 오피스 상권별 공실 격차",
          brief: "한국부동산원의 2026년 3분기 오피스 공실률은 테헤란로 3.90%, 논현·도산대로 9.28%입니다. 임차 수요를 보시길 권합니다.",
        },
      ],
      groundingContext: "서울 123건 139건 4.55% 3.00% 망원역 1.25% 홍대·합정 8.39% 테헤란로 3.90% 논현·도산대로 9.28%",
    }).filter((v) => v.invariantId === "INV-REG-01");
    expect(violations).toHaveLength(0);

    const fixedVerb = cleanV10Orthography(
      "관심 건물의 공실을 살펴 매입가 협상 여지를 살펴보시길 권합니다.",
      "buyer",
    );
    expect(fixedVerb).toBe("관심 건물의 공실을 따져 매입가 협상 여지를 살펴보시길 권합니다.");

    const compressed = compressHeadlineToBudget("강남업무권역 3.3㎡당 4,152만 원 최고", 23);
    expect(compressed).toContain("4,152만 원");
    expect(compressed).not.toMatch(/3\.3㎡당\s*4$/);
    expect(Array.from(compressed.normalize("NFC")).length).toBeLessThanOrEqual(23);
  });
});
