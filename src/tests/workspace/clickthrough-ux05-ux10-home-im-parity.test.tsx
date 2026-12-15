// @vitest-environment jsdom
/**
 * @file src/tests/workspace/clickthrough-ux05-ux10-home-im-parity.test.tsx
 * @description Clickthrough Acceptance Suite for UX-05 (C05-1..C05-4) & UX-10 (C10-1..C10-4, X01, X02, X06).
 * Uses strictly synthetic fixtures from `docs/chatgpt-ux/2026-12-15-clickthrough/qa/fixtures.json`.
 */

import React, { act } from "react";
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import type { SupabaseClient } from "@supabase/supabase-js";
import ImWorkspacePage from "@/app/(broker)/broker/w/im/page";
import { ImListSidebar } from "@/app/(broker)/broker/w/im/_components/ImListSidebar";
import {
  IM_STORAGE_KEY,
  type ImListItem,
} from "@/app/(broker)/broker/w/im/_components/im-workspace-types";
import { reconcileServerImListWithLocal } from "@/app/(broker)/broker/w/im/_lib/im-page-helpers";
import {
  CANONICAL_IM_FETCH_LIMITS,
  diagnoseImCollectionStages,
  selectCanonicalImRepresentatives,
} from "@/domain/im/canonical-im-collection";
import { getAggregatedBrokerHomeData } from "@/domain/broker/home-aggregated";
import { handleGetWorkspaceSummary } from "@/lib/workspace/summary/get-summary";
import {
  BrokerHome4Doors,
  splitDoorBadgeResponsivePrefix,
} from "@/app/(broker)/broker/_components/BrokerHome4Doors";
import {
  FONT_SCALE_STORAGE_KEY,
  getFontScaleSnapshot,
} from "@/components/workspace/FontScaleToggle";
import { resetWorkspaceRepositoryCacheForTests } from "@/lib/workspace/workspace-repository";
import {
  syncActiveBrokerSessionStorage,
  writeScopedWorkspaceJson,
} from "@/lib/workspace/storage-namespace";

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

interface SyntheticDbFixture {
  userId?: string;
  buildings?: Array<Record<string, unknown>>;
  workspaceItems?: Array<Record<string, unknown>>;
  documents?: Array<Record<string, unknown>>;
  activities?: Array<Record<string, unknown>>;
  gateRequests?: Array<Record<string, unknown>>;
  editions?: Array<Record<string, unknown>>;
  memos?: Array<Record<string, unknown>>;
}

function createSyntheticSupabase(fixture: SyntheticDbFixture): SupabaseClient {
  return {
    from: (table: string) => {
      let currentRows: Array<Record<string, unknown>> = [];
      if (table === "building_ssot_lite" || table === "buildings") {
        currentRows = [...(fixture.buildings ?? [])];
      } else if (table === "workspace_items") {
        currentRows = [...(fixture.workspaceItems ?? [])];
      } else if (table === "document_objects") {
        currentRows = [...(fixture.documents ?? [])];
      } else if (table === "activity_events" || table === "activities") {
        currentRows = [...(fixture.activities ?? [])];
      } else if (table === "gate_requests") {
        currentRows = [...(fixture.gateRequests ?? [])];
      } else if (table === "magazine_editions") {
        currentRows = [...(fixture.editions ?? [])];
      } else if (table === "broker_memos") {
        currentRows = [...(fixture.memos ?? [])];
      } else if (table === "profiles") {
        currentRows = [
          {
            id: fixture.userId ?? "brokerA",
            display_name: "가상 중개인",
            company: "가상중개사무소",
            phone: "010-0000-0000",
            role: "broker",
          },
        ];
      } else if (table === "broker_profiles") {
        currentRows = [
          {
            user_id: fixture.userId ?? "brokerA",
            slug: "sim-broker-a",
            office_reg_number: "11110-2026-00001",
            office_address: "서울 마포구 동교동 가상로 1",
            representative_name: "가상 중개인",
          },
        ];
      }

      let headCountMode = false;
      const chain: Record<string, unknown> = {
        select: (_cols?: string, opts?: { count?: string; head?: boolean }) => {
          if (opts?.head) headCountMode = true;
          return chain;
        },
        eq: (col: string, val: unknown) => {
          currentRows = currentRows.filter((r) => {
            if (r[col] === undefined) return true;
            return r[col] === val;
          });
          return chain;
        },
        neq: (col: string, val: unknown) => {
          currentRows = currentRows.filter((r) => r[col] !== val);
          return chain;
        },
        in: (col: string, vals: unknown[]) => {
          const set = new Set(vals);
          currentRows = currentRows.filter((r) => {
            if (r[col] === undefined) return true;
            return set.has(r[col]);
          });
          return chain;
        },
        is: (col: string, val: unknown) => {
          currentRows = currentRows.filter((r) => (r[col] ?? null) === val);
          return chain;
        },
        or: () => chain,
        order: (col: string, opts?: { ascending?: boolean }) => {
          const asc = opts?.ascending ?? true;
          currentRows = [...currentRows].sort((a, b) => {
            const av = String(a[col] || "");
            const bv = String(b[col] || "");
            return asc ? av.localeCompare(bv) : bv.localeCompare(av);
          });
          return chain;
        },
        limit: (n: number) => {
          currentRows = currentRows.slice(0, n);
          return chain;
        },
        maybeSingle: () =>
          Promise.resolve({
            data: currentRows[0] ?? null,
            error: null,
          }),
        single: () =>
          Promise.resolve({
            data: currentRows[0] ?? null,
            error: null,
          }),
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

function makeWorkspaceImRow(params: {
  wsId: string;
  docId: string;
  buildingId: string;
  ownerId?: string;
  title: string;
  address: string;
  status?: "draft" | "published" | "archived";
  updatedAt?: string;
  documentId?: string;
  deletedAt?: string | null;
}): Record<string, unknown> {
  const ts = params.updatedAt ?? "2026-12-15T01:00:00.000Z";
  return {
    id: params.wsId,
    owner_id: params.ownerId ?? "brokerA",
    kind: "im",
    legacy_id: params.docId,
    building_id: params.buildingId,
    status: params.status ?? "draft",
    title: params.title,
    address: params.address,
    price_band: "70~80억",
    draft_payload: {
      imItem: {
        id: params.docId,
        buildingId: params.buildingId,
        ...(params.documentId ? { documentId: params.documentId } : {}),
        title: params.title,
        address: params.address,
        askingPriceManwon: 750000,
        grossYieldPct: 3.1,
        investmentPosture: "core_income",
      },
    },
    published_snapshot: params.status === "published" ? { title: params.title } : null,
    version: 1,
    deleted_at: params.deletedAt ?? null,
    created_at: ts,
    updated_at: ts,
  };
}

function setNativeInputValue(el: HTMLInputElement, val: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, val);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("Clickthrough Acceptance: UX-05 (IM Parity) & UX-10 (Home First Viewport & Priority)", () => {
  let root: Root;
  let container: HTMLDivElement;
  let originalFetch: typeof global.fetch;

  beforeEach(() => {
    resetWorkspaceRepositoryCacheForTests();
    originalFetch = global.fetch;
    nav.push.mockReset();
    nav.replace.mockReset();
    nav.refresh.mockReset();
    nav.pathname = "/broker";
    nav.searchParamsStr = "";
    window.localStorage.clear();
    window.sessionStorage.clear();
    delete document.documentElement.dataset.fontScale;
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

  it("C05-1: 10 remote IMs vs 7-item local cache shows syncing state before join and achieves 0 ID set-difference after completion", async () => {
    const ownerId = "brokerA";
    const remoteIds = ["i1", "i2", "i3", "i4", "i5", "i6", "i7", "i8", "i9", "i10"];
    const cachedIds = ["i1", "i2", "i3", "i4", "i5", "i6", "i7"];

    const wsRows = remoteIds.map((id, idx) =>
      makeWorkspaceImRow({
        wsId: makeUuid(100 + idx),
        docId: id,
        buildingId: makeUuid(200 + idx),
        ownerId,
        title: `가상 시험빌딩 ${id}`,
        address: `마포구 동교동 ${idx + 1}`,
        status: id === "i8" ? "published" : "draft",
        updatedAt: `2026-12-15T01:${String(idx).padStart(2, "0")}:00.000Z`,
      }),
    );

    const db = createSyntheticSupabase({ userId: ownerId, workspaceItems: wsRows });
    const homeData = await getAggregatedBrokerHomeData(db, ownerId);
    const summaryData = await handleGetWorkspaceSummary({
      supabase: db,
      userId: ownerId,
      role: "broker",
      targetId: null,
      brokerProfile: { displayName: "가상 중개인", company: "가상중개사무소", phone: "010-0000-0000" },
    });

    expect(homeData.doors.im.badge.count).toBe(10);
    expect(summaryData.ims).toHaveLength(10);

    // Pre-seed Tab B with only i1..i7 cached (omitting published i8 and drafts i9, i10)
    syncActiveBrokerSessionStorage(ownerId);
    const cachedItems: ImListItem[] = summaryData.ims
      .filter((im) => cachedIds.includes(im.id))
      .map((im) => ({ ...(im as unknown as ImListItem), ownerUserId: ownerId }));
    writeScopedWorkspaceJson(IM_STORAGE_KEY, ownerId, cachedItems);

    let resolveSummaryFetch!: (res: Response) => void;
    const pendingSummary = new Promise<Response>((resolve) => {
      resolveSummaryFetch = resolve;
    });

    nav.pathname = "/broker/w/im";
    global.fetch = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/broker/profile")) {
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, userId: ownerId }), { status: 200 }),
        );
      }
      if (url.includes("/api/broker/workspace/summary")) {
        return pendingSummary;
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    }) as unknown as typeof fetch;

    await act(async () => {
      root.render(<ImWorkspacePage />);
    });

    // While syncing: MUST NOT assert "보유 제안서(IM) 7건" as final confirmed count
    const syncingBadge = container.querySelector('[data-testid="im-list-syncing-status"]');
    expect(syncingBadge).not.toBeNull();
    expect(syncingBadge?.textContent).toContain("동기화 확인 중");
    expect(container.textContent).not.toContain("보유 제안서(IM) 7건");

    // Complete server response
    await act(async () => {
      resolveSummaryFetch(
        new Response(JSON.stringify({ ...summaryData, userId: ownerId }), { status: 200 }),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="im-list-syncing-status"]')).toBeNull();
    expect(container.textContent).toContain("보유 제안서(IM) 10건");
    for (const id of remoteIds) {
      expect(container.querySelector(`[data-testid="im-item-${id}"]`)).not.toBeNull();
    }

    const reconciled = reconcileServerImListWithLocal({
      serverList: summaryData.ims as unknown as ImListItem[],
      baseLocal: cachedItems,
      uid: ownerId,
      inFlightDeletedIds: new Set(),
      currentSelectedId: "i1",
    });

    const diagnosis = diagnoseImCollectionStages({
      ownerId,
      syncGeneration: 1,
      homeRawCandidates: summaryData.ims,
      summaryFinalImList: summaryData.ims,
      clientMergedList: reconciled.sortedNext,
      unfilteredUiList: reconciled.sortedNext,
      anonymize: true,
    });
    expect(diagnosis.isExactServerParity).toBe(true);
    expect(diagnosis.isExactUiParityExcludingDeviceDrafts).toBe(true);
    expect(diagnosis.setDifferences.homeMinusSummary).toEqual([]);
    expect(diagnosis.setDifferences.summaryMinusHome).toEqual([]);
    expect(diagnosis.setDifferences.homeMinusUnfilteredUi).toEqual([]);
    expect(diagnosis.setDifferences.unfilteredUiMinusHome).toEqual([]);
  });

  it("C05-2: preserves 2 distinct IM documents on shared building b-A plus same-title building b-B while collapsing older revision and opening exact target edition", async () => {
    const ownerId = "brokerA";
    const bldA = makeUuid(1);
    const bldB = makeUuid(2);
    const canonA1 = makeUuid(11);
    const canonA2 = makeUuid(12);
    const canonB1 = makeUuid(21);
    const oldDocRevId = makeUuid(99);

    const db = createSyntheticSupabase({
      userId: ownerId,
      buildings: [
        {
          id: bldA,
          owner_id: ownerId,
          area_signal: "마포구 동교동",
          asset_type: "근린생활시설",
          status: "published",
          updated_at: "2026-12-15T01:00:00.000Z",
          layers: { asset_identity: { building_name: "가상 강변빌딩", address: "마포구 동교동" } },
        },
        {
          id: bldB,
          owner_id: ownerId,
          area_signal: "마포구 도화동",
          asset_type: "근린생활시설",
          status: "published",
          updated_at: "2026-12-15T01:05:00.000Z",
          layers: { asset_identity: { building_name: "가상 강변빌딩", address: "마포구 도화동" } },
        },
      ],
      documents: [
        // Older underlying document_objects revision on bldA -> MUST collapse into wsA1
        {
          id: oldDocRevId,
          building_id: bldA,
          document_type: "im_lite_draft",
          title: "가상 강변빌딩 구판",
          status: "draft",
          created_at: "2026-12-10T00:00:00.000Z",
          updated_at: "2026-12-10T00:00:00.000Z",
        },
      ],
      workspaceItems: [
        makeWorkspaceImRow({
          wsId: canonA1,
          docId: "im-A-pub",
          buildingId: bldA,
          documentId: oldDocRevId,
          ownerId,
          title: "가상 강변빌딩",
          address: "마포구 동교동",
          status: "published",
          updatedAt: "2026-12-15T02:00:00.000Z",
        }),
        makeWorkspaceImRow({
          wsId: canonA2,
          docId: "im-A-copy",
          buildingId: bldA,
          ownerId,
          title: "가상 강변빌딩 (사본)",
          address: "마포구 동교동",
          status: "draft",
          updatedAt: "2026-12-15T02:10:00.000Z",
        }),
        makeWorkspaceImRow({
          wsId: canonB1,
          docId: "im-B",
          buildingId: bldB,
          ownerId,
          title: "가상 강변빌딩",
          address: "마포구 도화동",
          status: "published",
          updatedAt: "2026-12-15T02:05:00.000Z",
        }),
      ],
    });

    const homeData = await getAggregatedBrokerHomeData(db, ownerId);
    const summaryData = await handleGetWorkspaceSummary({
      supabase: db,
      userId: ownerId,
      role: "broker",
      targetId: null,
      brokerProfile: null,
    });

    // 2 distinct docs on b-A + 1 doc on b-B = 3 (oldDocRevId collapsed)
    expect(homeData.doors.im.badge.count).toBe(3);
    expect(summaryData.ims.map((i) => i.id).sort()).toEqual(["im-A-copy", "im-A-pub", "im-B"]);

    // Verify diagnostic reason decomposition
    const rawCandidates = [
      { id: "im-A-pub", canonicalId: canonA1, documentId: oldDocRevId, buildingId: bldA, status: "published", source: "workspace_item" as const },
      { id: "im-A-copy", canonicalId: canonA2, buildingId: bldA, status: "draft", source: "workspace_item" as const },
      { id: oldDocRevId, documentId: oldDocRevId, buildingId: bldA, status: "draft", source: "document_object" as const },
      { id: "im-B", canonicalId: canonB1, buildingId: bldB, status: "published", source: "workspace_item" as const },
    ];
    const diag = diagnoseImCollectionStages({
      ownerId,
      homeRawCandidates: rawCandidates,
      summaryFinalImList: summaryData.ims,
      clientMergedList: summaryData.ims,
      unfilteredUiList: summaryData.ims,
    });
    expect(diag.isExactServerParity).toBe(true);
    expect(diag.reasons.some((r) => r.reason === "distinct_copy" && r.action === "included")).toBe(true);
    expect(diag.reasons.some((r) => r.reason === "older_revision" && r.action === "excluded")).toBe(true);

    // Home links for b-A carry exact &id= parameter to disambiguate published vs copy
    const imActivities = (homeData.recentActivities ?? []).filter((a) => a.kind === "im");
    const pubAct = imActivities.find((a) => a.id === "im-A-pub");
    const copyAct = imActivities.find((a) => a.id === "im-A-copy");
    expect(pubAct?.href).toContain(`buildingId=${bldA}`);
    expect(pubAct?.href).toContain("id=im-A-pub");
    expect(copyAct?.href).toContain(`buildingId=${bldA}`);
    expect(copyAct?.href).toContain("id=im-A-copy");

    // Navigating to pubAct.href opens exact published document im-A-pub without ambiguity panel
    nav.pathname = "/broker/w/im";
    nav.searchParamsStr = pubAct!.href.split("?")[1]!;
    global.fetch = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/broker/profile")) {
        return Promise.resolve(new Response(JSON.stringify({ ok: true, userId: ownerId }), { status: 200 }));
      }
      return Promise.resolve(
        new Response(JSON.stringify({ ...summaryData, userId: ownerId }), { status: 200 }),
      );
    }) as unknown as typeof fetch;

    await act(async () => {
      root.render(<ImWorkspacePage />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="im-ambiguous-target-panel"]')).toBeNull();
    expect(container.textContent).toContain("보유 제안서(IM) 3건");
    const selectedPubRow = container.querySelector('[data-testid="im-item-im-A-pub"]');
    expect(
      selectedPubRow?.getAttribute("aria-current") === "true" ||
        selectedPubRow?.getAttribute("data-selected") === "true",
    ).toBe(true);
  });

  it("C05-3: maintains exact Home == Summary parity across 19/20/21 buildings, 29/30/31 docs, and 119/120/121 mixed candidates with archived/restored/sample items", async () => {
    const ownerId = "brokerA";

    // 1) 19, 20, 21 legacy buildings + 1 IM doc each
    for (const count of [19, 20, 21]) {
      const buildings = Array.from({ length: count }, (_, i) => ({
        id: makeUuid(1000 + i),
        owner_id: ownerId,
        area_signal: `마포구 동교동 ${i + 1}`,
        asset_type: "근린생활시설",
        status: "draft",
        updated_at: "2026-12-14T00:00:00.000Z",
      }));
      const documents = buildings.map((b, i) => ({
        id: makeUuid(2000 + i),
        building_id: b.id,
        document_type: "im_lite",
        title: `가상 빌딩 ${i + 1}`,
        status: "draft",
        created_at: "2026-12-14T00:00:00.000Z",
      }));
      const db = createSyntheticSupabase({ userId: ownerId, buildings, documents });
      const home = await getAggregatedBrokerHomeData(db, ownerId);
      const summary = await handleGetWorkspaceSummary({
        supabase: db,
        userId: ownerId,
        role: "broker",
        targetId: null,
        brokerProfile: null,
      });
      expect(home.doors.im.badge.count).toBe(count);
      expect(summary.ims.length).toBe(count);
      expect(home.imTruncated).toBe(false);
    }

    // 2) 29, 30, 31 IM documents on buildings
    for (const docCount of [29, 30, 31]) {
      const buildings = Array.from({ length: docCount }, (_, i) => ({
        id: makeUuid(3000 + i),
        owner_id: ownerId,
        area_signal: `마포구 상암동 ${i + 1}`,
        asset_type: "근린생활시설",
        status: "published",
        updated_at: "2026-12-14T00:00:00.000Z",
      }));
      const documents = buildings.map((b, i) => ({
        id: makeUuid(4000 + i),
        building_id: b.id,
        document_type: "mobile_im",
        title: `가상 문서 ${i + 1}`,
        status: "published",
        created_at: "2026-12-14T00:00:00.000Z",
      }));
      const db = createSyntheticSupabase({ userId: ownerId, buildings, documents });
      const home = await getAggregatedBrokerHomeData(db, ownerId);
      const summary = await handleGetWorkspaceSummary({
        supabase: db,
        userId: ownerId,
        role: "broker",
        targetId: null,
        brokerProfile: null,
      });
      expect(home.doors.im.badge.count).toBe(docCount);
      expect(summary.ims.length).toBe(docCount);
    }

    // 3) 119, 120, 121 mixed document_objects (60 blind_teaser + 59/60/61 im_lite) + archived + sample + restored
    for (const totalMixed of [119, 120, 121]) {
      const teaserCount = 60;
      const activeImCount = totalMixed - teaserCount;
      const buildings = Array.from({ length: activeImCount }, (_, i) => ({
        id: makeUuid(5000 + i),
        owner_id: ownerId,
        area_signal: `마포구 서교동 ${i + 1}`,
        asset_type: "근린생활시설",
        status: "draft",
        updated_at: "2026-12-14T00:00:00.000Z",
      }));
      const teaserDocs = Array.from({ length: teaserCount }, (_, i) => ({
        id: makeUuid(6000 + i),
        building_id: buildings[i % buildings.length]!.id,
        document_type: "blind_teaser",
        title: `블라인드 티저 ${i + 1}`,
        status: "published",
        created_at: "2026-12-14T01:00:00.000Z",
      }));
      const imDocs = buildings.map((b, i) => ({
        id: makeUuid(7000 + i),
        building_id: b.id,
        document_type: "im_lite",
        title: `혼합 IM ${i + 1}`,
        status: "draft",
        created_at: "2026-12-14T00:00:00.000Z",
      }));
      const archivedWs = makeWorkspaceImRow({
        wsId: makeUuid(8001),
        docId: "im-archived-1",
        buildingId: makeUuid(8101),
        ownerId,
        title: "보관된 제안서",
        address: "마포구 공덕동",
        status: "archived",
      });
      const sampleWs = makeWorkspaceImRow({
        wsId: "im-doc-01",
        docId: "im-doc-01",
        buildingId: "bld-01",
        ownerId,
        title: "샘플 제안서",
        address: "마포구 창전동",
        status: "draft",
      });
      const restoredBld = makeUuid(8202);
      const restoredWs = makeWorkspaceImRow({
        wsId: makeUuid(8002),
        docId: "im-restored-1",
        buildingId: restoredBld,
        ownerId,
        title: "복구된 제안서",
        address: "마포구 마포동",
        status: "draft",
        updatedAt: "2026-12-15T03:00:00.000Z",
      });
      const activities = [
        {
          id: "act-restored-1",
          actor_id: ownerId,
          event_type: "im_restored",
          entity_id: restoredBld,
          metadata: { building_id: restoredBld, im_id: "im-restored-1", im_item: { id: "im-restored-1", buildingId: restoredBld, title: "복구된 제안서" } },
          created_at: "2026-12-15T03:00:00.000Z",
        },
        {
          id: "act-deleted-old",
          actor_id: ownerId,
          event_type: "im_deleted",
          entity_id: restoredBld,
          metadata: { building_id: restoredBld, im_id: "im-restored-1" },
          created_at: "2026-12-14T03:00:00.000Z",
        },
      ];

      const db = createSyntheticSupabase({
        userId: ownerId,
        buildings,
        documents: [...teaserDocs, ...imDocs],
        workspaceItems: [archivedWs, sampleWs, restoredWs],
        activities,
      });
      const home = await getAggregatedBrokerHomeData(db, ownerId);
      const summary = await handleGetWorkspaceSummary({
        supabase: db,
        userId: ownerId,
        role: "broker",
        targetId: null,
        brokerProfile: null,
      });

      const expectedTotal = activeImCount + 1; // +1 restoredWs, 0 archivedWs, 0 sampleWs
      expect(home.doors.im.badge.count).toBe(expectedTotal);
      expect(summary.ims.length).toBe(expectedTotal);
    }

    // 4) Hard page-cap honesty (> CANONICAL_IM_FETCH_LIMITS.workspaceItems marks imTruncated: true with "건+")
    const overflowCount = CANONICAL_IM_FETCH_LIMITS.workspaceItems + 2;
    const overflowWs = Array.from({ length: overflowCount }, (_, i) =>
      makeWorkspaceImRow({
        wsId: makeUuid(9000 + i),
        docId: `im-cap-${i + 1}`,
        buildingId: makeUuid(19000 + i),
        ownerId,
        title: `대량 제안서 ${i + 1}`,
        address: "마포구 동교동",
        status: "draft",
      }),
    );
    const capDb = createSyntheticSupabase({ userId: ownerId, workspaceItems: overflowWs });
    const capHome = await getAggregatedBrokerHomeData(capDb, ownerId);
    const capSummary = await handleGetWorkspaceSummary({
      supabase: capDb,
      userId: ownerId,
      role: "broker",
      targetId: null,
      brokerProfile: null,
    });
    expect(capHome.imTruncated).toBe(true);
    expect(capSummary.imTruncated).toBe(true);
    expect(capHome.doors.im.badge.label).toContain("건+");
  });

  it("C05-4: rejects out-of-order stale responses, prevents cross-account leak on brokerA -> brokerB switch, and preserves drafts with '확인 불가' on server error", async () => {
    nav.pathname = "/broker/w/im";
    syncActiveBrokerSessionStorage("brokerA");
    writeScopedWorkspaceJson(IM_STORAGE_KEY, "brokerA", [
      {
        id: "im-brokerA-secret",
        buildingId: "b-A",
        ownerUserId: "brokerA",
        title: "brokerA 전용 제안서",
        address: "마포구 동교동",
        askingPriceManwon: 700000,
        grossYieldPct: 3.2,
        status: "published",
        versionLabel: "공개 중",
        updatedAt: "2026-12-15T01:00:00.000Z",
      },
    ]);

    let resolveSlowFirstSummary!: (res: Response) => void;
    const slowFirstSummary = new Promise<Response>((resolve) => {
      resolveSlowFirstSummary = resolve;
    });
    let resolveSecondSummary!: (res: Response) => void;
    const secondSummary = new Promise<Response>((resolve) => {
      resolveSecondSummary = resolve;
    });

    let summaryCallCount = 0;
    global.fetch = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/broker/profile")) {
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, userId: "brokerA" }), { status: 200 }),
        );
      }
      if (url.includes("/api/broker/workspace/summary")) {
        summaryCallCount += 1;
        if (summaryCallCount === 1) return slowFirstSummary;
        if (summaryCallCount === 2) return secondSummary;
        return Promise.resolve(
          new Response(JSON.stringify({ ok: false, error: "HTTP 500" }), { status: 500 }),
        );
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    }) as unknown as typeof fetch;

    await act(async () => {
      root.render(<ImWorkspacePage />);
    });

    // Apply a search filter, then clear it & switch to "all" tab, then trigger a second sync (brokerB)
    const searchInput = container.querySelector<HTMLInputElement>("#im-search-input");
    if (searchInput) {
      await act(async () => {
        setNativeInputValue(searchInput, "임시검색");
      });
      await act(async () => {
        setNativeInputValue(searchInput, "");
      });
    }

    // Switch posture filter and back to "all", then click real UI refresh button (#2 for brokerB) while #1 (brokerA) is still in flight
    const allTab = container.querySelector<HTMLButtonElement>('[data-testid="im-posture-tab-all"]');
    if (allTab) {
      await act(async () => {
        allTab.click();
      });
    }
    const refreshBtn = container.querySelector<HTMLButtonElement>('[data-testid="im-manual-sync-btn"]');
    expect(refreshBtn).not.toBeNull();
    await act(async () => {
      refreshBtn?.click();
      await Promise.resolve();
    });

    // Resolve #2 (newer brokerB with im-B-1 & im-B-2) FIRST
    await act(async () => {
      resolveSecondSummary(
        new Response(
          JSON.stringify({
            ok: true,
            userId: "brokerB",
            ims: [
              {
                id: "im-B-1",
                canonicalId: makeUuid(501),
                buildingId: "b-B1",
                title: "가상 도화빌딩 1",
                address: "마포구 도화동",
                askingPriceManwon: 520000,
                grossYieldPct: 3.5,
                status: "draft",
              },
              {
                id: "im-B-2",
                canonicalId: makeUuid(502),
                buildingId: "b-B2",
                title: "가상 상암빌딩 2",
                address: "마포구 상암동",
                askingPriceManwon: 610000,
                grossYieldPct: 3.8,
                status: "published",
              },
            ],
          }),
          { status: 200 },
        ),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    // User explicitly selects im-B-2 in brokerB session
    const rowB2 = container.querySelector<HTMLElement>('[data-testid="im-item-im-B-2"]');
    expect(rowB2).not.toBeNull();
    await act(async () => {
      rowB2?.click();
    });

    // Now resolve delayed #1 (stale brokerA response) LAST (reverse order!)
    await act(async () => {
      resolveSlowFirstSummary(
        new Response(
          JSON.stringify({
            ok: true,
            userId: "brokerA",
            ims: [
              {
                id: "im-brokerA-secret",
                buildingId: "b-A",
                title: "brokerA 전용 제안서",
                address: "마포구 동교동",
                askingPriceManwon: 700000,
                grossYieldPct: 3.2,
                status: "published",
              },
            ],
          }),
          { status: 200 },
        ),
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    // 0 cross-account leak and 0 selection overwrite!
    expect(container.querySelector('[data-testid="im-item-im-brokerA-secret"]')).toBeNull();
    expect(container.textContent).not.toContain("brokerA 전용 제안서");
    expect(container.textContent).toContain("보유 제안서(IM) 2건");
    const stillSelectedB2 = container.querySelector('[data-testid="im-item-im-B-2"]');
    expect(
      stillSelectedB2?.getAttribute("aria-current") === "true" ||
        stillSelectedB2?.getAttribute("data-selected") === "true",
    ).toBe(true);

    // Next: create an unsaved local draft & trigger manual sync that fails with HTTP 500
    const createBtn = container.querySelector<HTMLButtonElement>('[data-testid="im-create-new-btn"]');
    await act(async () => {
      createBtn?.click();
    });
    const syncBtn = container.querySelector<HTMLButtonElement>('[data-testid="im-manual-sync-btn"]');
    expect(syncBtn).not.toBeNull();
    await act(async () => {
      syncBtn?.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    // Failure shows "확인 불가" + retry banner, NEVER "0건", and preserves local draft + items
    expect(container.querySelector('[data-testid="im-load-error-banner"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="im-retry-load-btn"]')).not.toBeNull();
    const errStatus = container.querySelector('[data-testid="im-list-error-status"]');
    expect(errStatus?.textContent).toContain("확인 불가");
    expect(errStatus?.textContent).not.toContain("0건");
    expect(container.querySelectorAll('[data-testid^="im-item-"]').length).toBeGreaterThanOrEqual(3);

    // Also verify empty sidebar with loadError renders "제안서(IM) 확인 불가 · 다시 시도" (never "0건")
    await act(async () => {
      root.render(
        <ImListSidebar
          filteredItems={[]}
          selectedItemId=""
          searchQuery=""
          onSearchChange={vi.fn()}
          viewMode="simple"
          onViewModeChange={vi.fn()}
          postureFilter="all"
          onPostureFilterChange={vi.fn()}
          onCreateNew={vi.fn()}
          onSelectItem={vi.fn()}
          onDuplicateItem={vi.fn()}
          onDeleteItem={vi.fn()}
          loadError="제안서(IM) 목록을 불러오지 못했습니다."
          onRetryLoad={vi.fn()}
        />,
      );
    });
    expect(container.querySelector('[data-testid="im-list-error-status"]')?.textContent).toContain(
      "확인 불가 · 다시 시도",
    );
    expect(container.textContent).not.toContain("0건");
  });

  it("C10-1 & X01: brand-new 0-item account shows single quick-memo primary action, zero redundant 0건 badges, and creates 0 public links", async () => {
    const emptyDb = createSyntheticSupabase({ userId: "brokerA" });
    const homeData = await getAggregatedBrokerHomeData(emptyDb, "brokerA");

    await act(async () => {
      root.render(<BrokerHome4Doors data={homeData} />);
    });

    const hero = container.querySelector('[data-testid="home-primary-hero"]');
    expect(hero?.getAttribute("data-hero-kind")).toBe("quick_memo");

    // Exactly ONE quick-memo CTA (no duplicate quick-memo bar)
    const memoBtns = container.querySelectorAll('[data-testid="home-quick-new-memo-btn"]');
    expect(memoBtns).toHaveLength(1);
    expect((memoBtns[0] as HTMLAnchorElement).getAttribute("href")).toBe(
      "/broker/w/dealcards?new=1",
    );

    // Zero redundant "0건" or "새 소식 없음" badges rendered on doors
    expect(container.querySelector('[data-testid="home-door-badge-magazine"]')).toBeNull();
    expect(container.querySelector('[data-testid="home-door-badge-dealcards"]')).toBeNull();
    expect(container.querySelector('[data-testid="home-door-badge-im"]')).toBeNull();
    expect(container.querySelector('[data-testid="home-door-badge-inbox"]')).toBeNull();
    expect(container.textContent).not.toContain("0건");

    // Zero public /dc/ or /im-lite/ links exist anywhere on Home
    const allHrefs = Array.from(container.querySelectorAll("a")).map(
      (a) => a.getAttribute("href") || "",
    );
    expect(allHrefs.some((h) => h.includes("/dc/") || h.includes("/im-lite/"))).toBe(false);
  });

  it("C10-2 & X06: promotes pending_gate -> callback_today -> resume -> quick_memo in strict priority order and excludes anonymous views from pending request count", async () => {
    const ownerId = "brokerA";
    const bldA = makeUuid(301);
    const nowIso = new Date().toISOString();

    const baseBuildings = [
      {
        id: bldA,
        owner_id: ownerId,
        area_signal: "마포구 동교동",
        asset_type: "근린생활시설",
        status: "draft",
        updated_at: nowIso,
        layers: { asset_identity: { building_name: "가상 강변빌딩", address: "마포구 동교동" } },
      },
    ];
    const anonViews = Array.from({ length: 5 }, (_, i) => ({
      id: `anon-v-${i + 1}`,
      actor_id: ownerId,
      event_type: "blind_teaser_view",
      entity_id: bldA,
      metadata: { anonymous: true, building_id: bldA },
      created_at: nowIso,
    }));
    const callbackEvent = {
      id: "cb-today-1",
      actor_id: ownerId,
      event_type: "call_note_recorded",
      entity_id: bldA,
      metadata: {
        thread_id: "thr-kap",
        client_name: "가상 고객 갑",
        building_id: bldA,
        building_title: "가상 강변빌딩",
        callback_confirmed: true,
        callback_at: nowIso,
        callback_action: "임대조건 회신",
        note: "오늘 오후 통화 예정",
      },
      created_at: nowIso,
    };

    // Stage 1: Pending request (1) + 5 anonymous views + Today callback + Draft
    const stage1Data = await getAggregatedBrokerHomeData(
      createSyntheticSupabase({
        userId: ownerId,
        buildings: baseBuildings,
        gateRequests: [{ id: "gr-kap", building_id: bldA, status: "submitted" }],
        activities: [...anonViews, callbackEvent],
      }),
      ownerId,
    );
    // Anonymous views (5) MUST NOT inflate pending request count (1)
    expect(stage1Data.doors.inbox.badge.count).toBe(1);
    expect(stage1Data.doors.inbox.badge.label).toBe("상세자료 요청 1건");

    await act(async () => {
      root.render(<BrokerHome4Doors data={stage1Data} />);
    });
    expect(
      container.querySelector('[data-testid="home-primary-hero"]')?.getAttribute("data-hero-kind"),
    ).toBe("pending_gate");

    // Stage 2: Resolve 1 pending request (1 -> 0) -> Today callback promotes to hero!
    const stage2Data = await getAggregatedBrokerHomeData(
      createSyntheticSupabase({
        userId: ownerId,
        buildings: baseBuildings,
        gateRequests: [],
        activities: [...anonViews, callbackEvent],
      }),
      ownerId,
    );
    expect(stage2Data.pendingRequestPreview).toBeNull();
    expect(stage2Data.doors.inbox.badge.label).toBe("열람 5회");

    await act(async () => {
      root.render(<BrokerHome4Doors data={stage2Data} />);
    });
    expect(
      container.querySelector('[data-testid="home-primary-hero"]')?.getAttribute("data-hero-kind"),
    ).toBe("callback_today");

    // Stage 3: Complete today's callback -> Recent work (resume) promotes to hero!
    const stage3Data = await getAggregatedBrokerHomeData(
      createSyntheticSupabase({
        userId: ownerId,
        buildings: baseBuildings,
        activities: [
          ...anonViews,
          callbackEvent,
          {
            id: "cb-today-done",
            actor_id: ownerId,
            event_type: "callback_status_updated",
            metadata: {
              callback_event_id: "cb-today-1",
              thread_id: "thr-kap",
              callback_status: "completed",
            },
            created_at: nowIso,
          },
        ],
      }),
      ownerId,
    );
    await act(async () => {
      root.render(<BrokerHome4Doors data={stage3Data} />);
    });
    expect(
      container.querySelector('[data-testid="home-primary-hero"]')?.getAttribute("data-hero-kind"),
    ).toBe("resume");

    // Stage 4: No remaining work -> Quick memo promotes to hero!
    const stage4Data = await getAggregatedBrokerHomeData(
      createSyntheticSupabase({ userId: ownerId }),
      ownerId,
    );
    await act(async () => {
      root.render(<BrokerHome4Doors data={stage4Data} />);
    });
    expect(
      container.querySelector('[data-testid="home-primary-hero"]')?.getAttribute("data-hero-kind"),
    ).toBe("quick_memo");
  });

  it("C10-3 & X02: distinguishes same-title DealCard and IM ('딜카드 · 가상 강변빌딩' vs '제안서 · 가상 강변빌딩') with exact IDs and honest non-delivery status", async () => {
    const ownerId = "brokerA";
    const bldA = makeUuid(401);
    const canonImA = makeUuid(402);

    const db = createSyntheticSupabase({
      userId: ownerId,
      buildings: [
        {
          id: bldA,
          owner_id: ownerId,
          area_signal: "마포구 동교동",
          asset_type: "근린생활시설",
          status: "published",
          updated_at: "2026-12-15T03:00:00.000Z",
          layers: { asset_identity: { building_name: "가상 강변빌딩", address: "마포구 동교동" } },
        },
      ],
      workspaceItems: [
        makeWorkspaceImRow({
          wsId: canonImA,
          docId: "im-A",
          buildingId: bldA,
          ownerId,
          title: "가상 강변빌딩",
          address: "마포구 동교동",
          status: "published",
          updatedAt: "2026-12-15T02:50:00.000Z",
        }),
      ],
    });

    const homeData = await getAggregatedBrokerHomeData(db, ownerId);
    expect(homeData.recentActivities).toHaveLength(2);

    await act(async () => {
      root.render(<BrokerHome4Doors data={homeData} />);
    });

    // Resume hero shows kind prefix + honest factual status (NEVER "보낸 딜카드" / "전송 완료")
    const resumeBar = container.querySelector('[data-testid="home-resume-bar"]');
    expect(resumeBar?.textContent).toContain("딜카드 · 가상 강변빌딩");
    expect(resumeBar?.textContent).toContain("웹 공개 중 · 전달 확인 전");
    expect(resumeBar?.textContent).not.toContain("보낸 딜카드");
    expect(resumeBar?.textContent).not.toContain("전송 완료");

    // Expand recent activities list and verify both items exist with distinct kind, ID, and destination
    const toggleBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="home-recent-activities-toggle"]',
    );
    expect(toggleBtn).not.toBeNull();
    await act(async () => {
      toggleBtn?.click();
    });

    const dcRow = container.querySelector<HTMLAnchorElement>(
      `[data-testid="home-recent-activity-dealcard-${bldA}"]`,
    );
    const imRow = container.querySelector<HTMLAnchorElement>(
      '[data-testid="home-recent-activity-im-im-A"]',
    );
    expect(dcRow).not.toBeNull();
    expect(imRow).not.toBeNull();

    expect(dcRow?.getAttribute("data-activity-kind")).toBe("dealcard");
    expect(dcRow?.textContent).toContain("딜카드 · 가상 강변빌딩");
    expect(dcRow?.textContent).toContain("웹 공개 중 · 전달 확인 전");
    expect(dcRow?.getAttribute("href")).toBe(`/broker/w/dealcards?buildingId=${bldA}`);

    expect(imRow?.getAttribute("data-activity-kind")).toBe("im");
    expect(imRow?.textContent).toContain("제안서 · 가상 강변빌딩");
    expect(imRow?.textContent).toContain("웹 공개 중");
    expect(imRow?.getAttribute("href")).toContain(`/broker/w/im?buildingId=${bldA}`);
    expect(imRow?.getAttribute("href")).toContain("id=im-A");
  });

  it("C10-4: places 2x2 four-door grid in first viewport order on 390x844 (17/19/21px), folds secondary mobile toolbar, keeps font stepper + quick memo, and enforces keyboard/guard rules", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 390 });
    Object.defineProperty(window, "innerHeight", { configurable: true, writable: true, value: 844 });

    const ownerId = "brokerA";
    const bldA = makeUuid(601);
    const db = createSyntheticSupabase({
      userId: ownerId,
      buildings: [
        {
          id: bldA,
          owner_id: ownerId,
          area_signal: "마포구 동교동",
          asset_type: "근린생활시설",
          status: "draft",
          updated_at: "2026-12-15T01:00:00.000Z",
          layers: { asset_identity: { building_name: "가상 강변빌딩", address: "마포구 동교동" } },
        },
      ],
      gateRequests: [{ id: "gr-1", building_id: bldA, status: "submitted" }],
    });
    const homeData = await getAggregatedBrokerHomeData(db, ownerId);

    await act(async () => {
      root.render(<BrokerHome4Doors data={homeData} />);
    });

    // 1) Causal above-the-fold DOM order: Primary Hero -> Quick Memo -> 2x2 Four-Door Grid -> Secondary Queue
    const primaryHero = container.querySelector('[data-testid="home-primary-hero"]')!;
    const quickMemo = container.querySelector('[data-testid="home-quick-memo-card"]')!;
    const fourDoorsGrid = container.querySelector('[data-testid="home-four-doors-grid"]')!;
    const secondaryBar = container.querySelector('[data-testid="home-secondary-actions-bar"]')!;

    expect(fourDoorsGrid.className).toContain("grid-cols-2");
    expect(
      Boolean(primaryHero.compareDocumentPosition(quickMemo) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
    expect(
      Boolean(quickMemo.compareDocumentPosition(fourDoorsGrid) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
    expect(
      Boolean(
        fourDoorsGrid.compareDocumentPosition(secondaryBar) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);

    // 2) Secondary toolbar tray is folded on <640px by default (zero horizontal overflow) and expands on tap
    const mobileToolsBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="home-mobile-tools-toggle-btn"]',
    )!;
    const secondaryTray = container.querySelector('[data-testid="home-secondary-tools-tray"]')!;
    expect(mobileToolsBtn.getAttribute("aria-expanded")).toBe("false");
    expect(secondaryTray.className).toContain("hidden sm:flex");
    const headerToolbar = container.querySelector('[data-testid="home-header-toolbar"]')!;
    expect(headerToolbar.innerHTML).not.toContain("overflow-x-auto");

    await act(async () => {
      mobileToolsBtn.click();
    });
    expect(mobileToolsBtn.getAttribute("aria-expanded")).toBe("true");
    expect(secondaryTray.className).not.toContain("hidden sm:flex");

    // 3) Font scale stepper works across normal (17px) -> large (19px) -> xlarge (21px)
    const incBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="workspace-font-scale-inc"]',
    )!;
    expect(getFontScaleSnapshot()).toBe("normal"); // 17px
    await act(async () => {
      incBtn.click();
    });
    expect(getFontScaleSnapshot()).toBe("large"); // 19px
    await act(async () => {
      incBtn.click();
    });
    expect(getFontScaleSnapshot()).toBe("xlarge"); // 21px
    expect(window.localStorage.getItem(FONT_SCALE_STORAGE_KEY)).toBe("xlarge");

    // 4) Desktop 1~4 shortcuts & input suppression
    for (const [key, expectedHref] of [
      ["1", "/broker/w/newsletter"],
      ["2", "/broker/w/dealcards"],
      ["3", "/broker/w/im"],
      ["4", "/broker/w/inbox"],
    ] as const) {
      await act(async () => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      });
      expect(nav.push).toHaveBeenLastCalledWith(expectedHref);
    }

    nav.push.mockClear();
    const dummyInput = document.createElement("input");
    document.body.appendChild(dummyInput);
    await act(async () => {
      dummyInput.dispatchEvent(new KeyboardEvent("keydown", { key: "2", bubbles: true }));
    });
    expect(nav.push).not.toHaveBeenCalled();
    dummyInput.remove();

    // 5) Guard rules check across owned UI components (0 <14px font classes, 0 directional words)
    for (const rel of [
      "src/app/(broker)/broker/_components/BrokerHome4Doors.tsx",
      "src/app/(broker)/broker/w/im/_components/ImListSidebar.tsx",
    ]) {
      const src = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
      expect(src, `${rel} <14px font`).not.toMatch(/\btext-xs\b|text-\[(?:[0-9]|1[0-3])px\]/);
      expect(src, `${rel} directional words`).not.toMatch(/왼쪽|오른쪽|좌측|우측/);
    }
  });

  it("Unit guard: selectCanonicalImRepresentatives never merges distinct canonicalIds on shared buildingId", () => {
    const reps = selectCanonicalImRepresentatives(
      [
        {
          id: "im-A-1",
          canonicalId: "canon-1",
          buildingId: "b-A",
          status: "published",
          updatedAt: "2026-12-15T01:00:00Z",
          source: "workspace_item",
        },
        {
          id: "im-A-1",
          canonicalId: "canon-1",
          buildingId: "b-A",
          status: "draft",
          updatedAt: "2026-12-14T01:00:00Z",
          source: "workspace_item",
        },
        {
          id: "im-A-2",
          canonicalId: "canon-2",
          buildingId: "b-A",
          status: "draft",
          updatedAt: "2026-12-15T02:00:00Z",
          source: "workspace_item",
        },
        {
          id: "doc-old-bA",
          buildingId: "b-A",
          status: "draft",
          updatedAt: "2026-12-10T00:00:00Z",
          source: "document_object",
        },
      ],
      new Set(),
    );
    expect(reps.map((r) => r.id)).toEqual(["im-A-1", "im-A-2"]);
  });

  it("Unit guard: splitDoorBadgeResponsivePrefix exposes numeric count core on mobile while preserving full canonical textContent", () => {
    expect(splitDoorBadgeResponsivePrefix("보유 81건")).toEqual({
      desktopOnlyPrefix: "보유 ",
      coreLabel: "81건",
    });
    expect(splitDoorBadgeResponsivePrefix("보유 500건+")).toEqual({
      desktopOnlyPrefix: "보유 ",
      coreLabel: "500건+",
    });
    expect(splitDoorBadgeResponsivePrefix("상세자료 요청 2건")).toEqual({
      desktopOnlyPrefix: "상세자료 ",
      coreLabel: "요청 2건",
    });
    expect(splitDoorBadgeResponsivePrefix("열람 5회")).toEqual({
      desktopOnlyPrefix: "",
      coreLabel: "열람 5회",
    });
    expect(splitDoorBadgeResponsivePrefix("확인 불가")).toEqual({
      desktopOnlyPrefix: "",
      coreLabel: "확인 불가",
    });
  });
});
