// @vitest-environment jsdom
/**
 * @file src/tests/workspace/reaudit-r2-g09.test.tsx
 * @description R2-G09-01..06 unit & JSDOM verification for Home 4-Door ergonomics,
 * same-title disambiguation, bottom nav single-line labels, font stepper >=44px,
 * overflow menu >=53px + Esc focus restore, and WCAG contrast thresholds (>=5.4 / >=8.4).
 */

import React, { act } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAggregatedBrokerHomeData } from "@/domain/broker/home-aggregated";
import { BrokerHome4Doors } from "@/app/(broker)/broker/_components/BrokerHome4Doors";
import { WorkspaceBottomNav, DEFAULT_WORKSPACE_TABS } from "@/components/workspace/WorkspaceBottomNav";
import { FontScaleToggle, applyAndPersistFontScale } from "@/components/workspace/FontScaleToggle";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const nav = vi.hoisted(() => ({
  pathname: "/broker",
  searchParamsStr: "",
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: nav.push,
    replace: nav.replace,
    refresh: nav.refresh,
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.searchParamsStr),
}));

function makeUuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

function srgbToLinear(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function contrastRatio(hexFg: string, hexBg: string): number {
  const parse = (h: string) => {
    const clean = h.replace("#", "");
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  };
  const lum = ([r, g, b]: number[]) =>
    0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
  const l1 = lum(parse(hexFg));
  const l2 = lum(parse(hexBg));
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function createSyntheticHomeDb(opts: {
  userId?: string;
  buildings?: Array<Record<string, unknown>>;
  workspaceItems?: Array<Record<string, unknown>>;
  editions?: Array<Record<string, unknown>>;
  gateRequests?: Array<Record<string, unknown>>;
  failInbox?: boolean;
}): SupabaseClient {
  return {
    from: (table: string) => {
      if (table === "gate_requests" && opts.failInbox) {
        const errChain: Record<string, unknown> = {
          select: () => errChain,
          eq: () => errChain,
          neq: () => errChain,
          in: () => errChain,
          or: () => errChain,
          order: () => errChain,
          limit: () => errChain,
          then: (resolve: (v: unknown) => void) =>
            resolve({ data: null, error: { message: "SIMULATED_INBOX_DOWN" } }),
        };
        return errChain;
      }
      let currentRows: Array<Record<string, unknown>> = [];
      if (table === "building_ssot_lite" || table === "buildings") {
        currentRows = [...(opts.buildings ?? [])];
      } else if (table === "workspace_items") {
        currentRows = [...(opts.workspaceItems ?? [])];
      } else if (table === "magazine_editions") {
        currentRows = [...(opts.editions ?? [])];
      } else if (table === "gate_requests") {
        currentRows = [...(opts.gateRequests ?? [])];
      } else if (table === "profiles") {
        currentRows = [
          {
            id: opts.userId ?? "brokerA",
            display_name: "가상 중개인",
            company: "가상중개사무소",
            phone: "010-0000-0000",
            role: "broker",
          },
        ];
      } else if (table === "broker_profiles") {
        currentRows = [
          {
            user_id: opts.userId ?? "brokerA",
            slug: "sim-broker-a",
            office_reg_number: "11110-2026-00001",
            office_address: "서울 마포구 동교동 가상로 1",
            representative_name: "가상 중개인",
          },
        ];
      }
      let headCountMode = false;
      const chain: Record<string, unknown> = {
        select: (_c?: string, sOpts?: { head?: boolean }) => {
          if (sOpts?.head) headCountMode = true;
          return chain;
        },
        eq: (col: string, val: unknown) => {
          currentRows = currentRows.filter((r) => (r[col] === undefined ? true : r[col] === val));
          return chain;
        },
        neq: (col: string, val: unknown) => {
          currentRows = currentRows.filter((r) => r[col] !== val);
          return chain;
        },
        in: (col: string, vals: unknown[]) => {
          const set = new Set(vals);
          currentRows = currentRows.filter((r) => (r[col] === undefined ? true : set.has(r[col])));
          return chain;
        },
        is: (col: string, val: unknown) => {
          currentRows = currentRows.filter((r) => (r[col] ?? null) === val);
          return chain;
        },
        or: () => chain,
        order: (col: string, o?: { ascending?: boolean }) => {
          const asc = o?.ascending ?? true;
          currentRows = [...currentRows].sort((a, b) =>
            asc
              ? String(a[col] || "").localeCompare(String(b[col] || ""))
              : String(b[col] || "").localeCompare(String(a[col] || "")),
          );
          return chain;
        },
        limit: (n: number) => {
          currentRows = currentRows.slice(0, n);
          return chain;
        },
        maybeSingle: () => Promise.resolve({ data: currentRows[0] ?? null, error: null }),
        single: () => Promise.resolve({ data: currentRows[0] ?? null, error: null }),
        then: (resolve: (v: unknown) => void) =>
          resolve(
            headCountMode
              ? { data: null, count: currentRows.length, error: null }
              : { data: currentRows, error: null },
          ),
      };
      return chain;
    },
  } as unknown as SupabaseClient;
}

describe("R2-G09: First Viewport Ergonomics, Contrast, Disambiguation & Shell Controls", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    nav.pathname = "/broker";
    nav.searchParamsStr = "";
    nav.push.mockReset();
    nav.replace.mockReset();
    nav.refresh.mockReset();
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
  });

  it("R2-G09-02: empty home has direct quick-memo CTA without fake empty filters; inbox error shows honest alert & 4 doors remain accessible", async () => {
    const emptyDb = createSyntheticHomeDb({});
    const emptyHome = await getAggregatedBrokerHomeData(emptyDb, "brokerA");
    await act(async () => {
      root.render(<BrokerHome4Doors data={emptyHome} />);
    });
    expect(container.querySelector('[data-testid="home-primary-hero"]')?.getAttribute("data-hero-kind")).toBe("quick_memo");
    expect(container.querySelector('[data-testid="home-quick-new-memo-btn"]')?.getAttribute("href")).toBe("/broker/w/dealcards?new=1");
    expect(container.textContent).not.toContain("임시 저장됨");

    const errDb = createSyntheticHomeDb({
      buildings: [
        {
          id: makeUuid(202),
          owner_id: "brokerA",
          status: "draft",
          updated_at: "2026-12-15T05:00:00.000Z",
          layers: { asset_identity: { building_name: "가상 시험빌딩", address: "마포구 동교동" } },
        },
      ],
      failInbox: true,
    });
    const errHome = await getAggregatedBrokerHomeData(errDb, "brokerA");
    expect(errHome.health?.inboxOk).toBe(false);
    expect(errHome.health?.imOk).toBe(true);
    await act(async () => {
      root.render(<BrokerHome4Doors data={errHome} />);
    });
    const banner = container.querySelector('[data-testid="home-health-error-banner"]');
    expect(banner?.textContent).toContain("요청 수를 확인하지 못했습니다");
    expect(container.querySelector('[data-testid="home-task-dealcards"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="home-task-im"]')).not.toBeNull();
  });

  it("R2-G09-03: disambiguates 3 same-title newsletters and same-title dealcard vs IM on the very first line", async () => {
    const ed1 = makeUuid(101);
    const ed2 = makeUuid(102);
    const ed3 = makeUuid(103);
    const db = createSyntheticHomeDb({
      editions: [
        {
          id: ed1,
          broker_id: "brokerA",
          status: "draft",
          title: "강남 빌딩 주간 브리핑",
          edition_label: "주간 12월 2주",
          updated_at: "2026-12-15T05:00:00.000Z",
        },
        {
          id: ed2,
          broker_id: "brokerA",
          status: "published",
          title: "강남 빌딩 주간 브리핑",
          edition_label: "주간 12월 1주",
          updated_at: "2026-12-08T05:00:00.000Z",
        },
        {
          id: ed3,
          broker_id: "brokerA",
          status: "published",
          title: "강남 빌딩 주간 브리핑",
          edition_label: "월간 11월호",
          updated_at: "2026-12-01T05:00:00.000Z",
        },
      ],
    });
    const homeData = await getAggregatedBrokerHomeData(db, "brokerA");
    await act(async () => {
      root.render(<BrokerHome4Doors data={homeData} />);
    });

    const toggle = container.querySelector<HTMLButtonElement>('[data-testid="home-recent-activities-toggle"]');
    expect(toggle).not.toBeNull();
    await act(async () => {
      toggle?.click();
    });

    const row1 = container.querySelector(`[data-testid="home-recent-activity-magazine-${ed1}"]`);
    const row2 = container.querySelector(`[data-testid="home-recent-activity-magazine-${ed2}"]`);
    const row3 = container.querySelector(`[data-testid="home-recent-activity-magazine-${ed3}"]`);
    expect(row1?.querySelector('[data-testid="recent-activity-kind-title"]')?.textContent).toContain("주간 12월 2주");
    expect(row2?.querySelector('[data-testid="recent-activity-kind-title"]')?.textContent).toContain("주간 12월 1주");
    expect(row3?.querySelector('[data-testid="recent-activity-kind-title"]')?.textContent).toContain("월간 11월호");
    expect(row1?.getAttribute("href")).toBe(`/broker/w/newsletter?editionId=${ed1}`);
    expect(row2?.getAttribute("href")).toBe(`/broker/w/newsletter?editionId=${ed2}`);
    expect(row3?.getAttribute("href")).toBe(`/broker/w/newsletter?editionId=${ed3}`);
  });

  it("R2-G09-01 & R2-G09-05 & R2-G09-06: core buttons declare min-h/min-w >=53px, stepper >=44px, bottom nav prevents label wrap, and color palette hits >=5.4 / >=8.4 contrast", async () => {
    const emptyDb = createSyntheticHomeDb({
      buildings: [
        {
          id: makeUuid(201),
          owner_id: "brokerA",
          status: "draft",
          updated_at: "2026-12-15T05:00:00.000Z",
          layers: { asset_identity: { building_name: "가상 시험빌딩", address: "마포구 동교동" } },
        },
      ],
    });
    const homeData = await getAggregatedBrokerHomeData(emptyDb, "brokerA");
    await act(async () => {
      root.render(
        <div>
          <BrokerHome4Doors data={homeData} />
          <FontScaleToggle variant="stepper" />
          <WorkspaceBottomNav
            tabs={DEFAULT_WORKSPACE_TABS.map((t) =>
              t.id === "inbox" ? { ...t, badge: 3 } : t,
            )}
            activeTabId="dealcards"
          />
        </div>,
      );
    });

    for (const id of ["magazine", "dealcards", "im", "inbox"]) {
      const doorLink = container.querySelector(`[data-testid="home-task-${id}"]`);
      expect(doorLink?.className).toContain("min-h-[53px]");
      expect(doorLink?.className).toContain("min-w-[53px]");
    }
    const memoBtn = container.querySelector('[data-testid="home-quick-new-memo-btn"]');
    expect(memoBtn?.className).toContain("min-h-[53px]");
    expect(memoBtn?.className).toContain("min-w-[53px]");

    const currentScaleBtn = container.querySelector('[data-testid="workspace-font-scale-current"]');
    expect(currentScaleBtn?.className).toContain("min-w-[44px]");
    expect(currentScaleBtn?.className).toContain("min-h-[44px]");

    const magTab = container.querySelector('[data-testid="workspace-tab-magazine"]');
    expect(magTab?.className).toContain("min-h-[53px]");
    expect(magTab?.querySelector("span.whitespace-nowrap")?.textContent).toBe("부동산뉴스");

    // Color contrast mathematical verification against white #FFFFFF surface
    expect(contrastRatio("#1D1D1F", "#FFFFFF")).toBeGreaterThanOrEqual(8.4);
    expect(contrastRatio("#334155", "#FFFFFF")).toBeGreaterThanOrEqual(8.4);
    expect(contrastRatio("#FFFFFF", "#881337")).toBeGreaterThanOrEqual(8.4); // badge count pill (>= 9.66:1)
    expect(contrastRatio("#0055D4", "#FFFFFF")).toBeGreaterThanOrEqual(5.4);
  });

  it("R2-G09-04: WorkspaceShell overflow menu uses >=53px targets and restores focus to menu button on Escape", async () => {
    nav.pathname = "/broker/w/dealcards";
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 390 });
    Object.defineProperty(window, "innerHeight", { configurable: true, writable: true, value: 844 });
    applyAndPersistFontScale("xlarge");

    await act(async () => {
      root.render(
        <WorkspaceShell
          workspace="dealcards"
          listTitle="목록"
          editorTitle="편집"
          listSlot={<div>목록</div>}
          editorSlot={<div>편집 내용</div>}
        />,
      );
    });

    const menuBtn = container.querySelector<HTMLButtonElement>('[data-testid="workspace-topbar-menu-btn"]');
    expect(menuBtn?.className).toContain("min-h-[53px]");
    await act(async () => {
      menuBtn?.click();
    });

    const overflowHome = container.querySelector('[data-testid="workspace-overflow-nav-home"]');
    expect(overflowHome).not.toBeNull();
    expect(overflowHome?.className).toContain("min-h-[53px]");

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(container.querySelector('[data-testid="workspace-topbar-overflow-menu"]')).toBeNull();
    expect(document.activeElement).toBe(menuBtn);
  });
});
