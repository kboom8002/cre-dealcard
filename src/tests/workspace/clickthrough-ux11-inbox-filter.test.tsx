// @vitest-environment jsdom
/**
 * @file src/tests/workspace/clickthrough-ux11-inbox-filter.test.tsx
 * @description UX-11 (P1 · 집계와 데이터 보호): 전체 고객 보기의 목적지와 활성 필터를 일치시킨다
 *   - C11-1: 호별 열람 0건 · 등록 0명 · 익명 열람 5건에서 목록·상세 각각의 전체 보기가 모두 filter=all(전체 5건, 등록 0명)로 이동하며 호 제한이 남지 않음
 *   - C11-2: 특정 호 + 검색 + 관심 높음 필터 상태에서 전체 보기 후 새로 고침·앞뒤 이동(popstate) 및 지연 응답에서도 URL·활성 탭·목록이 일치하고 registered로 되돌아가지 않음
 *   - C11-3: 전체 구독 고객 보기(filter=newsletter)와 문의 0건 매물(buildingId+intent=inquiries, 발송창 숨김) 보호
 *   - C11-4: 익명 열람과 승인 대기 요청 혼재 시 익명 개인별 잠금·발송 비노출 및 대상·자료·권한 일치 시에만 승인 가능 (X06, X08 경계 포함)
 */
import React, { act } from "react";
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const h = vi.hoisted(() => ({
  searchParamsStr: "",
  historyStack: [""] as string[],
  historyIndex: 0,
  onNavigate: null as (() => void) | null,
  replaceMock: vi.fn((href: string) => {
    const qIdx = href.indexOf("?");
    const nextQs = qIdx >= 0 ? href.slice(qIdx + 1) : "";
    h.searchParamsStr = nextQs;
    h.historyStack[h.historyIndex] = nextQs;
    try {
      window.history.replaceState(null, "", href);
    } catch {
      // ignore JSDOM cross-origin fallback
    }
    h.onNavigate?.();
  }),
  pushMock: vi.fn((href: string) => {
    const qIdx = href.indexOf("?");
    const nextQs = qIdx >= 0 ? href.slice(qIdx + 1) : "";
    h.historyStack = h.historyStack.slice(0, h.historyIndex + 1);
    h.historyStack.push(nextQs);
    h.historyIndex = h.historyStack.length - 1;
    h.searchParamsStr = nextQs;
    try {
      window.history.pushState(null, "", href);
    } catch {
      // ignore
    }
    h.onNavigate?.();
  }),
  copyTextMock: vi.fn(async () => true),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: h.pushMock,
    replace: h.replaceMock,
    prefetch: vi.fn(),
  }),
  usePathname: () => "/broker/w/inbox",
  useSearchParams: () => new URLSearchParams(h.searchParamsStr),
}));

vi.mock("@/lib/ux/clipboard", () => ({
  copyText: (...args: unknown[]) => h.copyTextMock(...(args as [])),
}));

import InboxWorkspacePage, {
  type InboxThreadItem,
} from "@/app/(broker)/broker/w/inbox/page";
import { BANNED_UI_TERMS } from "@/lib/ux/lexicon";

function setInputValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  val: string,
) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, val);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function makeNamedThread(overrides: Partial<InboxThreadItem> = {}): InboxThreadItem {
  return {
    id: "custom_client_1",
    clientName: "가상 매수인 갑",
    clientPhone: "010-1111-2222",
    clientEmail: "gap@simulated.test",
    clientCompany: "가상투자파트너스",
    clientGrade: "일반",
    clientRole: "buyer",
    buildingId: "b-A",
    buildingTitle: "가상 강변빌딩",
    latestEvent: "등록 고객",
    cleanMessage: "",
    gateStatus: "none",
    updatedAt: "2026-12-15T01:00:00.000Z",
    lastActivityAt: "2026-12-15T01:00:00.000Z",
    openCount: 0,
    dwellSeconds: 0,
    isRead: true,
    status: "active",
    shareToken: "",
    shareUrl: "",
    events: [],
    dispatchHistory: [],
    budget: "70~80억",
    preferredRegion: "마포구 동교동",
    hasIm: true,
    ...overrides,
  };
}

function makeFiveAnonymousViewThreads(): InboxThreadItem[] {
  const deals = [
    { id: "b-A", title: "가상 강변빌딩" },
    { id: "b-B", title: "가상 도화빌딩" },
    { id: "b-C", title: "가상 C빌딩" },
    { id: "b-D", title: "가상 D빌딩" },
    { id: "b-E", title: "가상 E빌딩" },
  ];
  return deals.map((deal, idx) => ({
    id: `view_${deal.id}_anon_fp${idx + 1}`,
    clientName: "익명 열람객",
    clientPhone: "",
    clientEmail: "",
    clientGrade: "일반",
    clientRole: "buyer",
    buildingId: deal.id,
    buildingTitle: deal.title,
    latestEvent: "상세 자료를 열람했습니다.",
    cleanMessage: "",
    gateStatus: "none",
    updatedAt: `2026-12-15T02:0${idx}:00.000Z`,
    lastActivityAt: `2026-12-15T02:0${idx}:00.000Z`,
    openCount: 1,
    dwellSeconds: 35,
    isRead: true,
    status: "active",
    shareToken: "",
    shareUrl: "",
    events: [
      {
        id: `ev-anon-${idx + 1}`,
        eventType: "open",
        description: "상세 자료를 열람했습니다.",
        timestamp: "방금",
      },
    ],
    dispatchHistory: [],
    budget: "",
    preferredRegion: "",
    hasIm: true,
  }));
}

describe("UX-11 (P1): 전체 고객 보기의 목적지와 활성 필터 정합성 (C11-1 ~ C11-4)", () => {
  let root: Root;
  let container: HTMLDivElement;

  const initLocation = (qs: string) => {
    h.searchParamsStr = qs;
    h.historyStack = [qs];
    h.historyIndex = 0;
    try {
      window.history.replaceState(
        null,
        "",
        qs ? `/broker/w/inbox?${qs}` : "/broker/w/inbox",
      );
    } catch {
      // ignore
    }
  };

  const renderReactiveInbox = async (threads: InboxThreadItem[]) => {
    const Harness = () => {
      const [, setTick] = React.useState(0);
      React.useEffect(() => {
        h.onNavigate = () => setTick((n) => n + 1);
        return () => {
          h.onNavigate = null;
        };
      }, []);
      return <InboxWorkspacePage initialThreads={threads} />;
    };
    await act(async () => {
      root.render(<Harness />);
    });
  };

  beforeEach(() => {
    window.localStorage.clear();
    initLocation("");
    h.replaceMock.mockClear();
    h.pushMock.mockClear();
    h.copyTextMock.mockReset().mockResolvedValue(true);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true, threads: [] }), { status: 200 }),
    );
  });

  afterEach(() => {
    h.onNavigate = null;
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it("C11-1: 호별 열람 0건·등록 0명·익명 열람 5건 상태에서 목록·배너·상세의 전체 보기가 모두 전체 탭(5건, 등록 0명)으로 이동하고 호 제한을 남기지 않는다", async () => {
    const anonFive = makeFiveAnonymousViewThreads();

    for (const triggerTestId of [
      "inbox-empty-show-all-clients-btn",
      "inbox-clear-edition-context-btn",
      "inbox-editor-clear-filter-btn",
    ] as const) {
      act(() => root.unmount());
      container.remove();
      container = document.createElement("div");
      document.body.appendChild(container);
      root = createRoot(container);

      initLocation("filter=newsletter&editionId=ed-2026-12&editionLabel=12월호");
      await renderReactiveInbox(anonFive);

      // Before clicking: 0 edition readers, unit breakdown visible, no outbound composer
      expect(
        container.querySelector('[data-testid="inbox-edition-zero-readers-notice"]')
          ?.textContent,
      ).toContain("이 호 열람 확인 0건");
      expect(
        container.querySelector('[data-testid="inbox-outbound-channel-bar"]'),
      ).toBeNull();
      const triggerBtn = container.querySelector(
        `[data-testid="${triggerTestId}"]`,
      ) as HTMLButtonElement;
      expect(triggerBtn, `${triggerTestId} must exist`).not.toBeNull();
      expect(triggerBtn.textContent).toBe("고객·열람 전체 보기");

      await act(async () => {
        triggerBtn.click();
      });

      // URL must normalize to filter=all with zero lingering editionId/editionLabel
      expect(h.searchParamsStr).toBe("filter=all");
      expect(
        container.querySelector('[data-testid="inbox-newsletter-edition-banner"]'),
      ).toBeNull();

      // Active tab must be '전체 (5)', NOT '등록 고객 (0)'
      const allTab = container.querySelector(
        '[data-testid="inbox-filter-chip-all"]',
      ) as HTMLButtonElement;
      const regTab = container.querySelector(
        '[data-testid="inbox-filter-chip-registered"]',
      ) as HTMLButtonElement;
      const anonTab = container.querySelector(
        '[data-testid="inbox-filter-chip-anonymous"]',
      ) as HTMLButtonElement;

      expect(allTab.getAttribute("aria-selected")).toBe("true");
      expect(allTab.textContent).toBe("전체 (5)");
      expect(regTab.getAttribute("aria-selected")).toBe("false");
      expect(regTab.textContent).toBe("등록 고객 (0)");
      expect(anonTab.getAttribute("aria-selected")).toBe("false");
      expect(anonTab.textContent).toBe("익명 열람 (5)");

      // Units clearly separated: 등록 고객 0명 · 익명 열람 5건 (never converts anonymous views to registered clients)
      expect(
        container.querySelector('[data-testid="inbox-unit-separation-summary"]')
          ?.textContent,
      ).toBe("등록 고객 0명 · 익명 열람 5건");
      expect(
        container.querySelector('[data-testid="inbox-list-visible-count"]')
          ?.textContent,
      ).toBe("표시 5건");
      expect(
        container.querySelectorAll(
          '[data-testid^="inbox-thread-row-view_"][data-list-row="simple"]',
        ),
      ).toHaveLength(5);
    }

    // Also verify when 1 unrelated registered client exists alongside 5 anonymous views:
    // expanding scope via '고객·열람 전체 보기' must NOT auto-select or open reply composer for that unrelated client!
    act(() => root.unmount());
    container.remove();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    const unrelatedRegistered = makeNamedThread({
      id: "custom_unrelated_1",
      clientName: "무관한 기존고객",
      newsletterSubscribed: false,
    });
    initLocation("filter=newsletter&editionId=ed-2026-12&editionLabel=12월호");
    await renderReactiveInbox([unrelatedRegistered, ...anonFive]);

    await act(async () => {
      (
        container.querySelector(
          '[data-testid="inbox-editor-clear-filter-btn"]',
        ) as HTMLButtonElement
      ).click();
    });

    expect(h.searchParamsStr).toBe("filter=all");
    expect(
      container
        .querySelector('[data-testid="inbox-filter-chip-all"]')
        ?.getAttribute("aria-selected"),
    ).toBe("true");
    expect(
      container.querySelectorAll(
        '[data-testid^="inbox-thread-row-"][data-list-row="simple"]',
      ),
    ).toHaveLength(6);
    // Outbound reply composer MUST remain closed until broker explicitly selects a row
    expect(
      container.querySelector('[data-testid="inbox-outbound-channel-bar"]'),
    ).toBeNull();
    expect(
      container.querySelector(
        '[data-testid="inbox-thread-row-custom_unrelated_1"]',
      )?.getAttribute("data-selected"),
    ).not.toBe("true");
  });

  it("C11-2: 특정 호 + 검색 + 관심 높음 필터에서 전체 보기 후 새로 고침·앞뒤 이동(popstate)·지연 응답에서도 URL·활성 필터·목록이 일치하고 registered로 되돌아가지 않는다", async () => {
    const anonFive = makeFiveAnonymousViewThreads();
    const hotNonReader = makeNamedThread({
      id: "custom_hot_1",
      clientName: "가상 관심고객 을",
      buildingId: "b-A",
      buildingTitle: "가상 강변빌딩",
      openCount: 3,
      status: "high_interest",
      newsletterSubscribed: true,
      events: [
        {
          id: "ev-other-ed",
          eventType: "open",
          sourceEventType: "magazine_view",
          editionId: "ed-2026-11",
          description: "11월호 열람",
          timestamp: "1일 전",
        },
      ],
    });
    const allSix = [hotNonReader, ...anonFive];

    // History Entry 0: specific edition + search + hotOnly
    initLocation("filter=newsletter&editionId=ed-2026-12&editionLabel=12월호");
    await renderReactiveInbox(allSix);

    const searchInput = container.querySelector(
      "#inbox-search-input",
    ) as HTMLInputElement;
    await act(async () => {
      setInputValue(searchInput, "강변");
    });
    const hotChip = container.querySelector(
      '[data-testid="inbox-hot-only-chip"]',
    ) as HTMLButtonElement;
    expect(hotChip).not.toBeNull();
    await act(async () => {
      hotChip.click();
    });

    const entryWithFilters = h.searchParamsStr;
    expect(entryWithFilters).toContain("editionId=ed-2026-12");
    expect(entryWithFilters).toContain("hot=1");
    expect(decodeURIComponent(entryWithFilters)).toContain("q=강변");

    // Save Entry 0 into simulated browser history before clicking '고객·열람 전체 보기'
    h.historyStack = [entryWithFilters, entryWithFilters];
    h.historyIndex = 1;

    // Click '고객·열람 전체 보기' -> Entry 1 becomes filter=all
    await act(async () => {
      (
        container.querySelector(
          '[data-testid="inbox-empty-show-all-clients-btn"]',
        ) as HTMLButtonElement
      ).click();
    });

    expect(h.searchParamsStr).toBe("filter=all");
    expect(
      (container.querySelector("#inbox-search-input") as HTMLInputElement).value,
    ).toBe("");
    expect(
      container
        .querySelector('[data-testid="inbox-hot-only-chip"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("false");
    expect(
      container
        .querySelector('[data-testid="inbox-filter-chip-all"]')
        ?.getAttribute("aria-selected"),
    ).toBe("true");
    expect(
      container.querySelector('[data-testid="inbox-list-visible-count"]')
        ?.textContent,
    ).toBe("표시 6건");

    // 1) Simulate full page Reload on /broker/w/inbox?filter=all with delayed server response
    act(() => root.unmount());
    container.remove();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    let resolveReloadFetch!: (res: Response) => void;
    vi.spyOn(globalThis, "fetch").mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveReloadFetch = resolve;
        }),
    );

    const ReloadHarness = () => {
      const [, setTick] = React.useState(0);
      React.useEffect(() => {
        h.onNavigate = () => setTick((n) => n + 1);
        return () => {
          h.onNavigate = null;
        };
      }, []);
      return <InboxWorkspacePage initialThreads={[]} />;
    };
    await act(async () => {
      root.render(<ReloadHarness />);
    });

    await act(async () => {
      resolveReloadFetch(
        new Response(JSON.stringify({ ok: true, threads: allSix }), {
          status: 200,
        }),
      );
    });

    // After reload + server fetch, filter MUST stay 'all' (6 items) and NEVER snap back to 'registered' (1 item)!
    expect(h.searchParamsStr).toBe("filter=all");
    expect(
      container
        .querySelector('[data-testid="inbox-filter-chip-all"]')
        ?.getAttribute("aria-selected"),
    ).toBe("true");
    expect(
      container
        .querySelector('[data-testid="inbox-filter-chip-registered"]')
        ?.getAttribute("aria-selected"),
    ).toBe("false");
    expect(
      container.querySelector('[data-testid="inbox-list-visible-count"]')
        ?.textContent,
    ).toBe("표시 6건");
    expect(
      container.querySelector('[data-testid="inbox-outbound-channel-bar"]'),
    ).toBeNull();

    // 2) Simulate Browser Back (Entry 1 -> Entry 0) via popstate + URL update
    await act(async () => {
      h.historyIndex = 0;
      h.searchParamsStr = h.historyStack[0];
      window.history.replaceState(
        null,
        "",
        `/broker/w/inbox?${h.historyStack[0]}`,
      );
      window.dispatchEvent(new PopStateEvent("popstate"));
      h.onNavigate?.();
    });

    expect(
      container.querySelector('[data-testid="inbox-newsletter-edition-banner"]'),
    ).not.toBeNull();
    expect(
      (container.querySelector("#inbox-search-input") as HTMLInputElement).value,
    ).toBe("강변");
    expect(
      container
        .querySelector('[data-testid="inbox-hot-only-chip"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      container.querySelector('[data-testid="inbox-list-visible-count"]')
        ?.textContent,
    ).toBe("표시 0건");

    // 3) Simulate Browser Forward (Entry 0 -> Entry 1: filter=all) via popstate
    await act(async () => {
      h.historyIndex = 1;
      h.searchParamsStr = h.historyStack[1];
      window.history.replaceState(
        null,
        "",
        `/broker/w/inbox?${h.historyStack[1]}`,
      );
      window.dispatchEvent(new PopStateEvent("popstate"));
      h.onNavigate?.();
    });

    expect(h.searchParamsStr).toBe("filter=all");
    expect(
      container.querySelector('[data-testid="inbox-newsletter-edition-banner"]'),
    ).toBeNull();
    expect(
      (container.querySelector("#inbox-search-input") as HTMLInputElement).value,
    ).toBe("");
    expect(
      container
        .querySelector('[data-testid="inbox-filter-chip-all"]')
        ?.getAttribute("aria-selected"),
    ).toBe("true");
    expect(
      container.querySelector('[data-testid="inbox-list-visible-count"]')
        ?.textContent,
    ).toBe("표시 6건");
  });

  it("C11-3: 전체 구독 고객 보기는 newsletter 범위를 유지하고, 문의 0건 매물 진입은 발송창을 숨기며 일반 전체와 혼동하지 않는다", async () => {
    const anonFive = makeFiveAnonymousViewThreads();
    const subA = makeNamedThread({
      id: "sub_alpha",
      clientName: "구독 고객 가",
      buildingId: "",
      buildingTitle: "뉴스레터 구독 고객",
      newsletterSubscribed: true,
    });
    const subB = makeNamedThread({
      id: "sub_beta",
      clientName: "구독 고객 나",
      buildingId: "",
      buildingTitle: "뉴스레터 구독 고객",
      newsletterSubscribed: true,
    });
    const nonSubRegistered = makeNamedThread({
      id: "custom_nonsub",
      clientName: "비구독 일반고객",
      buildingId: "b-A",
      buildingTitle: "가상 강변빌딩",
      newsletterSubscribed: false,
    });

    // Link 1: '전체 구독 고객 보기' from 0-reader edition -> keeps filter=newsletter (2 subscribers only)
    initLocation("filter=newsletter&editionId=ed-2026-12&editionLabel=12월호");
    await renderReactiveInbox([subA, subB, nonSubRegistered, ...anonFive]);

    await act(async () => {
      (
        container.querySelector(
          '[data-testid="inbox-show-all-subscribers-btn"]',
        ) as HTMLButtonElement
      ).click();
    });

    expect(h.searchParamsStr).toBe("filter=newsletter");
    expect(
      container.querySelector('[data-testid="inbox-newsletter-edition-banner"]'),
    ).toBeNull();
    expect(
      container.querySelector('[data-testid="inbox-list-visible-count"]')
        ?.textContent,
    ).toBe("표시 2건");
    expect(
      container.querySelector('[data-testid="inbox-thread-row-sub_alpha"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-testid="inbox-thread-row-sub_beta"]'),
    ).not.toBeNull();
    // Non-subscriber and anonymous views MUST NOT leak into newsletter filter
    expect(
      container.querySelector('[data-testid="inbox-thread-row-custom_nonsub"]'),
    ).toBeNull();
    expect(
      container.querySelectorAll(
        '[data-testid^="inbox-thread-row-view_"][data-list-row="simple"]',
      ),
    ).toHaveLength(0);
    // Expanding subscriber scope must NOT auto-open reply composer
    expect(
      container.querySelector('[data-testid="inbox-outbound-channel-bar"]'),
    ).toBeNull();

    // Link 2: 0-inquiry building (?buildingId=b-C&intent=inquiries) -> hides outbound composer
    act(() => root.unmount());
    container.remove();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    initLocation("buildingId=b-C&intent=inquiries");
    await renderReactiveInbox([subA, nonSubRegistered, ...anonFive]);

    expect(
      container.querySelector('[data-testid="inbox-building-context-title"]')
        ?.textContent,
    ).toContain("가상 C빌딩 문의");
    expect(
      container.querySelector('[data-testid="inbox-filtered-empty-state"]')
        ?.textContent,
    ).toContain("이 매물에 접수된 문의가 없습니다");
    expect(
      container.querySelector('[data-testid="inbox-outbound-channel-bar"]'),
    ).toBeNull();
    expect(container.textContent).not.toContain("비구독 일반고객");
  });

  it("C11-4 (X06 · X08): 익명 항목에는 개인별 잠금·발송이 노출되지 않으며, 승인 대기 전환 시 대상·자료·권한이 모두 일치할 때만 승인·차감된다", async () => {
    const anonView = makeFiveAnonymousViewThreads()[0]; // view_b-A_anon_fp1

    const pendingMissingMaterial = makeNamedThread({
      id: "req_no_im",
      clientName: "자료미생성 요청자",
      buildingId: "b-B",
      buildingTitle: "가상 도화빌딩",
      status: "pending_gate",
      gateStatus: "pending",
      hasIm: false, // IM material NOT generated -> must block approval!
      cleanMessage: "도화빌딩 상세 제안서 요청합니다.",
    });

    const pendingMismatchedTarget = makeNamedThread({
      id: "req_bad_target",
      clientName: "대상불일치 요청자",
      buildingId: "b-C",
      buildingTitle: "가상 C빌딩",
      status: "pending_gate",
      gateStatus: "pending",
      hasIm: true,
      // Inquiry record points to b-D, mismatching b-C
      inquiryRecords: [
        {
          id: "inq-mismatch-1",
          kind: "gate_request",
          status: "submitted",
          buildingId: "b-D",
        },
      ],
    });

    const pendingNoPermission = makeNamedThread({
      id: "req_foreign_owner",
      clientName: "타계정매물 요청자",
      buildingId: "b-F",
      buildingTitle: "가상 F빌딩",
      status: "pending_gate",
      gateStatus: "pending",
      hasIm: true,
    });

    const pendingValid = makeNamedThread({
      id: "req_valid_gap",
      clientName: "가상 매수인 갑",
      buildingId: "b-A",
      buildingTitle: "가상 강변빌딩",
      status: "pending_gate",
      gateStatus: "pending",
      hasIm: true,
      cleanMessage: "가상 강변빌딩 임대 현황 및 상세 제안서 요청합니다.",
    });

    const actionCalls: Array<Record<string, unknown>> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/api/broker/inbox/actions") && init?.method === "POST") {
        const body = JSON.parse(String(init.body || "{}")) as Record<
          string,
          unknown
        >;
        actionCalls.push(body);
        if (
          body.action === "approve_gate" &&
          body.threadId === "req_foreign_owner"
        ) {
          return new Response(
            JSON.stringify({
              ok: false,
              error: "다른 중개인의 매물에 대한 권한이 없습니다.",
            }),
            { status: 403 },
          );
        }
        if (body.action === "approve_gate" && body.threadId === "req_valid_gap") {
          return new Response(
            JSON.stringify({
              ok: true,
              shareToken: "tok-sim-gap-1",
              shareUrl: "/im-lite/b-A?token=tok-sim-gap-1",
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, threads: [] }), {
        status: 200,
      });
    });

    initLocation("filter=all");
    await renderReactiveInbox([
      anonView,
      pendingMissingMaterial,
      pendingMismatchedTarget,
      pendingNoPermission,
      pendingValid,
    ]);

    // Anonymous item is NOT counted in pending requests (4 pending requests, 1 anonymous view)
    expect(
      container.querySelector('[data-testid="inbox-todo-summary-filter-btn"]')
        ?.textContent,
    ).toContain("상세자료 요청 4건");

    // 1) Open the anonymous item first
    await act(async () => {
      (
        container.querySelector(
          `[data-testid="inbox-thread-row-${anonView.id}"]`,
        ) as HTMLElement
      ).click();
    });

    // Anonymous item MUST NOT expose personal send controls or active individual lock controls
    expect(
      container.querySelector('[data-testid="inbox-anon-no-outbound-card"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-testid="inbox-outbound-channel-bar"]'),
    ).toBeNull();
    expect(
      container.querySelector('[data-testid="inbox-copy-bundle-btn"]'),
    ).toBeNull();
    expect(
      container.querySelector('[data-testid="inbox-send-email-btn"]'),
    ).toBeNull();
    expect(
      container.querySelector('[data-testid="inbox-send-alimtalk-btn"]'),
    ).toBeNull();
    expect(
      container.querySelector('[data-testid="approve-gate-primary-btn"]'),
    ).toBeNull();
    const lockTriggerBtn = container.querySelector(
      '[data-testid="lock-share-link-trigger-btn"]',
    ) as HTMLButtonElement;
    expect(lockTriggerBtn.disabled).toBe(true);
    const toggleNlBtn = container.querySelector(
      '[data-testid="toggle-newsletter-btn"]',
    ) as HTMLButtonElement;
    expect(toggleNlBtn.disabled).toBe(true);

    // 2) Switch from anonymous item -> pending request WITHOUT IM material (hasIm: false)
    await act(async () => {
      (
        container.querySelector(
          '[data-testid="inbox-thread-row-req_no_im"]',
        ) as HTMLElement
      ).click();
    });
    const noImApproveBtn = container.querySelector(
      '[data-testid="approve-gate-primary-btn"]',
    ) as HTMLButtonElement;
    expect(noImApproveBtn.disabled).toBe(true);
    expect(
      (
        container.querySelector(
          '[data-testid="inbox-primary-action-cta"]',
        ) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      container.querySelector('[data-testid="inbox-pending-approval-guard"]')
        ?.textContent,
    ).toContain("제안서(IM) 자료가 준비되지 않아");

    // 3) Switch to pending request with MISMATCHED target/inquiry record
    await act(async () => {
      (
        container.querySelector(
          '[data-testid="inbox-thread-row-req_bad_target"]',
        ) as HTMLElement
      ).click();
    });
    const badTargetApproveBtn = container.querySelector(
      '[data-testid="approve-gate-primary-btn"]',
    ) as HTMLButtonElement;
    expect(badTargetApproveBtn.disabled).toBe(true);
    expect(
      container.querySelector('[data-testid="inbox-pending-approval-guard"]')
        ?.textContent,
    ).toContain("일치하지 않아");

    // 4) Switch to pending request where server ownership/permission check rejects (403)
    await act(async () => {
      (
        container.querySelector(
          '[data-testid="inbox-thread-row-req_foreign_owner"]',
        ) as HTMLElement
      ).click();
    });
    const foreignApproveBtn = container.querySelector(
      '[data-testid="approve-gate-primary-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      foreignApproveBtn.click();
    });
    const foreignConfirmBtn = container.querySelector(
      '[data-testid="approve-grace-now-btn"]',
    ) as HTMLButtonElement | null;
    if (foreignConfirmBtn) {
      await act(async () => {
        foreignConfirmBtn.click();
      });
    }
    // Server rejected 403 -> pendingCount MUST remain 4 and button immediately locks with permission guard!
    expect(
      container.querySelector('[data-testid="inbox-todo-summary-filter-btn"]')
        ?.textContent,
    ).toContain("상세자료 요청 4건");
    expect(
      (
        container.querySelector(
          '[data-testid="approve-gate-primary-btn"]',
        ) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      container.querySelector('[data-testid="inbox-pending-approval-guard"]')
        ?.textContent,
    ).toContain("권한");

    // 5) Switch to valid matching pending request (갑 · b-A · hasIm:true · broker owns b-A)
    await act(async () => {
      (
        container.querySelector(
          '[data-testid="inbox-thread-row-req_valid_gap"]',
        ) as HTMLElement
      ).click();
    });
    const validApproveBtn = container.querySelector(
      '[data-testid="approve-gate-primary-btn"]',
    ) as HTMLButtonElement;
    expect(validApproveBtn.disabled).toBe(false);
    await act(async () => {
      validApproveBtn.click();
    });
    const validConfirmBtn = container.querySelector(
      '[data-testid="approve-grace-now-btn"]',
    ) as HTMLButtonElement | null;
    if (validConfirmBtn) {
      await act(async () => {
        validConfirmBtn.click();
      });
    }

    // Pending count decrements by exactly 1 (4 -> 3) after server 200 confirmation, and honest non-delivery link card shows
    expect(
      actionCalls.filter(
        (c) => c.action === "approve_gate" && c.threadId === "req_valid_gap",
      ),
    ).toHaveLength(1);
    expect(
      container.querySelector('[data-testid="inbox-todo-summary-filter-btn"]')
        ?.textContent,
    ).toContain("상세자료 요청 3건");
    expect(
      container.querySelector('[data-testid="inbox-approved-share-url"]')
        ?.textContent,
    ).toContain("/im-lite/b-A?token=tok-sim-gap-1");
  });

  it("UX-11 Guardrails: 수정된 Inbox 3개 파일에 방향 지시어, 14px 미만 클래스, 금지 배경색, 금지 어휘가 0건이다", () => {
    const ownedInboxFiles = [
      "src/app/(broker)/broker/w/inbox/page.tsx",
      "src/app/(broker)/broker/w/inbox/_components/InboxListColumn.tsx",
      "src/app/(broker)/broker/w/inbox/_components/InboxEditorColumn.tsx",
    ];
    for (const rel of ownedInboxFiles) {
      const src = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
      expect(src, `${rel} directional copy`).not.toMatch(/왼쪽|오른쪽|좌측|우측/);
      expect(src, `${rel} <14px class`).not.toMatch(
        /\btext-(?:xs|\[(?:[0-9]|1[0-3])px\])\b/,
      );
      expect(src, `${rel} bg-[#0F172A]`).not.toMatch(/bg-\[#0[fF]172[aA]\]/);
      expect(src, `${rel} bg-purple-*`).not.toMatch(/\bbg-purple-/);
      const bannedHits = BANNED_UI_TERMS.filter((b) => b.term.test(src)).map(
        (b) => b.term.source,
      );
      expect(bannedHits, `${rel} banned terms`).toEqual([]);
    }
  });
});
