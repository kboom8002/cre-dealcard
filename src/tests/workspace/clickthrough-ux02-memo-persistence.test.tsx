/**
 * @vitest-environment jsdom
 */
/**
 * @file src/tests/workspace/clickthrough-ux02-memo-persistence.test.tsx
 * @description UX-02 (P0): Distinguishes device memo storage vs confirmed server persistence
 *   Covers C02-1, C02-2, C02-3, C02-4 and cross-session continuity X01 / X07.
 */

import React, { act } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { NextRequest } from "next/server";
import DealCardsWorkspacePage from "@/app/(broker)/broker/w/dealcards/page";
import {
  GET as summaryGET,
  PATCH as summaryPATCH,
} from "@/app/api/broker/workspace/summary/route";
import {
  LAST_ACTIVE_USER_KEY,
  readScopedWorkspaceJson,
  scopedWorkspaceStorageKey,
  writeAndVerifyScopedWorkspaceJson,
} from "@/lib/workspace/storage-namespace";
import { UNCONVERTED_MEMO_STORAGE_KEY } from "@/app/(broker)/broker/w/dealcards/_components/dealcards-types";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const mockReplace = vi.fn();
const mockPush = vi.fn();
let mockSearchParams = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    prefetch: vi.fn(),
  }),
  usePathname: () => "/broker/w/dealcards",
  useSearchParams: () => mockSearchParams,
}));

const mockRequireBroker = vi.fn();
const mockSupabaseFrom = vi.fn();

vi.mock("@/lib/auth-guard", () => ({
  requireBroker: (...args: unknown[]) => mockRequireBroker(...args),
}));

vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({
    from: (...args: unknown[]) => mockSupabaseFrom(...args),
  }),
}));

interface SimBrokerMemoRow {
  id: string;
  user_id: string;
  memo_text: string;
  routing_type: string;
  routing_summary: string;
  status: string;
  converted_to: string | null;
  tags: string[];
  is_pinned: boolean;
  created_at: string;
  updated_at: string;
}

interface SimActivityEventRow {
  id: string;
  actor_id: string;
  event_type: string;
  entity_type: string;
  entity_id: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

function createSimulatedMemoDb() {
  let seq = 1;
  const brokerMemos: SimBrokerMemoRow[] = [];
  const activityEvents: SimActivityEventRow[] = [];
  const otherTableWrites: Array<{ table: string; op: string; payload: unknown }> = [];
  let failBrokerMemosWrite = false;
  let failActivityEventsWrite = false;
  let overrideInsertUserId: string | null = null;
  let returnNonUuidInsertId: string | null = null;

  const nextUuid = () => {
    const hex = String(seq++).padStart(12, "0");
    return `550e8400-e29b-41d4-a716-${hex}`;
  };

  const fromImpl = (table: string) => {
    if (table === "broker_memos") {
      return {
        select: () => {
          const filters: Record<string, unknown> = {};
          let excludedStatus: string | null = null;
          const buildRows = () =>
            brokerMemos
              .filter((r) => {
                if (filters.id !== undefined && r.id !== filters.id) return false;
                if (filters.user_id !== undefined && r.user_id !== filters.user_id) return false;
                if (excludedStatus && r.status === excludedStatus) return false;
                return true;
              })
              .slice()
              .reverse();
          const chain: Record<string, unknown> = {
            eq: (col: string, val: unknown) => {
              filters[col] = val;
              return chain;
            },
            neq: (_col: string, val: string) => {
              excludedStatus = val;
              return chain;
            },
            order: () => chain,
            limit: () => chain,
            maybeSingle: async () => {
              if (failBrokerMemosWrite && filters.id) {
                return { data: null, error: { message: "DB read unavailable" } };
              }
              const rows = buildRows();
              return { data: rows[0] ?? null, error: null };
            },
            then: (resolve: (v: unknown) => unknown) =>
              Promise.resolve({ data: buildRows(), error: null }).then(resolve),
          };
          return chain;
        },
        insert: (payload: Record<string, unknown>) => {
          const runInsert = async () => {
            if (failBrokerMemosWrite) {
              return {
                data: null,
                error: { code: "57P01", message: "broker_memos connection terminated" },
              };
            }
            const now = new Date().toISOString();
            const row: SimBrokerMemoRow = {
              id: returnNonUuidInsertId || nextUuid(),
              user_id: overrideInsertUserId || String(payload.user_id || ""),
              memo_text: String(payload.memo_text || ""),
              routing_type: String(payload.routing_type || "new_deal"),
              routing_summary: String(payload.routing_summary || ""),
              status: String(payload.status || "saved"),
              converted_to: null,
              tags: [],
              is_pinned: false,
              created_at: now,
              updated_at: now,
            };
            brokerMemos.push(row);
            return { data: row, error: null };
          };
          return {
            select: () => ({
              maybeSingle: runInsert,
              single: runInsert,
            }),
          };
        },
        update: (patch: Record<string, unknown>) => {
          const filters: Record<string, unknown> = {};
          const runUpdate = async () => {
            if (failBrokerMemosWrite) {
              return {
                data: null,
                error: { code: "57P01", message: "broker_memos update failed" },
              };
            }
            const target = brokerMemos.find(
              (r) =>
                (filters.id === undefined || r.id === filters.id) &&
                (filters.user_id === undefined || r.user_id === filters.user_id)
            );
            if (!target) {
              return { data: null, error: null };
            }
            if (typeof patch.memo_text === "string") target.memo_text = patch.memo_text;
            if (typeof patch.routing_type === "string") target.routing_type = patch.routing_type;
            if (typeof patch.routing_summary === "string") {
              target.routing_summary = patch.routing_summary;
            }
            if (typeof patch.status === "string") target.status = patch.status;
            target.updated_at = new Date().toISOString();
            return { data: { ...target }, error: null };
          };
          const updChain: Record<string, unknown> = {
            eq: (col: string, val: unknown) => {
              filters[col] = val;
              return updChain;
            },
            select: () => ({
              maybeSingle: runUpdate,
              single: runUpdate,
            }),
            then: (resolve: (v: unknown) => unknown) => runUpdate().then(resolve),
          };
          return updChain;
        },
      };
    }

    if (table === "activity_events") {
      return {
        select: () => {
          const filters: Record<string, unknown> = {};
          let allowedTypes: string[] | null = null;
          const buildEvents = () =>
            activityEvents
              .filter((ev) => {
                if (filters.actor_id && ev.actor_id !== filters.actor_id) return false;
                if (filters.event_type && ev.event_type !== filters.event_type) return false;
                if (allowedTypes && !allowedTypes.includes(ev.event_type)) return false;
                return true;
              })
              .slice()
              .reverse();
          const chain: Record<string, unknown> = {
            eq: (col: string, val: unknown) => {
              filters[col] = val;
              return chain;
            },
            in: (_col: string, vals: string[]) => {
              allowedTypes = vals;
              return chain;
            },
            order: () => chain,
            limit: () => chain,
            then: (resolve: (v: unknown) => unknown) =>
              Promise.resolve({ data: buildEvents(), error: null }).then(resolve),
          };
          return chain;
        },
        insert: async (payload: Record<string, unknown>) => {
          if (failActivityEventsWrite) {
            throw new Error("activity_events write unavailable");
          }
          const row: SimActivityEventRow = {
            id: `act-${activityEvents.length + 1}`,
            actor_id: String(payload.actor_id || ""),
            event_type: String(payload.event_type || ""),
            entity_type: String(payload.entity_type || ""),
            entity_id: String(payload.entity_id || ""),
            metadata:
              payload.metadata && typeof payload.metadata === "object"
                ? (payload.metadata as Record<string, unknown>)
                : {},
            created_at: new Date().toISOString(),
          };
          activityEvents.push(row);
          return { data: row, error: null };
        },
      };
    }

    // Any other table (building_ssot_lite, workspace_items, document_objects, share_link_tokens, profiles)
    const emptyChain: Record<string, unknown> = {
      select: () => emptyChain,
      eq: () => emptyChain,
      neq: () => emptyChain,
      in: () => emptyChain,
      is: () => emptyChain,
      order: () => emptyChain,
      limit: () => emptyChain,
      maybeSingle: async () => ({ data: null, error: null }),
      insert: async (payload: unknown) => {
        otherTableWrites.push({ table, op: "insert", payload });
        return { data: null, error: null };
      },
      upsert: async (payload: unknown) => {
        otherTableWrites.push({ table, op: "upsert", payload });
        return { data: null, error: null };
      },
      update: (payload: unknown) => {
        otherTableWrites.push({ table, op: "update", payload });
        return emptyChain;
      },
      then: (resolve: (v: unknown) => unknown) =>
        Promise.resolve({ data: [], error: null }).then(resolve),
    };
    return emptyChain;
  };

  return {
    brokerMemos,
    activityEvents,
    otherTableWrites,
    fromImpl,
    setFailBrokerMemosWrite: (v: boolean) => {
      failBrokerMemosWrite = v;
    },
    setFailActivityEventsWrite: (v: boolean) => {
      failActivityEventsWrite = v;
    },
    setOverrideInsertUserId: (v: string | null) => {
      overrideInsertUserId = v;
    },
    setReturnNonUuidInsertId: (v: string | null) => {
      returnNonUuidInsertId = v;
    },
  };
}

function setNativeValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  value: string
) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

async function flushUi(ms = 30) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

describe("UX-02 (P0): Device vs Server Memo Persistence & Idempotent Convergence", () => {
  let container: HTMLDivElement;
  let root: Root;
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchParams = new URLSearchParams();
    window.localStorage.clear();
    window.sessionStorage.clear();
    (
      globalThis as unknown as { __creWorkspaceMemoMemory?: unknown }
    ).__creWorkspaceMemoMemory = undefined;

    Element.prototype.scrollIntoView = vi.fn();

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    global.fetch = originalFetch;
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("[UX-02-STORAGE] writeAndVerifyScopedWorkspaceJson verifies read-back and returns deviceSaved=false on throw or silent storage denial", () => {
    const okRes = writeAndVerifyScopedWorkspaceJson(
      UNCONVERTED_MEMO_STORAGE_KEY,
      "broker-ux02-a",
      [{ id: "memo-1", memoText: "원문 메모", editSeq: 2, ownerUserId: "broker-ux02-a" }],
      (items) =>
        Array.isArray(items) &&
        items.some((m) => m.id === "memo-1" && m.memoText === "원문 메모" && m.editSeq === 2)
    );
    expect(okRes.deviceSaved).toBe(true);
    expect(okRes.scopedKey).toBe(
      scopedWorkspaceStorageKey(UNCONVERTED_MEMO_STORAGE_KEY, "broker-ux02-a")
    );

    // QuotaExceededError / denied localStorage write
    const throwingStorage = {
      length: 0,
      clear: () => {},
      getItem: () => null,
      key: () => null,
      removeItem: () => {},
      setItem: () => {
        throw new DOMException("QuotaExceededError", "QuotaExceededError");
      },
    } as unknown as Storage;
    const deniedRes = writeAndVerifyScopedWorkspaceJson(
      UNCONVERTED_MEMO_STORAGE_KEY,
      "broker-ux02-a",
      [{ id: "memo-2", memoText: "거부 테스트" }],
      undefined,
      { storage: throwingStorage }
    );
    expect(deniedRes.deviceSaved).toBe(false);
    expect(deniedRes.readBack).toBeNull();

    // Silent no-op storage (setItem does not throw, but getItem does not return written revision)
    const silentDropStorage = {
      length: 0,
      clear: () => {},
      getItem: () => JSON.stringify([{ id: "memo-2", memoText: "오래된 판", editSeq: 1 }]),
      key: () => null,
      removeItem: () => {},
      setItem: () => {},
    } as unknown as Storage;
    const staleRes = writeAndVerifyScopedWorkspaceJson(
      UNCONVERTED_MEMO_STORAGE_KEY,
      "broker-ux02-a",
      [{ id: "memo-2", memoText: "최신 판", editSeq: 2 }],
      (items) => items.some((m) => m.id === "memo-2" && m.editSeq === 2),
      { storage: silentDropStorage }
    );
    expect(staleRes.deviceSaved).toBe(false);
  });

  it("[C02-1 / X01] saves private memo to confirmed broker_memos UUID, displays timestamp only after server confirmation, creates 0 public links, and loads 1 matching memo in another session", async () => {
    const simDb = createSimulatedMemoDb();
    mockSupabaseFrom.mockImplementation(simDb.fromImpl);
    let activeServerUser = "broker-ux02-a";
    mockRequireBroker.mockImplementation(async () => ({
      user: { id: activeServerUser },
      role: "broker",
      error: null,
    }));

    let releasePatchResponse: (() => void) | null = null;
    const capturedPatchBodies: Array<Record<string, unknown>> = [];

    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/broker/workspace/summary")) {
        if (init?.method === "PATCH") {
          const bodyObj = JSON.parse(String(init.body || "{}"));
          capturedPatchBodies.push(bodyObj);
          await new Promise<void>((resolve) => {
            releasePatchResponse = resolve;
          });
          const res = await summaryPATCH(
            new NextRequest("http://localhost:3000/api/broker/workspace/summary", {
              method: "PATCH",
              body: String(init.body || "{}"),
            })
          );
          return new Response(await res.text(), {
            status: res.status,
            headers: { "Content-Type": "application/json" },
          });
        }
        const getRes = await summaryGET(
          new NextRequest(`http://localhost:3000${url.startsWith("/") ? url : "/api/broker/workspace/summary"}`)
        );
        const json = await getRes.json();
        return new Response(JSON.stringify({ ...json, userId: activeServerUser }), {
          status: getRes.status,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    mockSearchParams = new URLSearchParams("new=1");
    window.localStorage.setItem(LAST_ACTIVE_USER_KEY, "broker-ux02-a");
    window.localStorage.setItem("credeal-ws-list-view-v1", "detailed");

    await act(async () => {
      root.render(<DealCardsWorkspacePage />);
    });
    await flushUi();

    const rawMemo =
      "서울 강남구 논현동 211-18 코너 근생빌딩 박사장님 직거래 010-9988-7766 매가 92억 (비공개)";
    const textarea = container.querySelector(
      '[data-testid="dealcard-top-memo-textarea"]'
    ) as HTMLTextAreaElement;
    await act(async () => {
      setNativeValue(textarea, rawMemo);
    });

    const saveBtn = container.querySelector(
      '[data-testid="dealcard-save-memo-only-btn"]'
    ) as HTMLButtonElement;
    await act(async () => {
      saveBtn.click();
    });

    // BEFORE server confirmation: saved timestamp MUST NOT appear yet; saving banner shows deviceSaved=true
    expect(
      container.querySelector('[data-testid="memo-persistence-saved-status"]')
    ).toBeNull();
    const inFlightBanner = container.querySelector(
      '[data-testid="memo-persistence-banner"]'
    ) as HTMLElement;
    expect(inFlightBanner?.getAttribute("data-persistence-state")).toBe("saving");
    expect(inFlightBanner?.getAttribute("data-device-saved")).toBe("true");
    expect(document.body.textContent).not.toContain("딜카드 미생성 메모' 그룹에 저장했어요");

    // Release server response
    await act(async () => {
      releasePatchResponse?.();
    });
    await flushUi();

    // Server wrote strictly 1 row to broker_memos and 0 rows to public/dealcard tables
    expect(simDb.brokerMemos).toHaveLength(1);
    const canonicalId = simDb.brokerMemos[0].id;
    expect(canonicalId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );
    expect(simDb.otherTableWrites).toHaveLength(0);
    expect(capturedPatchBodies[0].clientRequestKey).toBeTruthy();

    // AFTER server confirmation: saved status & timestamp appear, URL & list promoted to canonical UUID, 0 public links
    const savedStatus = container.querySelector(
      '[data-testid="memo-persistence-saved-status"]'
    ) as HTMLElement;
    expect(savedStatus).not.toBeNull();
    expect(savedStatus.getAttribute("data-saved-at")).toBeTruthy();
    expect(mockReplace).toHaveBeenLastCalledWith(
      `/broker/w/dealcards?memoId=${encodeURIComponent(canonicalId)}&tab=editor`
    );
    expect(container.querySelector('[data-testid="dealcard-live-link"]')).toBeNull();
    expect(container.querySelector('a[href*="/dc/"]')).toBeNull();

    // Local storage for broker-ux02-a has 1 canonical UUID memo and 0 leftover memo-* temp items
    const storedAfterSave = readScopedWorkspaceJson<Array<{ id: string; memoText: string }>>(
      UNCONVERTED_MEMO_STORAGE_KEY,
      "broker-ux02-a",
      []
    );
    expect(storedAfterSave).toHaveLength(1);
    expect(storedAfterSave[0].id).toBe(canonicalId);
    expect(storedAfterSave[0].memoText).toBe(rawMemo);

    // Open in a brand-new browser session (fresh empty localStorage) with the same account
    await act(async () => {
      root.unmount();
    });
    window.localStorage.clear();
    window.localStorage.setItem("credeal-ws-list-view-v1", "detailed");
    mockSearchParams = new URLSearchParams();
    releasePatchResponse = null;

    // Make PATCH immediate for subsequent checks
    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/broker/workspace/summary")) {
        if (init?.method === "PATCH") {
          const res = await summaryPATCH(
            new NextRequest("http://localhost:3000/api/broker/workspace/summary", {
              method: "PATCH",
              body: String(init.body || "{}"),
            })
          );
          return new Response(await res.text(), {
            status: res.status,
            headers: { "Content-Type": "application/json" },
          });
        }
        const getRes = await summaryGET(
          new NextRequest("http://localhost:3000/api/broker/workspace/summary")
        );
        const json = await getRes.json();
        return new Response(JSON.stringify({ ...json, userId: activeServerUser }), {
          status: getRes.status,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    root = createRoot(container);
    await act(async () => {
      root.render(<DealCardsWorkspacePage />);
    });
    await flushUi();

    const sessionBRow = container.querySelector(
      `[data-testid="unconverted-memo-item-${canonicalId}"]`
    ) as HTMLElement;
    expect(sessionBRow).not.toBeNull();
    expect(
      container.querySelectorAll('[data-origin-group="unconverted_memo"]')
    ).toHaveLength(1);

    await act(async () => {
      sessionBRow.click();
    });
    await flushUi();

    const sessionBTextarea = container.querySelector(
      '[data-testid="dealcard-top-memo-textarea"]'
    ) as HTMLTextAreaElement;
    expect(sessionBTextarea.value).toBe(rawMemo);

    // 03-state.md invariant: saving a SECOND distinct new memo with the EXACT same text creates 2 distinct memos (no text-hash dedup loss)
    const newBtn = container.querySelector(
      '[data-testid="workspace-new-dealcard-btn"]'
    ) as HTMLButtonElement;
    await act(async () => {
      newBtn.click();
    });
    const secondTextarea = container.querySelector(
      '[data-testid="dealcard-top-memo-textarea"]'
    ) as HTMLTextAreaElement;
    await act(async () => {
      setNativeValue(secondTextarea, rawMemo);
    });
    const secondSaveBtn = container.querySelector(
      '[data-testid="dealcard-save-memo-only-btn"]'
    ) as HTMLButtonElement;
    await act(async () => {
      secondSaveBtn.click();
    });
    await flushUi();

    expect(simDb.brokerMemos).toHaveLength(2);
    expect(simDb.brokerMemos[0].id).not.toBe(simDb.brokerMemos[1].id);
    expect(
      container.querySelectorAll('[data-origin-group="unconverted_memo"]')
    ).toHaveLength(2);
  });

  it("[C02-2 / X07] handles 503, timeout, 200+ok:false, 200+persisted:false, and malformed JSON without false success, preserves 1 recoverable memo + retry across reload, and converges on retry", async () => {
    const faultCases: Array<{
      name: string;
      expectedState: "device-only-rejected" | "uncertain";
      expectedText: string;
      forbiddenText: string;
      respond: () => Promise<Response>;
      isTimeoutCase?: boolean;
    }> = [
      {
        name: "HTTP 503 (broker_memos failure even when activity_events is available)",
        expectedState: "device-only-rejected",
        expectedText: "이 기기에 임시 보관했어요. 다른 기기에서는 아직 볼 수 없어요",
        forbiddenText: "그룹에 저장했어요",
        respond: async () => {
          const simDb = createSimulatedMemoDb();
          simDb.setFailBrokerMemosWrite(true);
          simDb.setFailActivityEventsWrite(false);
          mockSupabaseFrom.mockImplementation(simDb.fromImpl);
          mockRequireBroker.mockResolvedValue({
            user: { id: "broker-ux02-c2" },
            role: "broker",
            error: null,
          });
          const res = await summaryPATCH(
            new NextRequest("http://localhost:3000/api/broker/workspace/summary", {
              method: "PATCH",
              body: JSON.stringify({
                action: "save_memo_only",
                memoText: "503 검증 메모",
              }),
            })
          );
          expect(res.status).toBe(503);
          return new Response(await res.text(), { status: res.status });
        },
      },
      {
        name: "Client confirmation timeout (unsettled response)",
        expectedState: "uncertain",
        expectedText: "저장 결과를 확인하고 있어요",
        forbiddenText: "저장하지 못했어요",
        isTimeoutCase: true,
        respond: () => new Promise<Response>(() => {}),
      },
      {
        name: "HTTP 200 + ok:false",
        expectedState: "device-only-rejected",
        expectedText: "이 기기에 임시 보관했어요. 다른 기기에서는 아직 볼 수 없어요",
        forbiddenText: "그룹에 저장했어요",
        respond: async () =>
          new Response(JSON.stringify({ ok: false, error: "upstream rejected" }), {
            status: 200,
          }),
      },
      {
        name: "HTTP 200 + persisted:false",
        expectedState: "device-only-rejected",
        expectedText: "이 기기에 임시 보관했어요. 다른 기기에서는 아직 볼 수 없어요",
        forbiddenText: "그룹에 저장했어요",
        respond: async () =>
          new Response(
            JSON.stringify({
              ok: true,
              persisted: false,
              memo: { id: "550e8400-e29b-41d4-a716-446655440099", memoText: "미확정" },
            }),
            { status: 200 }
          ),
      },
      {
        name: "HTTP 200 + malformed/corrupted JSON body",
        expectedState: "uncertain",
        expectedText: "저장 결과를 확인하고 있어요",
        forbiddenText: "저장하지 못했어요",
        respond: async () => new Response("{broken-json-stream", { status: 200 }),
      },
    ];

    for (const fc of faultCases) {
      vi.useFakeTimers();
      window.localStorage.clear();
      window.localStorage.setItem(LAST_ACTIVE_USER_KEY, "broker-ux02-c2");
      window.localStorage.setItem("credeal-ws-list-view-v1", "detailed");
      mockSearchParams = new URLSearchParams("new=1");

      let shouldSucceedOnRetry = false;
      const retryRequests: Array<Record<string, unknown>> = [];
      const recoveredCanonicalUuid = "77777777-2222-4333-8444-777777777777";

      global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/api/broker/workspace/summary") && init?.method === "PATCH") {
          const parsed = JSON.parse(String(init.body || "{}"));
          retryRequests.push(parsed);
          if (shouldSucceedOnRetry) {
            return new Response(
              JSON.stringify({
                ok: true,
                persisted: true,
                action: "save_memo_only",
                savedAt: "2026-12-15T04:00:00.000Z",
                memo: {
                  id: recoveredCanonicalUuid,
                  ownerUserId: "broker-ux02-c2",
                  memoText: parsed.memoText,
                  routingType: "new_deal",
                  createdAt: "2026-12-15T04:00:00.000Z",
                  updatedAt: "2026-12-15T04:00:00.000Z",
                },
              }),
              { status: 200 }
            );
          }
          return fc.respond();
        }
        return new Response(
          JSON.stringify({
            ok: true,
            userId: "broker-ux02-c2",
            dealcards: [],
            unconvertedMemos: [],
          }),
          { status: 200 }
        );
      }) as unknown as typeof fetch;

      await act(async () => {
        root.render(<DealCardsWorkspacePage />);
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(50);
      });

      const rawText = `[${fc.name}] 마포구 연남동 224-15 근생 원문 메모 64억`;
      const textarea = container.querySelector(
        '[data-testid="dealcard-top-memo-textarea"]'
      ) as HTMLTextAreaElement;
      await act(async () => {
        setNativeValue(textarea, rawText);
      });

      const saveBtn = container.querySelector(
        '[data-testid="dealcard-save-memo-only-btn"]'
      ) as HTMLButtonElement;
      await act(async () => {
        saveBtn.click();
      });

      if (fc.isTimeoutCase) {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(5200);
        });
      } else {
        await act(async () => {
          await vi.advanceTimersByTimeAsync(50);
        });
      }

      // 1. ZERO false success toast, honest banner state & retry CTA rendered
      expect(document.body.textContent, fc.name).not.toContain("그룹에 저장했어요");
      expect(document.body.textContent, fc.name).not.toContain(fc.forbiddenText);
      const bannerBeforeReload = container.querySelector(
        '[data-testid="memo-persistence-banner"]'
      ) as HTMLElement;
      expect(bannerBeforeReload, fc.name).not.toBeNull();
      expect(bannerBeforeReload.getAttribute("data-persistence-state"), fc.name).toBe(
        fc.expectedState
      );
      expect(bannerBeforeReload.textContent, fc.name).toContain(fc.expectedText);
      expect(
        container.querySelector('[data-testid="memo-persistence-retry-btn"]'),
        fc.name
      ).not.toBeNull();

      // Verify device storage actually holds 1 recoverable memo
      const savedOnDevice = readScopedWorkspaceJson<
        Array<{ id: string; memoText: string; clientRequestKey?: string }>
      >(UNCONVERTED_MEMO_STORAGE_KEY, "broker-ux02-c2", []);
      expect(savedOnDevice, fc.name).toHaveLength(1);
      expect(savedOnDevice[0].memoText, fc.name).toBe(rawText);
      const firstRequestKey = retryRequests[0]?.clientRequestKey;
      expect(firstRequestKey, fc.name).toBeTruthy();

      // 2. Reload page (unmount + remount without ?new=1) and verify recoverable memo + retry CTA persist!
      await act(async () => {
        root.unmount();
      });
      mockSearchParams = new URLSearchParams();
      root = createRoot(container);
      await act(async () => {
        root.render(<DealCardsWorkspacePage />);
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(50);
      });

      expect(document.body.textContent, `${fc.name} reload`).not.toContain(
        "그룹에 저장했어요"
      );
      const reloadedTextarea = container.querySelector(
        '[data-testid="dealcard-top-memo-textarea"]'
      ) as HTMLTextAreaElement;
      expect(reloadedTextarea.value, `${fc.name} reload`).toBe(rawText);
      expect(
        container.querySelectorAll('[data-origin-group="unconverted_memo"]'),
        `${fc.name} reload`
      ).toHaveLength(1);

      const bannerAfterReload = container.querySelector(
        '[data-testid="memo-persistence-banner"]'
      ) as HTMLElement;
      expect(bannerAfterReload, `${fc.name} reload`).not.toBeNull();
      expect(
        bannerAfterReload.getAttribute("data-persistence-state"),
        `${fc.name} reload`
      ).toBe(fc.expectedState);
      expect(bannerAfterReload.textContent, `${fc.name} reload`).toContain(fc.expectedText);

      const retryBtnAfterReload = container.querySelector(
        '[data-testid="memo-persistence-retry-btn"]'
      ) as HTMLButtonElement;
      expect(retryBtnAfterReload, `${fc.name} reload`).not.toBeNull();

      // 3. Recover server health and click [다시 저장] -> reuses same clientRequestKey & promotes tempId -> canonicalUuid
      shouldSucceedOnRetry = true;
      await act(async () => {
        retryBtnAfterReload.click();
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(50);
      });

      expect(retryRequests).toHaveLength(2);
      expect(retryRequests[1].clientRequestKey, `${fc.name} retry key`).toBe(firstRequestKey);
      expect(
        container.querySelector('[data-testid="memo-persistence-saved-status"]'),
        `${fc.name} recovered`
      ).not.toBeNull();
      const afterRecoveryDevice = readScopedWorkspaceJson<Array<{ id: string }>>(
        UNCONVERTED_MEMO_STORAGE_KEY,
        "broker-ux02-c2",
        []
      );
      expect(afterRecoveryDevice, `${fc.name} post-recovery count`).toHaveLength(1);
      expect(afterRecoveryDevice[0].id, `${fc.name} canonical promotion`).toBe(
        recoveredCanonicalUuid
      );

      await act(async () => {
        root.unmount();
      });
      root = createRoot(container);
      vi.useRealTimers();
    }
  });

  it("[C02-3] shows zero false success and zero '임시 보관' copy when DB + activity + localStorage all fail, guards list departure with retry/continue editing, and rejects foreign-owner IDs", async () => {
    const simDb = createSimulatedMemoDb();
    simDb.setFailBrokerMemosWrite(true);
    simDb.setFailActivityEventsWrite(true);
    mockSupabaseFrom.mockImplementation(simDb.fromImpl);
    mockRequireBroker.mockResolvedValue({
      user: { id: "broker-ux02-c3" },
      role: "broker",
      error: null,
    });

    // Seed an existing dealcard in server GET so user can attempt list departure to it
    const existingServerCard = {
      id: "99999999-1111-4222-8333-999999999999",
      title: "종로구 관철동 업무시설",
      region: "종로구 관철동",
      use: "업무시설",
      priceBand: "150~160억",
      status: "draft",
      updatedAt: "2026-12-15T01:00:00.000Z",
      updatedAtIso: "2026-12-15T01:00:00.000Z",
      generationSource: "manual",
      card4: {
        headline: "종각역 초역세권 빌딩",
        posture: "income",
        region: "종로구 관철동",
        use: "업무시설",
        area: "연면적 450평",
        priceBand: "150~160억",
        points: ["초역세권 입지", "우량 임차 구성", "가시성 우수"],
        card4_version: 1,
      },
    };

    window.localStorage.setItem(LAST_ACTIVE_USER_KEY, "broker-ux02-c3");
    window.localStorage.setItem("credeal-ws-list-view-v1", "detailed");

    // Deny ALL localStorage writes from this point onward
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Storage disabled", "SecurityError");
    });

    let injectForeignOwnerResponse = false;
    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/broker/workspace/summary") && init?.method === "PATCH") {
        if (injectForeignOwnerResponse) {
          return new Response(
            JSON.stringify({
              ok: true,
              persisted: true,
              action: "save_memo_only",
              memo: {
                id: "88888888-2222-4333-8444-888888888888",
                ownerUserId: "foreign-broker-999",
                memoText: "타인 소유 응답",
                routingType: "new_deal",
              },
            }),
            { status: 200 }
          );
        }
        const res = await summaryPATCH(
          new NextRequest("http://localhost:3000/api/broker/workspace/summary", {
            method: "PATCH",
            body: String(init.body || "{}"),
          })
        );
        expect(res.status).toBe(503);
        return new Response(await res.text(), { status: res.status });
      }
      return new Response(
        JSON.stringify({
          ok: true,
          userId: "broker-ux02-c3",
          dealcards: [existingServerCard],
          unconvertedMemos: [],
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    await act(async () => {
      root.render(<DealCardsWorkspacePage />);
    });
    await flushUi();

    // Open new memo capture
    const newBtn = container.querySelector(
      '[data-testid="workspace-new-dealcard-btn"]'
    ) as HTMLButtonElement;
    await act(async () => {
      newBtn.click();
    });
    await flushUi();

    const rawInput =
      "서초구 반포동 55-4 단독 사옥부지 대지 130평 145억 김대표님 직통 메모";
    const textarea = container.querySelector(
      '[data-testid="dealcard-top-memo-textarea"]'
    ) as HTMLTextAreaElement;
    await act(async () => {
      setNativeValue(textarea, rawInput);
    });

    // Click [카드는 나중에, 메모만 보관] -> both server AND localStorage fail
    mockReplace.mockClear();
    const saveBtn = container.querySelector(
      '[data-testid="dealcard-save-memo-only-btn"]'
    ) as HTMLButtonElement;
    await act(async () => {
      saveBtn.click();
    });
    await flushUi();

    // ZERO false success AND ZERO '임시 보관' copy; honest both-failed message & intact input
    expect(document.body.textContent).not.toContain("그룹에 저장했어요");
    expect(document.body.textContent).not.toContain("임시 보관");
    const errBanner = container.querySelector(
      '[data-testid="memo-persistence-banner"]'
    ) as HTMLElement;
    expect(errBanner).not.toBeNull();
    expect(errBanner.getAttribute("data-persistence-state")).toBe("both-failed");
    expect(errBanner.textContent).toContain(
      "저장하지 못했어요. 입력한 내용은 이 화면에 남아 있어요"
    );
    expect(textarea.value).toBe(rawInput);
    expect(mockReplace).not.toHaveBeenCalled();

    // Attempt list departure by clicking another DealCard row in the list
    const otherCardRow = container.querySelector(
      `[data-testid="dealcard-item-${existingServerCard.id}"]`
    ) as HTMLElement;
    expect(otherCardRow).not.toBeNull();
    await act(async () => {
      otherCardRow.click();
    });
    await flushUi();

    // Departure is blocked by inline confirmation guard with [계속 쓰기] and [다시 저장]
    const departureGuard = container.querySelector(
      '[data-testid="memo-unsaved-departure-guard"]'
    ) as HTMLElement;
    expect(departureGuard).not.toBeNull();
    const continueBtn = container.querySelector(
      '[data-testid="memo-departure-continue-editing-btn"]'
    ) as HTMLButtonElement;
    const guardRetryBtn = container.querySelector(
      '[data-testid="memo-departure-retry-save-btn"]'
    ) as HTMLButtonElement;
    expect(continueBtn).not.toBeNull();
    expect(guardRetryBtn).not.toBeNull();

    // Click [계속 쓰기] and keep editing without losing a single character
    await act(async () => {
      continueBtn.click();
    });
    await flushUi();

    expect(
      container.querySelector('[data-testid="memo-unsaved-departure-guard"]')
    ).toBeNull();
    expect(textarea.value).toBe(rawInput);

    const extendedInput = `${rawInput} · 명도 조건 3개월 협의`;
    await act(async () => {
      setNativeValue(textarea, extendedInput);
    });
    expect(textarea.value).toBe(extendedInput);

    // Foreign owner ID check (client): response returning ownerUserId !== broker-ux02-c3 MUST NOT be treated as success
    injectForeignOwnerResponse = true;
    const retryBtn = container.querySelector(
      '[data-testid="memo-persistence-retry-btn"]'
    ) as HTMLButtonElement;
    await act(async () => {
      retryBtn.click();
    });
    await flushUi();

    expect(document.body.textContent).not.toContain("그룹에 저장했어요");
    expect(
      container.querySelector('[data-testid="memo-persistence-saved-status"]')
    ).toBeNull();
    expect(
      container.querySelector(
        '[data-testid="unconverted-memo-item-88888888-2222-4333-8444-888888888888"]'
      )
    ).toBeNull();

    // Foreign owner ID check (server API): broker_memos returning foreign user_id fails closed with 403 & persisted:false
    simDb.setFailBrokerMemosWrite(false);
    simDb.setOverrideInsertUserId("foreign-broker-999");
    const serverForeignRes = await summaryPATCH(
      new NextRequest("http://localhost:3000/api/broker/workspace/summary", {
        method: "PATCH",
        body: JSON.stringify({
          action: "save_memo_only",
          memoText: "소유자 불일치 검증",
        }),
      })
    );
    expect(serverForeignRes.status).toBe(403);
    const serverForeignJson = await serverForeignRes.json();
    expect(serverForeignJson.ok).toBe(false);
    expect(serverForeignJson.persisted).toBe(false);
  });

  it("[C02-4] converges lost first response + follow-up edit + same-key retry + late first response + account switch into 1 canonical memo for User A and 0 leakage to User B", async () => {
    vi.useFakeTimers();
    const simDb = createSimulatedMemoDb();
    mockSupabaseFrom.mockImplementation(simDb.fromImpl);

    let activeAuthUser = "broker-ux02-user-a";
    mockRequireBroker.mockImplementation(async () => ({
      user: { id: activeAuthUser },
      role: "broker",
      error: null,
    }));

    let releaseFirstDelayedResponse: (() => void) | null = null;
    let releaseAccountSwitchDelayedResponse: (() => void) | null = null;
    let patchCallCount = 0;
    const patchBodies: Array<Record<string, unknown>> = [];

    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/broker/workspace/summary")) {
        if (init?.method === "PATCH") {
          patchCallCount += 1;
          const myCallNo = patchCallCount;
          const rawBody = String(init.body || "{}");
          const parsedBody = JSON.parse(rawBody);
          patchBodies.push(parsedBody);

          // Server write ACTUALLY executes immediately on DB!
          const serverRes = await summaryPATCH(
            new NextRequest("http://localhost:3000/api/broker/workspace/summary", {
              method: "PATCH",
              body: rawBody,
            })
          );
          const serverBodyText = await serverRes.text();

          if (myCallNo === 1) {
            // Simulate lost/delayed HTTP response #1 arriving LAST
            await new Promise<void>((resolve) => {
              releaseFirstDelayedResponse = resolve;
            });
          } else if (myCallNo === 3) {
            // Simulate in-flight save from User A resolving AFTER account switches to User B
            await new Promise<void>((resolve) => {
              releaseAccountSwitchDelayedResponse = resolve;
            });
          }

          return new Response(serverBodyText, {
            status: serverRes.status,
            headers: { "Content-Type": "application/json" },
          });
        }

        const getRes = await summaryGET(
          new NextRequest("http://localhost:3000/api/broker/workspace/summary")
        );
        const json = await getRes.json();
        return new Response(JSON.stringify({ ...json, userId: activeAuthUser }), {
          status: getRes.status,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    window.localStorage.setItem(LAST_ACTIVE_USER_KEY, "broker-ux02-user-a");
    window.localStorage.setItem("credeal-ws-list-view-v1", "detailed");
    mockSearchParams = new URLSearchParams("new=1");

    await act(async () => {
      root.render(<DealCardsWorkspacePage />);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });

    const v1Text = "성동구 성수동2가 277-40 코너 근생 1차 작성본 88억";
    const v2Text = "성동구 성수동2가 277-40 코너 근생 2차 후속 편집본 88억 (임차 조건 보강)";

    const textarea = container.querySelector(
      '[data-testid="dealcard-top-memo-textarea"]'
    ) as HTMLTextAreaElement;
    await act(async () => {
      setNativeValue(textarea, v1Text);
    });

    // 1. Trigger Save #1: DB inserts canonical row, but response #1 is lost/delayed
    const saveBtn = container.querySelector(
      '[data-testid="dealcard-save-memo-only-btn"]'
    ) as HTMLButtonElement;
    await act(async () => {
      saveBtn.click();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5200);
    });

    expect(simDb.brokerMemos).toHaveLength(1);
    const canonicalMemoId = simDb.brokerMemos[0].id;
    const bannerUncertain = container.querySelector(
      '[data-testid="memo-persistence-banner"]'
    ) as HTMLElement;
    expect(bannerUncertain?.getAttribute("data-persistence-state")).toBe("uncertain");

    // 2. Follow-up edit while first response is still lost -> edit to v2Text
    const textareaAfterTimeout = container.querySelector(
      '[data-testid="dealcard-top-memo-textarea"]'
    ) as HTMLTextAreaElement;
    await act(async () => {
      setNativeValue(textareaAfterTimeout, v2Text);
    });

    // 3. Retry with the SAME logical clientRequestKey (Call #2 finishes immediately)
    const retryBtn = container.querySelector(
      '[data-testid="memo-persistence-retry-btn"]'
    ) as HTMLButtonElement;
    await act(async () => {
      retryBtn.click();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });

    expect(patchBodies[0].clientRequestKey).toBeTruthy();
    expect(patchBodies[1].clientRequestKey).toBe(patchBodies[0].clientRequestKey);

    // Server converged onto the SINGLE canonical row in broker_memos with updated v2Text!
    expect(simDb.brokerMemos).toHaveLength(1);
    expect(simDb.brokerMemos[0].id).toBe(canonicalMemoId);
    expect(simDb.brokerMemos[0].memo_text).toBe(v2Text);

    // 4. Now return the delayed FIRST response (carrying stale v1Text) LAST!
    await act(async () => {
      releaseFirstDelayedResponse?.();
      await vi.advanceTimersByTimeAsync(50);
    });

    // Newer v2Text MUST remain intact; zero temp memo-* copy in list, storage, or URL!
    const currentTextarea = container.querySelector(
      '[data-testid="dealcard-top-memo-textarea"]'
    ) as HTMLTextAreaElement;
    expect(currentTextarea.value).toBe(v2Text);
    expect(mockReplace).toHaveBeenLastCalledWith(
      `/broker/w/dealcards?memoId=${encodeURIComponent(canonicalMemoId)}&tab=editor`
    );
    expect(
      container.querySelectorAll('[data-origin-group="unconverted_memo"]')
    ).toHaveLength(1);

    const userAStored = readScopedWorkspaceJson<Array<{ id: string; memoText: string }>>(
      UNCONVERTED_MEMO_STORAGE_KEY,
      "broker-ux02-user-a",
      []
    );
    expect(userAStored).toHaveLength(1);
    expect(userAStored[0].id).toBe(canonicalMemoId);
    expect(userAStored[0].memoText).toBe(v2Text);

    // 5. Start another edit on User A (Call #3 held in flight), switch account to User B, then release Call #3 response!
    const v3Text = `${v2Text} · 추가 메모`;
    await act(async () => {
      setNativeValue(currentTextarea, v3Text);
    });
    const saveAgainBtn = container.querySelector(
      '[data-testid="dealcard-save-memo-only-btn"]'
    ) as HTMLButtonElement;
    await act(async () => {
      saveAgainBtn.click();
    });

    // Switch session to User B before Call #3 response arrives
    activeAuthUser = "broker-ux02-user-b";
    const syncBtn = container.querySelector(
      '[data-testid="workspace-manual-sync-btn"]'
    ) as HTMLButtonElement | null;
    if (syncBtn) {
      await act(async () => {
        syncBtn.click();
        await vi.advanceTimersByTimeAsync(50);
      });
    } else {
      await act(async () => {
        root.unmount();
      });
      mockSearchParams = new URLSearchParams();
      root = createRoot(container);
      await act(async () => {
        root.render(<DealCardsWorkspacePage />);
        await vi.advanceTimersByTimeAsync(50);
      });
    }

    // Release delayed Call #3 from User A AFTER User B is active
    await act(async () => {
      releaseAccountSwitchDelayedResponse?.();
      await vi.advanceTimersByTimeAsync(50);
    });

    // User B sees 0 memos from User A in DOM, scoped storage, and server GET
    expect(
      container.querySelectorAll('[data-origin-group="unconverted_memo"]')
    ).toHaveLength(0);
    expect(container.textContent).not.toContain("277-40");
    const userBStored = readScopedWorkspaceJson<Array<{ id: string }>>(
      UNCONVERTED_MEMO_STORAGE_KEY,
      "broker-ux02-user-b",
      []
    );
    expect(userBStored).toHaveLength(0);

    // Server DB still has strictly 1 canonical memo for User A and 0 for User B
    expect(
      simDb.brokerMemos.filter((m) => m.user_id === "broker-ux02-user-a")
    ).toHaveLength(1);
    expect(
      simDb.brokerMemos.filter((m) => m.user_id === "broker-ux02-user-b")
    ).toHaveLength(0);
  });
});
