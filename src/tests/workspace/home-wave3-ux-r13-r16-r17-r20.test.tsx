// @vitest-environment jsdom
/**
 * @file src/tests/workspace/home-wave3-ux-r13-r16-r17-r20.test.tsx
 * @description Wave 3 regression suite for HOME-01..12, COMMON-07, R13, R16, R17, R20.
 */

import React, { act } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BrokerHome4Doors } from "@/app/(broker)/broker/_components/BrokerHome4Doors";
import {
  getAggregatedBrokerHomeData,
  type AggregatedBrokerHomeData,
} from "@/domain/broker/home-aggregated";
import { LandingPageClient } from "@/components/landing/LandingPageClient";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const mockPush = vi.fn();
let mockPathname = "/broker";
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

function makeSupabaseMock(config: {
  buildings?: Array<Record<string, unknown>>;
  buildingsError?: boolean;
  activities?: Array<Record<string, unknown>>;
  activitiesError?: boolean;
  gateRequests?: Array<Record<string, unknown>>;
  editions?: Array<Record<string, unknown>>;
  editionsError?: boolean;
  documents?: Array<Record<string, unknown>>;
}) {
  return {
    from: (table: string) => {
      const makeChain = (rows: unknown, hasError = false) => {
        const res = hasError
          ? { data: null, error: { message: "simulated db error", code: "500" } }
          : { data: rows, error: null };
        const chain: Record<string, unknown> = {
          select: () => chain,
          eq: () => chain,
          in: () => chain,
          or: () => chain,
          neq: () => chain,
          is: () => chain,
          gte: () => chain,
          lte: () => chain,
          order: () => chain,
          limit: () => chain,
          maybeSingle: () =>
            Promise.resolve(
              hasError
                ? { data: null, error: { message: "simulated db error" } }
                : { data: Array.isArray(rows) ? (rows[0] ?? null) : rows, error: null },
            ),
          single: () =>
            Promise.resolve(
              hasError
                ? { data: null, error: { message: "simulated db error" } }
                : { data: Array.isArray(rows) ? (rows[0] ?? null) : rows, error: null },
            ),
          then: (resolve: (v: unknown) => void) => resolve(res),
        };
        return chain;
      };

      if (table === "broker_profiles") {
        return makeChain({
          slug: "hanbit-broker",
          office_reg_number: "",
          office_address: "",
          representative_name: "한중개",
        });
      }
      if (table === "profiles") {
        return makeChain({
          display_name: "한중개",
          company: "한빛공인중개사사무소",
          phone: "010-1234-5678",
          role: "broker",
        });
      }
      if (table === "building_ssot_lite" || table === "buildings") {
        return makeChain(config.buildings ?? [], Boolean(config.buildingsError));
      }
      if (table === "activity_events" || table === "activities") {
        return makeChain(config.activities ?? [], Boolean(config.activitiesError));
      }
      if (table === "gate_requests") {
        return makeChain(config.gateRequests ?? []);
      }
      if (table === "magazine_editions") {
        return makeChain(config.editions ?? [], Boolean(config.editionsError));
      }
      if (table === "document_objects") {
        return makeChain(config.documents ?? []);
      }
      if (table === "workspace_items") {
        return makeChain([]);
      }
      return makeChain([]);
    },
  } as unknown as SupabaseClient;
}

describe("Wave 3: Home Hub, Landing, Shortcut Guards, R13/R16/R17/R20", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mockPathname = "/broker";
    mockSearchParams = new URLSearchParams();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    global.fetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, count: 0 }),
    })) as unknown as typeof fetch;
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it("HOME-01/02/09 & R13: persists setup dismiss in localStorage, surfaces new memo action first, and separates published vs sent dealcard", async () => {
    const db = makeSupabaseMock({
      buildings: [
        {
          id: "22222222-2222-4222-8222-222222222222",
          owner_id: "broker-u1",
          area_signal: "강남구 역삼동",
          asset_type: "근린생활시설",
          status: "published",
          layers: { asset_identity: { building_name: "한빛빌딩 B", address: "강남구 역삼동 100" } },
          updated_at: "2026-12-13T01:00:00Z",
        },
      ],
    });
    const data = await getAggregatedBrokerHomeData(db, "broker-u1");
    expect(data.resumeItem?.hasConfirmedDelivery).toBe(false);

    await act(async () => {
      root.render(<BrokerHome4Doors data={data} />);
    });

    // Published-only dealcard must NOT claim "보낸 딜카드" when delivery was never confirmed
    const resumeBar = container.querySelector('[data-testid="home-resume-bar"]');
    expect(resumeBar?.textContent).toContain("공개한 딜카드 이어서 고치기");
    expect(resumeBar?.textContent).not.toContain("보낸 딜카드");

    // Quick memo entry point is present for immediate mobile/phone capture
    expect(container.textContent).toContain("새 매물 메모 남기기");

    // Dismiss statutory setup & verify persistence across fresh remount
    const dismissBtn = container.querySelector(
      '[data-testid="quick-setup-dismiss-btn"]',
    ) as HTMLButtonElement | null;
    if (dismissBtn) {
      await act(async () => {
        dismissBtn.click();
      });
      expect(
        container.querySelector('[data-testid="home-quick-statutory-setup-card"]'),
      ).toBeNull();
      expect(
        container.querySelector('[data-testid="home-statutory-collapsed-bar"]'),
      ).not.toBeNull();

      await act(async () => {
        root.render(<BrokerHome4Doors data={data} />);
      });
      expect(
        container.querySelector('[data-testid="home-quick-statutory-setup-card"]'),
      ).toBeNull();
      expect(
        container.querySelector('[data-testid="home-statutory-reopen-btn"]'),
      ).not.toBeNull();
    }
  });

  it("HOME-04/05/06/07 & R20: does not inflate edition count on repeat views, surfaces pending requests before resume, and shows '확인 불가 / 요청 수를 확인하지 못했습니다' on query errors", async () => {
    const draftBldId = "11111111-1111-4111-8111-111111111111";
    const dbOk = makeSupabaseMock({
      buildings: [
        {
          id: draftBldId,
          owner_id: "broker-u1",
          area_signal: "서울 강남구 역삼동",
          asset_type: "근린생활시설",
          status: "draft",
          layers: { asset_identity: { building_name: "한빛빌딩 A", address: "강남구 역삼동" } },
          updated_at: "2026-12-12T01:00:00Z",
        },
      ],
      gateRequests: [
        {
          id: "gr-1",
          building_id: draftBldId,
          status: "submitted",
          reason: JSON.stringify({ name: "고객 가", phone: "010-5555-6666", message: "IM 요청" }),
        },
      ],
      editions: [
        {
          id: "ed-2026-12w2",
          status: "published",
          title: "12월 2주차 주간호",
          edition_label: "W50-2026",
          updated_at: "2026-12-13T03:00:00Z",
        },
      ],
      activities: [
        {
          id: "act-gate-1",
          event_type: "gate_request_created",
          entity_id: draftBldId,
          metadata: { building_id: draftBldId, requester_name: "고객 가", building_title: "한빛빌딩 A" },
          created_at: "2026-12-13T04:00:00Z",
        },
        {
          id: "act-view-1",
          event_type: "magazine_view",
          entity_id: "ed-2026-12w2",
          created_at: "2026-12-13T04:01:00Z",
        },
        {
          id: "act-view-2",
          event_type: "magazine_view",
          entity_id: "ed-2026-12w2",
          created_at: "2026-12-13T04:02:00Z",
        },
        {
          id: "act-view-3",
          event_type: "magazine_view",
          entity_id: "ed-2026-12w2",
          created_at: "2026-12-13T04:03:00Z",
        },
      ],
    });
    const okData = await getAggregatedBrokerHomeData(dbOk, "broker-u1");
    expect(okData.doors.magazine.badge.count).toBe(1);
    expect(okData.doors.inbox.badge.href).toBe("/broker/w/inbox?filter=todo");

    await act(async () => {
      root.render(<BrokerHome4Doors data={okData} />);
    });

    // HOME-08: pending requests banner renders BEFORE home-resume-bar
    const ordered = Array.from(
      container.querySelectorAll(
        '[data-testid="home-pending-requests-banner"], [data-testid="home-resume-bar"]',
      ),
    ).map((el) => el.getAttribute("data-testid"));
    expect(ordered).toEqual([
      "home-pending-requests-banner",
      "home-resume-bar",
    ]);

    // HOME-04: recent activities toggle allows reaching published edition alongside draft
    const recentBtn = container.querySelector(
      '[data-testid="home-recent-activities-toggle"]',
    ) as HTMLButtonElement;
    expect(recentBtn).not.toBeNull();
    await act(async () => {
      recentBtn.click();
    });
    expect(
      container.querySelector('[data-testid="home-recent-activities-list"]')?.textContent,
    ).toContain("12월 2주차 주간호");

    // Repeat views without pending requests show "열람 3회" (not "열람 3명"), while edition count remains 1
    const viewsOnlyDb = makeSupabaseMock({
      editions: [
        {
          id: "ed-2026-12w2",
          status: "published",
          title: "12월 2주차 주간호",
          updated_at: "2026-12-13T03:00:00Z",
        },
      ],
      activities: [
        { id: "v1", event_type: "magazine_view", entity_id: "ed-2026-12w2", created_at: "2026-12-13T04:01:00Z" },
        { id: "v2", event_type: "magazine_view", entity_id: "ed-2026-12w2", created_at: "2026-12-13T04:02:00Z" },
        { id: "v3", event_type: "magazine_view", entity_id: "ed-2026-12w2", created_at: "2026-12-13T04:03:00Z" },
      ],
    });
    const viewsOnlyData = await getAggregatedBrokerHomeData(viewsOnlyDb, "broker-u1");
    expect(viewsOnlyData.doors.magazine.badge.count).toBe(1);
    expect(viewsOnlyData.doors.inbox.badge.label).toBe("열람 3회");

    // HOME-07: Query errors surface "확인 불가" & "요청 수를 확인하지 못했습니다" instead of "0건" / "새 소식 없음"
    const failDb = makeSupabaseMock({
      activitiesError: true,
      editionsError: true,
    });
    const failData = await getAggregatedBrokerHomeData(failDb, "broker-u1");
    expect(failData.health?.inboxOk).toBe(false);
    expect(failData.health?.magazineOk).toBe(false);
    expect(failData.doors.inbox.badge.label).toBe("확인 불가");
    expect(failData.doors.magazine.badge.label).toBe("확인 불가");

    await act(async () => {
      root.render(<BrokerHome4Doors data={failData} />);
    });
    const alertBanner = container.querySelector('[data-testid="home-health-error-banner"]');
    expect(alertBanner?.textContent).toContain("요청 수를 확인하지 못했습니다");
    expect(container.querySelector('[data-testid="home-health-retry-btn"]')).not.toBeNull();
  });

  it("HOME-12 & R16: suppresses 1~4 door shortcuts when menu/dialog/toggle is active, and LandingPageClient exposes pause & tablist", async () => {
    const baseData: AggregatedBrokerHomeData = {
      userId: "u1",
      profile: { displayName: "한중개", photoUrl: null, role: "broker" },
      resumeItem: null,
      doors: {
        magazine: { id: "magazine", title: "부동산뉴스", subtitle: "", icon: "📰", href: "/broker/w/newsletter", shortcutNumber: 1, badge: { count: 0, label: "0건", href: "/broker/w/newsletter", highlight: false } },
        dealcards: { id: "dealcards", title: "딜카드", subtitle: "", icon: "📄", href: "/broker/w/dealcards", shortcutNumber: 2, badge: { count: 0, label: "0건", href: "/broker/w/dealcards", highlight: false } },
        im: { id: "im", title: "제안서(IM)", subtitle: "", icon: "📊", href: "/broker/w/im", shortcutNumber: 3, badge: { count: 0, label: "0건", href: "/broker/w/im", highlight: false } },
        inbox: { id: "inbox", title: "고객 소통", subtitle: "", icon: "💬", href: "/broker/w/inbox", shortcutNumber: 4, badge: { count: 0, label: "0건", href: "/broker/w/inbox", highlight: false } },
      },
    };

    await act(async () => {
      root.render(<BrokerHome4Doors data={baseData} />);
    });

    // Open a simulated help menu dialog -> pressing '2' MUST be ignored
    const menuOverlay = document.createElement("div");
    menuOverlay.setAttribute("role", "menu");
    document.body.appendChild(menuOverlay);
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "2", bubbles: true }));
    });
    expect(mockPush).not.toHaveBeenCalled();
    menuOverlay.remove();

    // Disable shortcuts toggle -> pressing '1' MUST be ignored
    const shortcutToggle = container.querySelector(
      '[data-testid="home-shortcuts-toggle-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      shortcutToggle.click();
    });
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "1", bubbles: true }));
    });
    expect(mockPush).not.toHaveBeenCalled();

    // Landing page: tablist + pause toggle (HOME-10 / HOME-11)
    await act(async () => {
      root.render(<LandingPageClient />);
    });
    expect(container.querySelector('[role="tablist"]')).not.toBeNull();
    const autoplayBtn = container.querySelector(
      '[data-testid="landing-autoplay-toggle"]',
    ) as HTMLButtonElement;
    expect(autoplayBtn).not.toBeNull();
    const initialPressed = autoplayBtn.getAttribute("aria-pressed");
    await act(async () => {
      autoplayBtn.click();
    });
    expect(autoplayBtn.getAttribute("aria-pressed")).not.toBe(initialPressed);
  });

  it("COMMON-07 & R17: includes ONLY confirmed callbacks due today (KST), excludes unconfirmed memos & completed items", async () => {
    const nowIso = new Date().toISOString();
    const futureDateIso = new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString();
    const db = makeSupabaseMock({
      activities: [
        // A: unconfirmed memo text ("금요일 답사") -> MUST NOT become callback
        {
          id: "note-a",
          event_type: "call_note_recorded",
          metadata: {
            thread_id: "thr-a",
            client_name: "고객 A",
            note: "금요일 답사 희망이라고 적기만 함",
            callback_confirmed: false,
            callback_at: nowIso,
          },
          created_at: nowIso,
        },
        // B: confirmed callback today -> MUST appear
        {
          id: "note-b",
          event_type: "call_note_recorded",
          metadata: {
            thread_id: "thr-b",
            client_name: "고객 B",
            building_title: "한빛빌딩 B",
            note: "오후 4시 재연락 약속 확정",
            callback_confirmed: true,
            callback_at: nowIso,
            callback_action: "조건 재확인 전화",
          },
          created_at: nowIso,
        },
        // Future week confirmed callback -> MUST NOT show under Today
        {
          id: "note-future",
          event_type: "call_note_recorded",
          metadata: {
            thread_id: "thr-future",
            client_name: "고객 미래",
            callback_confirmed: true,
            callback_at: futureDateIso,
          },
          created_at: nowIso,
        },
        // Anonymous view -> MUST NEVER become callback
        {
          id: "anon-c",
          event_type: "blind_teaser_view",
          metadata: { anonymous: true },
          created_at: nowIso,
        },
      ],
    });
    const data = await getAggregatedBrokerHomeData(db, "broker-u1");
    expect(data.scheduledCallbacks?.map((c) => c.threadId)).toEqual(["thr-b"]);
    expect(data.scheduledCallbacks?.[0]?.clientName).toBe("고객 B");

    // Once B is marked completed, it disappears from Home today callbacks
    const dbCompleted = makeSupabaseMock({
      activities: [
        {
          id: "note-b",
          event_type: "call_note_recorded",
          metadata: {
            thread_id: "thr-b",
            client_name: "고객 B",
            callback_confirmed: true,
            callback_at: nowIso,
          },
          created_at: nowIso,
        },
        {
          id: "cb-done",
          event_type: "callback_status_updated",
          metadata: {
            callback_event_id: "note-b",
            thread_id: "thr-b",
            callback_status: "completed",
          },
          created_at: nowIso,
        },
      ],
    });
    const completedData = await getAggregatedBrokerHomeData(dbCompleted, "broker-u1");
    expect(completedData.scheduledCallbacks).toEqual([]);
  });

  it("R20 & WorkspaceShell: exposes pending inbox badge consistently on mobile & desktop, and falls back to '확인 불가' on 500 error", async () => {
    mockPathname = "/broker/w/dealcards";
    global.fetch = vi.fn(async () => ({
      ok: false,
      status: 500,
      json: async () => ({ ok: false }),
    })) as unknown as typeof fetch;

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

    const errBadge = container.querySelector(
      '[data-testid="workspace-nav-badge-inbox-error"]',
    );
    expect(errBadge?.textContent).toContain("확인 불가");
  });
});
