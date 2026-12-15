// @vitest-environment jsdom
/**
 * @file src/tests/workspace/reaudit-r2-g10.test.tsx
 * @description R2-G10-01..06 acceptance verification for cross-device memo retry (>50 events),
 * split 500-row teaser vs IM summary parity, expired target non-substitution,
 * atomic ?deals=&addDealId= replacement, and server-revision conflict guard.
 */

import React, { act } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import type { SupabaseClient } from "@supabase/supabase-js";
import { handleGetWorkspaceSummary } from "@/lib/workspace/summary/get-summary";
import { handleMemoOnlyActions } from "@/lib/workspace/summary/patch-lifecycle";
import { getAggregatedBrokerHomeData } from "@/domain/broker/home-aggregated";
import {
  resolveCanonicalImUnitId,
  CANONICAL_IM_FETCH_LIMITS,
} from "@/domain/im/canonical-im-collection";
import { useNewsletterStudioDraftState } from "@/app/(broker)/broker/magazine-editor/_hooks/useNewsletterStudioDraftState";
import { LEGACY_DRAFT_STORAGE_KEY } from "@/app/(broker)/broker/magazine-editor/_components/magazine-workspace-types";
import DealCardsPage from "@/app/(broker)/broker/w/dealcards/page";
import { syncActiveBrokerSessionStorage } from "@/lib/workspace/storage-namespace";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const nav = vi.hoisted(() => ({
  pathname: "/broker/magazine-editor",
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

vi.mock("@/components/workspace/EnsureUndoToast", () => ({
  EnsureUndoToastProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useUndoToast: () => ({
    showUndoToast: vi.fn(),
    dismissUndoToast: vi.fn(),
  }),
}));

vi.mock("@/components/workspace/UndoConfirmToast", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/workspace/UndoConfirmToast")>();
  return {
    ...actual,
    useUndoToast: () => ({
      showUndoToast: vi.fn(),
      dismissUndoToast: vi.fn(),
    }),
  };
});

function makeUuid(n: number): string {
  return `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`;
}

function createR2SummarySupabase(opts: {
  userId: string;
  buildings?: Array<Record<string, unknown>>;
  documents?: Array<Record<string, unknown>>;
  workspaceItems?: Array<Record<string, unknown>>;
  activities?: Array<Record<string, unknown>>;
  memos?: Array<Record<string, unknown>>;
  failImDocs?: boolean;
}): SupabaseClient {
  const insertedMemos = [...(opts.memos ?? [])];
  const insertedActs = [...(opts.activities ?? [])];

  return {
    from: (table: string) => {
      if (table === "building_ssot_lite") {
        let rows = [...(opts.buildings ?? [])];
        const chain: any = {
          select: () => chain,
          neq: (c: string, v: unknown) => {
            rows = rows.filter((r) => r[c] !== v);
            return chain;
          },
          eq: (c: string, v: unknown) => {
            rows = rows.filter((r) => (r[c] === undefined ? true : r[c] === v));
            return chain;
          },
          in: (c: string, vals: unknown[]) => {
            const set = new Set(vals);
            rows = rows.filter((r) => set.has(r[c]));
            return chain;
          },
          order: () => chain,
          limit: (n: number) => {
            rows = rows.slice(0, n);
            return chain;
          },
          maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
          then: (res: (v: unknown) => void) => res({ data: rows, error: null }),
        };
        return chain;
      }

      if (table === "document_objects") {
        let rows = [...(opts.documents ?? [])];
        let isImQuery = false;
        const chain: any = {
          select: () => chain,
          in: (c: string, vals: unknown[]) => {
            if (c === "document_type" && vals.includes("mobile_im")) {
              isImQuery = true;
            }
            const set = new Set(vals);
            rows = rows.filter((r) => set.has(r[c]));
            return chain;
          },
          neq: (c: string, v: unknown) => {
            rows = rows.filter((r) => r[c] !== v);
            return chain;
          },
          order: (c: string, o?: { ascending?: boolean }) => {
            const asc = o?.ascending ?? false;
            rows = [...rows].sort((a, b) => {
              const av = String(a[c] || "");
              const bv = String(b[c] || "");
              return asc ? av.localeCompare(bv) : bv.localeCompare(av);
            });
            return chain;
          },
          limit: (n: number) => {
            rows = rows.slice(0, n);
            return chain;
          },
          then: (res: (v: unknown) => void) =>
            opts.failImDocs && isImQuery
              ? res({ data: null, error: { message: "SIMULATED_IM_DOCS_ERROR" } })
              : res({ data: rows, error: null }),
        };
        return chain;
      }

      if (table === "broker_memos") {
        let rows = insertedMemos;
        let pendingInsert: any = null;
        let pendingUpdate: any = null;
        const chain: any = {
          select: () => chain,
          eq: (c: string, v: unknown) => {
            rows = rows.filter((r) => r[c] === v);
            if (pendingUpdate) {
              for (const r of insertedMemos) {
                if (r[c] === v) Object.assign(r, pendingUpdate);
              }
            }
            return chain;
          },
          neq: (c: string, v: unknown) => {
            rows = rows.filter((r) => r[c] !== v);
            return chain;
          },
          in: () => chain,
          order: () => chain,
          limit: (n: number) => {
            rows = rows.slice(0, n);
            return chain;
          },
          insert: (payload: any) => {
            const newId = payload.id || makeUuid(700 + insertedMemos.length);
            const row = { ...payload, id: newId, created_at: new Date().toISOString() };
            insertedMemos.unshift(row);
            pendingInsert = row;
            return chain;
          },
          update: (payload: any) => {
            pendingUpdate = payload;
            return chain;
          },
          maybeSingle: () => Promise.resolve({ data: pendingInsert || rows[0] || null, error: null }),
          single: () => Promise.resolve({ data: pendingInsert || rows[0] || null, error: null }),
          then: (res: (v: unknown) => void) => res({ data: rows, error: null }),
        };
        return chain;
      }

      if (table === "activity_events") {
        let rows = [...insertedActs];
        const chain: any = {
          select: () => chain,
          eq: (c: string, v: unknown) => {
            if (c.includes("->")) {
              // Simulate a DB client where filtering by JSON path works OR returns exact match
              rows = rows.filter((r: any) => r?.metadata?.client_request_key === v);
              return chain;
            }
            rows = rows.filter((r) => r[c] === v);
            return chain;
          },
          in: (c: string, vals: unknown[]) => {
            const set = new Set(vals);
            rows = rows.filter((r) => set.has(r[c]));
            return chain;
          },
          or: () => chain,
          order: () => chain,
          limit: (n: number) => {
            rows = rows.slice(0, n);
            return chain;
          },
          insert: (payload: any) => {
            const row = {
              id: `act-${insertedActs.length + 1}`,
              created_at: new Date().toISOString(),
              ...payload,
            };
            insertedActs.unshift(row);
            return Promise.resolve({ data: row, error: null });
          },
          then: (res: (v: unknown) => void) => res({ data: rows, error: null }),
        };
        return chain;
      }

      const emptyChain: any = {
        select: () => emptyChain,
        eq: () => emptyChain,
        neq: () => emptyChain,
        in: () => emptyChain,
        or: () => emptyChain,
        order: () => emptyChain,
        limit: () => emptyChain,
        maybeSingle: () => Promise.resolve({ data: null, error: null }),
        then: (res: (v: unknown) => void) => res({ data: [], error: null }),
      };
      return emptyChain;
    },
    __getMemos: () => insertedMemos,
  } as unknown as SupabaseClient & { __getMemos: () => Array<Record<string, unknown>> };
}

describe("R2-G10: Cross-Device Memo Retry, 500-Row Split Queries & Atomic Replacement", () => {
  let container: HTMLDivElement;
  let root: Root;
  let originalFetch: typeof global.fetch;

  beforeEach(() => {
    originalFetch = global.fetch;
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
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("R2-G10-01: blank ?new=1 starter shows no saved timestamp or pill before user types", async () => {
    nav.pathname = "/broker/w/dealcards";
    nav.searchParamsStr = "new=1&tab=editor";
    syncActiveBrokerSessionStorage("brokerA");
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/broker/profile")) {
        return new Response(JSON.stringify({ ok: true, userId: "brokerA" }), { status: 200 });
      }
      if (url.includes("/api/broker/workspace/summary")) {
        return new Response(
          JSON.stringify({
            ok: true,
            dealcards: [],
            unconvertedMemos: [],
            ims: [],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    await act(async () => {
      root.render(<DealCardsPage />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="memo-persistence-saved-status"]')).toBeNull();
    const saveStatus = container.querySelector('[data-testid="workspace-save-status"]');
    expect(saveStatus?.getAttribute("data-save-state")).not.toBe("saved");
  });

  it("R2-G10-02: retried save_memo_only after >50 subsequent events resolves to 1 canonical broker_memo row", async () => {
    const canonMemoId = makeUuid(801);
    const clientReqKey = "req-g10-02-key";
    // 65 subsequent unconverted_memo_saved / other events push the original key past index 50
    const recentNoiseEvents = Array.from({ length: 65 }, (_, i) => ({
      id: `noise-${i}`,
      actor_id: "brokerA",
      event_type: "unconverted_memo_saved",
      entity_id: makeUuid(900 + i),
      created_at: `2026-12-15T05:${String(59 - (i % 50)).padStart(2, "0")}:00.000Z`,
      metadata: {
        memo_id: makeUuid(900 + i),
        client_request_key: `other-key-${i}`,
      },
    }));
    const originalSavedEvent = {
      id: "orig-saved",
      actor_id: "brokerA",
      event_type: "unconverted_memo_saved",
      entity_id: canonMemoId,
      created_at: "2026-12-15T04:00:00.000Z",
      metadata: {
        memo_id: canonMemoId,
        client_request_key: clientReqKey,
      },
    };

    const db = createR2SummarySupabase({
      userId: "brokerA",
      memos: [
        {
          id: canonMemoId,
          user_id: "brokerA",
          memo_text: "강남 가상빌딩 1차 메모",
          routing_type: "new_deal",
          status: "draft",
          created_at: "2026-12-15T04:00:00.000Z",
          updated_at: "2026-12-15T04:00:00.000Z",
        },
      ],
      activities: [...recentNoiseEvents, originalSavedEvent],
    });

    const body = {
      action: "save_memo_only",
      memoId: "temp-client-memo-g10",
      clientRequestKey: clientReqKey,
      memoText: "강남 가상빌딩 1차 메모 수정",
      routingType: "new_deal",
    };

    const res = await handleMemoOnlyActions({
      supabase: db as any,
      userId: "brokerA",
      role: "broker",
      body,
      action: "save_memo_only",
      brokerProfileMeta: undefined,
    });
    expect(res).not.toBeNull();
    const json = await res!.json();
    expect(res!.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.memo.id).toBe(canonMemoId);
    const mockDb = db as unknown as { __getMemos: () => Array<{ memo_text: string }> };
    expect(mockDb.__getMemos()).toHaveLength(1);
    expect(mockDb.__getMemos()[0].memo_text).toBe("강남 가상빌딩 1차 메모 수정");
  });

  it("R2-G10-03 & R2-G10-04: 500 blind_teasers do not evict an older IM; Home vs Summary represent identical IM IDs and surface query errors honestly", async () => {
    const ownerId = "brokerA";
    const oldImBldId = makeUuid(1);
    const teaserDocs = Array.from(
      { length: CANONICAL_IM_FETCH_LIMITS.documents },
      (_, idx) => ({
        id: makeUuid(2000 + idx),
        building_id: oldImBldId,
        document_type: "blind_teaser",
        title: `티저 ${idx + 1}`,
        status: "published",
        updated_at: `2026-12-15T01:${String(idx % 60).padStart(2, "0")}:00.000Z`,
        created_at: `2026-12-15T01:00:00.000Z`,
      }),
    );
    const oldImDoc = {
      id: makeUuid(5001),
      building_id: oldImBldId,
      document_type: "mobile_im",
      title: "오래된 핵심 제안서 A",
      status: "published",
      updated_at: "2026-12-01T00:00:00.000Z",
      created_at: "2026-12-01T00:00:00.000Z",
    };

    const db = createR2SummarySupabase({
      userId: ownerId,
      buildings: [
        {
          id: oldImBldId,
          owner_id: ownerId,
          area_signal: "강남구 역삼동",
          asset_type: "근린생활시설",
          status: "published",
          updated_at: "2026-12-10T00:00:00.000Z",
          layers: { asset_identity: { building_name: "오래된 핵심 빌딩 A", address: "강남구 역삼동 1" } },
        },
      ],
      documents: [...teaserDocs, oldImDoc],
    });

    const [homeData, summaryData] = await Promise.all([
      getAggregatedBrokerHomeData(db, ownerId),
      handleGetWorkspaceSummary({
        supabase: db,
        userId: ownerId,
        role: "broker",
        targetId: makeUuid(99999), // expired/non-existent target ID must trigger missingTarget without substituting B
        brokerProfile: null,
      }),
    ]);

    expect(homeData.doors.im.badge.count).toBe(1);
    expect(summaryData.imList).toHaveLength(1);
    expect(resolveCanonicalImUnitId(summaryData.imList[0])).toBe(makeUuid(5001));
    expect((summaryData as { imQueryOk?: boolean }).imQueryOk).toBe(true);
    expect((summaryData as { missingTarget?: { id: string } }).missingTarget?.id).toBe(
      makeUuid(99999),
    );

    // Query error must set imQueryOk: false instead of masking failure as 0
    const errDb = createR2SummarySupabase({
      userId: ownerId,
      buildings: [
        {
          id: oldImBldId,
          owner_id: ownerId,
          area_signal: "강남구 역삼동",
          asset_type: "근린생활시설",
          status: "draft",
          updated_at: "2026-12-10T00:00:00.000Z",
          layers: { asset_identity: { building_name: "A" } },
        },
      ],
      failImDocs: true,
    });
    const errSummary = await handleGetWorkspaceSummary({
      supabase: errDb,
      userId: ownerId,
      role: "broker",
      targetId: null,
      brokerProfile: null,
    });
    expect((errSummary as { imQueryOk?: boolean }).imQueryOk).toBe(false);
  });

  it("R2-G10-05 & R2-G10-06: ABCDEF+G replacement preserves order/comments on cancel, replaces C->G cleanly, and halts without silent overwrite on concurrent cross-tab edit", async () => {
    nav.pathname = "/broker/magazine-editor";
    nav.searchParamsStr = "";

    const baseDeals = ["d-A", "d-B", "d-C", "d-D", "d-E", "d-F", "d-G"].map((id) => ({
      id,
      title: `매물 ${id}`,
      region: "강남구",
      use: "근린",
      priceBand: "50억",
      area: "200평",
      status: "published",
      points: ["입지", "수익", "임대"],
    }));

    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/broker/buildings")) {
        return new Response(
          JSON.stringify({ ok: true, items: baseDeals }),
          { status: 200 },
        );
      }
      if (url.includes("/api/broker/workspace/summary")) {
        return new Response(
          JSON.stringify({ ok: true, dealcards: baseDeals, ims: [] }),
          { status: 200 },
        );
      }
      if (url.includes("/api/magazine/editions")) {
        return new Response(
          JSON.stringify({ ok: true, editions: [], subscriberCount: 0 }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    let hookApi!: ReturnType<typeof useNewsletterStudioDraftState>;
    function Harness() {
      hookApi = useNewsletterStudioDraftState();
      return <div data-testid="draft-harness" />;
    }

    await act(async () => {
      root.render(<Harness />);
      await new Promise((resolve) => setTimeout(resolve, 40));
    });

    await act(async () => {
      hookApi.setSelectedDealIds(["d-A", "d-B", "d-C", "d-D", "d-E", "d-F"]);
      hookApi.setDealComments({ "d-A": "A 코멘트", "d-C": "C 코멘트", "d-F": "F 코멘트" });
    });

    // 1) Try adding G -> cancel -> verify ABCDEF intact
    await act(async () => {
      hookApi.requestDealAddition(["d-G"], "manual");
    });
    expect(hookApi.pendingDealReplacement?.selectedIncomingId).toBe("d-G");
    await act(async () => {
      hookApi.cancelDealReplacement();
    });
    expect(hookApi.selectedDealIds).toEqual(["d-A", "d-B", "d-C", "d-D", "d-E", "d-F"]);

    // 2) Replace C with G -> ABGDEF, remaining comments preserved
    await act(async () => {
      hookApi.requestDealAddition(["d-G"], "manual");
    });
    await act(async () => {
      hookApi.selectDealReplacementTarget("d-C");
    });
    let confirmed = false;
    await act(async () => {
      confirmed = hookApi.confirmDealReplacement();
    });
    expect(confirmed).toBe(true);
    expect(hookApi.selectedDealIds).toEqual(["d-A", "d-B", "d-G", "d-D", "d-E", "d-F"]);
    expect(hookApi.dealComments["d-A"]).toBe("A 코멘트");
    expect(hookApi.dealComments["d-F"]).toBe("F 코멘트");
    expect(hookApi.dealComments["d-C"]).toBeUndefined();

    // 3) Re-adding G yields already_included notice with zero duplicates
    await act(async () => {
      const plan = hookApi.requestDealAddition(["d-G"], "manual");
      expect(plan.kind).toBe("already_included");
    });
    expect(hookApi.selectedDealIds).toEqual(["d-A", "d-B", "d-G", "d-D", "d-E", "d-F"]);

    // 4) Concurrent cross-tab localStorage mutation while replacement modal is open
    await act(async () => {
      hookApi.requestDealAddition(["d-C"], "manual");
    });
    await act(async () => {
      hookApi.selectDealReplacementTarget("d-F");
    });

    // Simulate Tab B updating all persisted slot keys behind Tab A's back
    const mutatedKeys = Array.from(
      { length: window.localStorage.length },
      (_, i) => window.localStorage.key(i),
    ).filter((k): k is string => Boolean(k));
    expect(mutatedKeys.length).toBeGreaterThan(0);
    for (const storageKey of mutatedKeys) {
      const rawDraft = window.localStorage.getItem(storageKey);
      const parsedDraft = rawDraft ? JSON.parse(rawDraft) : {};
      window.localStorage.setItem(
        storageKey,
        JSON.stringify({
          ...parsedDraft,
          selectedDealIds: ["d-F", "d-E", "d-D", "d-G", "d-B", "d-A"],
          savedAt: "2099-01-01T00:00:00.000Z",
        }),
      );
    }

    let conflictResult = true;
    await act(async () => {
      conflictResult = hookApi.confirmDealReplacement();
    });
    expect(conflictResult).toBe(false);
    expect(hookApi.pendingDealReplacement?.selectedEvictId).toBeNull();
    expect(hookApi.pendingDealReplacement?.conflictNotice).toContain("다른 탭에서 추천 매물 구성이 변경되었습니다");
    expect(hookApi.selectedDealIds).toEqual(["d-F", "d-E", "d-D", "d-G", "d-B", "d-A"]);
  });
});
