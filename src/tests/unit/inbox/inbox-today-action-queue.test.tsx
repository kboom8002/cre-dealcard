// @vitest-environment jsdom
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let mockInboxSearchParams = "";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/broker/w/inbox",
  useSearchParams: () => new URLSearchParams(mockInboxSearchParams),
}));

import {
  buildBrokerActionQueue,
  sortThreadsByActionQueue,
} from "@/domain/inbox/action-queue";
import InboxWorkspacePage, {
  type InboxThreadItem,
} from "@/app/(broker)/broker/w/inbox/page";

function makeThread(patch: Partial<InboxThreadItem> & { id: string }): InboxThreadItem {
  return {
    id: patch.id,
    clientName: patch.clientName ?? "홍길동",
    clientPhone: patch.clientPhone ?? "010-1234-5678",
    clientEmail: patch.clientEmail ?? "client@example.com",
    clientGrade: patch.clientGrade ?? "일반",
    buildingTitle: patch.buildingTitle ?? "역삼 코너 빌딩",
    buildingId: patch.buildingId ?? "11111111-1111-4111-8111-111111111111",
    latestEvent: patch.latestEvent ?? "문의",
    gateStatus: patch.gateStatus ?? "none",
    updatedAt: patch.updatedAt ?? "2026-12-14T08:00:00Z",
    lastActivityAt: patch.lastActivityAt ?? "2026-12-14T08:00:00Z",
    openCount: patch.openCount ?? 0,
    isRead: patch.isRead ?? true,
    status: patch.status ?? "active",
    shareToken: patch.shareToken ?? "tok-1",
    events: patch.events ?? [],
    budget: patch.budget ?? "80억",
    preferredRegion: patch.preferredRegion ?? "강남구",
    ...patch,
  };
}

describe("Inbox Today Action Queue & Deduplication (V-I01)", () => {
  beforeEach(() => {
    mockInboxSearchParams = "";
    window.localStorage.clear();
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("1. enforces strict 5-tier priority and excludes archived threads", () => {
    const now = new Date("2026-12-14T09:00:00+09:00");
    const threads: InboxThreadItem[] = [
      makeThread({
        id: "t-unopened",
        clientName: "미열람고객",
        openCount: 0,
        dispatchHistory: [
          {
            id: "d1",
            eventType: "email_sent",
            channel: "email",
            title: "발송",
            status: "sent",
            createdAt: "2026-12-14T01:00:00Z",
          },
        ],
      }),
      makeThread({
        id: "view_anon_repeat",
        clientName: "익명 열람자",
        clientPhone: "",
        clientEmail: "",
        openCount: 4,
      }),
      makeThread({
        id: "t-repeat",
        clientName: "반복열람등록",
        openCount: 3,
        status: "high_interest",
      }),
      makeThread({
        id: "t-unanswered",
        clientName: "문의고객",
        sourceKind: "property_inquiry",
        cleanMessage: "매수가 가능 여부 문의드립니다",
        isRead: false,
      }),
      makeThread({
        id: "t-callback",
        clientName: "약속고객",
        nextCallback: {
          at: "2026-12-14T14:00:00+09:00",
          action: "call",
          confirmed: true,
          status: "scheduled",
        },
      }),
      makeThread({
        id: "t-pending",
        clientName: "승인대기고객",
        status: "pending_gate",
        gateStatus: "pending",
      }),
      makeThread({
        id: "t-archived",
        clientName: "보관고객",
        status: "pending_gate",
        gateStatus: "pending",
        isArchived: true,
      }),
    ];

    const queue = buildBrokerActionQueue({ threads, now });
    expect(queue.map((q) => q.threadId)).toEqual([
      "t-pending",
      "t-callback",
      "t-unanswered",
      "t-repeat",
      "view_anon_repeat",
      "t-unopened",
    ]);
    expect(queue[0]?.priority).toBe(1);
    expect(queue[1]?.priority).toBe(2);
    expect(queue[1]?.reasonBadge).toContain("14:00");
    expect(queue[2]?.priority).toBe(3);
    expect(queue[3]?.priority).toBe(4);
    expect(queue[4]?.isAnonymous).toBe(true);
    expect(queue[5]?.priority).toBe(5);

    const sorted = sortThreadsByActionQueue(threads, queue);
    expect(sorted[0]?.id).toBe("t-pending");
  });

  it("2. renders purpose subtitle, today filter chip, primary action banner, and preserves strict ?filter=todo semantics", async () => {
    const sampleThreads: InboxThreadItem[] = [
      makeThread({
        id: "t-normal",
        clientName: "일반고객",
        openCount: 0,
      }),
      makeThread({
        id: "t-repeat",
        clientName: "이반복",
        openCount: 3,
        status: "high_interest",
        lastActivityAt: "2026-12-14T07:00:00Z",
      }),
      makeThread({
        id: "t-pending",
        clientName: "김승인",
        status: "pending_gate",
        gateStatus: "pending",
        cleanMessage: "상세 IM 요청합니다",
        lastActivityAt: "2026-12-14T06:00:00Z",
      }),
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/api/broker/inbox")) {
          return Response.json({ ok: true, threads: sampleThreads, totalCount: sampleThreads.length });
        }
        return Response.json({ ok: true });
      }),
    );

    render(<InboxWorkspacePage initialThreads={sampleThreads} />);

    expect(screen.getByTestId("inbox-purpose-subtitle").textContent).toContain(
      "오늘 연락할 고객과 보낼 자료를 처리하는 곳",
    );
    expect(screen.getByTestId("inbox-filter-chip-action-queue").textContent).toContain("2");
    expect(screen.getByTestId("inbox-action-reason-t-pending").textContent).toContain("승인 대기");
    expect(screen.getByTestId("inbox-primary-action-banner").textContent).toContain("김승인");
    expect(screen.getByTestId("inbox-client-summary-disclosure")).toBeTruthy();

    // Filter chip toggles to today action queue (2 items: pending + repeat, excluding normal)
    await act(async () => {
      fireEvent.click(screen.getByTestId("inbox-filter-chip-action-queue"));
    });
    expect(screen.getByTestId("inbox-thread-row-t-pending")).toBeTruthy();
    expect(screen.getByTestId("inbox-thread-row-t-repeat")).toBeTruthy();
    expect(screen.queryByTestId("inbox-thread-row-t-normal")).toBeNull();

    // Verify UX-02: ?filter=todo ONLY shows pending_gate threads (1 item, not repeat)
    cleanup();
    mockInboxSearchParams = "filter=todo";
    render(<InboxWorkspacePage initialThreads={sampleThreads} />);
    expect(screen.getByTestId("inbox-thread-row-t-pending")).toBeTruthy();
    expect(screen.queryByTestId("inbox-thread-row-t-repeat")).toBeNull();
  });

  it("3. shows reassuring empty state card when today action queue filter has 0 actionable items", async () => {
    const idleThreads: InboxThreadItem[] = [
      makeThread({
        id: "t-idle",
        clientName: "완료고객",
        openCount: 1,
        isRead: true,
        cleanMessage: "",
      }),
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ ok: true, threads: idleThreads, totalCount: 1 })),
    );

    render(<InboxWorkspacePage initialThreads={idleThreads} />);
    await act(async () => {
      fireEvent.click(screen.getByTestId("inbox-filter-chip-action-queue"));
    });

    expect(screen.getByTestId("inbox-action-queue-empty").textContent).toContain(
      "오늘 급히 처리할 요청·약속이 없습니다",
    );
  });
});
