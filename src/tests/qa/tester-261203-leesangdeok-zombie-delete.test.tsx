// @vitest-environment jsdom
/**
 * @file src/tests/qa/tester-261203-leesangdeok-zombie-delete.test.tsx
 * @description Regression suite for 2026-12-03 beta tester (이상덕) DealCard zombie resurrection audit:
 *  - [Z-01] Dual-ID split-brain: upserting with `bld-*` legacy ID then deleting by canonical UUID
 *           propagates tombstones to both `canonical_id` and `legacy_id` so `activity_events` never resurrects `bld-*` ghosts.
 *  - [Z-02] Cross-domain IM resurrection: an active `building_ssot_lite` (`public_signal_ready`) row
 *           shared by a published IM never resurrects an `archived` DealCard `workspace_items` row.
 *  - [Z-03] Ancient `dealcard_deleted` events never hide an authoritative active `workspace_items` row
 *           whose `updated_at` is strictly newer than the historical delete event.
 *  - [Z-04] Client last-item delete: deleting the final DealCard yields a clean 0-item empty state
 *           without spawning a phantom `"새 메모 · 딜카드 작성 중"` starter row.
 *  - [Z-05] Client localStorage sync: server-backed UUID cards absent from `GET /api/broker/workspace/summary`
 *           are pruned from `localStorage` instead of resurrecting as fake unsynced local drafts.
 */
import React, { act } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import DealCardsWorkspacePage from "@/app/(broker)/broker/w/dealcards/page";
import { handleGetWorkspaceSummary } from "@/lib/workspace/summary/get-summary";
import { handlePatchWorkspaceUpsert } from "@/lib/workspace/summary/patch-upsert";
import { handlePatchWorkspaceLifecycle } from "@/lib/workspace/summary/patch-lifecycle";
import { resetWorkspaceRepositoryCacheForTests } from "@/lib/workspace/workspace-repository";
import { deleteQuickImRecord } from "@/lib/im-lite/quick-generate-store";
import { DEALCARDS_STORAGE_KEY } from "@/app/(broker)/broker/w/dealcards/_components/dealcards-types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockReplace = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: mockReplace, prefetch: vi.fn() }),
  usePathname: () => "/broker/w/dealcards",
  useSearchParams: () => new URLSearchParams(),
}));

const TESTER_UID = "ba89ab53-203d-4c24-a9fe-36c0e0864959";
const SHARED_BLD_UUID = "3dd7bd9e-f1e5-44b1-a6f2-6d6e16f52e54";
const IM_DOC_UUID = "82173820-60bd-4086-ab65-1c8162c68de5";
const DELETED_SERVER_UUID = "98554ea7-e9c4-4253-abc5-17aad2fc3554";

type MockRow = Record<string, any>;

function createInMemorySupabase(initial: Record<string, MockRow[]>) {
  const db: Record<string, MockRow[]> = structuredClone(initial);
  const ensure = (t: string) => {
    if (!db[t]) db[t] = [];
    return db[t];
  };

  const matchOrClause = (row: MockRow, expr: string): boolean => {
    return expr.split(",").some((part) => {
      const m = part.trim().match(/^([a-zA-Z0-9_>-]+)\.eq\.(.+)$/);
      if (!m) return false;
      const [, field, expected] = m;
      if (field.includes("->>")) {
        const segs = field.split(/->+/).map((s) => s.trim());
        let cur: any = row;
        for (const seg of segs) cur = cur?.[seg];
        return String(cur ?? "") === expected;
      }
      return String(row[field] ?? "") === expected;
    });
  };

  const from = vi.fn((table: string) => {
    const filters: Array<(r: MockRow) => boolean> = [];
    let mode: "select" | "insert" | "update" | "delete" = "select";
    let payload: any = null;
    let orderCol: string | null = null;
    let orderAsc = true;
    let limitCount: number | null = null;
    let wantSingle = false;

    const run = () => {
      const rows = ensure(table);
      if (mode === "select") {
        let matched = rows.filter((r) => filters.every((fn) => fn(r))).map((r) => structuredClone(r));
        if (orderCol) {
          const c = orderCol;
          matched.sort((a, b) =>
            orderAsc
              ? String(a[c] ?? "").localeCompare(String(b[c] ?? ""))
              : String(b[c] ?? "").localeCompare(String(a[c] ?? ""))
          );
        }
        if (limitCount !== null) matched = matched.slice(0, limitCount);
        return { data: wantSingle ? matched[0] ?? null : matched, error: null };
      }
      if (mode === "insert") {
        const list = Array.isArray(payload) ? payload : [payload];
        const now = new Date().toISOString();
        const inserted = list.map((it) => {
          const rec = {
            id: it?.id || crypto.randomUUID(),
            created_at: now,
            updated_at: now,
            ...structuredClone(it),
          };
          rows.push(rec);
          return structuredClone(rec);
        });
        return { data: wantSingle ? inserted[0] ?? null : inserted, error: null };
      }
      if (mode === "update") {
        const matched = rows.filter((r) => filters.every((fn) => fn(r)));
        const updated = matched.map((r) => {
          Object.assign(r, structuredClone(payload));
          return structuredClone(r);
        });
        return { data: wantSingle ? updated[0] ?? null : updated, error: null };
      }
      const remaining = rows.filter((r) => !filters.every((fn) => fn(r)));
      db[table] = remaining;
      return { data: null, error: null };
    };

    const builder: any = {
      select: () => builder,
      insert: (d: any) => {
        mode = "insert";
        payload = d;
        return builder;
      },
      update: (d: any) => {
        mode = "update";
        payload = d;
        return builder;
      },
      delete: () => {
        mode = "delete";
        return builder;
      },
      eq: (col: string, val: unknown) => {
        filters.push((r) => r[col] === val);
        return builder;
      },
      neq: (col: string, val: unknown) => {
        filters.push((r) => r[col] !== val);
        return builder;
      },
      in: (col: string, vals: unknown[]) => {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      is: (col: string, val: unknown) => {
        filters.push((r) => (val === null ? r[col] === null || r[col] === undefined : r[col] === val));
        return builder;
      },
      or: (expr: string) => {
        filters.push((r) => matchOrClause(r, expr));
        return builder;
      },
      order: (col: string, opts?: { ascending?: boolean }) => {
        orderCol = col;
        orderAsc = opts?.ascending ?? true;
        return builder;
      },
      limit: (n: number) => {
        limitCount = n;
        return builder;
      },
      range: (fromIdx: number, toIdx: number) => {
        limitCount = toIdx - fromIdx + 1;
        return builder;
      },
      maybeSingle: () => {
        wantSingle = true;
        return Promise.resolve(run());
      },
      single: () => {
        wantSingle = true;
        return Promise.resolve(run());
      },
      then: (onFulfilled: any, onRejected: any) => Promise.resolve(run()).then(onFulfilled, onRejected),
    };
    return builder;
  });

  return { db, client: { from } };
}

describe("2026-12-03 Tester 이상덕 DealCard Zombie Deletion Audit Regressions", () => {
  const originalFetch = global.fetch;
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
    resetWorkspaceRepositoryCacheForTests();
    deleteQuickImRecord("bld-1796179402031-shen");
    window.localStorage.clear();
  });

  afterEach(async () => {
    global.fetch = originalFetch;
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }
    if (container) {
      container.remove();
      container = null;
    }
  });

  it("[Z-01] deleting by canonical UUID suppresses legacy bld-* activity_events ghost resurrection", async () => {
    const legacyId = "bld-1796179402031-shen";
    const { client } = createInMemorySupabase({
      workspace_items: [],
      building_ssot_lite: [],
      document_objects: [],
      broker_memos: [],
      activity_events: [],
    });

    // 1. Client upserts a DealCard using its initial bld-* client ID
    const upsertRes = await handlePatchWorkspaceUpsert({
      supabase: client as any,
      userId: TESTER_UID,
      role: "broker",
      action: "upsert",
      buildingId: legacyId,
      body: {
        action: "upsert",
        buildingId: legacyId,
        card4: {
          headline: "판교 핵심 코너 근생빌딩",
          posture: "income",
          region: "분당구 삼평동",
          use: "근린생활시설",
          area: "연면적 620평",
          priceBand: "380~410억",
          points: ["판교역 도보권", "우량 임차인 만실", "안정적 임대수익"],
          card4_version: 1,
        },
        generationSource: "ai_memo",
      },
      brokerProfileMeta: undefined,
      uuidOwnerVerified: false,
      buildingExistsInSsot: false,
    });
    const upsertJson = await upsertRes.json();
    expect(upsertJson.ok).toBe(true);
    const canonicalUuid = String(upsertJson.id);
    expect(canonicalUuid).toMatch(/^[0-9a-f-]{36}$/i);

    // 2. Client deletes the promoted DealCard using its canonical UUID
    const delRes = await handlePatchWorkspaceLifecycle({
      supabase: client as any,
      userId: TESTER_UID,
      role: "broker",
      action: "delete",
      buildingId: canonicalUuid,
      body: { action: "delete", buildingId: canonicalUuid },
      brokerProfileMeta: undefined,
      uuidOwnerVerified: false,
    });
    expect(delRes).not.toBeNull();
    const delJson = await delRes!.json();
    expect(delJson.ok).toBe(true);

    // 3. Subsequent GET summary must return 0 DealCards (neither canonicalUuid nor bld-* resurrects)
    const summary = await handleGetWorkspaceSummary({
      supabase: client as any,
      userId: TESTER_UID,
      role: "broker",
      targetId: null,
      brokerProfile: null,
    });
    expect(summary.dealcards).toEqual([]);
  });

  it("[Z-02] active building_ssot_lite for a published IM never resurrects an archived DealCard workspace_items row", async () => {
    const { client } = createInMemorySupabase({
      building_ssot_lite: [
        {
          id: SHARED_BLD_UUID,
          owner_id: TESTER_UID,
          area_signal: "영등포구 양평동",
          asset_type: "업무시설",
          price_band: "240~260억",
          status: "public_signal_ready",
          updated_at: "2026-12-03T05:20:46.000Z",
          layers: {},
        },
      ],
      workspace_items: [
        {
          id: SHARED_BLD_UUID,
          owner_id: TESTER_UID,
          kind: "dealcard",
          legacy_id: "bld-1795575149786-eb51",
          building_id: SHARED_BLD_UUID,
          status: "archived",
          title: "선유도역 급행 3분 코너입지",
          price_band: "240~260억",
          version: 230,
          deleted_at: null,
          updated_at: "2026-12-03T05:20:47.000Z",
          draft_payload: {
            card4: {
              headline: "선유도역 급행 3분 코너입지",
              posture: "income",
              region: "영등포구 양평동",
              use: "업무시설",
              area: "연면적 850평",
              priceBand: "240~260억",
              points: ["선유도역 3분", "코너 가시성", "안정 수익"],
              card4_version: 230,
            },
          },
        },
        {
          id: IM_DOC_UUID,
          owner_id: TESTER_UID,
          kind: "im",
          legacy_id: null,
          building_id: SHARED_BLD_UUID,
          status: "published",
          title: "영등포구 양평동 더레드빌딩 좋은 선택지",
          address: "영등포구 양평동",
          price_band: "240~260억",
          version: 36,
          deleted_at: null,
          updated_at: "2026-12-03T06:02:52.000Z",
          draft_payload: {
            id: IM_DOC_UUID,
            buildingId: SHARED_BLD_UUID,
            title: "영등포구 양평동 더레드빌딩 좋은 선택지",
          },
        },
      ],
      document_objects: [],
      broker_memos: [],
      activity_events: [
        {
          id: "ev-del-legacy-only",
          actor_id: TESTER_UID,
          event_type: "dealcard_deleted",
          entity_id: TESTER_UID,
          metadata: { building_id: "bld-1795575149786-eb51" },
          created_at: "2026-12-02T01:33:31.000Z",
        },
      ],
    });

    const summary = await handleGetWorkspaceSummary({
      supabase: client as any,
      userId: TESTER_UID,
      role: "broker",
      targetId: null,
      brokerProfile: null,
    });

    expect(summary.dealcards).toEqual([]);
    expect(summary.imList).toHaveLength(1);
    expect(summary.imList[0].id).toBe(IM_DOC_UUID);
  });

  it("[Z-03] ancient dealcard_deleted event does not hide a restored/newer active workspace_items row", async () => {
    const { client } = createInMemorySupabase({
      building_ssot_lite: [],
      document_objects: [],
      broker_memos: [],
      workspace_items: [
        {
          id: DELETED_SERVER_UUID,
          owner_id: TESTER_UID,
          kind: "dealcard",
          legacy_id: "bld-restored-later",
          building_id: null,
          status: "sent",
          title: "서초구 서초동 업무시설",
          price_band: "220~240억",
          version: 5,
          deleted_at: null,
          updated_at: "2026-12-03T08:00:00.000Z",
          draft_payload: {
            card4: {
              headline: "서초역 도보 2분 코너 사옥",
              posture: "owner_occupied",
              region: "서초구 서초동",
              use: "업무시설",
              area: "연면적 520평",
              priceBand: "220~240억",
              points: ["서초역 초역세권", "즉시 사옥 입주", "자주식 주차"],
              card4_version: 5,
            },
          },
        },
      ],
      activity_events: [
        {
          id: "ev-ancient-delete",
          actor_id: TESTER_UID,
          event_type: "dealcard_deleted",
          entity_id: DELETED_SERVER_UUID,
          metadata: { building_id: DELETED_SERVER_UUID, legacy_id: "bld-restored-later" },
          created_at: "2026-11-10T00:00:00.000Z",
        },
      ],
    });

    const summary = await handleGetWorkspaceSummary({
      supabase: client as any,
      userId: TESTER_UID,
      role: "broker",
      targetId: null,
      brokerProfile: null,
    });

    expect(summary.dealcards).toHaveLength(1);
    expect((summary.dealcards[0] as Record<string, unknown>).id).toBe(DELETED_SERVER_UUID);
  });

  it("[Z-04 & Z-05] client prunes server-deleted UUIDs from localStorage and leaves a 0-item list after deleting the last card", async () => {
    const nowIso = new Date().toISOString();
    // Seed localStorage with 1 server-deleted UUID ghost + 1 active server card
    window.localStorage.setItem(
      DEALCARDS_STORAGE_KEY,
      JSON.stringify([
        {
          id: DELETED_SERVER_UUID,
          canonicalId: DELETED_SERVER_UUID,
          title: "분당구 삼평동 근린생활시설",
          region: "분당구 삼평동",
          use: "근린생활시설",
          priceBand: "380~410억",
          status: "draft",
          updatedAt: nowIso,
          card4: {
            headline: "분당구 삼평동 근린생활시설",
            posture: "income",
            region: "분당구 삼평동",
            use: "근린생활시설",
            area: "연면적 600평",
            priceBand: "380~410억",
            points: ["판교역 인접", "전층 만실", "우량 임차인"],
            card4_version: 1,
          },
        },
      ])
    );

    const patchCalls: Array<Record<string, unknown>> = [];
    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init?.method || "GET").toUpperCase();
      if (url.includes("/api/broker/workspace/summary") && method === "GET") {
        return new Response(
          JSON.stringify({
            ok: true,
            dealcards: [
              {
                id: "7b0417e5-b0f1-4214-93ee-5605836d60f4",
                canonicalId: "7b0417e5-b0f1-4214-93ee-5605836d60f4",
                title: "강남구 역삼동 근린생활시설",
                region: "강남구 역삼동",
                use: "근린생활시설",
                priceBand: "140~160억",
                status: "draft",
                updatedAt: nowIso,
                updatedAtIso: nowIso,
                card4: {
                  headline: "역삼역 도보 4분 코너 빌딩",
                  posture: "income",
                  region: "강남구 역삼동",
                  use: "근린생활시설",
                  area: "연면적 310평",
                  priceBand: "140~160억",
                  points: ["역삼역 도보 4분", "코너 가시성 우수", "안정적 임대수익"],
                  card4_version: 1,
                },
              },
            ],
            unconvertedMemos: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/api/broker/workspace/summary") && method === "PATCH") {
        const parsed = JSON.parse(String(init?.body || "{}"));
        patchCalls.push(parsed);
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true, data: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root!.render(<DealCardsWorkspacePage />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // [Z-05] Server-deleted UUID cached in localStorage must NOT resurrect
    expect(
      container.querySelector(`[data-testid="dealcard-item-${DELETED_SERVER_UUID}"]`)
    ).toBeNull();
    // Only the 1 active server card is rendered
    const activeRowId = "7b0417e5-b0f1-4214-93ee-5605836d60f4";
    expect(container.querySelector(`[data-testid="dealcard-item-${activeRowId}"]`)).not.toBeNull();

    // [Z-04] Delete the last remaining DealCard -> list becomes cleanly empty (NO phantom "새 메모 · 딜카드 작성 중" row!)
    await act(async () => {
      (
        container!.querySelector(
          `[data-testid="dealcard-delete-${activeRowId}"]`
        ) as HTMLButtonElement
      ).click();
    });
    await act(async () => {
      (
        document.body.querySelector(
          '[data-testid="confirm-delete-confirm-btn"]'
        ) as HTMLButtonElement
      ).click();
    });

    expect(container.querySelectorAll('[data-testid^="dealcard-item-"]').length).toBe(0);
    expect(container.textContent).not.toContain("새 메모 · 딜카드 작성 중");
    expect(
      patchCalls.some((b) => b.action === "delete" && b.buildingId === activeRowId)
    ).toBe(true);
    // Editor capture card remains ready for new memo input
    expect(container.querySelector('[data-testid="paired-memo-top-card"]')).not.toBeNull();
  });
});
