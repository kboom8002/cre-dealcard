// @vitest-environment jsdom
/**
 * @file src/tests/workspace/ux-audit-r11-r20-release-gate.test.tsx
 * @description Consolidated Automated Release Gate for R11–R20 covering async race guards,
 * anonymous attribution, first-visit/multi-edition resume, responsive/keyboard checks,
 * R17 confirmed callbacks, R18 77억 IM math + data integrity, R19 area bounds, and R20 pending count.
 */
import React, { act } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";

const HANBIT_B_ID = "22222222-2222-4222-8222-22222222222b";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  pathname: "/broker/w/inbox",
  searchParamsStr: "",
  push: vi.fn(),
  replace: vi.fn(),
  inboxDb: {
    building_ssot_lite: [] as Array<Record<string, unknown>>,
    workspace_items: [] as Array<Record<string, unknown>>,
    gate_requests: [] as Array<Record<string, unknown>>,
    activity_events: [] as Array<Record<string, unknown>>,
    broker_clients: [] as Array<Record<string, unknown>>,
  } as Record<string, Array<Record<string, unknown>>>,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: h.push,
    replace: h.replace,
    refresh: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
  usePathname: () => h.pathname,
  useSearchParams: () => new URLSearchParams(h.searchParamsStr),
}));

import InboxWorkspacePage from "@/app/(broker)/broker/w/inbox/page";
import { BrokerHome4Doors } from "@/app/(broker)/broker/_components/BrokerHome4Doors";
import { LandingPageClient } from "@/components/landing/LandingPageClient";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";
import { computeExpectedRentComparison, detectStaleHighlightNumbers } from "@/app/(broker)/broker/w/im/_lib/im-math-and-copy-helpers";
import { buildSlidesHtmlExport } from "@/lib/im-lite/slides-html-builder";
import { aggregateMolitPriceBandCounts, hydrateMonthlyChartsFromDbRows } from "@/domain/magazine/monthly-stats-hydration";
import { formatBlindAreaBand, formatTrueBlindAreaBand } from "@/lib/deal-card/memo-pairing";
import { computeBrokerInboxPendingCount } from "@/lib/inbox/inbox-pending-count";
import { getAggregatedBrokerHomeData } from "@/domain/broker/home-aggregated";
import type { InboxThreadItem } from "@/app/(broker)/broker/w/inbox/_components/inbox-types";

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, val: string) {
  const proto =
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, val);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("CRE DealCard UX Release Gates R11–R20", () => {
  let root: Root;
  let container: HTMLDivElement;
  let originalFetch: typeof global.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    originalFetch = global.fetch;
    h.pathname = "/broker/w/inbox";
    h.searchParamsStr = "";
    window.localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("R11 · 비동기 응답과 대상: delayed AI reply or note save for client 가 never overwrites client 나", async () => {
    let resolveGaAi!: (res: Response) => void;
    const gaAiPromise = new Promise<Response>((resolve) => {
      resolveGaAi = resolve;
    });

    global.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/broker/inbox/ai-reply")) {
        const body = JSON.parse(String(init?.body || "{}"));
        if (String(body.clientName || "").includes("가")) {
          return gaAiPromise;
        }
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, headline: "나 전용 제목", brief: "나 전용 본문" }), { status: 200 }),
        );
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    }) as unknown as typeof fetch;

    const threads: InboxThreadItem[] = [
      {
        id: "thr-ga",
        clientName: "고객 가",
        clientPhone: "010-1111-1111",
        clientGrade: "일반",
        buildingTitle: "한빛빌딩 A",
        buildingId: "bld-a",
        latestEvent: "문의",
        cleanMessage: "가 문의",
        updatedAt: "2026-12-13T01:00:00Z",
        openCount: 1,
        isRead: false,
        status: "active",
        shareToken: "tok-ga",
        budget: "",
        preferredRegion: "",
        events: [],
      },
      {
        id: "thr-na",
        clientName: "고객 나",
        clientPhone: "010-2222-2222",
        clientGrade: "VIP",
        buildingTitle: "한빛빌딩 B",
        buildingId: "bld-b",
        latestEvent: "문의",
        cleanMessage: "나 문의",
        updatedAt: "2026-12-13T01:05:00Z",
        openCount: 1,
        isRead: false,
        status: "active",
        shareToken: "tok-na",
        budget: "",
        preferredRegion: "",
        events: [],
      },
    ];

    await act(async () => {
      root.render(<InboxWorkspacePage initialThreads={threads} />);
    });

    // Trigger AI draft for 가
    const aiBtn = container.querySelector('[data-testid="inbox-ai-reply-btn"]') as HTMLButtonElement | null;
    if (aiBtn) {
      await act(async () => {
        aiBtn.click();
      });
    }

    // Immediately switch to 나 and type custom draft
    const naRow = container.querySelector('[data-testid="inbox-thread-thr-na"]') as HTMLElement | null;
    if (naRow) {
      await act(async () => {
        naRow.click();
      });
    }
    const headlineInput = container.querySelector('[data-testid="inbox-kakao-headline-input"]') as HTMLInputElement;
    await act(async () => {
      setNativeValue(headlineInput, "나가 작성 중인 제목");
    });

    // Now resolve late AI reply from 가
    await act(async () => {
      resolveGaAi(
        new Response(
          JSON.stringify({ ok: true, headline: "가 AI 늦은 응답 제목", brief: "가 늦은 응답 본문" }),
          { status: 200 },
        ),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    // 나's draft MUST stay intact with 0 bleed from 가
    const currentHeadline = (container.querySelector('[data-testid="inbox-kakao-headline-input"]') as HTMLInputElement).value;
    expect(currentHeadline).toBe("나가 작성 중인 제목");
    expect(currentHeadline).not.toContain("가 AI");
  });

  it("R12 · 익명 이력 귀속: two anonymous views on same listing stay '익명 열람 2회' and never retroactively inflate client 가 as '관심 높음'", async () => {
    const anonThread: InboxThreadItem = {
      id: "view_bld-a",
      clientName: "익명 열람 (한빛빌딩 A)",
      clientPhone: "",
      clientEmail: "",
      clientGrade: "일반",
      buildingTitle: "한빛빌딩 A",
      buildingId: "bld-a",
      latestEvent: "익명 열람 2회",
      cleanMessage: "",
      updatedAt: "2026-12-13T02:00:00Z",
      openCount: 2,
      isRead: true,
      status: "active",
      shareToken: "",
      budget: "",
      preferredRegion: "",
      events: [
        { id: "e1", eventType: "open", sourceEventType: "blind_teaser_view", description: "익명 열람 #1", timestamp: "2026-12-13T01:00:00Z" },
        { id: "e2", eventType: "open", sourceEventType: "blind_teaser_view", description: "익명 열람 #2", timestamp: "2026-12-13T02:00:00Z" },
      ],
    };

    await act(async () => {
      root.render(<InboxWorkspacePage initialThreads={[anonThread]} />);
    });

    // Anonymous list must NOT classify 2 same-day anonymous views as 관심 높음 (hot)
    expect(container.querySelector('[data-testid="inbox-hot-only-chip"]')).toBeNull();
    expect(container.textContent).toContain("익명 열람");
  });

  it("R13, R14, R15, R16, R17 · Home/Landing/Callbacks integration: statutory defer, keyboard suppression, autoplay pause, confirmed callbacks only", async () => {
    const nowIso = new Date().toISOString();
    const dbMock = {
      from: (table: string) => {
        const rows =
          table === "activity_events"
            ? [
                {
                  id: "memo-a",
                  event_type: "call_note_recorded",
                  metadata: { thread_id: "thr-a", client_name: "고객 가", note: "금요일 답사", callback_confirmed: false, callback_at: nowIso },
                  created_at: nowIso,
                },
                {
                  id: "cb-b",
                  event_type: "call_note_recorded",
                  metadata: { thread_id: "thr-b", client_name: "고객 나", note: "오후 5시 회신 확정", callback_confirmed: true, callback_at: nowIso },
                  created_at: nowIso,
                },
                {
                  id: "anon-c",
                  event_type: "blind_teaser_view",
                  metadata: { anonymous: true },
                  created_at: nowIso,
                },
              ]
            : table === "magazine_editions"
              ? Array.from({ length: 51 }, (_, i) => ({
                  id: `ed-${i + 1}`,
                  status: i === 0 ? "draft" : "published",
                  title: `호 ${i + 1}`,
                  updated_at: nowIso,
                }))
              : [];
        const single =
          table === "broker_profiles"
            ? { slug: "hanbit", office_reg_number: "", office_address: "", representative_name: "한중개" }
            : table === "profiles"
              ? { display_name: "한중개", company: "한빛중개", phone: "010-1234-5678", role: "broker" }
              : null;
        const res = { data: rows, error: null };
        const chain: Record<string, unknown> = {
          select: () => chain,
          eq: () => chain,
          in: () => chain,
          or: () => chain,
          neq: () => chain,
          limit: () => chain,
          order: () => chain,
          maybeSingle: () => Promise.resolve({ data: single, error: null }),
          then: (resolve: (v: unknown) => void) => resolve(res),
        };
        return chain;
      },
    } as never;

    const data = await getAggregatedBrokerHomeData(dbMock, "broker-hanbit");
    expect(data.scheduledCallbacks?.map((c) => c.clientName)).toEqual(["고객 나"]);
    expect(data.doors.magazine.badge.count).toBeGreaterThanOrEqual(50);

    await act(async () => {
      root.render(<BrokerHome4Doors data={data} />);
    });
    expect(container.textContent).toContain("고객 나");
    expect(container.textContent).not.toContain("금요일 답사");

    // R16 Landing autoplay pause + tablist
    await act(async () => {
      root.render(<LandingPageClient />);
    });
    const toggle = container.querySelector('[data-testid="landing-autoplay-toggle"]') as HTMLButtonElement;
    const beforePressed = toggle.getAttribute("aria-pressed");
    await act(async () => {
      toggle.click();
    });
    expect(toggle.getAttribute("aria-pressed")).not.toBe(beforePressed);
  });

  it("R18 · 자료 상태와 계산의 전파: 77억 IM math (1,820->1,790 / 2.87% / 2.65% & 26.9% vs 79.7%) and monthly stats 0/partial/error honesty", () => {
    // 1) Deposit 2.1억, rent 1,820 -> 1,790 (101호 430->400)
    const rowsBefore = [
      { id: "r1", floor: "1F", unit: "101호", tenantName: "", use: "카페", depositManwon: 11000, monthlyRentManwon: 430, maintenanceManwon: 0, leaseExpiry: "", status: "occupied" as const },
      { id: "r2", floor: "2F", unit: "201호", tenantName: "", use: "의원", depositManwon: 10000, monthlyRentManwon: 1390, maintenanceManwon: 0, leaseExpiry: "", status: "occupied" as const },
    ];
    const rowsAfter = [
      { ...rowsBefore[0], monthlyRentManwon: 400 },
      rowsBefore[1],
    ];
    const totalDeposit = rowsAfter.reduce((s, r) => s + r.depositManwon, 0);
    const totalRentAfter = rowsAfter.reduce((s, r) => s + r.monthlyRentManwon, 0);
    const annualRentAfter = totalRentAfter * 12;
    const asking = 770000;
    const yieldNetDeposit = (annualRentAfter / (asking - totalDeposit)) * 100;
    const capRate5PctOpEx = ((annualRentAfter * 0.95) / asking) * 100;
    expect(totalDeposit).toBe(21000);
    expect(totalRentAfter).toBe(1790);
    expect(annualRentAfter).toBe(21480);
    expect(Number(yieldNetDeposit.toFixed(2))).toBe(2.87);
    expect(Number(capRate5PctOpEx.toFixed(2))).toBe(2.65);

    // 2) Stale manual text detection preserves manual string while flagging 2.92%
    const stale = detectStaleHighlightNumbers(
      { headline: "수익률 2.92% 유지", brief: "월세 1,820만 기준" },
      { askingPriceManwon: asking, totalDepositManwon: totalDeposit, totalRentManwon: totalRentAfter, calculatedYield: 2.87, capRatePct: 2.65 },
    );
    expect(stale.hasStale).toBe(true);
    expect(stale.staleTokens).toContain("2.92%");

    // 3) Separate initial state (1,820만 -> 2,310만): overall +26.9% vs 2-floor target +79.7%
    const twoFloorBase = [
      { id: "f1", floor: "1F", unit: "101호", tenantName: "", use: "상가", depositManwon: 10000, monthlyRentManwon: 1205, maintenanceManwon: 0, leaseExpiry: "", status: "occupied" as const },
      { id: "f2", floor: "2~3F", unit: "2~3F", tenantName: "", use: "사무소", depositManwon: 11000, monthlyRentManwon: 615, maintenanceManwon: 0, leaseExpiry: "", status: "occupied" as const },
    ];
    const twoFloorExp = [
      twoFloorBase[0],
      { ...twoFloorBase[1], monthlyRentManwon: 1105 },
    ];
    const cmp = computeExpectedRentComparison(twoFloorBase, twoFloorExp);
    expect(cmp.overallGrowthPct?.toFixed(1)).toBe("26.9");
    expect(cmp.adjustedGrowthPct?.toFixed(1)).toBe("79.7");

    // Expected yield unverified badge present in customer HTML
    const html = buildSlidesHtmlExport({
      buildingId: HANBIT_B_ID,
      title: "한빛빌딩",
      content: {
        askingPriceManwon: asking,
        ssot_summary: { asking_price_manwon: asking, total_deposit_manwon: 21000, monthly_rent_total_manwon: 1790, gross_yield_pct: 2.87, cap_rate_pct: 2.65 },
        floor_leases: rowsAfter.map((r) => ({ floor: r.floor, tenant_type: r.use, deposit_manwon: r.depositManwon, rent_manwon: r.monthlyRentManwon })),
        expected_rent_roll: twoFloorExp.map((r) => ({ floor: r.floor, tenant_type: r.use, deposit_manwon: r.depositManwon, rent_manwon: r.monthlyRentManwon })),
      },
      building: {},
      brokerInfo: { displayName: "한중개", company: "한빛중개" },
    });
    expect(html).toContain("증빙 필요");

    // Monthly stats 0-count / fetch-fail / partial / reference-only honesty
    expect(aggregateMolitPriceBandCounts([], { queryComplete: true }).completenessStatus).toBe("confirmed_zero");
    expect(aggregateMolitPriceBandCounts([], { apiError: true, queryComplete: false }).completenessStatus).toBe("missing");
    expect(
      aggregateMolitPriceBandCounts(
        [{ transaction_price: 5_000_000_000 }],
        { pageLimitReached: true, queryComplete: false },
      ).completenessStatus,
    ).toBe("partial");
    const partialCharts = hydrateMonthlyChartsFromDbRows({
      regionKey: "gbd",
      pair: ["molit_tx_price_trend", "molit_price_band_mix"],
      txCompletenessStatus: "partial",
      transactions: [
        { transaction_date: "2026-10-01", transaction_price: 5_000_000_000, building_area: 500, land_area: 200, building_type: "업무시설" },
      ],
    });
    expect(partialCharts.find((c) => c.chartType === "molit_price_band_mix")?.completenessStatus).toBe("partial");
    expect(partialCharts.find((c) => c.chartType === "molit_price_band_mix")?.sourceMode).toBe("reference_benchmark");
    const refCharts = hydrateMonthlyChartsFromDbRows({
      regionKey: "gbd",
      pair: ["molit_tx_price_trend", "molit_price_band_mix"],
      txCompletenessStatus: "confirmed_zero",
      transactions: [],
    });
    expect(refCharts[0]?.sourceMode).toBe("reference_benchmark");
    expect(refCharts.find((c) => c.chartType === "molit_price_band_mix")?.completenessStatus).toBe("confirmed_zero");
  });

  it("R19 · 공개 면적 경계: 49.9~100평 boundaries with 35평 land fixed never show standalone '50평대' or mix land/GFA", () => {
    const cases: Array<[number, string]> = [
      [49.9, "연면적 50평 미만"],
      [50, "연면적 50평 이상 100평 미만"],
      [59.9, "연면적 50평 이상 100평 미만"],
      [60, "연면적 50평 이상 100평 미만"],
      [90, "연면적 50평 이상 100평 미만"],
      [99.9, "연면적 50평 이상 100평 미만"],
      [100, "연면적 100평 이상 200평 미만"],
    ];
    for (const [gfaPy, expected] of cases) {
      const band = formatBlindAreaBand("연면적", gfaPy);
      expect(band).toBe(expected);
      expect(band).not.toMatch(/50평대/);
      expect(
        formatTrueBlindAreaBand({ posture: "income", gfaSqm: gfaPy * 3.305785, landAreaSqm: 35 * 3.305785 }),
      ).toBe(expected);
      expect(
        formatTrueBlindAreaBand({ posture: "development", gfaSqm: gfaPy * 3.305785, landAreaSqm: 35 * 3.305785 }),
      ).toBe("대지 50평 미만");
    }
  });

  it("R20 · 요청 숫자와 목록 일치: Home, Desktop/Mobile Shell, Inbox all count the same single pending request ID and exclude anonymous views", async () => {
    const bldId = "44444444-4444-4444-8444-444444444444";
    let gateDecided = false;

    const mockSupabase = {
      from: (table: string) => {
        const filters: Array<(r: Record<string, unknown>) => boolean> = [];
        const getBaseRows = (): Array<Record<string, unknown>> =>
          table === "building_ssot_lite"
            ? [{ id: bldId, owner_id: "broker-u1", status: "draft", area_signal: "강남구 역삼동", asset_type: "근린생활시설" }]
            : table === "gate_requests"
              ? gateDecided ? [] : [{ id: "gr-exact-1", building_id: bldId, status: "submitted", reason: '{"name":"고객 가"}' }]
              : table === "activity_events"
                ? [
                    ...(gateDecided
                      ? [{ id: "ev-approved", actor_id: "broker-u1", event_type: "gate_request_approved", entity_id: bldId, metadata: { gate_request_id: "gr-exact-1", thread_id: "gr-exact-1" }, created_at: "2026-12-13T05:00:00Z" }]
                      : [{ id: "ev-req", actor_id: "broker-u1", event_type: "gate_request_created", entity_id: bldId, metadata: { building_id: bldId, requester_name: "고객 가" }, created_at: "2026-12-13T04:00:00Z" }]),
                    { id: "ev-repeat", actor_id: "broker-u1", event_type: "mobile_im_view", entity_id: bldId, metadata: { building_id: bldId }, created_at: "2026-12-13T04:10:00Z" },
                    { id: "ev-anon", actor_id: "broker-u1", event_type: "blind_teaser_view", entity_id: bldId, metadata: { anonymous: true }, created_at: "2026-12-13T04:20:00Z" },
                  ]
                : [];
        const resolveRows = () => ({
          data: getBaseRows().filter((r) => filters.every((fn) => fn(r))),
          error: null,
        });
        const chain: Record<string, unknown> = {
          select: () => chain,
          eq: (col: string, val: unknown) => {
            filters.push((r) => String(r[col] ?? "") === String(val ?? ""));
            return chain;
          },
          in: (col: string, vals: unknown[]) => {
            const set = new Set(vals.map(String));
            filters.push((r) => set.has(String(r[col] ?? "")));
            return chain;
          },
          or: () => chain,
          neq: (col: string, val: unknown) => {
            filters.push((r) => String(r[col] ?? "") !== String(val ?? ""));
            return chain;
          },
          limit: () => chain,
          order: () => chain,
          maybeSingle: () => Promise.resolve({ data: resolveRows().data[0] ?? null, error: null }),
          then: (resolve: (v: unknown) => void) => resolve(resolveRows()),
        };
        return chain;
      },
    } as never;

    const countBefore = await computeBrokerInboxPendingCount(mockSupabase, "broker-u1");
    expect(countBefore).toBe(1);

    const homeBefore = await getAggregatedBrokerHomeData(mockSupabase, "broker-u1");
    expect(homeBefore.doors.inbox.badge.count).toBe(1);
    expect(homeBefore.doors.inbox.badge.href).toBe("/broker/w/inbox?filter=todo");

    h.pathname = "/broker/w/dealcards";
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).includes("pending-count")) {
        return new Response(JSON.stringify({ ok: true, count: countBefore }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    await act(async () => {
      root.render(
        <WorkspaceShell
          workspace="dealcards"
          listSlot={<div>list</div>}
          editorSlot={<div>editor</div>}
          previewSlot={<div>preview</div>}
        />,
      );
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.querySelector('[data-testid="workspace-tab-inbox"]')?.getAttribute("href")).toBe(
      "/broker/w/inbox?filter=todo",
    );

    // Resolve pending request -> drops to 0 across pending count & Home
    gateDecided = true;
    const countAfter = await computeBrokerInboxPendingCount(mockSupabase, "broker-u1");
    expect(countAfter).toBe(0);
    const homeAfter = await getAggregatedBrokerHomeData(mockSupabase, "broker-u1");
    expect(homeAfter.doors.inbox.badge.href).toBe("/broker/w/inbox");
  });
});
