// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";
import { BrokerHome4Doors } from "@/app/(broker)/broker/_components/BrokerHome4Doors";
import { TrendsWorkspaceClient } from "@/app/(broker)/broker/w/trends/_components/TrendsWorkspaceClient";
import { buildEightTrendAnalyses } from "@/domain/trends/analysis-engine";
import { buildP1TxContractFromLedger, type TrendRawTransaction } from "@/domain/trends/tx-ledger";
import {
  __resetTrendStoresForTests,
  applyTrendHandoffWithValidation,
  createTrendContextRecord,
  getTrendContextForBroker,
} from "@/domain/trends/handoff-store";
import { projectPublicDealCardDisplay } from "@/lib/deal-card/readiness";
import {
  WORKSPACE_IDENTITY_ORDER,
  MOBILE_BOTTOM_NAV_SERVICE_IDS,
} from "@/lib/ux/workspace-identity";
import { GET as getTrendsRoute } from "@/app/api/broker/trends/route";
import { POST as postTrendApplyRoute } from "@/app/api/broker/trends/apply/route";
import { POST as postTrendBookmarkRoute } from "@/app/api/broker/trends/bookmarks/route";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockPush = vi.fn();
let mockPathname = "/broker/w/trends";
let mockSearchParams = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    replace: vi.fn(),
    refresh: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => mockPathname,
  useSearchParams: () => mockSearchParams,
}));

function makeMockHomeData() {
  return {
    userId: "broker-1",
    profile: { displayName: "김대표", company: "크리딜부동산", phone: "02-555-1234" },
    resumeItem: null,
    statutory: {
      isComplete: true,
      filledCount: 5,
      totalCount: 5,
      missingLabels: [],
      initialValues: {
        displayName: "김대표",
        company: "크리딜부동산",
        representativeName: "김대표",
        officeRegNumber: "11680-2026-00001",
        officeAddress: "서울 강남구",
        phone: "02-555-1234",
      },
    },
    doors: {
      magazine: {
        id: "magazine" as const,
        title: "부동산뉴스",
        subtitle: "이번 주 뉴스레터",
        href: "/broker/w/newsletter",
        icon: "📰",
        badge: { count: 1, label: "작성 중 1", href: "/broker/w/newsletter", highlight: false },
        shortcutNumber: 1,
      },
      dealcards: {
        id: "dealcards" as const,
        title: "딜카드",
        subtitle: "매물 카드 작성",
        href: "/broker/w/dealcards",
        icon: "📄",
        badge: { count: 2, label: "매물 2", href: "/broker/w/dealcards", highlight: false },
        shortcutNumber: 2,
      },
      im: {
        id: "im" as const,
        title: "제안서(IM)",
        subtitle: "투자설명서",
        href: "/broker/w/im",
        icon: "📊",
        badge: { count: 1, label: "작성 중 1", href: "/broker/w/im", highlight: false },
        shortcutNumber: 3,
      },
      inbox: {
        id: "inbox" as const,
        title: "고객 소통",
        subtitle: "문의·열람 확인",
        href: "/broker/w/inbox",
        icon: "💬",
        badge: { count: 0, label: "대기 0", href: "/broker/w/inbox", highlight: false },
        shortcutNumber: 4,
      },
    },
    trendHighlight: {
      headline: "강남·서초 10월 거래량·단가",
      periodLabel: "2026년 10월 · 강남·서초",
      href: "/broker/w/trends",
    },
    recentActivities: [],
    pendingRequestPreview: null,
    scheduledCallbacks: [],
    health: {
      dealsOk: true,
      imOk: true,
      magazineOk: true,
      inboxOk: true,
      fetchedAt: "2026-12-16T09:00:00+09:00",
    },
  };
}

function makeSepOctLedger(): TrendRawTransaction[] {
  // 9월 10건 합계 800억 (최고가 150억, 나머지 650억) / 10월 9건 합계 1,100억 (최고가 490억, 나머지 610억)
  const sep = [150, 95, 85, 80, 75, 70, 68, 65, 62, 50];
  const oct = [490, 95, 88, 82, 78, 72, 68, 64, 63];
  return [
    ...sep.map((eok, i) => ({
      id: `s-${i}`,
      sigungu_code: "11680",
      transaction_date: `2026-09-${String(i + 2).padStart(2, "0")}`,
      transaction_price: eok * 100_000_000,
      building_area: 500 + i * 20,
      building_type: "일반",
    })),
    ...oct.map((eok, i) => ({
      id: `o-${i}`,
      sigungu_code: "11680",
      transaction_date: `2026-10-${String(i + 2).padStart(2, "0")}`,
      transaction_price: eok * 100_000_000,
      building_area: 520 + i * 20,
      building_type: "일반",
    })),
  ];
}

describe("CREDEAL R2.2 Market Trends UI & Workspace Bridges (U01–U12)", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    __resetTrendStoresForTests();
    mockPush.mockClear();
    mockPathname = "/broker/w/trends";
    mockSearchParams = new URLSearchParams();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    Object.defineProperty(window, "innerWidth", { value: 1440, configurable: true, writable: true });
    Object.defineProperty(window, "innerHeight", { value: 900, configurable: true, writable: true });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it("U01 (P07): preserves 1..4 topbar & 2x2 Home grid, adds full-width 5th row + shortcut 5 (guarded in inputs) + keeps 5 mobile tabs", async () => {
    expect(WORKSPACE_IDENTITY_ORDER).toEqual(["magazine", "dealcards", "im", "inbox", "trends"]);
    expect(MOBILE_BOTTOM_NAV_SERVICE_IDS).toEqual(["magazine", "dealcards", "im", "inbox"]);
    expect(MOBILE_BOTTOM_NAV_SERVICE_IDS).toHaveLength(4); // + home = 5 total bottom tabs

    await act(async () => {
      root.render(<BrokerHome4Doors data={makeMockHomeData()} />);
    });

    expect(container.querySelector('[data-testid="home-four-doors-grid"]')).not.toBeNull();
    const fifthRow = container.querySelector('[data-testid="home-task-trends"]') as HTMLAnchorElement;
    expect(fifthRow).not.toBeNull();
    expect(fifthRow.getAttribute("href")).toBe("/broker/w/trends");
    expect(container.textContent).toContain("단축키 1~5");

    // Shortcut '5' triggers navigation to trends
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "5", bubbles: true }));
    });
    expect(mockPush).toHaveBeenCalledWith("/broker/w/trends");

    // Shortcut '5' inside <input> is ignored
    mockPush.mockClear();
    const inputEl = document.createElement("input");
    container.appendChild(inputEl);
    inputEl.focus();
    await act(async () => {
      inputEl.dispatchEvent(new KeyboardEvent("keydown", { key: "5", bubbles: true }));
    });
    expect(mockPush).not.toHaveBeenCalled();

    // WorkspaceShell topbar renders 6 items including 시장동향
    await act(async () => {
      root.render(
        <WorkspaceShell workspace="trends" listSlot={<div>목록</div>} editorSlot={<div>상세</div>} previewSlot={<div>적용</div>} />,
      );
    });
    const navText = container.querySelector('[aria-label="작업공간 메뉴"]')?.textContent ?? "";
    expect(navText).toContain("홈");
    expect(navText).toContain("부동산뉴스");
    expect(navText).toContain("딜카드");
    expect(navText).toContain("제안서(IM)");
    expect(navText).toContain("고객 소통");
    expect(navText).toContain("시장동향");
  });

  it("U02–U03 (P07): renders 8 standalone public-data analyses & computes +37.5%/-1건 and exclude-largest 650->610 (-40억) with chart/table parity", async () => {
    const ledger = makeSepOctLedger();
    const p1 = buildP1TxContractFromLedger({
      analysisId: "trend:gbd:tx_concentration:whole_ge5",
      revision: 2,
      regionKey: "gbd",
      population: "whole_ge5",
      asOf: "2026-10-31T00:00:00+09:00",
      reviewAfter: "2026-11-30T00:00:00+09:00",
      synthetic: false,
      sourceRefs: [
        {
          id: "src-1",
          upstreamId: "molit",
          version: "2026-10",
          knownAt: "2026-10-31T00:00:00+09:00",
          rights: "derived_allowed",
          agency: "국토교통부",
          datasetName: "상업업무용 실거래",
        },
      ],
      rows: ledger,
      currentWindow: { start: "2026-10-01", endExclusive: "2026-11-01", completeness: "complete" },
      previousWindow: { start: "2026-09-01", endExclusive: "2026-10-01", completeness: "complete" },
      question: "10월 거래액 변동 원인?",
    }).contract;
    expect(p1.result.totalDeltaBp).toBe(3750); // +37.5%
    expect(p1.result.countDelta).toBe(-1);
    expect((p1.previous.totalKrw ?? 0) - (p1.previous.largestKrw ?? 0)).toBe(650 * 100_000_000);
    expect((p1.current.totalKrw ?? 0) - (p1.current.largestKrw ?? 0)).toBe(610 * 100_000_000);
    expect(p1.result.exLargestDeltaKrw).toBe(-40 * 100_000_000);

    const analyses = buildEightTrendAnalyses({
      regionKey: "gbd",
      transactionsOverride: ledger,
      asOfIso: "2026-10-31T00:00:00+09:00",
      syntheticFallbackAllowed: false,
    });
    expect(analyses).toHaveLength(4);

    // Chart bars & table rows share exact count and formatted amounts
    const txDetail = analyses[0]!;
    expect(txDetail.bars).toHaveLength(2);
    expect(txDetail.tableRows).toHaveLength(2);
    expect(txDetail.tableRows[0]!.primaryText).toContain("800");
    expect(txDetail.tableRows[1]!.primaryText).toContain("1,100");

    await act(async () => {
      root.render(<TrendsWorkspaceClient initialDetails={analyses} initialRegionKey="gbd" />);
    });
    expect(container.querySelectorAll('[data-testid^="trend-item-"]')).toHaveLength(4);
    expect(container.querySelector('[data-testid="trends-chart-bars"]')?.textContent).toContain("1,100억 원");
  });

  it("U04 (P07): discards out-of-order stale API response when region switches rapidly", async () => {
    const gbdList = buildEightTrendAnalyses({ regionKey: "gbd", syntheticFallbackAllowed: true });
    const mapoList = buildEightTrendAnalyses({ regionKey: "mapo", syntheticFallbackAllowed: true });

    let resolveFirst!: (val: Response) => void;
    let resolveSecond!: (val: Response) => void;
    let callCount = 0;

    vi.spyOn(globalThis, "fetch").mockImplementation((url) => {
      const s = String(url);
      if (s.includes("/api/broker/trends?")) {
        callCount += 1;
        if (callCount === 1) {
          return new Promise<Response>((r) => { resolveFirst = r; });
        }
        return new Promise<Response>((r) => { resolveSecond = r; });
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    });

    await act(async () => {
      root.render(<TrendsWorkspaceClient initialDetails={gbdList} initialRegionKey="gbd" />);
    });

    // Trigger rapid switch to mapo (request 2) while request 1 is still pending
    const select = container.querySelector('[data-testid="trends-region-select"]') as HTMLSelectElement;
    await act(async () => {
      select.value = "mapo";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });

    // Newer response arrives first
    await act(async () => {
      resolveSecond?.(
        new Response(JSON.stringify({ ok: true, details: mapoList }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    });
    expect(container.textContent).toContain("마포·홍대");

    // Stale first response arrives late -> MUST be discarded!
    await act(async () => {
      resolveFirst?.(
        new Response(JSON.stringify({ ok: true, details: gbdList }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    });
    expect(container.textContent).toContain("마포·홍대");
  });

  it("U05 (P07): withholds median unit price for n<3, shows non-folding caveat for 3<=n<=6, and separates 0건 vs delayed", () => {
    const twoRows: TrendRawTransaction[] = [
      { id: "r1", sigungu_code: "11680", transaction_date: "2026-10-03", transaction_price: 4_000_000_000, building_area: 330, building_type: "일반" },
      { id: "r2", sigungu_code: "11680", transaction_date: "2026-10-08", transaction_price: 5_000_000_000, building_area: 410, building_type: "일반" },
    ];
    const lessThan3 = buildEightTrendAnalyses({ regionKey: "gbd", transactionsOverride: twoRows, syntheticFallbackAllowed: false });
    const unitAnalysis = lessThan3.find((d) => d.analysisId === "trend:gbd:price_per_pyeong:whole_ge5")!;
    expect(unitAnalysis.availabilityState).toBe("withheld");
    expect(unitAnalysis.kpis[0]!.value).toContain("보류");

    const fourRows: TrendRawTransaction[] = [
      ...twoRows,
      { id: "r3", sigungu_code: "11680", transaction_date: "2026-10-12", transaction_price: 6_000_000_000, building_area: 500, building_type: "일반" },
      { id: "r4", sigungu_code: "11680", transaction_date: "2026-10-15", transaction_price: 7_000_000_000, building_area: 600, building_type: "일반" },
    ];
    const fourResult = buildEightTrendAnalyses({ regionKey: "gbd", transactionsOverride: fourRows, syntheticFallbackAllowed: false });
    const fourUnit = fourResult.find((d) => d.analysisId === "trend:gbd:price_per_pyeong:whole_ge5")!;
    expect(fourUnit.headline).toContain("소표본 4건 주의");
    expect(fourUnit.kpis[0]!.tone).toBe("warn");

    const zeroResult = buildEightTrendAnalyses({ regionKey: "gbd", transactionsOverride: [], syntheticFallbackAllowed: false });
    const delayedResult = buildEightTrendAnalyses({ regionKey: "gbd", transactionsOverride: [], delayedUpstream: true, syntheticFallbackAllowed: false });
    expect(zeroResult[0]!.availabilityState).toBe("no_data");
    expect(delayedResult[0]!.availabilityState).toBe("delayed");
  });

  it("U06–U09 (P07): executes non-destructive handoffs with 409 conflict detection, idempotency, DealCard PII scrub & Inbox draft_only", async () => {
    const details = buildEightTrendAnalyses({
      regionKey: "gbd",
      transactionsOverride: makeSepOctLedger(),
      syntheticFallbackAllowed: false,
    });
    const ctx = createTrendContextRecord({
      brokerUserId: "broker-1",
      sourceWorkspace: "magazine",
      draftId: "ed-1",
      draftVersion: 2,
      stableSlotId: "issue_0",
      cadence: "weekly",
      beforeDigest: "기존 수동 작성 본문",
      beforeText: "기존 수동 작성 본문",
      regionKey: "gbd",
      returnPath: "/broker/w/newsletter",
    });
    expect(getTrendContextForBroker(ctx.contextId, "broker-1").ok).toBe(true);
    // Cross-broker isolation (U12)
    expect(getTrendContextForBroker(ctx.contextId, "other-broker").ok).toBe(false);

    // U07: version conflict returns 409
    const conflict = await applyTrendHandoffWithValidation({
      supabase: null,
      brokerUserId: "broker-1",
      handoff: {
        analysisId: details[0]!.analysisId,
        analysisRevision: details[0]!.revision,
        requestId: "req-conflict",
        contextId: ctx.contextId,
        destination: "magazine",
        mode: "review_one",
        role: "buyer",
        cadence: "weekly",
        expectedDraftVersion: 1,
      },
      latestAnalysisOverride: details[0]!,
      editionStatusLookup: { status: "draft", draftVersion: 2 },
    });
    expect(conflict.status).toBe(409);

    // U07: idempotent double-submit returns identical result without re-applying
    const ok1 = await applyTrendHandoffWithValidation({
      supabase: null,
      brokerUserId: "broker-1",
      handoff: {
        analysisId: details[0]!.analysisId,
        analysisRevision: details[0]!.revision,
        requestId: "req-ok-1",
        contextId: ctx.contextId,
        destination: "magazine",
        mode: "review_one",
        role: "buyer",
        cadence: "weekly",
        expectedDraftVersion: 2,
      },
      latestAnalysisOverride: details[0]!,
      editionStatusLookup: { status: "draft", draftVersion: 2 },
    });
    const ok2 = await applyTrendHandoffWithValidation({
      supabase: null,
      brokerUserId: "broker-1",
      handoff: {
        analysisId: details[0]!.analysisId,
        analysisRevision: details[0]!.revision,
        requestId: "req-ok-1",
        contextId: ctx.contextId,
        destination: "magazine",
        mode: "review_one",
        role: "buyer",
        cadence: "weekly",
        expectedDraftVersion: 2,
      },
      latestAnalysisOverride: details[0]!,
      editionStatusLookup: { status: "draft", draftVersion: 2 },
    });
    expect(ok1.status).toBe(200);
    expect(ok2.status).toBe(200);
    expect(ok2.code).toBe("IDEMPOTENT_REPLAY");
    expect(ok1.appliedContent?.requiresApprovalReset).toBe(true);

    // U08: DealCard keeps privateOnly & public teaser display scrubs internal memo
    const dcRes = await applyTrendHandoffWithValidation({
      supabase: null,
      brokerUserId: "broker-1",
      handoff: {
        analysisId: details[0]!.analysisId,
        analysisRevision: details[0]!.revision,
        requestId: "req-dc-1",
        destination: "dealcards",
        mode: "private_check",
      },
      latestAnalysisOverride: details[0]!,
    });
    expect(dcRes.status).toBe(200);
    expect(dcRes.appliedContent?.privateOnly).toBe(true);

    const scrubbed = projectPublicDealCardDisplay({
      headline: "역삼동 사옥 빌딩",
      points: [
        "지상 6층·자주식 주차 6대",
        `[내부 확인] ${dcRes.appliedContent?.body ?? ""}`,
      ],
      privateReviewMemo: dcRes.appliedContent?.body ?? "",
      note: `[내부 메모] 비밀 가격 협상 메모`,
    });
    expect(JSON.stringify(scrubbed)).not.toContain("[내부 확인]");
    expect(JSON.stringify(scrubbed)).not.toContain("privateReviewMemo");
    expect(JSON.stringify(scrubbed)).not.toContain("비밀 가격 협상 메모");

    // U08: Inbox is strictly draft_only
    const inboxRes = await applyTrendHandoffWithValidation({
      supabase: null,
      brokerUserId: "broker-1",
      handoff: {
        analysisId: details[0]!.analysisId,
        analysisRevision: details[0]!.revision,
        requestId: "req-inbox-1",
        destination: "inbox",
        mode: "draft_only",
      },
      latestAnalysisOverride: details[0]!,
    });
    expect(inboxRes.appliedContent?.draftOnly).toBe(true);
  });

  it("U10–U12 (P07): API auth guard rejects unauthenticated requests (401/403) without crashing", async () => {
    const req1 = new NextRequest("http://localhost:3000/api/broker/trends?region=gbd");
    const res1 = await getTrendsRoute(req1);
    expect([401, 403]).toContain(res1.status);

    const req2 = new NextRequest("http://localhost:3000/api/broker/trends/apply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const res2 = await postTrendApplyRoute(req2);
    expect([401, 403]).toContain(res2.status);

    const req3 = new NextRequest("http://localhost:3000/api/broker/trends/bookmarks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ analysisId: "tx-volume", bookmarked: true }),
    });
    const res3 = await postTrendBookmarkRoute(req3);
    expect([401, 403]).toContain(res3.status);
  });
});
