// @vitest-environment jsdom
/**
 * @file src/tests/workspace/r4-state-autosave-and-counts.test.tsx
 * @description R4 Track C1 Verification & Reproduction Suite:
 *  - R4-03: Save/View Separation, Semantic Snapshot Normalization, Race-Safe Autosave,
 *           Server No-Op Timestamp/Version Preservation, Home Resume Content-Modified Ordering.
 *  - R4-07 (T01–T02): Home & DealCard List Exact ID-Set Parity (`countActiveDealcardsAndMemos`).
 *  - R4-08: Home Newsletter Count Badge Deep-Link (`/broker/w/newsletter?tab=list`, zero propagation).
 *  - R4-20: Home Loading / Error / Empty / Filtered-Empty Separation.
 */

import React, { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { SupabaseClient } from "@supabase/supabase-js";
import r4Fixtures from "../../../docs/CREDeal_UX_R4/qa/fixtures.json";
import ImWorkspacePage from "@/app/(broker)/broker/w/im/page";
import {
  applyImItemPatchToList,
  stripVolatileAutosaveFields,
} from "@/app/(broker)/broker/w/im/_lib/im-page-helpers";
import {
  DEFAULT_IM_AXIOS_HIGHLIGHTS,
  type ImListItem,
} from "@/app/(broker)/broker/w/im/_components/im-workspace-types";
import {
  resolveWorkspaceAutosaveBadge,
  useWorkspaceAutosave,
  type UseWorkspaceAutosaveResult,
} from "@/lib/hooks/useWorkspaceAutosave";
import { handlePatchWorkspaceUpsert } from "@/lib/workspace/summary/patch-upsert";
import { getAggregatedBrokerHomeData } from "@/domain/broker/home-aggregated";
import { BrokerHome4Doors } from "@/app/(broker)/broker/_components/BrokerHome4Doors";
import { resetWorkspaceRepositoryCacheForTests } from "@/lib/workspace/workspace-repository";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const navMock = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  pathname: "/broker/w/im",
  searchParams: new URLSearchParams(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: navMock.push,
    replace: navMock.replace,
    refresh: navMock.refresh,
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
  usePathname: () => navMock.pathname,
  useSearchParams: () => navMock.searchParams,
}));

function makeUuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

function createBaseImItem(overrides?: Partial<ImListItem>): ImListItem {
  return {
    id: "im-r4-01",
    buildingId: makeUuid(501),
    documentId: makeUuid(601),
    ownerUserId: "broker-r4",
    title: "가상 역세권 코너 빌딩",
    address: "서울특별시 마포구 동교동 100-1",
    askingPriceManwon: 770_000,
    grossYieldPct: 4.1,
    status: "draft",
    versionLabel: "작성 중",
    updatedAt: "2026-12-17T06:00:00.000Z",
    updatedAtIso: "2026-12-17T06:00:00.000Z",
    investmentPosture: "core_income",
    gfaSqm: "1088.6",
    landAreaSqm: "340.0",
    zoning: "제2종일반주거지역",
    completionDate: "2019-05-10",
    handoverNote: "협의 가능",
    axiosHighlights: DEFAULT_IM_AXIOS_HIGHLIGHTS,
    disclosurePolicy: {
      hideAddressDetail: true,
      hideTenantNames: true,
    },
    rentRoll: [
      {
        id: "Q-101",
        floor: "1F",
        unit: "101",
        use: "카페",
        status: "occupied",
        depositManwon: 5000,
        monthlyRentManwon: 380,
        maintenanceManwon: 0,
        leaseExpiry: "2027-05",
      },
      {
        id: "Q-102",
        floor: "1F",
        unit: "102",
        use: "공실",
        status: "vacant",
        depositManwon: 0,
        monthlyRentManwon: 0,
        depositInputState: "missing",
        monthlyRentInputState: "missing",
        maintenanceManwon: 0,
        leaseExpiry: "",
      },
    ],
    photos: [
      {
        id: "P02",
        name: "cover_ext.jpg",
        url: "https://cdn.example.com/P02.jpg",
        category: "exterior",
        caption: "전면 외관",
      },
      {
        id: "P03",
        name: "lobby_int.jpg",
        url: "https://cdn.example.com/P03.jpg",
        category: "interior",
        caption: "로비",
      },
    ],
    photoNames: ["cover_ext.jpg", "lobby_int.jpg"],
    brokerName: "김중개",
    brokerageName: "가상중개법인",
    brokerPhone: "02-555-1234",
    isDirty: false,
    hasUnpublishedEdits: false,
    isSample: false,
    ...overrides,
  };
}

describe("R4 Track C1 — Reproduction & Verification (R4-03, R4-07, R4-08, R4-20)", () => {
  beforeEach(() => {
    resetWorkspaceRepositoryCacheForTests();
    localStorage.clear();
    sessionStorage.clear();
    navMock.push.mockReset();
    navMock.replace.mockReset();
    navMock.refresh.mockReset();
    navMock.pathname = "/broker/w/im";
    navMock.searchParams = new URLSearchParams();
    Element.prototype.scrollIntoView = vi.fn();
    window.scrollTo = vi.fn();
    Object.defineProperty(navigator, "onLine", {
      value: true,
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe("R4-03: Separate Browsing/Scroll/Hydration from Meaning Edits & Race-Safe Saves", () => {
    it("REPRO-1: stripVolatileAutosaveFields excludes non-meaning UI/blob/timestamp/derived fields while preserving persistent photo & rentRoll semantics", () => {
      const cleanBase = createBaseImItem();
      const noisyItem = {
        ...cleanBase,
        updatedAt: "2026-12-17T09:99:00.000Z",
        updatedAtIso: "2026-12-17T09:99:00.000Z",
        updatedAtMs: 1797500000000,
        lastSavedAt: "2026-12-17T09:99:00.000Z",
        isDirty: true,
        versionLabel: "v8 작성 중 (임시)",
        publishedBaseline: {
          title: "가상 역세권 코너 빌딩",
          publishedAt: "2026-12-17T08:00:00.000Z",
        },
        fieldSources: {
          gfaSqm: { kind: "ledger" as const, fetchedAt: "2026.12.17" },
        },
        scrollY: 480,
        scrollTop: 320,
        activeTab: "rentroll",
        activeEditorTab: "media_publish",
        previewTab: "pptx",
        selectedRowId: "Q-101",
        derivedPreview: { slideCount: 10 },
        uploadProgress: 65,
        photos: [
          {
            ...cleanBase.photos![0],
            previewUrl: "blob:http://localhost:3000/temp-blob-1",
            syncStatus: "uploading" as const,
            syncError: null,
            uploadProgress: 42,
          },
          {
            ...cleanBase.photos![1],
            previewUrl: "blob:http://localhost:3000/temp-blob-2",
            syncStatus: "saved" as const,
          },
        ],
      } as ImListItem & Record<string, unknown>;

      const cleanBaseWithLedgerKind = createBaseImItem({
        fieldSources: {
          gfaSqm: { kind: "ledger" },
        },
      });

      const normA = stripVolatileAutosaveFields(cleanBaseWithLedgerKind);
      const normB = stripVolatileAutosaveFields(noisyItem);

      // Record offending keys if any diff exists
      const aObj = (normA || {}) as Record<string, unknown>;
      const bObj = (normB || {}) as Record<string, unknown>;
      const offendingKeys = Object.keys(bObj).filter(
        (k) => JSON.stringify(aObj[k]) !== JSON.stringify(bObj[k]),
      );
      expect(offendingKeys).toEqual([]);
      expect(JSON.stringify(normB)).toBe(JSON.stringify(normA));

      // Semantic distinctions MUST remain preserved:
      // 1) persistent photo ID, order, cover designation, exterior/interior category
      const reorderedPhotos = createBaseImItem({
        photos: [cleanBase.photos![1], cleanBase.photos![0]],
      });
      expect(JSON.stringify(stripVolatileAutosaveFields(reorderedPhotos))).not.toBe(
        JSON.stringify(normA),
      );

      // 2) null/undefined vs explicit 0 in rent roll
      const explicitZeroRent = createBaseImItem({
        rentRoll: [
          cleanBase.rentRoll![0],
          {
            id: "Q-102",
            floor: "1F",
            unit: "102",
            use: "카페",
            status: "occupied",
            depositManwon: 0,
            monthlyRentManwon: 0,
            maintenanceManwon: 0,
            leaseExpiry: "",
          },
        ],
      });
      const missingNullRent = createBaseImItem({
        rentRoll: [
          cleanBase.rentRoll![0],
          {
            id: "Q-102",
            floor: "1F",
            unit: "102",
            use: "카페",
            status: "occupied",
            depositManwon: null as unknown as number,
            monthlyRentManwon: null as unknown as number,
            maintenanceManwon: 0,
            leaseExpiry: "",
          },
        ],
      });
      expect(JSON.stringify(stripVolatileAutosaveFields(explicitZeroRent))).not.toBe(
        JSON.stringify(stripVolatileAutosaveFields(missingNullRent)),
      );

      // 3) disclosurePolicy scope change
      const guScopeItem = createBaseImItem({
        disclosurePolicy: { hideAddressDetail: false, hideTenantNames: false },
      });
      expect(JSON.stringify(stripVolatileAutosaveFields(guScopeItem))).not.toBe(
        JSON.stringify(normA),
      );
    });

    it("REPRO-2: mounting IM with summary + scrolling + tab switching + delayed non-meaning hydration produces 0 PATCH requests", async () => {
      const item = createBaseImItem({
        isDirty: false,
        photos: [
          {
            id: "P02",
            name: "cover_ext.jpg",
            url: "https://cdn.example.com/P02.jpg",
            previewUrl: "blob:http://localhost/mount-blob",
            category: "exterior",
            caption: "전면 외관",
          },
        ],
      });
      navMock.searchParams = new URLSearchParams(`buildingId=${item.buildingId}`);

      let patchCalls = 0;
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = typeof input === "string" ? input : input.toString();
          if (url.includes("/api/broker/profile")) {
            return new Response(
              JSON.stringify({ ok: true, data: { id: "broker-r4", display_name: "김중개" } }),
              { status: 200 },
            );
          }
          if (url.includes("/api/broker/workspace/summary") && init?.method === "PATCH") {
            patchCalls += 1;
            return new Response(JSON.stringify({ ok: true, version: 2 }), { status: 200 });
          }
          if (url.includes("/api/broker/workspace/summary")) {
            return new Response(
              JSON.stringify({ ok: true, viewerUserId: "broker-r4", ims: [item], dealcards: [] }),
              { status: 200 },
            );
          }
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }),
      );

      render(<ImWorkspacePage />);
      await act(async () => {
        await new Promise((r) => setTimeout(r, 40));
      });

      // Scroll window and editor scroll container
      fireEvent.scroll(window, { target: { scrollY: 450 } });
      const editorScroll = screen.queryByTestId("workspace-editor-scroll");
      if (editorScroll) {
        fireEvent.scroll(editorScroll, { target: { scrollTop: 300 } });
      }

      // Switch all tabs back and forth
      fireEvent.click(screen.getByTestId("im-editor-tab-rentroll"));
      fireEvent.click(screen.getByTestId("im-editor-tab-axios_brief"));
      fireEvent.click(screen.getByTestId("im-editor-tab-media_publish"));
      fireEvent.click(screen.getByTestId("im-preview-tab-pptx"));
      fireEvent.click(screen.getByTestId("im-preview-tab-mobile"));
      fireEvent.click(screen.getByTestId("im-editor-tab-specs"));

      await act(async () => {
        await new Promise((r) => setTimeout(r, 1000));
      });

      expect(patchCalls).toBe(0);
    });

    it("useWorkspaceAutosave: scopes by accountId:docKind:docId, absorbs async enrichment before user edit, cancels timer/flush on revert, and guards out-of-order / stale acks", async () => {
      vi.useFakeTimers();

      let resolveWriteA!: (val: { version: number }) => void;
      let resolveWriteB!: (val: { version: number }) => void;
      const writeCalls: Array<{ id: string; title: string; keepalive?: boolean }> = [];

      const onSave = vi.fn().mockImplementation(async (payload: { id: string; data: { title: string; fetchedAt?: string }; keepalive?: boolean }) => {
        writeCalls.push({ id: payload.id, title: payload.data.title, keepalive: payload.keepalive });
        if (writeCalls.length === 1) {
          return new Promise<{ version: number }>((resolve) => {
            resolveWriteA = resolve;
          });
        }
        return new Promise<{ version: number }>((resolve) => {
          resolveWriteB = resolve;
        });
      });

      const latestRef: {
        current: UseWorkspaceAutosaveResult<{ title: string; fetchedAt?: string }> | null;
      } = { current: null };
      function Harness(props: {
        accountId: string;
        docKind: string;
        id: string;
        data: { title: string; fetchedAt?: string };
        hasUserEdit?: boolean;
      }) {
        latestRef.current = useWorkspaceAutosave({
          accountId: props.accountId,
          docKind: props.docKind,
          id: props.id,
          data: props.data,
          hasUserEdit: props.hasUserEdit,
          normalizeSnapshot: (d) => ({ title: d.title }),
          debounceMs: 900,
          onSave,
        });
        return null;
      }

      const container = document.createElement("div");
      document.body.appendChild(container);
      const { rerender, unmount } = render(
        <Harness
          accountId="acct-1"
          docKind="im"
          id="doc-1"
          data={{ title: "초기 제목" }}
          hasUserEdit={false}
        />,
        { container },
      );

      // 1) Async ledger/hydration enrichment BEFORE user edit updates baseline ONLY -> 0 dirty, 0 PATCH
      rerender(
        <Harness
          accountId="acct-1"
          docKind="im"
          id="doc-1"
          data={{ title: "공적장부 보강 제목", fetchedAt: "2026.12.17" }}
          hasUserEdit={false}
        />,
      );
      await act(async () => {
        vi.advanceTimersByTime(1500);
      });
      expect(onSave).toHaveBeenCalledTimes(0);
      expect(latestRef.current?.dirty).toBe(false);
      expect(latestRef.current?.status).toBe("idle");

      // 2) Edit and immediately revert back to baseline before debounce -> cancels timer & unmount flush
      rerender(
        <Harness
          accountId="acct-1"
          docKind="im"
          id="doc-1"
          data={{ title: "임시 수정", fetchedAt: "2026.12.17" }}
          hasUserEdit={true}
        />,
      );
      expect(latestRef.current?.dirty).toBe(true);
      rerender(
        <Harness
          accountId="acct-1"
          docKind="im"
          id="doc-1"
          data={{ title: "공적장부 보강 제목", fetchedAt: "2026.12.17" }}
          hasUserEdit={true}
        />,
      );
      expect(latestRef.current?.dirty).toBe(false);
      await act(async () => {
        vi.advanceTimersByTime(1500);
      });
      expect(onSave).toHaveBeenCalledTimes(0);

      // 3) Edit A -> write A in flight -> Edit B while A in flight -> ack A MUST NOT clear B's dirty indicator!
      rerender(
        <Harness
          accountId="acct-1"
          docKind="im"
          id="doc-1"
          data={{ title: "편집 A" }}
          hasUserEdit={true}
        />,
      );
      await act(async () => {
        vi.advanceTimersByTime(900);
      });
      expect(onSave).toHaveBeenCalledTimes(1);
      expect(latestRef.current?.status).toBe("saving");

      // Edit B while write A is still in flight
      rerender(
        <Harness
          accountId="acct-1"
          docKind="im"
          id="doc-1"
          data={{ title: "편집 B" }}
          hasUserEdit={true}
        />,
      );
      expect(latestRef.current?.dirty).toBe(true);

      // Ack A arrives -> MUST keep dirty=true, MUST NOT mark saved / confirmed!
      await act(async () => {
        resolveWriteA({ version: 2 });
        await Promise.resolve();
      });
      expect(latestRef.current?.dirty).toBe(true);
      expect(latestRef.current?.status).toBe("dirty");
      expect(latestRef.current?.isConfirmedSaved).toBe(false);

      // Now debounce fires write B
      await act(async () => {
        vi.advanceTimersByTime(900);
      });
      expect(onSave).toHaveBeenCalledTimes(2);

      // While write B is in flight, switch to doc-2 -> ack B MUST NOT touch doc-2's status/lastSavedAt!
      rerender(
        <Harness
          accountId="acct-1"
          docKind="im"
          id="doc-2"
          data={{ title: "문서 2" }}
          hasUserEdit={false}
        />,
      );
      expect(latestRef.current?.status).toBe("idle");
      expect(latestRef.current?.lastSavedAt).toBeNull();

      await act(async () => {
        resolveWriteB({ version: 3 });
        await Promise.resolve();
      });
      expect(latestRef.current?.status).toBe("idle");
      expect(latestRef.current?.lastSavedAt).toBeNull();
      expect(latestRef.current?.isConfirmedSaved).toBe(false);

      unmount();
      container.remove();
    });

    it("server handlePatchWorkspaceUpsert (IM upsert_im) returns existing version and updated_at with 0 DB writes when semantic draft is unchanged", async () => {
      const existingUpdatedAt = "2026-12-17T06:00:00.000Z";
      const wsId = makeUuid(801);
      const bldId = makeUuid(802);
      const baseIm = createBaseImItem({
        id: wsId,
        buildingId: bldId,
      });

      const upsertCalls: Array<unknown> = [];
      const mockSupabase = {
        from: (table: string) => {
          const rows =
            table === "workspace_items"
              ? [
                  {
                    id: wsId,
                    owner_id: "broker-r4",
                    kind: "im",
                    legacy_id: null,
                    building_id: bldId,
                    status: "draft",
                    title: baseIm.title,
                    address: baseIm.address,
                    price_band: "70~80억",
                    draft_payload: { ...baseIm, imId: wsId },
                    published_snapshot: null,
                    version: 8,
                    deleted_at: null,
                    created_at: existingUpdatedAt,
                    updated_at: existingUpdatedAt,
                  },
                ]
              : [];
          const chain: Record<string, unknown> = {
            select: () => chain,
            eq: () => chain,
            neq: () => chain,
            in: () => chain,
            is: () => chain,
            or: () => chain,
            order: () => chain,
            limit: () => chain,
            update: (payload: unknown) => {
              upsertCalls.push({ table, op: "update", payload });
              return chain;
            },
            insert: (payload: unknown) => {
              upsertCalls.push({ table, op: "insert", payload });
              return chain;
            },
            maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
            single: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
            then: (resolve: (v: unknown) => void) => resolve({ data: rows, error: null }),
          };
          return chain;
        },
      } as unknown as SupabaseClient;

      const res = await handlePatchWorkspaceUpsert({
        supabase: mockSupabase as never,
        userId: "broker-r4",
        role: "broker",
        action: "upsert_im",
        buildingId: bldId,
        uuidOwnerVerified: true,
        buildingExistsInSsot: true,
        brokerProfileMeta: undefined,
        body: {
          action: "upsert_im",
          buildingId: bldId,
          imId: wsId,
          imItem: {
            ...baseIm,
            id: wsId,
            buildingId: bldId,
            // volatile fields changed only
            updatedAt: "2026-12-17T12:00:00.000Z",
            isDirty: true,
          },
        },
      });

      const json = await res.json();
      expect(res.status).toBe(200);
      expect(json.ok).toBe(true);
      expect(json.deduplicated).toBe(true);
      expect(json.version).toBe(8);
      expect(json.updatedAt).toBe(existingUpdatedAt);
      expect(json.updated_at).toBe(existingUpdatedAt);
      expect(upsertCalls).toHaveLength(0);
    });

    it("Home resumeItem / latestDraftCandidate picks by content-modified timestamp with deterministic kind+ID tie-breaker, never bumped by view visits", async () => {
      const i01Id = makeUuid(901);
      const makeResumeMockDb = (opts: {
        i01ContentAt: string;
        i01Status?: "draft" | "published";
        withViewVisitOnI01?: boolean;
      }) => {
        const wsRows = [
          {
            id: i01Id,
            owner_id: "broker-r4",
            kind: "im",
            building_id: i01Id,
            status: opts.i01Status ?? "draft",
            title: "I01 빌딩",
            address: "가상동 1-1",
            draft_payload: {
              imItem: {
                id: i01Id,
                buildingId: i01Id,
                title: "I01 빌딩",
                address: "가상동 1-1",
              },
              contentUpdatedAt: opts.i01ContentAt,
            },
            version: 8,
            deleted_at: null,
            created_at: "2026-12-17T06:00:00+09:00",
            updated_at: opts.i01ContentAt,
          },
        ];
        const editions = [
          {
            id: "N12",
            status: "draft",
            title: "12월호 부동산뉴스",
            edition_label: "2026-12",
            updated_at: "2026-12-17T18:00:00+09:00",
            created_at: "2026-12-17T10:00:00+09:00",
          },
        ];
        const activities = opts.withViewVisitOnI01
          ? [
              {
                id: "view-visit-1",
                event_type: "mobile_im_view",
                entity_id: i01Id,
                metadata: { building_id: i01Id },
                created_at: "2026-12-17T21:00:00+09:00",
              },
              {
                id: "view-visit-2",
                event_type: "view",
                entity_id: i01Id,
                metadata: { building_id: i01Id },
                created_at: "2026-12-17T21:05:00+09:00",
              },
            ]
          : [];

        return {
          from: (table: string) => {
            let rows: Array<Record<string, unknown>> = [];
            if (table === "workspace_items") rows = wsRows;
            else if (table === "magazine_editions") rows = editions;
            else if (table === "activity_events") rows = activities;
            else if (table === "profiles") rows = [{ id: "broker-r4", display_name: "김중개", role: "broker" }];
            else if (table === "broker_profiles") rows = [{ user_id: "broker-r4", slug: "r4" }];
            const chain: Record<string, unknown> = {
              select: () => chain,
              eq: () => chain,
              neq: () => chain,
              in: () => chain,
              is: () => chain,
              or: () => chain,
              order: () => chain,
              limit: () => chain,
              maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
              then: (resolve: (v: unknown) => void) =>
                resolve({ data: rows, count: rows.length, error: null }),
            };
            return chain;
          },
        } as unknown as SupabaseClient;
      };

      // Initial: N12 (18:00) > I01 (06:00) -> resume is N12
      const homeInitial = await getAggregatedBrokerHomeData(
        makeResumeMockDb({ i01ContentAt: "2026-12-17T06:00:00+09:00" }),
        "broker-r4",
      );
      expect(homeInitial.resumeItem?.id).toBe("N12");

      // After view-only visit on I01 at 21:00 -> resume MUST stay N12!
      const homeAfterVisit = await getAggregatedBrokerHomeData(
        makeResumeMockDb({
          i01ContentAt: "2026-12-17T06:00:00+09:00",
          withViewVisitOnI01: true,
        }),
        "broker-r4",
      );
      expect(homeAfterVisit.resumeItem?.id).toBe("N12");

      // Published-only I01 at 22:00 (not an editable draft) MUST NOT overtake draft N12 (18:00)
      const homeWithNewerPublishedOnly = await getAggregatedBrokerHomeData(
        makeResumeMockDb({
          i01ContentAt: "2026-12-17T22:00:00+09:00",
          i01Status: "published",
        }),
        "broker-r4",
      );
      expect(homeWithNewerPublishedOnly.resumeItem?.id).toBe("N12");

      // After confirmed content edit on draft I01 at 22:00 -> resume becomes I01
      const homeAfterEdit = await getAggregatedBrokerHomeData(
        makeResumeMockDb({ i01ContentAt: "2026-12-17T22:00:00+09:00" }),
        "broker-r4",
      );
      expect(homeAfterEdit.resumeItem?.id).toBe(i01Id);
    });

    it("resolveWorkspaceAutosaveBadge displays '저장됨 · {시각}' ONLY on server confirmation and keeps '기기에 보관 중', '저장 실패 · 다시 시도', '공개본과 다름' distinct", () => {
      const confirmedAt = new Date("2026-12-17T14:05:00");
      const confirmed = resolveWorkspaceAutosaveBadge({
        status: "saved",
        dirty: false,
        isConfirmedSaved: true,
        lastSavedAt: confirmedAt,
      });
      expect(confirmed.label).toBe("저장됨 · 14:05");

      // Unconfirmed saved status MUST NOT show '저장됨 · {시각}'
      const unconfirmed = resolveWorkspaceAutosaveBadge({
        status: "saved",
        dirty: false,
        isConfirmedSaved: false,
        lastSavedAt: confirmedAt,
        hasLocalDraftOnly: true,
      });
      expect(unconfirmed.label).toBe("기기에 보관 중");

      const failed = resolveWorkspaceAutosaveBadge({
        status: "error",
        dirty: true,
        isConfirmedSaved: false,
        lastSavedAt: confirmedAt,
      });
      expect(failed.label).toBe("저장 실패 · 다시 시도");

      const pubDiff = resolveWorkspaceAutosaveBadge({
        status: "idle",
        dirty: false,
        isConfirmedSaved: false,
        lastSavedAt: null,
        hasUnpublishedEdits: true,
      });
      expect(pubDiff.label).toBe("공개본과 다름");
    });
  });

  describe("R4-07 (T01–T02): Home & DealCard List Exact ID-Set Parity", () => {
    it("T01–T02: countActiveDealcardsAndMemos reproduces 28+6=34, 27/6/33 on delete, 28/6/34 on restore, 29/5/34 on memo convert, and detects equal-count mismatched ID sets", async () => {
      const {
        countActiveDealcardsAndMemos,
        diffDealCardIdSets,
      } = await import("@/lib/broker/dealcard-count");

      const ownerId = "broker-t01";
      const cards = r4Fixtures.cards.eligible.map((id, idx) => ({
        id,
        ownerId,
        title: idx < 3 ? r4Fixtures.cards.sameTitle : `매물 ${id}`,
        region: "가상구 가상동",
        status: "draft" as const,
      }));
      const memos = r4Fixtures.cards.unconverted.map((id) => ({
        id,
        ownerId,
        memoText: `미변환 메모 ${id}`,
        routingType: "new_deal",
      }));

      // Inject excluded items: archived, deleted, foreign account, sample, and duplicate C01
      const noisyCards = [
        ...cards,
        { id: "C01", ownerId, title: "중복 C01", status: "draft" as const },
        { id: "X-archived", ownerId, title: "보관됨", status: "archived" as const },
        { id: "X-deleted", ownerId, title: "삭제됨", deletedAt: "2026-12-17T00:00:00Z" },
        { id: "X-other-account", ownerId: "other-broker", title: "타계정", status: "draft" as const },
        {
          id: "bld-01",
          ownerId,
          title: "마포구 서교동 근린생활시설",
          region: "마포구 서교동",
          status: "draft" as const,
          isSample: true,
        },
      ];
      const noisyMemos = [
        ...memos,
        { id: "M01", ownerId, memoText: "중복 메모 M01", routingType: "new_deal" },
        { id: "M-other", ownerId: "other-broker", memoText: "타계정 메모", routingType: "new_deal" },
      ];

      // 1) Baseline: 28 cards + 6 memos = 34
      const baseRes = countActiveDealcardsAndMemos(noisyCards, noisyMemos, { ownerId });
      expect(baseRes.cardIds).toHaveLength(28);
      expect(baseRes.memoIds).toHaveLength(6);
      expect(baseRes.total).toBe(34);
      expect(baseRes.cardIds).not.toContain("X-other-account");
      expect(baseRes.memoIds).not.toContain("M-other");

      // 2) Delete 1 card -> 27 / 6 / 33
      const afterDel = countActiveDealcardsAndMemos(noisyCards, noisyMemos, {
        ownerId,
        deletedCardIds: new Set(["C05"]),
      });
      expect(afterDel.cardIds).toHaveLength(27);
      expect(afterDel.memoIds).toHaveLength(6);
      expect(afterDel.total).toBe(33);

      // 3) Restore C05 -> 28 / 6 / 34
      const afterRestore = countActiveDealcardsAndMemos(noisyCards, noisyMemos, {
        ownerId,
        deletedCardIds: new Set(["C05"]),
        restoredCardIds: new Set(["C05"]),
      });
      expect(afterRestore.cardIds).toHaveLength(28);
      expect(afterRestore.memoIds).toHaveLength(6);
      expect(afterRestore.total).toBe(34);

      // 4) Convert 1 memo (M01 -> C29) -> 29 / 5 / 34
      const afterConvert = countActiveDealcardsAndMemos(
        [
          ...noisyCards,
          { id: "C29", ownerId, title: "메모 전환 카드", pairedMemoId: "M01", status: "draft" as const },
        ],
        noisyMemos,
        { ownerId },
      );
      expect(afterConvert.cardIds).toHaveLength(29);
      expect(afterConvert.memoIds).toHaveLength(5);
      expect(afterConvert.total).toBe(34);

      // 5) Equal-count mismatched ID sets MUST be detected
      const mismatchedIds = [...baseRes.cardIds.slice(0, 27), "C99"];
      const diff = diffDealCardIdSets(baseRes.cardIds, mismatchedIds);
      expect(diff.isExactMatch).toBe(false);
      expect(diff.expectedOnly).toEqual(["C28"]);
      expect(diff.actualOnly).toEqual(["C99"]);
    });

    it("home-aggregated and BrokerHome4Doors render 28건 with accessible aria-label linking to unfiltered list", async () => {
      const ownerId = "broker-t01";
      const wsRows = r4Fixtures.cards.eligible.map((id, idx) => ({
        id: makeUuid(1000 + idx),
        owner_id: ownerId,
        kind: "dealcard",
        legacy_id: id,
        building_id: makeUuid(2000 + idx),
        status: "draft",
        title: idx < 3 ? r4Fixtures.cards.sameTitle : `매물 ${id}`,
        address: "가상구 가상동",
        price_band: "80~90억",
        draft_payload: {
          card4: {
            headline: `매물 ${id}`,
            posture: "income",
            region: "가상구 가상동",
            use: "근린생활시설",
            area: "연면적 320평",
            priceBand: "80~90억",
            points: ["역세권 입지", "안정 임차", "코너 가시성"],
          },
        },
        deleted_at: null,
        created_at: "2026-12-17T01:00:00Z",
        updated_at: "2026-12-17T01:00:00Z",
      }));

      // Include deleted, archived, and foreign rows
      wsRows.push(
        {
          id: makeUuid(1901),
          owner_id: ownerId,
          kind: "dealcard",
          legacy_id: "X-deleted",
          building_id: makeUuid(2901),
          status: "draft",
          title: "삭제 매물",
          address: "가상구",
          price_band: "50억",
          draft_payload: { card4: { headline: "삭제", posture: "income", region: "가상구", use: "근생", area: "100평", priceBand: "50억", points: ["a", "b", "c"] } },
          deleted_at: "2026-12-17T02:00:00Z" as unknown as null,
          created_at: "2026-12-17T01:00:00Z",
          updated_at: "2026-12-17T02:00:00Z",
        },
        {
          id: makeUuid(1902),
          owner_id: "other-account",
          kind: "dealcard",
          legacy_id: "X-other-account",
          building_id: makeUuid(2902),
          status: "draft",
          title: "타계정 매물",
          address: "가상구",
          price_band: "50억",
          draft_payload: { card4: { headline: "타계정", posture: "income", region: "가상구", use: "근생", area: "100평", priceBand: "50억", points: ["a", "b", "c"] } },
          deleted_at: null,
          created_at: "2026-12-17T01:00:00Z",
          updated_at: "2026-12-17T02:00:00Z",
        },
      );

      const db = {
        from: (table: string) => {
          let rows: Array<Record<string, unknown>> = [];
          if (table === "workspace_items") rows = wsRows;
          else if (table === "profiles") rows = [{ id: ownerId, display_name: "김중개", role: "broker" }];
          else if (table === "broker_profiles") rows = [{ user_id: ownerId, slug: "t01" }];
          const chain: Record<string, unknown> = {
            select: () => chain,
            eq: () => chain,
            neq: () => chain,
            in: () => chain,
            is: () => chain,
            or: () => chain,
            order: () => chain,
            limit: () => chain,
            maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
            then: (resolve: (v: unknown) => void) => resolve({ data: rows, count: rows.length, error: null }),
          };
          return chain;
        },
      } as unknown as SupabaseClient;

      const homeData = await getAggregatedBrokerHomeData(db, ownerId);
      expect(homeData.doors.dealcards.badge.count).toBe(28);
      expect(homeData.doors.dealcards.badge.href).toBe("/broker/w/dealcards");

      render(<BrokerHome4Doors data={homeData} />);
      const badge = screen.getByTestId("home-door-badge-dealcards");
      expect(badge.getAttribute("href")).toBe("/broker/w/dealcards");
      expect(badge.getAttribute("aria-label")).toBe("딜카드 28건 보기");
      expect(badge.textContent).toContain("28건");
    });
  });

  describe("R4-08 & R4-20: Newsletter Badge Deep-Link & Home Loading/Error/Empty States", () => {
    it("R4-08: Newsletter count badge links to /broker/w/newsletter?tab=list with aria-label and zero propagation, while 0-count badge stays hidden", async () => {
      const ownerId = "broker-r4-news";
      const editions = r4Fixtures.news.monthlyIds.map((id, idx) => ({
        id,
        status: idx === 11 ? "draft" : "published",
        title: `월간 부동산뉴스 ${id}`,
        edition_label: `2026-${String(idx + 1).padStart(2, "0")}`,
        updated_at: `2026-12-${String(idx + 1).padStart(2, "0")}T09:00:00Z`,
      }));
      const db = {
        from: (table: string) => {
          let rows: Array<Record<string, unknown>> = [];
          if (table === "magazine_editions") rows = editions;
          else if (table === "profiles") rows = [{ id: ownerId, display_name: "김중개", role: "broker" }];
          else if (table === "broker_profiles") rows = [{ user_id: ownerId, slug: "news" }];
          const chain: Record<string, unknown> = {
            select: () => chain,
            eq: () => chain,
            neq: () => chain,
            in: () => chain,
            is: () => chain,
            or: () => chain,
            order: () => chain,
            limit: () => chain,
            maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
            then: (resolve: (v: unknown) => void) => resolve({ data: rows, count: rows.length, error: null }),
          };
          return chain;
        },
      } as unknown as SupabaseClient;

      const homeData = await getAggregatedBrokerHomeData(db, ownerId);
      expect(homeData.doors.magazine.href).toBe("/broker/w/newsletter");
      expect(homeData.doors.magazine.badge.count).toBe(12);
      expect(homeData.doors.magazine.badge.href).toBe("/broker/w/newsletter?tab=list");

      render(<BrokerHome4Doors data={homeData} />);
      const magBadge = screen.getByTestId("home-door-badge-magazine");
      expect(magBadge.getAttribute("href")).toBe("/broker/w/newsletter?tab=list");
      expect(magBadge.getAttribute("aria-label")).toBe("부동산뉴스 12건 목록 보기");
      expect(magBadge.closest("a")).toBe(magBadge); // no nested <a>

      fireEvent.click(magBadge);
      expect(navMock.push).not.toHaveBeenCalled();
    });

    it("R4-20: BrokerHome4Doors separates loading skeleton, fetch error (다시 불러오기), true 0-item empty, and filtered 0-result (조건 지우기)", () => {
      const emptyData = {
        userId: "u-empty",
        profile: { displayName: "김중개", photoUrl: null, role: "broker" },
        resumeItem: null,
        doors: {
          magazine: { id: "magazine" as const, title: "부동산뉴스", subtitle: "", icon: "📰", href: "/broker/w/newsletter", shortcutNumber: 1, badge: { count: 0, label: "0건", href: "/broker/w/newsletter?tab=list", highlight: false } },
          dealcards: { id: "dealcards" as const, title: "딜카드", subtitle: "", icon: "📄", href: "/broker/w/dealcards", shortcutNumber: 2, badge: { count: 0, label: "0건", href: "/broker/w/dealcards", highlight: false } },
          im: { id: "im" as const, title: "제안서(IM)", subtitle: "", icon: "📊", href: "/broker/w/im", shortcutNumber: 3, badge: { count: 0, label: "0건", href: "/broker/w/im", highlight: false } },
          inbox: { id: "inbox" as const, title: "고객 소통", subtitle: "", icon: "💬", href: "/broker/w/inbox", shortcutNumber: 4, badge: { count: 0, label: "새 소식 없음", href: "/broker/w/inbox", highlight: false } },
        },
      };

      // 1) Loading skeleton
      const { rerender } = render(<BrokerHome4Doors data={emptyData} isLoading={true} />);
      expect(screen.getByTestId("home-loading-skeleton")).toBeTruthy();
      expect(screen.queryByTestId("home-quick-memo-card")).toBeNull();

      // 2) Fetch error -> 다시 불러오기
      const onRetry = vi.fn();
      rerender(
        <BrokerHome4Doors
          data={{
            ...emptyData,
            health: { dealsOk: false, imOk: false, magazineOk: false, inboxOk: false, fetchedAt: new Date().toISOString() },
          }}
          fetchError="홈 데이터를 불러오지 못했습니다."
          onRetry={onRetry}
        />,
      );
      expect(screen.getByTestId("home-health-error-banner")).toBeTruthy();
      fireEvent.click(screen.getByTestId("home-health-retry-btn"));
      expect(onRetry).toHaveBeenCalledTimes(1);

      // 3) True 0-item empty state
      rerender(<BrokerHome4Doors data={emptyData} />);
      expect(screen.queryByTestId("home-loading-skeleton")).toBeNull();
      expect(screen.queryByTestId("home-health-error-banner")).toBeNull();
      expect(screen.getByTestId("home-quick-memo-card")).toBeTruthy();
      expect(screen.queryByTestId("home-door-badge-magazine")).toBeNull();

      // 4) Filtered 0-result -> 조건 지우기
      const onClearFilters = vi.fn();
      rerender(
        <BrokerHome4Doors
          data={emptyData}
          hasActiveFilter={true}
          activeFilterLabel="검색: 역삼동"
          onClearFilters={onClearFilters}
        />,
      );
      expect(screen.getByTestId("home-filtered-empty-state")).toBeTruthy();
      fireEvent.click(screen.getByTestId("home-clear-filters-btn"));
      expect(onClearFilters).toHaveBeenCalledTimes(1);
    });
  });
});
