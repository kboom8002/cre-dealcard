// @vitest-environment jsdom
import React, { act } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import type { SupabaseClient } from "@supabase/supabase-js";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";
import { getAggregatedBrokerHomeData } from "@/domain/broker/home-aggregated";
import { formatShortIssueSource } from "@/domain/magazine/issue-clustering";
import { formatHumanListTime, toListTime } from "@/lib/workspace/list-date";
import {
  matchesInboxThreadFilter,
  type InboxThreadItem,
} from "@/app/(broker)/broker/w/inbox/_components/inbox-types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => "/broker/w/dealcards",
  useSearchParams: () => new URLSearchParams("buildingId=bld-1&tab=editor"),
}));

function makeThenableQuery(result: { data: unknown; error?: unknown }) {
  const q: Record<string, unknown> = {
    select: () => q,
    eq: () => q,
    neq: () => q,
    in: () => q,
    or: () => q,
    order: () => q,
    limit: () => q,
    maybeSingle: () => Promise.resolve(result),
    then: (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) =>
      Promise.resolve(result).then(onFulfilled, onRejected),
  };
  return q;
}

describe("Phase 2 Wave 2 UI/UX Co-Evolution Regressions", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it("resolves broker slug in getAggregatedBrokerHomeData to query magazine_editions with .in(brokerKeys)", async () => {
    let capturedInArgs: unknown[] | null = null;
    const fakeSupabase = {
      from: (table: string) => {
        if (table === "broker_profiles") {
          return makeThenableQuery({
            data: {
              slug: "broker-kim-slug",
              office_reg_number: "11650-2024-00001",
              office_address: "서울시 마포구",
              representative_name: "김교석",
            },
            error: null,
          });
        }
        if (table === "magazine_editions") {
          const base = makeThenableQuery({
            data: Array.from({ length: 8 }, (_, idx) => ({
              id: `ed-${idx + 1}`,
              status: idx === 0 ? "draft" : "published",
            })),
            error: null,
          });
          base.in = (_col: string, keys: unknown[]) => {
            capturedInArgs = keys;
            return base;
          };
          return base;
        }
        if (table === "profiles") {
          return makeThenableQuery({
            data: { display_name: "김교석", company: "크리딜", phone: "010-1234-5678", role: "broker" },
            error: null,
          });
        }
        return makeThenableQuery({ data: [], error: null });
      },
    } as unknown as SupabaseClient;

    const home = await getAggregatedBrokerHomeData(fakeSupabase, "uid-broker-1");
    expect(capturedInArgs).toEqual(["broker-kim-slug", "uid-broker-1"]);
    expect(home.doors.magazine.badge.count).toBe(8);
    expect(home.doors.magazine.badge.label).toBe("보유 8건");
  });

  it("maps English/code media identifiers to clean Korean labels in formatShortIssueSource", () => {
    expect(formatShortIssueSource({ sources: ["SedailyRE"] })).toBe("서울경제");
    expect(formatShortIssueSource({ sources: ["HankyungRE"] })).toBe("한국경제");
    expect(formatShortIssueSource({ sources: ["mknews"] })).toBe("매일경제");
  });

  it("parses YY-MM-DD HH:mm:ss timestamps cleanly in toListTime and formatHumanListTime", () => {
    const ms = toListTime("26-12-09 12:17:41");
    expect(ms).not.toBeNull();
    const label = formatHumanListTime(
      "26-12-09 12:17:41",
      new Date(2026, 11, 10, 10, 0, 0),
    );
    expect(label).toBe("오후 12:17");
    expect(label).not.toContain("26-12-09");
  });

  it("collapses the left rail initially on desktop when defaultRailCollapsed={true} and toggles cleanly", async () => {
    await act(async () => {
      root.render(
        <WorkspaceShell
          workspace="dealcards"
          listTitle="보유 딜카드"
          editorTitle="딜카드 다듬기"
          previewTitle="고객 화면 미리보기"
          defaultRailCollapsed={true}
          listSlot={<div data-testid="test-list">목록</div>}
          editorSlot={<div data-testid="test-editor">에디터</div>}
          previewSlot={<div data-testid="test-preview">미리보기</div>}
        />,
      );
    });

    const toggleBtn = container.querySelector(
      '[data-testid="workspace-rail-toggle"]',
    ) as HTMLButtonElement | null;
    expect(toggleBtn).not.toBeNull();
    expect(toggleBtn?.getAttribute("aria-expanded")).toBe("false");

    await act(async () => {
      toggleBtn?.click();
    });
    expect(toggleBtn?.getAttribute("aria-expanded")).toBe("true");
  });

  it("enforces strict disjoint Inbox partition between registered/pending clients and anonymous logs", () => {
    const base: Omit<InboxThreadItem, "id" | "clientName" | "clientPhone" | "status" | "openCount"> = {
      clientGrade: "일반",
      buildingTitle: "서교동 빌딩",
      buildingId: "bld-1",
      latestEvent: "열람",
      updatedAt: new Date().toISOString(),
      isRead: true,
      shareToken: "tok",
      events: [],
      budget: "",
      preferredRegion: "",
    };
    const coldAnon: InboxThreadItem = {
      ...base,
      id: "view_ed1_fp1",
      clientName: "익명 열람객",
      clientPhone: "",
      status: "active",
      openCount: 1,
      dwellSeconds: 10,
    };
    const hotAnon: InboxThreadItem = {
      ...base,
      id: "view_ed1_fp2",
      clientName: "익명 열람객",
      clientPhone: "",
      status: "high_interest",
      openCount: 3,
      dwellSeconds: 90,
    };
    const pendingAnon: InboxThreadItem = {
      ...base,
      id: "gate_1",
      clientName: "익명 열람객",
      clientPhone: "",
      status: "pending_gate",
      openCount: 1,
    };
    const contactable: InboxThreadItem = {
      ...base,
      id: "cli_1",
      clientName: "홍대표",
      clientPhone: "010-2222-3333",
      status: "active",
      openCount: 0,
    };

    expect(matchesInboxThreadFilter(coldAnon, "registered", "")).toBe(false);
    expect(matchesInboxThreadFilter(coldAnon, "anonymous", "")).toBe(true);
    expect(matchesInboxThreadFilter(hotAnon, "registered", "")).toBe(false);
    expect(matchesInboxThreadFilter(hotAnon, "anonymous", "")).toBe(true);
    expect(matchesInboxThreadFilter(pendingAnon, "registered", "")).toBe(true);
    expect(matchesInboxThreadFilter(pendingAnon, "anonymous", "")).toBe(false);
    expect(matchesInboxThreadFilter(contactable, "registered", "")).toBe(true);
    expect(matchesInboxThreadFilter(contactable, "anonymous", "")).toBe(false);
  });
});
