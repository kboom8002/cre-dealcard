// @vitest-environment jsdom
/**
 * @file src/tests/unit/inbox/live-followup-w05-w06-w12-inbox.test.tsx
 * @description Live-followup W05 (CRM Units & Building Scope), W06 (Anon Card & Memo Identity),
 *              and W12 (Target Isolation, Dispatch History, & KST Callbacks) verification suite.
 */
import React, { act } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { NextRequest } from "next/server";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  searchParamsStr: "",
  replaceMock: vi.fn(),
  copyTextMock: vi.fn(async () => true),
  insertedEvents: [] as Array<Record<string, unknown>>,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: h.replaceMock, prefetch: vi.fn() }),
  usePathname: () => "/broker/w/inbox",
  useSearchParams: () => new URLSearchParams(h.searchParamsStr),
}));

vi.mock("@/lib/ux/clipboard", () => ({
  copyText: (...args: unknown[]) => h.copyTextMock(...(args as [])),
}));

vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({
    from(table: string) {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      let op: "select" | "insert" | "update" = "select";
      let payload: unknown = null;
      let limitVal: number | null = null;
      const run = () => {
        const rows = table === "activity_events" ? h.insertedEvents : [];
        if (op === "insert") {
          const items = Array.isArray(payload) ? payload : [payload];
          const inserted = items.map((item, idx) => {
            const row = {
              id: `00000000-0000-4000-8000-${String(rows.length + idx + 1).padStart(12, "0")}`,
              created_at: new Date().toISOString(),
              ...(item as Record<string, unknown>),
            };
            rows.push(row);
            return row;
          });
          return { data: inserted, error: null };
        }
        let matched = rows.filter((r) => filters.every((fn) => fn(r)));
        if (limitVal !== null) matched = matched.slice(0, limitVal);
        return { data: matched, error: null };
      };
      const chain: Record<string, unknown> = {
        select: () => chain,
        insert(p: unknown) {
          op = "insert";
          payload = p;
          return chain;
        },
        update(p: unknown) {
          op = "update";
          payload = p;
          return chain;
        },
        eq(col: string, val: unknown) {
          filters.push((r) => String(r[col] ?? "") === String(val ?? ""));
          return chain;
        },
        in(col: string, vals: unknown[]) {
          const s = new Set(vals.map(String));
          filters.push((r) => s.has(String(r[col] ?? "")));
          return chain;
        },
        order: () => chain,
        limit(n: number) {
          limitVal = n;
          return chain;
        },
        maybeSingle: async () => ({ data: run().data[0] ?? null, error: null }),
        then: (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) =>
          Promise.resolve(run()).then(onFulfilled, onRejected),
      };
      return chain;
    },
  }),
}));

import InboxWorkspacePage, {
  type InboxThreadItem,
} from "@/app/(broker)/broker/w/inbox/page";
import {
  formatDispatchStatusBadge,
  isCallbackDueTodayOrPast,
  isConfirmedInquiryThread,
  normalizeServerThread,
  summarizeBuildingInboxScope,
} from "@/app/(broker)/broker/w/inbox/_components/inbox-types";
import { toDispatchHistoryEntry } from "@/lib/inbox/inbox-helpers";
import {
  mapGateAndViewAndInquiryItems,
  reduceGovernanceAndAuditEvents,
} from "@/lib/inbox/inbox-query-events";
import { appendGateAndInquiryThreads } from "@/lib/inbox/inbox-lead-threads";
import { handleCallNoteAction } from "@/lib/inbox/inbox-actions-governance";

function setInputValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  val: string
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

function makeThread(overrides: Partial<InboxThreadItem> = {}): InboxThreadItem {
  return {
    id: "custom_1",
    clientName: "김대표",
    clientPhone: "010-1234-5678",
    clientEmail: "kim@buyer.kr",
    clientCompany: "알파투자",
    clientGrade: "일반",
    clientRole: "buyer",
    buildingTitle: "한빛상가",
    buildingId: "bld-A",
    latestEvent: "등록 고객",
    cleanMessage: "",
    gateStatus: "none",
    updatedAt: "2026-12-13T06:00:00.000Z",
    lastActivityAt: "2026-12-13T06:00:00.000Z",
    openCount: 0,
    dwellSeconds: 0,
    isRead: true,
    status: "active",
    shareToken: "",
    shareUrl: "",
    events: [],
    dispatchHistory: [],
    budget: "100억",
    preferredRegion: "강남구",
    ...overrides,
  };
}

describe("Live Follow-up W05 · W06 · W12 Inbox Suite", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    window.localStorage.clear();
    h.searchParamsStr = "";
    h.replaceMock.mockReset();
    h.copyTextMock.mockReset().mockResolvedValue(true);
    h.insertedEvents = [];
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true, threads: [] }), { status: 200 })
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it("W05 Unit: distinguishes gate_request vs property_inquiry, dedupes ledger/activity, merges Q1+Q2, and counts scope without double-counting or name/email heuristics", () => {
    const bldA = "bld-A";
    const bldB = "bld-B";
    const mapped = mapGateAndViewAndInquiryItems({
      userId: "broker-1",
      limit: 50,
      allOwnedBuildingIds: [bldA, bldB],
      forbiddenBuildingSet: new Set(),
      deletedBuildingSet: new Set(),
      buildingTitleById: new Map([
        [bldA, "한빛상가"],
        [bldB, "세빛빌딩"],
      ]),
      quickInventory: [],
      grData: [
        {
          id: "q1-gate",
          building_id: bldA,
          status: "approved",
          requested_level: "G2",
          reason: JSON.stringify({
            name: "고객 가",
            phone: "010-1111-2222",
            message: "Q1 요청",
          }),
          created_at: "2026-12-13T01:00:00Z",
        },
      ],
      actGateData: [
        // Duplicate activity event for q1-gate -> MUST dedupe
        {
          id: "act-q1-dup",
          event_type: "gate_request_created",
          entity_id: bldA,
          metadata: {
            gate_request_id: "q1-gate",
            building_id: bldA,
            requester_name: "고객 가",
            requester_phone: "010-1111-2222",
          },
          created_at: "2026-12-13T01:00:05Z",
        },
      ],
      viewData: [],
      notifData: [],
      inqData: [
        // Distinct Q2 property inquiry from same client 가 on bldA
        {
          id: "q2-inq",
          building_id: bldA,
          status: "submitted",
          requester_name: "고객 가",
          requester_phone: "010-1111-2222",
          message: "Q2 별도 매물 문의",
          created_at: "2026-12-13T02:00:00Z",
        },
      ],
    });

    expect(mapped.gateItems).toHaveLength(1);
    expect(mapped.gateItems[0].inquiryKind).toBe("gate_request");
    expect(mapped.gateItems[0].originRecordId).toBe("q1-gate");
    expect(mapped.inquiryItems).toHaveLength(1);
    expect(mapped.inquiryItems[0].type).toBe("property_inquiry");
    expect(mapped.inquiryItems[0].inquiryKind).toBe("property_inquiry");
    expect(mapped.inquiryItems[0].originRecordId).toBe("q2-inq");

    const threads: InboxThreadItem[] = [];
    appendGateAndInquiryThreads({
      threads,
      seenThreadIds: new Set(),
      viewItems: [],
      callNotesByThreadId: new Map(),
      decisionByThreadId: new Map(),
      revokedByThreadId: new Map(),
      issuedTokenByThreadId: new Map(),
      newsletterStateByKey: new Map(),
      shareLinks: [],
      inboxState: { revokedBuildings: {}, correctionNotices: {}, callNotes: {} },
      allOwnedBuildingIds: [bldA, bldB],
      deletedBuildingSet: new Set(),
      buildingTitleById: new Map([[bldA, "한빛상가"]]),
      isThreadArchived: () => false,
      gateItems: mapped.gateItems,
      inquiryItems: mapped.inquiryItems,
    });

    // Q1 + Q2 merged on 1 registered lead, preserving 2 distinct inquiryRecords & honest non-delivery copy
    expect(threads).toHaveLength(1);
    expect(threads[0].inquiryRecords?.map((r) => r.id)).toEqual(["q1-gate", "q2-inq"]);
    const approveEvent = threads[0].events.find((e) => e.id === "ev-approve-q1-gate");
    expect(approveEvent?.description).toContain("전달 미확인");
    expect(approveEvent?.description).not.toContain("전달했습니다");

    // Add name-only CRM client (no phone/email/inquiry) + anonymous rows (grouped openCount=2 + 2 child events)
    const nameOnlyClient = makeThread({
      id: "custom_name_only",
      clientName: "이름만 고객 나",
      clientPhone: "",
      clientEmail: "",
      cleanMessage: "이메일 문의처럼 보이는 메모 문장", // MUST NOT infer inquiry from cleanMessage/name/email
      buildingId: bldA,
      buildingTitle: "한빛상가",
      gateStatus: "none",
      events: [{ id: "ev-crm", eventType: "share", description: "직접 등록", timestamp: "방금" }],
    });
    expect(isConfirmedInquiryThread(nameOnlyClient)).toBe(false);

    const anonDay1 = normalizeServerThread({
      id: "view_bld-A_anon_1",
      clientName: "익명 열람객",
      buildingId: bldA,
      buildingTitle: "한빛상가",
      openCount: 2,
      events: [
        { id: "e1", eventType: "open", description: "열람 1", timestamp: "1시간 전" },
        { id: "e2", eventType: "open", description: "열람 2", timestamp: "30분 전" },
      ],
    });
    const anonDay2 = normalizeServerThread({
      id: "view_bld-A_anon_2",
      clientName: "익명 열람객",
      buildingId: bldA,
      buildingTitle: "한빛상가",
      openCount: 1,
      events: [{ id: "e3", eventType: "open", description: "다음 날 열람", timestamp: "방금" }],
    });
    const otherBInquiry = makeThread({
      id: "srv-b-1",
      buildingId: bldB,
      buildingTitle: "세빛빌딩",
      status: "pending_gate",
      gateStatus: "pending",
    });

    const summaryA = summarizeBuildingInboxScope(
      [...threads, nameOnlyClient, anonDay1, anonDay2, otherBInquiry],
      { buildingId: bldA }
    );
    expect(summaryA.inquiryCount).toBe(2);
    expect(summaryA.anonymousViewCount).toBe(3); // 2 + 1, child events NOT double-counted
    expect(summaryA.registeredClientCount).toBe(2); // 고객 가 + 이름만 고객 나
    expect(summaryA.reachableContactCount).toBe(1); // 고객 가 only (name-only excluded)
  });

  it("W05 UI: handles ?intent=inquiries vs legacy ?buildingId=, zero-inquiry anon toggle, search clear, and never leaks building B", async () => {
    const anonA = makeThread({
      id: "view_bld-A_anon_fp1",
      clientName: "익명 열람객",
      clientPhone: "",
      clientEmail: "",
      buildingId: "bld-A",
      buildingTitle: "한빛상가",
      openCount: 2,
      events: [
        { id: "ea1", eventType: "open", description: "열람 #1", timestamp: "1시간 전" },
        { id: "ea2", eventType: "open", description: "열람 #2", timestamp: "30분 전" },
      ],
    });
    const bInquiry = makeThread({
      id: "srv-B-1",
      clientName: "타매물 고객 비",
      buildingId: "bld-B",
      buildingTitle: "세빛빌딩",
      status: "pending_gate",
      gateStatus: "pending",
    });

    h.searchParamsStr = "buildingId=bld-A&intent=inquiries";
    await act(async () => {
      root.render(<InboxWorkspacePage initialThreads={[anonA, bInquiry]} />);
    });

    expect(
      container.querySelector('[data-testid="inbox-building-context-title"]')?.textContent
    ).toContain("한빛상가 문의");
    expect(
      container.querySelector('[data-testid="inbox-building-context-summary"]')?.textContent
    ).toContain("문의 0건 · 익명 열람 2회");
    expect(
      container.querySelector('[data-testid="inbox-filtered-empty-state"]')?.textContent
    ).toContain("이 매물에 접수된 문의가 없습니다");
    // Building B must NEVER be auto-selected or shown
    expect(container.textContent).not.toContain("타매물 고객 비");
    expect(container.querySelector('[data-testid="inbox-outbound-channel-bar"]')).toBeNull();

    // Toggle to view anonymous reactions for A only
    const viewAnonBtn = container.querySelector(
      '[data-testid="inbox-view-building-anon-btn"]'
    ) as HTMLButtonElement;
    expect(viewAnonBtn.textContent).toContain("열람 반응 2회 보기");
    await act(async () => {
      viewAnonBtn.click();
    });
    expect(
      container.querySelector('[data-testid="inbox-thread-row-view_bld-A_anon_fp1"]')
    ).not.toBeNull();
    expect(container.querySelector('[data-testid="inbox-thread-row-srv-B-1"]')).toBeNull();

    // Select row -> preserves buildingId & intent in URL
    await act(async () => {
      (
        container.querySelector(
          '[data-testid="inbox-thread-row-view_bld-A_anon_fp1"]'
        ) as HTMLElement
      ).click();
    });
    const replacedUrl = String(h.replaceMock.mock.calls.at(-1)?.[0] || "");
    expect(replacedUrl).toContain("buildingId=bld-A");
    expect(replacedUrl).toContain("intent=inquiries");

    // Search then clear search -> stays in A (never falls back to B)
    const searchInput = container.querySelector("#inbox-search-input") as HTMLInputElement;
    await act(async () => {
      setInputValue(searchInput, "존재하지않는검색어");
    });
    expect(
      container.querySelector('[data-testid="inbox-building-narrowed-count"]')?.textContent
    ).toContain("현재 표시 0건");
    await act(async () => {
      setInputValue(searchInput, "");
    });
    expect(container.querySelector('[data-testid="inbox-thread-row-srv-B-1"]')).toBeNull();

    // Legacy bare link (?buildingId=bld-A without intent=inquiries) -> 한빛상가의 반응
    act(() => root.unmount());
    container.remove();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    h.searchParamsStr = "buildingId=bld-A";
    await act(async () => {
      root.render(<InboxWorkspacePage initialThreads={[anonA, bInquiry]} />);
    });
    expect(
      container.querySelector('[data-testid="inbox-building-context-title"]')?.textContent
    ).toContain("한빛상가의 반응");
  });

  it("W06 UI: renders container-aware anon convert card copy and disambiguated memo subject with aria-describedby", async () => {
    const anonThread = makeThread({
      id: "view_bld-A_anon_fp99",
      clientName: "익명 열람객",
      clientPhone: "",
      clientEmail: "",
      buildingId: "bld-A",
      buildingTitle: "한빛상가",
      openCount: 4,
    });
    const dupA = makeThread({
      id: "custom_dup_1",
      clientName: "이대표",
      clientCompany: "한빛자산",
      clientPhone: "010-1234-5678",
      buildingId: "bld-A",
      buildingTitle: "한빛상가",
    });
    const dupB = makeThread({
      id: "custom_dup_2",
      clientName: "이대표",
      clientCompany: "미래파트너스",
      clientPhone: "010-9876-4321",
      buildingId: "bld-B",
      buildingTitle: "세빛빌딩",
    });

    await act(async () => {
      root.render(<InboxWorkspacePage initialThreads={[dupA, dupB, anonThread]} />);
    });

    // Registered client with duplicate name shows non-truncated subject + aria-describedby
    const noteInputs = container.querySelectorAll("#inbox-call-note-input");
    expect(noteInputs).toHaveLength(1);
    const noteInput = noteInputs[0] as HTMLInputElement;
    const describedId = noteInput.getAttribute("aria-describedby") || "";
    expect(describedId).toBeTruthy();
    const subjectEl = document.getElementById(describedId);
    expect(subjectEl?.textContent).toContain("이대표 (한빛자산");
    expect(subjectEl?.textContent).toContain("한빛상가 상담 메모");

    // Switch to anonymous thread -> W06 anon convert card copy & anon memo subject
    await act(async () => {
      (
        container.querySelector('[data-testid="inbox-filter-chip-anonymous"]') as HTMLButtonElement
      ).click();
    });
    const convertCard = container.querySelector('[data-testid="inbox-anon-convert-card"]');
    expect(convertCard?.className).toContain("flex-col");
    expect(convertCard?.className).toContain("@md:flex-row");
    expect(convertCard?.textContent).toContain("한빛상가 · 익명 열람 4회");
    expect(convertCard?.textContent).toContain("고객 신원은 아직 확인되지 않았습니다");
    const convertBtn = container.querySelector(
      '[data-testid="inbox-convert-anon-btn"]'
    ) as HTMLButtonElement;
    expect(convertBtn.textContent).toBe("문의 확인 후 고객 연결");
    expect(convertBtn.className).toContain("min-h-[44px]");

    const anonSubjectEl = container.querySelector('[data-testid="inbox-call-note-subject"]');
    expect(anonSubjectEl?.textContent).toBe("한빛상가 · 익명 열람에 대한 내부 메모");
  });

  it("W12 C26: isolates async errors/busy state per thread, preserves B drafts, restores A failed note+retry, and dedupes idempotencyKey", async () => {
    const threadA = makeThread({
      id: "custom_A",
      clientName: "고객 가",
      buildingTitle: "한빛상가",
      clientEmail: "a@test.kr",
    });
    const threadB = makeThread({
      id: "custom_B",
      clientName: "고객 나",
      buildingTitle: "세빛빌딩",
      clientEmail: "b@test.kr",
    });

    let rejectAiA!: (res: Response) => void;
    let rejectNoteA!: (res: Response) => void;
    let noteFailMode = true;
    const notePayloads: Array<Record<string, unknown>> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/api/broker/inbox/ai-reply")) {
        return await new Promise<Response>((r) => {
          rejectAiA = r;
        });
      }
      if (url.includes("/api/broker/inbox/actions") && init?.method === "POST") {
        const body = JSON.parse(String(init.body || "{}")) as Record<string, unknown>;
        if (body.action === "log_call") {
          notePayloads.push(body);
          if (noteFailMode) {
            return await new Promise<Response>((r) => {
              rejectNoteA = r;
            });
          }
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
      }
      return new Response(JSON.stringify({ ok: true, threads: [] }), { status: 200 });
    });

    await act(async () => {
      root.render(<InboxWorkspacePage initialThreads={[threadA, threadB]} />);
    });

    // Type note on A, start AI reply & note save on A
    await act(async () => {
      setInputValue(
        container.querySelector("#inbox-call-note-input") as HTMLInputElement,
        "가 고객 실패 후 재시도할 메모"
      );
    });
    await act(async () => {
      (container.querySelector('[data-testid="inbox-ai-reply-btn"]') as HTMLButtonElement).click();
      (container.querySelector('[data-testid="save-call-note-btn"]') as HTMLButtonElement).click();
    });

    // Switch to B while A is pending -> B MUST NOT be blocked and B inputs stay clean
    await act(async () => {
      (container.querySelector('[data-testid="inbox-thread-row-custom_B"]') as HTMLElement).click();
    });
    const saveBtnB = container.querySelector('[data-testid="save-call-note-btn"]') as HTMLButtonElement;
    expect(saveBtnB.disabled).toBe(false);
    await act(async () => {
      setInputValue(
        container.querySelector("#inbox-kakao-brief-input") as HTMLTextAreaElement,
        "나 고객 작성 본문"
      );
      setInputValue(
        container.querySelector("#inbox-call-note-input") as HTMLInputElement,
        "나 고객 작성 메모"
      );
    });

    // Fail A's note save and AI reply in reverse order while on B
    await act(async () => {
      rejectNoteA(
        new Response(JSON.stringify({ ok: false, error: "네트워크 지연 오류" }), { status: 500 })
      );
      rejectAiA(
        new Response(JSON.stringify({ ok: false, error: "AI 생성 시간 초과" }), { status: 500 })
      );
      await Promise.resolve();
    });

    // B's inputs & error banners remain untouched
    expect((container.querySelector("#inbox-kakao-brief-input") as HTMLTextAreaElement).value).toBe(
      "나 고객 작성 본문"
    );
    expect((container.querySelector("#inbox-call-note-input") as HTMLInputElement).value).toBe(
      "나 고객 작성 메모"
    );
    expect(container.querySelector('[data-testid="inbox-note-save-error"]')).toBeNull();
    expect(container.querySelector('[data-testid="inbox-ai-reply-error"]')).toBeNull();

    // Return to A -> A's failed note draft, retry CTA, and AI error are restored
    await act(async () => {
      (container.querySelector('[data-testid="inbox-thread-row-custom_A"]') as HTMLElement).click();
    });
    expect((container.querySelector("#inbox-call-note-input") as HTMLInputElement).value).toBe(
      "가 고객 실패 후 재시도할 메모"
    );
    expect(container.querySelector('[data-testid="inbox-note-save-error"]')?.textContent).toContain(
      "네트워크 지연 오류"
    );
    expect(container.querySelector('[data-testid="inbox-ai-reply-error"]')?.textContent).toContain(
      "AI 생성 시간 초과"
    );

    // Retry A's note save -> reuses identical idempotencyKey
    noteFailMode = false;
    await act(async () => {
      (container.querySelector('[data-testid="inbox-note-retry-btn"]') as HTMLButtonElement).click();
    });
    expect(notePayloads).toHaveLength(2);
    expect(notePayloads[0].idempotencyKey).toBeTruthy();
    expect(notePayloads[1].idempotencyKey).toBe(notePayloads[0].idempotencyKey);
    expect(notePayloads[1].clientName).toBe("고객 가");
    expect(notePayloads[1].buildingTitle).toBe("한빛상가");

    // Server-side handleCallNoteAction dedupes identical idempotencyKey & rejects anonymous callbackConfirmed
    const brokerUuid = "11111111-1111-4111-8111-111111111111";
    const r1 = await handleCallNoteAction({
      action: "log_call",
      userId: brokerUuid,
      buildingId: "22222222-2222-4222-8222-222222222222",
      threadId: "custom_A",
      body: {
        note: "중복 방지 메모",
        clientName: "고객 가",
        buildingTitle: "한빛상가",
        idempotencyKey: "idem-w12-1",
      },
    });
    const r2 = await handleCallNoteAction({
      action: "log_call",
      userId: brokerUuid,
      buildingId: "22222222-2222-4222-8222-222222222222",
      threadId: "custom_A",
      body: {
        note: "중복 방지 메모",
        clientName: "고객 가",
        buildingTitle: "한빛상가",
        idempotencyKey: "idem-w12-1",
      },
    });
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(h.insertedEvents).toHaveLength(1);
    expect((h.insertedEvents[0].metadata as Record<string, unknown>).client_name).toBe("고객 가");
    expect((h.insertedEvents[0].metadata as Record<string, unknown>).building_title).toBe(
      "한빛상가"
    );

    const anonReject = await handleCallNoteAction({
      action: "log_call",
      userId: brokerUuid,
      buildingId: "22222222-2222-4222-8222-222222222222",
      threadId: "view_bld-A_anon_fp1",
      body: {
        note: "익명 약속 시도",
        callbackConfirmed: true,
        callbackAt: "2026-12-14T10:00",
      },
    });
    expect(anonReject.status).toBe(400);
  });

  it("W12 Dispatch & C27 KST: updates timeline heading/badges/legacy unconfirmed, snooze +09:00, KST midnight boundary, and ?thread= aliases", async () => {
    // Dispatch status badges & legacy unconfirmed
    expect(formatDispatchStatusBadge("approved_issued").label).toBe("링크 발급 · 전달 미확인");
    expect(formatDispatchStatusBadge("copied").label).toBe("복사 완료 · 직접 보내세요");
    expect(formatDispatchStatusBadge("copy_failed").label).toBe("복사 실패 · 다시 시도");
    expect(formatDispatchStatusBadge("share_opened").label).toBe("공유 창 열림 · 전달 미확인");
    expect(formatDispatchStatusBadge("manual_delivered").label).toBe(
      "직접 전달 기록 · 작성자 입력"
    );
    expect(formatDispatchStatusBadge("simulated").label).toBe("시험 발송 · 실제 발송 0");
    expect(
      formatDispatchStatusBadge("accepted", { acceptedAt: "2026-12-13T01:00:00Z" }).label
    ).toContain("발송 접수");
    expect(
      formatDispatchStatusBadge("delivered", { deliveredAt: "2026-12-13T01:05:00Z" }).label
    ).toContain("도달 확인");
    expect(
      formatDispatchStatusBadge("replied", { repliedAt: "2026-12-13T01:10:00Z" }).label
    ).toContain("회신 확인");

    expect(
      toDispatchHistoryEntry({
        id: "legacy-dc",
        event_type: "dealcard_sent",
        created_at: "2026-12-13T00:00:00Z",
        metadata: { channel: "link" },
      }).status
    ).toBe("approved_issued");
    expect(
      toDispatchHistoryEntry({
        id: "legacy-im",
        event_type: "im_link_sent",
        created_at: "2026-12-13T00:00:00Z",
        metadata: { channel: "kakao_share" },
      }).status
    ).toBe("share_opened");

    // KST midnight boundary (C27: 23:59 KST vs 00:01 KST next day)
    const cbThread = makeThread({
      id: "custom_cb_b",
      crmClientId: "uuid-cb-b",
      clientName: "고객 나",
      nextCallback: {
        at: "2026-12-13T17:00:00+09:00",
        action: "call",
        confirmed: true,
        status: "scheduled",
      },
    });
    expect(
      isCallbackDueTodayOrPast(cbThread, Date.parse("2026-12-13T23:59:00+09:00"))
    ).toBe(true);
    expect(
      isCallbackDueTodayOrPast(cbThread, Date.parse("2026-12-14T00:01:00+09:00"))
    ).toBe(false);

    // reduceGovernanceAndAuditEvents uses reduceConfirmedCallbacks SSOT
    const reducedGov = reduceGovernanceAndAuditEvents({
      userId: "broker-1",
      allOwnedBuildingIds: ["bld-A"],
      ownedThreadKeySet: new Set(["thr-a", "thr-b"]),
      rawInboxState: null,
      inboxState: { revokedBuildings: {}, correctionNotices: {}, gateDecisions: {}, callNotes: {}, customClients: [] },
      govActs: [
        {
          id: "cb-snooze",
          event_type: "callback_status_updated",
          entity_id: "bld-A",
          created_at: "2026-12-13T02:00:00Z",
          metadata: {
            thread_id: "thr-b",
            callback_confirmed: true,
            callback_status: "scheduled",
            callback_at: "2026-12-14T10:00:00+09:00",
            callback_action: "call",
          },
        },
      ],
      noteActs: [
        {
          id: "note-a",
          event_type: "call_note_recorded",
          entity_id: "bld-A",
          created_at: "2026-12-13T01:00:00Z",
          metadata: { thread_id: "thr-a", note: "내일 통화", callback_confirmed: false },
        },
        {
          id: "note-b",
          event_type: "call_note_recorded",
          entity_id: "bld-A",
          created_at: "2026-12-13T01:00:00Z",
          metadata: {
            thread_id: "thr-b",
            note: "약속 확정",
            callback_confirmed: true,
            callback_at: "2026-12-13T17:00",
            callback_action: "call",
          },
        },
        {
          id: "note-anon",
          event_type: "call_note_recorded",
          entity_id: "bld-A",
          created_at: "2026-12-13T01:00:00Z",
          metadata: {
            thread_id: "view_bld-A_anon_1",
            note: "익명",
            callback_confirmed: true,
            callback_at: "2026-12-13T18:00+09:00",
          },
        },
      ],
      ownDispRows: [],
      webhookDispRows: [],
    });
    expect(reducedGov.nextCallbackByThreadId.has("thr-a")).toBe(false);
    expect(reducedGov.nextCallbackByThreadId.has("view_bld-A_anon_1")).toBe(false);
    expect(reducedGov.nextCallbackByThreadId.get("thr-b")?.at).toBe("2026-12-14T10:00:00+09:00");

    // UI: ?thread= alias matching (crmClientId), new heading 자료 준비·전달 기록, snooze emits +09:00
    const otherThread = makeThread({ id: "custom_other", clientName: "다른 고객" });
    const snoozePayloads: Array<Record<string, unknown>> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("/api/broker/inbox/actions") && init?.method === "POST") {
        snoozePayloads.push(JSON.parse(String(init.body || "{}")) as Record<string, unknown>);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, threads: [] }), { status: 200 });
    });

    h.searchParamsStr = "thread=uuid-cb-b";
    await act(async () => {
      root.render(<InboxWorkspacePage initialThreads={[otherThread, cbThread]} />);
    });

    expect(
      container.querySelector('[data-testid="inbox-editor-client-header"]')?.textContent
    ).toContain("고객 나");
    expect(
      container.querySelector('[data-testid="inbox-dispatch-audit-timeline"]')?.textContent
    ).toContain("자료 준비·전달 기록");

    await act(async () => {
      (
        container.querySelector('[data-testid="inbox-callback-snooze-btn"]') as HTMLButtonElement
      ).click();
    });
    expect(snoozePayloads).toHaveLength(1);
    expect(String(snoozePayloads[0].callbackAt)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\+09:00$/);
    expect(String(snoozePayloads[0].callbackAt)).toBe("2026-12-14T17:00:00+09:00");
  });
});
