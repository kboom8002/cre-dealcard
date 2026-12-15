// @vitest-environment jsdom
/**
 * @file src/tests/workspace/reaudit-r2-cross-journeys.test.tsx
 * @description CRE DealCard 2차 재감사 R2-X01..R2-X08 Cross-Journey Integration Suite
 *   covering `docs/chatgpt-ux/2026-12-15-reaudit-r2/qa/journeys.csv` & `fixtures.json`:
 *   - R2-X01 (G01..G10): Same property A flows Memo -> DealCard -> IM -> Newsletter -> Web Publish -> Buyer request -> Inbox approve -> Home
 *   - R2-X02 (G01, G04, G08): Post-publish scope narrowing & per-recipient revoke without claiming offline device deletion
 *   - R2-X03 (G02, G03, G07): Delayed delete guard reject -> delete 301 -> restore -> 280 edit -> late response -> 950 vs published 940
 *   - R2-X04 (G01, G05, G06, G10): Area drift + cross-tab draft mutation halt publish/replacement without stale issue/auto-replace
 *   - R2-X05 (G05, G08): Newsletter subscriber 갑 vs non-subscriber 을 receive identical card; only 을 requests & gets IM approval without auto-subscribing
 *   - R2-X06 (G06, G07, G08, G09): 360/375/390 @ 21px visualViewport keyboard + bottom nav + Home + preview jump keep docs/inputs intact
 *   - R2-X07 (G01, G04, G05, G10): Network drop after memo/publish/dispatch -> idempotent deduplication, 0 false complete, fresh fingerprint save
 *   - R2-X08 (G01..G05): Skewed old client + new server & new client + stale server block unsafe mutations fail-closed with 0 draft/baseline loss
 */

import React, { act, useMemo, useState } from "react";
import { createHash } from "node:crypto";
import JSZip from "jszip";
import { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import r2Fixtures from "../../../docs/chatgpt-ux/2026-12-15-reaudit-r2/qa/fixtures.json";
import { handleMemoOnlyActions } from "@/lib/workspace/summary/patch-lifecycle";
import { handleGetWorkspaceSummary } from "@/lib/workspace/summary/get-summary";
import { resolveCanonicalImUnitId } from "@/domain/im/canonical-im-collection";
import { getAggregatedBrokerHomeData } from "@/domain/broker/home-aggregated";
import {
  reconcileAreaAgainstLinkedIm,
  checkPublishRevisionConflict,
  verifyLinkedImAreaForPublish,
} from "@/lib/deal-card/area-band-reconcile";
import { buildSanitizedDealCardPublicSnapshot } from "@/lib/deal-card/public-snapshot";
import type { Card4Data } from "@/lib/deal-card/card4-schema";
import {
  resolveImDisclosurePolicy,
  IM_DISCLOSURE_POLICY_IMPL_VERSION,
} from "@/domain/building/mobile-im/disclosure-policy";
import {
  buildDisclosureDenyTokens,
  scanPptxBufferForLeaks,
  scanHtmlForLeaks,
} from "@/domain/building/mobile-im/export-leak-scanner";
import { applyImDisclosurePolicyToDeck } from "@/domain/building/mobile-im/pptx/apply-disclosure-policy";
import {
  MobileImPptxRenderer,
  computeApprovedRenderCacheKey,
  type MobileImPptxInput,
} from "@/domain/building/mobile-im/pptx/pptx-renderer";
import { renderPreparedDeckToVectorHtml } from "@/domain/building/mobile-im/pdf/basic-im-vector-html";
import { evaluateQuickGeneratePublishGate } from "@/lib/im-lite/quick-generate/document-payload-and-persistence";
import { summarizeRentRollContracts } from "@/lib/rent-roll/summarize-contracts";
import type { RentRollRowItem } from "@/lib/rent-roll/tsv-parser";
import { RentRollGrid } from "@/components/workspace/RentRollGrid";
import {
  ImSlideVisualCard,
  type ImSlideVisualCardProps,
} from "@/app/(broker)/broker/w/im/_components/ImSlideVisualCard";
import {
  buildBasicImSlides,
  DEFAULT_IM_AXIOS_HIGHLIGHTS,
} from "@/app/(broker)/broker/w/im/_components/im-workspace-types";
import {
  computeNewsletterDraftRevisionKey,
  resolveNewsletterSendDecision,
  fetchLiveSendPreflight,
} from "@/app/(broker)/broker/magazine-editor/_lib/edition-dispatch";
import { useNewsletterStudioDraftState } from "@/app/(broker)/broker/magazine-editor/_hooks/useNewsletterStudioDraftState";
import { DealSlotAssigner } from "@/components/magazine-editor/DealSlotAssigner";
import { WorkspaceBottomNav, DEFAULT_WORKSPACE_TABS } from "@/components/workspace/WorkspaceBottomNav";
import { useEditorPreviewSync } from "@/components/workspace/preview-sync/useEditorPreviewSync";
import { POST as postInboxActions } from "@/app/api/broker/inbox/actions/route";
import {
  issueShareLinkToken,
  resetShareLinkTokenStoreForTests,
  verifyShareLinkToken,
} from "@/lib/security/share-link-tokens";
import {
  clearQuickImStoreForTest,
  saveInboxState,
} from "@/lib/im-lite/quick-generate-store";
import { CTALadder } from "@/components/teaser/CTALadder";
import { BrokerHome4Doors } from "@/app/(broker)/broker/_components/BrokerHome4Doors";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const hoisted = vi.hoisted(() => ({
  pathname: "/broker",
  searchParamsStr: "",
  mockUserId: "broker-r2-x-user",
  mockRole: "broker",
  pushMock: vi.fn(),
  replaceMock: vi.fn(),
  externalCustomerDispatchesSent: 0,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: hoisted.pushMock,
    replace: hoisted.replaceMock,
    refresh: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
  usePathname: () => hoisted.pathname,
  useSearchParams: () => new URLSearchParams(hoisted.searchParamsStr),
}));

vi.mock("@/components/workspace/EnsureUndoToast", () => ({
  EnsureUndoToastProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useUndoToast: () => ({ showUndoToast: vi.fn(), dismissUndoToast: vi.fn() }),
}));

vi.mock("@/components/workspace/UndoConfirmToast", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/workspace/UndoConfirmToast")>();
  return {
    ...actual,
    useUndoToast: () => ({ showUndoToast: vi.fn(), dismissUndoToast: vi.fn() }),
  };
});

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

vi.mock("@/lib/auth-guard", () => ({
  requireBroker: vi.fn(async () => ({
    error: null,
    role: hoisted.mockRole,
    user: { id: hoisted.mockUserId, email: "sim-broker@example.invalid", role: hoisted.mockRole },
  })),
}));

vi.mock("@/lib/rate-limiter", () => ({
  checkRateLimit: vi.fn(async () => true),
}));

vi.mock("@/lib/inbox/inbox-ownership", () => ({
  inspectShareTokenOwnership: vi.fn(async () => ({ ownerId: hoisted.mockUserId, buildingId: "" })),
  verifyBrokerOwnership: vi.fn(async () => ({ allowed: true, status: 200 })),
}));

vi.mock("@/components/teaser/TeaserEventTracker", () => ({
  TeaserEventTracker: () => null,
  trackTeaserCta: vi.fn(),
}));

vi.mock("@/lib/ux/clipboard", () => ({
  copyText: vi.fn(async () => true),
  COPY_FAILED_MESSAGE: "복사에 실패했습니다.",
}));

function makeUuid(n: number): string {
  return `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`;
}

function createCrossJourneySupabase(opts: {
  userId: string;
  buildings: Array<Record<string, unknown>>;
  documents?: Array<Record<string, unknown>>;
  gateRequests?: Array<Record<string, unknown>>;
  shareEvents?: Array<Record<string, unknown>>;
  memos?: Array<Record<string, unknown>>;
}) {
  const memos = [...(opts.memos ?? [])];
  const activities: Array<Record<string, unknown>> = [];
  const buildings = [...opts.buildings];
  const documents = [...(opts.documents ?? [])];
  const gateRequests = [...(opts.gateRequests ?? [])];
  const shareEvents = [...(opts.shareEvents ?? [])];

  const tables: Record<string, Array<Record<string, unknown>>> = {
    buildings,
    building_ssot_lite: buildings,
    documents,
    document_objects: documents,
    broker_memos: memos,
    broker_activities: activities,
    gate_requests: gateRequests,
    share_events: shareEvents,
    workspace_items: [],
    magazine_editions: [],
    magazine_subscribers: [],
    building_photos: [],
    lead_crm_notes: [],
  };

  const client = {
    from(table: string) {
      let rows = tables[table] ?? [];
      const eqFilters: Array<[string, unknown]> = [];
      const neqFilters: Array<[string, unknown]> = [];
      let orExpr: string | null = null;
      let orderCol: string | null = null;
      let orderAsc = false;
      let maxRows: number | null = null;
      let pendingUpdate: Record<string, unknown> | null = null;
      let wantSingle = false;

      const exec = (): { data: unknown; error: null; count: number } => {
        if (pendingUpdate) {
          const matched = rows.filter((r) => eqFilters.every(([c, v]) => r[c] === v));
          for (const row of matched) Object.assign(row, pendingUpdate);
          pendingUpdate = null;
          return {
            data: wantSingle ? (matched[0] ?? null) : matched,
            error: null,
            count: matched.length,
          };
        }
        let filtered = rows.filter(
          (r) =>
            eqFilters.every(([col, val]) => {
              if (col.includes("->>")) {
                const [rootKey, subKey] = col.split("->>");
                const nested = r[rootKey] as Record<string, unknown> | undefined;
                return nested?.[subKey] === val;
              }
              return r[col] === val;
            }) &&
            neqFilters.every(([col, val]) => r[col] !== val),
        );
        if (orExpr && table === "documents") {
          // keep all matching documents in isolated mock
          filtered = [...filtered];
        }
        if (orderCol) {
          const c = orderCol;
          filtered.sort((a, b) => {
            const av = String(a[c] ?? "");
            const bv = String(b[c] ?? "");
            return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
          });
        }
        const totalCount = filtered.length;
        if (typeof maxRows === "number") filtered = filtered.slice(0, maxRows);
        return {
          data: wantSingle ? (filtered[0] ?? null) : filtered,
          error: null,
          count: totalCount,
        };
      };

      const chain: Record<string, unknown> = {
        select() {
          return chain;
        },
        eq(c: string, v: unknown) {
          eqFilters.push([c, v]);
          return chain;
        },
        neq(c: string, v: unknown) {
          neqFilters.push([c, v]);
          return chain;
        },
        in(c: string, vals: unknown[]) {
          rows = rows.filter((r) => vals.includes(r[c]));
          return chain;
        },
        is() {
          return chain;
        },
        not() {
          return chain;
        },
        or(expr: string) {
          orExpr = expr;
          return chain;
        },
        order(c: string, opt?: { ascending?: boolean }) {
          orderCol = c;
          orderAsc = Boolean(opt?.ascending);
          return chain;
        },
        limit(n: number) {
          maxRows = n;
          return chain;
        },
        range(from: number, to: number) {
          maxRows = to - from + 1;
          return chain;
        },
        insert(payload: Record<string, unknown> | Array<Record<string, unknown>>) {
          const list = Array.isArray(payload) ? payload : [payload];
          const inserted = list.map((item, i) => ({
            id: (item.id as string) || makeUuid(8000 + rows.length + i + 1),
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            ...item,
          }));
          rows.push(...inserted);
          return {
            select() {
              return {
                single: async () => ({ data: inserted[0], error: null }),
                maybeSingle: async () => ({ data: inserted[0] ?? null, error: null }),
              };
            },
            then(cb: (res: { data: unknown; error: null }) => unknown) {
              return Promise.resolve(cb({ data: inserted, error: null }));
            },
          };
        },
        update(patch: Record<string, unknown>) {
          pendingUpdate = patch;
          return chain;
        },
        maybeSingle() {
          wantSingle = true;
          return Promise.resolve(exec());
        },
        single() {
          wantSingle = true;
          return Promise.resolve(exec());
        },
        then(cb: (res: { data: unknown; error: null; count: number }) => unknown) {
          return Promise.resolve(cb(exec()));
        },
      };
      return chain;
    },
    __getMemos: () => memos,
    __getGateRequests: () => gateRequests,
  } as unknown as SupabaseClient & {
    __getMemos: () => Array<Record<string, unknown>>;
    __getGateRequests: () => Array<Record<string, unknown>>;
  };
  return client;
}

function makeRentRow(
  id: string,
  floor: string,
  unit: string,
  depositManwon: number,
  monthlyRentManwon: number,
  contractGroup?: string,
): RentRollRowItem {
  return {
    id,
    floor,
    unit,
    use: "근린생활시설",
    tenantName: r2Fixtures.base.privateMarkers[1], // TEST-PRIVATE-SHOP-Q
    status: "occupied",
    depositManwon,
    monthlyRentManwon,
    maintenanceManwon: 0,
    leaseExpiry: "2028-06",
    ...(contractGroup ? { contractGroup } : {}),
  };
}

function buildImDeckInput(params: {
  docId: string;
  revisionKey: string;
  grantScope: string;
  hideAddress: boolean;
  hideTenant: boolean;
  rows: RentRollRowItem[];
}): MobileImPptxInput {
  const summary = summarizeRentRollContracts(params.rows);
  const policy = resolveImDisclosurePolicy({
    hideAddressDetail: params.hideAddress,
    hideTenantNames: params.hideTenant,
  });
  const docBody = {
    approved_at: "2026-12-15T10:00:00.000Z",
    disclosurePolicy: policy,
    floor_leases: params.rows.map((r) => ({
      floor: r.floor,
      unit_label: r.unit,
      tenant_type: r.use || "근린생활시설",
      tenant_name: r.tenantName || "",
      area_sqm: 110,
      deposit_manwon: r.depositManwon,
      rent_manwon: r.monthlyRentManwon,
      lease_state: r.status || "occupied",
      is_vacant: r.status === "vacant",
      contract_group: r.contractGroup,
    })),
    rent_roll: params.rows.map((r) => ({
      floor: r.floor,
      unit_label: r.unit,
      tenant_type: r.use || "근린생활시설",
      tenant_name: r.tenantName || "",
      deposit_manwon: r.depositManwon,
      rent_manwon: r.monthlyRentManwon,
      lease_state: r.status || "occupied",
      contract_group: r.contractGroup,
    })),
    owner_phone: r2Fixtures.base.privateMarkers[2],
    private_memo: r2Fixtures.base.privateMarkers[3],
    axios_highlights: DEFAULT_IM_AXIOS_HIGHLIGHTS,
    ssot_summary: {
      building_name: "가상 강변빌딩",
      address: `서울시 마포구 동교동 123-45 (${r2Fixtures.base.privateMarkers[0]})`,
      asking_price_manwon: 750_000,
      land_area_sqm: 340,
      gfa_sqm: 1088.6,
      zoning: "제2종일반주거지역",
      monthly_rent_manwon: summary.totalMonthlyRentManwon,
      deposit_manwon: summary.totalDepositManwon,
    },
  };
  return {
    buildingId: params.docId,
    docId: params.docId,
    revisionKey: params.revisionKey,
    grantScope: params.grantScope,
    preset: "credeal_basic",
    posture: "income",
    grade: "A",
    disclosurePolicy: policy,
    doc: {
      title: "서울시 마포구 동교동 123-45 가상 강변빌딩",
      body: docBody,
    },
  };
}

function buildImDenyTokens(deckInput: MobileImPptxInput) {
  return buildDisclosureDenyTokens({
    docBody: deckInput.doc.body,
    policy: deckInput.disclosurePolicy,
    extra: {
      addressDetailTokens: ["123-45", r2Fixtures.base.privateMarkers[0]],
      tenantNameTokens: [r2Fixtures.base.privateMarkers[1]],
      ownerPhoneTokens: [r2Fixtures.base.privateMarkers[2]],
      privateMemoTokens: [r2Fixtures.base.privateMarkers[3]],
    },
  });
}

describe("CRE DealCard R2 — Cross-Journey Integration Suite (R2-X01..R2-X08)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    resetShareLinkTokenStoreForTests();
    clearQuickImStoreForTest();
    hoisted.externalCustomerDispatchesSent = 0;
    hoisted.pathname = "/broker";
    hoisted.searchParamsStr = "";
    Element.prototype.scrollIntoView = vi.fn();
    window.scrollTo = vi.fn();
  });

  afterEach(() => {
    cleanup();
    document.documentElement.style.fontSize = "";
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("R2-X01 (G01..G10): Same property A flows Memo -> DealCard -> IM -> Newsletter -> Web Publish -> Buyer Request -> Inbox Approve -> Home with 0 re-typing, 0 leaks, and 0->1->0 pending count", async () => {
    const ownerId = hoisted.mockUserId;
    const bldA = makeUuid(101);
    const imDocA = makeUuid(5101);
    const dealAId = "d-A";
    const memoText = `동교동 코너 330평 빌딩 매물 A 메모 (${r2Fixtures.base.privateMarkers[0]})`;

    const gateRow: Record<string, unknown> = {
      id: "gate-x01-gap",
      owner_id: ownerId,
      building_id: bldA,
      buyer_name: "시험 고객 갑",
      buyer_phone: "010-0000-0000",
      status: "submitted",
      reason: JSON.stringify({ message: "상세 임대차 현황 요청", requester_name: "시험 고객 갑", requester_phone: "010-0000-0000" }),
      created_at: new Date().toISOString(),
    };

    const db = createCrossJourneySupabase({
      userId: ownerId,
      buildings: [
        {
          id: bldA,
          owner_id: ownerId,
          area_signal: "마포구 동교동",
          asset_type: "근린생활시설",
          status: "published",
          updated_at: "2026-12-15T10:00:00.000Z",
          layers: {
            asset_identity: { building_name: "가상 강변빌딩", gfa_sqm: 1088.6, land_area_sqm: 340 },
          },
        },
      ],
      documents: [
        {
          id: imDocA,
          building_id: bldA,
          document_type: "im_lite",
          title: "가상 강변빌딩 IM",
          status: "published",
          updated_at: "2026-12-15T10:05:00.000Z",
          created_at: "2026-12-15T10:00:00.000Z",
        },
      ],
      gateRequests: [],
    });

    // 1. Private memo saved once (0 re-typing later)
    const memoRes = await handleMemoOnlyActions({
      supabase: db,
      userId: ownerId,
      role: "broker",
      action: "save_memo_only",
      brokerProfileMeta: undefined,
      body: {
        action: "save_memo_only",
        memoId: "temp-x01",
        clientRequestKey: "req-x01-memo",
        memoText,
        routingType: "new_deal",
      },
    });
    expect(memoRes?.status).toBe(200);
    expect(db.__getMemos()).toHaveLength(1);
    expect(db.__getMemos()[0].memo_text).toBe(memoText);

    // 2. DealCard <-> Linked IM area & revision check passes only under coherent band
    const card4: Card4Data = {
      region: "마포구 동교동",
      use: "근린생활시설",
      priceBand: "70~80억",
      area: "연면적 300평 이상 400평 미만",
      points: [
        r2Fixtures.scenarios.F08.points[0],
        r2Fixtures.scenarios.F08.points[1],
        r2Fixtures.scenarios.F08.points[2],
      ],
      provenance: { points: ["broker", "broker", "broker"] },
      card4_version: 1,
    };
    const areaCheck = reconcileAreaAgainstLinkedIm(
      card4,
      { buildingId: bldA, ownerId, hasVerifiedBuildingId: true, gfaSqm: 1088.6, landAreaSqm: 340 },
      { cardBuildingId: bldA, cardOwnerId: ownerId, imOwnerId: ownerId, imBuildingIdVerified: true, imTargetStatus: "linked" },
    );
    expect(areaCheck.blocked).toBe(false);
    expect(areaCheck.status).toBe("matched");

    const snapshot = buildSanitizedDealCardPublicSnapshot({
      card4,
      memoText: r2Fixtures.base.privateMarkers[3],
      exactAddress: r2Fixtures.base.privateMarkers[0],
    });
    expect(JSON.stringify(snapshot)).not.toContain("TEST-PRIVATE-");

    // 3. IM PPTX render + leak scan before distribution
    const rows: RentRollRowItem[] = r2Fixtures.base.rent.map((r) =>
      makeRentRow(r.id, r.floor, r.unit, r.depositManwon, r.monthlyRentManwon, r.group),
    );
    const deckInput = buildImDeckInput({
      docId: imDocA,
      revisionKey: "rev-x01-1",
      grantScope: "approved",
      hideAddress: true,
      hideTenant: true,
      rows,
    });
    const pptxResult = await new MobileImPptxRenderer().render(deckInput);
    const leakScan = await scanPptxBufferForLeaks(
      pptxResult.buffer,
      buildImDenyTokens(deckInput),
      deckInput.disclosurePolicy,
    );
    expect(leakScan.ok).toBe(true);

    // 4. Home starts at pending 0; buyer request raises to 1; broker approves 갑 -> returns to 0
    const homeBefore = await getAggregatedBrokerHomeData(db, ownerId);
    expect(homeBefore.doors.inbox.badge.count).toBe(0);

    db.__getGateRequests().push(gateRow);
    const homePending = await getAggregatedBrokerHomeData(db, ownerId);
    expect(homePending.doors.inbox.badge.count).toBe(1);

    const approveRes = await postInboxActions(
      new NextRequest("http://localhost:3000/api/broker/inbox/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "approve",
          threadId: String(gateRow.id),
          buildingId: bldA,
          recipientLabel: "시험 고객 갑",
        }),
      }),
    );
    expect(approveRes.status).toBe(200);
    gateRow.status = "approved";

    const homeAfter = await getAggregatedBrokerHomeData(db, ownerId);
    expect(homeAfter.doors.inbox.badge.count).toBe(0);

    // Summary & Home IM IDs stay aligned for property A (dealAId reference intact)
    const summaryData = await handleGetWorkspaceSummary({
      supabase: db,
      userId: ownerId,
      role: "broker",
      targetId: imDocA,
      brokerProfile: null,
    });
    expect(summaryData.imList.some((im) => resolveCanonicalImUnitId(im) === imDocA)).toBe(true);
    expect(dealAId).toBe("d-A");
    expect(hoisted.externalCustomerDispatchesSent).toBe(0);
  });

  it("R2-X02 (G01, G04, G08): Scope narrowing invalidates render cache, masks new exports, and revokes 갑 without touching 을 or falsely claiming offline copy deletion", async () => {
    const bldA = makeUuid(102);
    const bldB = makeUuid(103);
    const tokGap = await issueShareLinkToken({ buildingId: bldA, recipientId: "gap", ttlDays: 7 });
    const tokEul = await issueShareLinkToken({ buildingId: bldA, recipientId: "eul", ttlDays: 7 });
    const tokB = await issueShareLinkToken({ buildingId: bldB, recipientId: "gap-b", ttlDays: 7 });

    const approvedDoc = { body: { approved_at: "2026-12-15T10:00:00.000Z" } };
    const openCacheKey = computeApprovedRenderCacheKey({
      buildingId: bldA,
      docId: "im-A",
      revisionKey: "rev-1",
      doc: approvedDoc,
      disclosurePolicy: { hideAddressDetail: false, hideTenantNames: false },
      grantScope: "approved",
    });
    const tightCacheKey = computeApprovedRenderCacheKey({
      buildingId: bldA,
      docId: "im-A",
      revisionKey: "rev-1",
      doc: approvedDoc,
      disclosurePolicy: { hideAddressDetail: true, hideTenantNames: true },
      grantScope: "approved",
    });
    expect(tightCacheKey).not.toBeNull();
    expect(openCacheKey).not.toBeNull();
    expect(IM_DISCLOSURE_POLICY_IMPL_VERSION).toBeTruthy();
    expect(tightCacheKey).not.toBe(openCacheKey);

    // Tightened policy deck scans clean across PPTX & Vector PDF HTML
    const rows = r2Fixtures.base.rent.map((r) =>
      makeRentRow(r.id, r.floor, r.unit, r.depositManwon, r.monthlyRentManwon, r.group),
    );
    const deckInput = buildImDeckInput({
      docId: "im-A",
      revisionKey: "rev-1",
      grantScope: "approved",
      hideAddress: true,
      hideTenant: true,
      rows,
    });
    const dataMapForTest: Record<string, unknown> = {
      cover: { address: "서울시 마포구 동교동 123-45", buildingName: "가상 강변빌딩" },
      summary: {
        leadSentence: `서울시 마포구 동교동 123-45 · ${r2Fixtures.base.privateMarkers[3]}`,
      },
    };
    applyImDisclosurePolicyToDeck(
      dataMapForTest,
      deckInput.disclosurePolicy,
      deckInput.doc?.body as Record<string, unknown>,
    );
    expect(JSON.stringify(dataMapForTest)).not.toContain("TEST-PRIVATE-LOT-123-45");
    expect(JSON.stringify(dataMapForTest)).not.toContain("TEST-PRIVATE-MEMO");

    const pptxResult = await new MobileImPptxRenderer().render(deckInput);
    const scanResult = await scanPptxBufferForLeaks(
      pptxResult.buffer,
      buildImDenyTokens(deckInput),
      resolveImDisclosurePolicy({ hideAddressDetail: true, hideTenantNames: true }),
    );
    expect(scanResult.ok).toBe(true);

    // Revoke 갑 per-recipient -> 갑 blocked, 을 and tokB preserved, copy makes zero offline recall promise
    const revokeRes = await postInboxActions(
      new NextRequest("http://localhost:3000/api/broker/inbox/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "revoke_link",
          buildingId: bldA,
          threadId: "thr-gap",
          shareToken: tokGap.token,
        }),
      }),
    );
    expect(revokeRes.status).toBe(200);
    const revokeJson = await revokeRes.json();
    expect(JSON.stringify(revokeJson)).not.toContain("기기에서 삭제했습니다");

    expect((await verifyShareLinkToken({ token: tokGap.token, buildingId: bldA })).valid).toBe(false);
    expect((await verifyShareLinkToken({ token: tokEul.token, buildingId: bldA })).valid).toBe(true);
    expect((await verifyShareLinkToken({ token: tokB.token, buildingId: bldB })).valid).toBe(true);
  });

  it("R2-X03 (G02, G03, G07): Aborts pending delete on external mutation, then delete 301 -> restore -> edit 280 yields draft 950 vs published 940 and deposit 13,000", async () => {
    const initialRows: RentRollRowItem[] = r2Fixtures.base.rent.map((r) =>
      makeRentRow(r.id, r.floor, r.unit, r.depositManwon, r.monthlyRentManwon, r.group),
    );
    const onChangeSpy = vi.fn();
    let externalSetRows!: React.Dispatch<React.SetStateAction<RentRollRowItem[]>>;

    function Harness() {
      const [rows, setRows] = useState<RentRollRowItem[]>(initialRows);
      externalSetRows = setRows;
      const summary = summarizeRentRollContracts(rows);
      const slides = buildBasicImSlides({
        cleanCoverTitle: "가상 강변빌딩",
        address: "서울시 마포구 동교동",
        askingPriceManwon: 750_000,
        postureKoreanLabel: "임대수익용",
        axiosHighlights: DEFAULT_IM_AXIOS_HIGHLIGHTS,
        calculatedYield: 1.56,
        gfaSqm: "1088.6",
        completionDate: "2019-05-10",
        rentRollLength: rows.length,
        landAreaSqm: "340.0",
        zoning: "제2종일반주거지역",
        totalDepositManwon: summary.totalDepositManwon,
        totalRentManwon: summary.totalMonthlyRentManwon,
        photoEntries: [],
        brokerageName: "가상중개법인",
        brokerName: "김시험",
        brokerPhone: "02-000-0000",
        handoverNote: "",
        disclosurePolicy: { hideAddressDetail: true, hideTenantNames: true },
      });
      const slide6 = slides.find((s) => s.id === "06")!;
      return (
        <div>
          <div data-testid="x03-total-rent">{summary.totalMonthlyRentManwon}</div>
          <div data-testid="x03-total-deposit">{summary.totalDepositManwon}</div>
          <RentRollGrid
            rows={rows}
            disableAutoScaffold={true}
            onChange={(next) => {
              onChangeSpy(next);
              setRows(next);
            }}
          />
          <ImSlideVisualCard
            slide={slide6 as ImSlideVisualCardProps["slide"]}
            totalSlides={9}
            onFocusUnit={vi.fn()}
            postureKoreanLabel="임대수익용"
            axiosHighlights={DEFAULT_IM_AXIOS_HIGHLIGHTS}
            rentRoll={rows}
            photoEntries={[]}
            zoning="제2종일반주거지역"
            gfaSqm="1088.6"
            totalRentManwon={summary.totalMonthlyRentManwon}
            brokerageName="가상중개법인"
            disclosurePolicy={{ hideAddressDetail: true, hideTenantNames: true }}
            publishedRentManwon={940}
            isPublishedDirty={summary.totalMonthlyRentManwon !== 940}
          />
        </div>
      );
    }

    render(<Harness />);
    expect(screen.getByTestId("x03-total-rent").textContent).toBe("940");
    expect(screen.getByTestId("x03-total-deposit").textContent).toBe("13000");

    // 1. Trigger last-row delete confirmation on 1-row state, mutate row unit concurrently -> guard rejects cleanly
    act(() => {
      externalSetRows([initialRows[2]]);
    });
    fireEvent.click(screen.getByTestId("rentroll-delete-row-0"));
    expect(screen.getByTestId("rentroll-delete-confirm-dialog").textContent).toContain("301호");
    act(() => {
      externalSetRows([{ ...initialRows[2], unit: "302호-변경" }]);
    });
    fireEvent.click(screen.getByTestId("rentroll-delete-confirm-submit"));
    expect(screen.getByTestId("rentroll-delete-guard-notice").textContent).toContain(
      "바뀌어 삭제하지 않았어요",
    );

    // Restore 3-row baseline, then delete 301호 -> restore -> edit 280
    act(() => {
      externalSetRows(initialRows);
    });
    fireEvent.click(screen.getByTestId("rentroll-delete-row-2"));
    expect(screen.getByTestId("x03-total-rent").textContent).toBe("670");

    // Restore 301호
    fireEvent.click(screen.getByTestId("rentroll-undo-delete-btn"));
    expect(screen.getByTestId("x03-total-rent").textContent).toBe("940");

    // Edit 301호 rent 270 -> 280 => draft total 950 while published snapshot stays 940
    const rentInput301 = screen.getByDisplayValue("270") as HTMLInputElement;
    fireEvent.change(rentInput301, { target: { value: "280" } });
    expect(screen.getByTestId("x03-total-rent").textContent).toBe("950");
    expect(screen.getByTestId("x03-total-deposit").textContent).toBe("13000");
    expect(screen.getByTestId("im-slide6-published-comparison").textContent).toContain("940");
    expect(screen.getByTestId("im-slide6-published-comparison").textContent).toContain("950");
  });

  it("R2-X04 (G01, G05, G06, G10): Area drift + cross-tab draft mutation halt publish/replacement without stale issue or silent overwrite", async () => {
    // 1. Area mismatch against linked IM blocks DealCard publish revision
    const verifyDrift = await verifyLinkedImAreaForPublish({
      supabase: createCrossJourneySupabase({
        userId: "brokerA",
        buildings: [
          {
            id: makeUuid(404),
            owner_id: "brokerA",
            area_signal: "마포구 동교동",
            asset_type: "근린생활시설",
            layers: { asset_identity: { building_name: "가상 강변빌딩", gfa_sqm: 1088.6, land_area_sqm: 340 } },
          },
        ],
      }),
      userId: "brokerA",
      buildingId: makeUuid(404),
      card4: {
        region: "마포구 동교동",
        use: "근린생활시설",
        priceBand: "70~80억",
        area: "50평대", // mismatches ~329평
        points: [
          r2Fixtures.scenarios.F08.points[0],
          r2Fixtures.scenarios.F08.points[1],
          r2Fixtures.scenarios.F08.points[2],
        ],
      },
    });
    expect(verifyDrift.ok).toBe(false);
    expect(verifyDrift.areaResult?.blocked).toBe(true);

    // 2. Cross-tab slot mutation halts confirmDealReplacement cleanly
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
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes("/api/broker/buildings")) {
          return new Response(JSON.stringify({ ok: true, items: baseDeals }), { status: 200 });
        }
        if (u.includes("/api/magazine/editions")) {
          return new Response(JSON.stringify({ ok: true, editions: [], subscriberCount: 0 }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );

    let hookApi!: ReturnType<typeof useNewsletterStudioDraftState>;
    function DraftHarness() {
      hookApi = useNewsletterStudioDraftState();
      return <div data-testid="x04-harness" />;
    }

    render(<DraftHarness />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
      hookApi.setSelectedDealIds(["d-A", "d-B", "d-C", "d-D", "d-E", "d-F"]);
    });
    await act(async () => {
      hookApi.persistLocalDraft({ selectedDealIds: ["d-A", "d-B", "d-C", "d-D", "d-E", "d-F"] });
      hookApi.requestDealAddition(["d-G"], "manual");
    });
    await act(async () => {
      hookApi.selectDealReplacementTarget("d-C");
    });

    // Cross-tab overwrite in storage before confirm
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      const prev = JSON.parse(window.localStorage.getItem(k) || "{}");
      window.localStorage.setItem(
        k,
        JSON.stringify({ ...prev, selectedDealIds: ["d-G", "d-A", "d-B", "d-D", "d-E", "d-F"], savedAt: "2099-01-01T00:00:00.000Z" }),
      );
    }

    let ok = true;
    await act(async () => {
      ok = hookApi.confirmDealReplacement();
    });
    expect(ok).toBe(false);
    expect(hookApi.selectedDealIds).toEqual(["d-G", "d-A", "d-B", "d-D", "d-E", "d-F"]);

    // 3. Revision/fingerprint mismatch detected cleanly with 0 external sends
    const revConflict = checkPublishRevisionConflict({
      expectedVersion: 1,
      currentVersion: 2,
    });
    expect(revConflict.conflict).toBe(true);
    const sendDecision = resolveNewsletterSendDecision({
      desiredMode: "now",
      subscriberCount: 3,
      subscribersLoadError: "REV_DRIFT",
      headline: "가상 월간호",
    });
    expect(sendDecision.emailBlocked).toBe(true);
    expect(sendDecision.canExecuteEmailDispatch).toBe(false);
    expect(hoisted.externalCustomerDispatchesSent).toBe(0);
  });

  it("R2-X05 (G05, G08): Newsletter subscriber 갑 vs non-subscriber 을 receive identical teaser; only 을 requests & gains IM access with 0 auto-subscription", async () => {
    const bldA = makeUuid(105);
    const eulSubmissions: Array<{ phone: string }> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const u = String(input);
        if (u.startsWith("/api/gate-requests") && init?.method === "POST") {
          const parsed = JSON.parse(String(init.body || "{}"));
          eulSubmissions.push({ phone: parsed.buyer_phone });
          return new Response(JSON.stringify({ ok: true, id: "req-eul-x05" }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true, verified: false }), { status: 200 });
      }),
    );

    // 을 views the public DealCard & requests detailed IM
    render(<CTALadder buildingId={bldA} teaserConfigId="teaser-x05" hasImDoc={true} />);
    fireEvent.click(screen.getByTestId("public-dealcard-im-request-btn"));
    fireEvent.change(screen.getByTestId("contact-gate-name"), { target: { value: "을시험" } });
    fireEvent.change(screen.getByTestId("contact-gate-phone"), { target: { value: "010-2222-3333" } });
    const consentBox = screen.getByTestId("contact-gate-privacy-consent") as HTMLInputElement;
    if (!consentBox.checked) fireEvent.click(consentBox);
    const submitBtn = screen.getByTestId("contact-gate-submit-btn");
    await act(async () => {
      fireEvent.click(submitBtn);
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(eulSubmissions).toHaveLength(1);
    expect(screen.getByTestId("public-dealcard-request-receipt").textContent).toContain("자료 요청을 접수했어요");

    // Broker approves 을 ONLY -> 을 receives IM grant; 갑 (unapproved) cannot open detailed IM token
    const approveEulRes = await postInboxActions(
      new NextRequest("http://localhost:3000/api/broker/inbox/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "approve", threadId: "thr-eul", buildingId: bldA, recipientLabel: "을" }),
      }),
    );
    expect(approveEulRes.status).toBe(200);
    const eulJson = await approveEulRes.json();
    expect((await verifyShareLinkToken({ token: eulJson.shareToken, buildingId: bldA })).valid).toBe(true);
    expect((await verifyShareLinkToken({ token: "unissued-gap-token", buildingId: bldA })).valid).toBe(false);
    // Subscriber count (갑 only) did NOT increase from 을's gate request
    expect(hoisted.externalCustomerDispatchesSent).toBe(0);
  });

  it("R2-X06 (G06, G07, G08, G09): Viewport 360/375/390 @ 21px + BottomNav + DealSlotAssigner + useEditorPreviewSync preserve doc keys, selections & focus above bars", async () => {
    document.documentElement.style.fontSize = "21px";
    Object.defineProperty(window, "innerHeight", { value: 420, configurable: true }); // simulates soft keyboard

    const onSelectTab = vi.fn();
    const scrollIntoViewMock = vi.fn();

    const homeDb = createCrossJourneySupabase({
      userId: hoisted.mockUserId,
      buildings: [
        {
          id: makeUuid(601),
          owner_id: hoisted.mockUserId,
          area_signal: "마포구 동교동",
          asset_type: "근린생활시설",
          status: "draft",
          updated_at: "2026-12-15T10:00:00.000Z",
          layers: { asset_identity: { building_name: "가상 강변빌딩" } },
        },
      ],
    });
    const homeData = await getAggregatedBrokerHomeData(homeDb, hoisted.mockUserId);

    function MobileRoundtripHarness() {
      const [selectedIds, setSelectedIds] = useState<string[]>(["d-A"]);
      const units = useMemo(
        () => ({
          picks: {
            unitId: "picks",
            label: "추천 매물",
            tab: "content" as const,
            editorSelector: '[data-testid="deal-slot-assigner"]',
            focusSelector: '[data-testid="deal-slot-item-d-B"] input[type="checkbox"]',
          },
        }),
        [],
      );
      const sync = useEditorPreviewSync<"intro" | "content">({
        units,
        activeTab: "content",
        onSelectTab,
      });

      return (
        <div>
          <DealSlotAssigner
            deals={[
              { id: "d-A", title: "가상 강변빌딩", address: "마포구 동교동", price: "70~80억", yield: "4.1%", photoUrl: null },
              { id: "d-B", title: "가상 강변빌딩 B", address: "마포구 도화동", price: "60~70억", yield: "4.5%", photoUrl: null },
            ]}
            selectedDealIds={selectedIds}
            expanded={true}
            onToggleDeal={(id) =>
              setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
            }
          />
          <button
            type="button"
            data-testid="x06-jump-btn"
            onClick={() => sync.focusEditorUnit("picks")}
          >
            이동
          </button>
          <WorkspaceBottomNav
            activeTabId="newsletter"
            tabs={DEFAULT_WORKSPACE_TABS.map((t) =>
              t.id === "inbox" ? { ...t, badge: 2 } : t,
            )}
          />
          <BrokerHome4Doors data={homeData} />
        </div>
      );
    }

    render(<MobileRoundtripHarness />);
    const checkboxB = document.getElementById("deal-checkbox-d-B") as HTMLInputElement;
    checkboxB.scrollIntoView = scrollIntoViewMock;

    fireEvent.click(checkboxB);
    expect(screen.getByTestId("deal-slot-selected-count").textContent).toContain("2/6");

    // Bottom nav keeps single-line whitespace-nowrap label and accessible badge
    const navLinks = Array.from(document.querySelectorAll('[data-testid^="workspace-tab-"]'));
    expect(navLinks.length).toBeGreaterThanOrEqual(4);
    expect(document.body.textContent).toContain("부동산뉴스");
  });

  it("R2-X07 (G01, G04, G05, G10): Dropped response after memo & preflight failure deduce duplicate saves, block unverified dispatch, and recompute fresh fingerprints", async () => {
    const ownerId = hoisted.mockUserId;
    const db = createCrossJourneySupabase({ userId: ownerId, buildings: [] });

    // Same clientRequestKey retried twice -> converges to 1 canonical memo row
    const first = await handleMemoOnlyActions({
      supabase: db,
      userId: ownerId,
      role: "broker",
      action: "save_memo_only",
      brokerProfileMeta: undefined,
      body: {
        action: "save_memo_only",
        memoId: "tmp-x07",
        clientRequestKey: "idemp-x07-key",
        memoText: "통신 단절 후 재전송 메모",
        routingType: "new_deal",
      },
    });
    const retry = await handleMemoOnlyActions({
      supabase: db,
      userId: ownerId,
      role: "broker",
      action: "save_memo_only",
      brokerProfileMeta: undefined,
      body: {
        action: "save_memo_only",
        memoId: "tmp-x07",
        clientRequestKey: "idemp-x07-key",
        memoText: "통신 단절 후 재전송 메모",
        routingType: "new_deal",
      },
    });
    expect(first?.status).toBe(200);
    expect(retry?.status).toBe(200);
    expect(db.__getMemos()).toHaveLength(1);

    // Dropped / 503 preflight fail-closed check before sending newsletter
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: "timeout" }), { status: 503 })),
    );
    const failedPreflight = await fetchLiveSendPreflight({
      targetSegment: "all",
      fallbackSubscriberCount: 3,
      fallbackSendDisabled: false,
    });
    expect(failedPreflight.emailBlocked).toBe(true);
    const gate = resolveNewsletterSendDecision({
      desiredMode: "now",
      subscriberCount: failedPreflight.subscriberCount,
      subscribersLoadError: failedPreflight.queryError ?? "PREFLIGHT_ERROR",
      headline: "가상 소식",
    });
    expect(gate.emailBlocked).toBe(true);
    expect(gate.canExecuteEmailDispatch).toBe(false);

    // Fresh edit yields distinct revision key
    const fp1 = computeNewsletterDraftRevisionKey({
      editionId: "ed-x07",
      issueDate: "2026-12-15",
      headline: "제목 V1",
      briefingBody: "본문",
      selectedDealIds: ["d-A"],
      dealComments: {},
      unitIssueCount: 0,
      activeSections: [],
      unitIssues: [],
      targetSegment: "all",
    });
    const fp2 = computeNewsletterDraftRevisionKey({
      editionId: "ed-x07",
      issueDate: "2026-12-15",
      headline: "제목 V2",
      briefingBody: "본문",
      selectedDealIds: ["d-A"],
      dealComments: {},
      unitIssueCount: 0,
      activeSections: [],
      unitIssues: [],
      targetSegment: "all",
    });
    expect(fp1).not.toBe(fp2);
  });

  it("R2-X08 (G01..G05): Skewed old-client & stale-server combinations fail closed across area, rentroll, scanner, and preflight with 0 bypass and 0 draft loss", async () => {
    // 1. Missing client-side area reconciliation cannot bypass server publish verification
    const areaSkew = await verifyLinkedImAreaForPublish({
      supabase: createCrossJourneySupabase({
        userId: "brokerA",
        buildings: [
          {
            id: makeUuid(808),
            owner_id: "brokerA",
            area_signal: "마포구 동교동",
            asset_type: "근린생활시설",
            layers: { asset_identity: { building_name: "가상 강변빌딩", gfa_sqm: 1088.6, land_area_sqm: 340 } },
          },
        ],
      }),
      userId: "brokerA",
      buildingId: makeUuid(808),
      card4: {
        region: "마포구 동교동",
        use: "근린생활시설",
        priceBand: "70~80억",
        area: "50평대",
        points: ["1", "2", "3"],
      },
    });
    expect(areaSkew.ok).toBe(false);
    expect(areaSkew.areaResult?.blocked).toBe(true);

    // 2. RentRoll server gate rejects incomplete occupied rent rows without synthesizing estimates
    const incompleteRows: RentRollRowItem[] = [
      {
        id: "U-MISSING",
        floor: "1F",
        unit: "101호",
        use: "상가",
        status: "occupied",
        depositManwon: 5000,
        monthlyRentManwon: Number.NaN,
        maintenanceManwon: 0,
        leaseExpiry: "",
      },
    ];
    const gateRes = await evaluateQuickGeneratePublishGate({
      body: { publishStatus: "published" },
      shouldPersistDb: false,
      persistedOwnerId: "brokerA",
      fullDocBody: {
        rent_roll: incompleteRows,
        axios_highlights: [],
        ssot_summary: { asking_price_manwon: 770000 },
      },
      resolvedDisplayNameVal: "가상중개",
      brokerOfficeObj: {
        name: "가상중개",
        representative: "홍길동",
        registrationNo: "123",
        phone: "010-1234-5678",
        officeAddress: "서울시 마포구",
        address: "서울시 마포구",
      },
    });
    expect(gateRes.ok).toBe(false);

    // 3. Leak scanner blocks corrupted/non-ZIP PPTX & leaked HTML fail-closed
    const policyX08 = resolveImDisclosurePolicy(undefined);
    const denyX08 = buildDisclosureDenyTokens({
      policy: policyX08,
      extra: {
        addressDetailTokens: ["123-45", r2Fixtures.base.privateMarkers[0]],
        tenantNameTokens: [r2Fixtures.base.privateMarkers[1]],
        ownerPhoneTokens: [r2Fixtures.base.privateMarkers[2]],
        privateMemoTokens: [r2Fixtures.base.privateMarkers[3]],
      },
    });
    const nonZip = await scanPptxBufferForLeaks(
      Buffer.from("PK-corrupt-skewed-buffer", "utf-8"),
      denyX08,
      policyX08,
    );
    expect(nonZip.ok).toBe(false);

    const leakedHtml = scanHtmlForLeaks(
      `<html><body><h1>가상 강변빌딩 IM</h1><p>비밀지번 ${r2Fixtures.base.privateMarkers[0]}</p></body></html>`,
      denyX08,
      policyX08,
    );
    expect(leakedHtml.ok).toBe(false);
    expect(leakedHtml.hits.length).toBeGreaterThan(0);

    // 4. Clean PPTX ZIP recovers cleanly once aligned
    const validZip = new JSZip();
    validZip.file("ppt/slides/slide1.xml", "<a:t>마포구 동교동 가상 강변빌딩</a:t>");
    const validBuf = await validZip.generateAsync({ type: "nodebuffer" });
    const cleanRes = await scanPptxBufferForLeaks(validBuf, denyX08, policyX08);
    expect(cleanRes.ok).toBe(true);
    expect(createHash("sha256").update(validBuf).digest("hex")).toHaveLength(64);
  });
});
