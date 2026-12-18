// @vitest-environment jsdom
/**
 * @file src/tests/workspace/im-wave2-ux-r02-r03-math.test.tsx
 * @description Wave 2 Track B regression suite covering:
 *  - UX-01 (COMMON-03 / IM-03): missing ?buildingId= banner, zero fallback, simple row meta, editorTitle disambiguation
 *  - UX-04 (IM-05 / IM-06 / IM-16 / R02): share-link zero publish, draft export isolation, publishedSnapshot preservation, failed publish preservation, Step 4 review card
 *  - UX-05 (IM-07 / R03): ImDisclosurePolicy masking across ImPreviewPane, MobileIMViewer, slides-html-builder, basic-im-vector-html, and PPTX XML
 *  - UX-08 (IM-09 / IM-10 / D06): 77억 / 2.87% / 2.65% / +26.9% / +79.7% math, stale highlight detection, actual-first KPIs
 *  - UX-09 / UX-11 / UX-12 / UX-14 / UX-15 / UX-16 / UX-17
 */
import React, { act } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import JSZip from "jszip";
import ImWorkspacePage from "@/app/(broker)/broker/w/im/page";
import { ImPreviewPane } from "@/app/(broker)/broker/w/im/_components/ImPreviewPane";
import { ImEditorPanels } from "@/app/(broker)/broker/w/im/_components/ImEditorPanels";
import { buildBasicImSlides } from "@/app/(broker)/broker/w/im/_components/im-workspace-types";
import {
  computeExpectedRentComparison,
  detectStaleHighlightNumbers,
  extractBriefHeadlineClip,
  refineHighlightTextWithLiveFacts,
  IM_RESUME_STORAGE_PREFIX,
} from "@/app/(broker)/broker/w/im/_lib/im-math-and-copy-helpers";
import {
  maskImAddressToDong,
  maskImTenantDisplay,
} from "@/domain/building/mobile-im/disclosure-policy";
import { buildSlidesHtmlExport } from "@/lib/im-lite/slides-html-builder";
import { MobileImPptxRenderer } from "@/domain/building/mobile-im/pptx/pptx-renderer";
import { renderPreparedDeckToVectorHtml } from "@/domain/building/mobile-im/pdf/basic-im-vector-html";
import { MobileIMViewer } from "@/app/(public)/im-lite/[buildingId]/mobile-im-viewer";
import { RentRollGrid } from "@/components/workspace/RentRollGrid";
import {
  evaluateQuickGeneratePublishGate,
  persistDocumentWorkspaceAndCompanionDealCard,
} from "@/lib/im-lite/quick-generate/document-payload-and-persistence";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockReplace = vi.fn();
const mockPush = vi.fn();
let mockSearchParams = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
  usePathname: () => "/broker/w/im",
  useSearchParams: () => mockSearchParams,
}));

function setNativeInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
  descriptor?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

const PUBLISHED_BID = "11111111-2222-4333-8444-555555555555";
const PUBLISHED_DOC_ID = "22222222-3333-4444-8555-666666666666";

describe("Wave 2 Track B: IM UX-01..UX-17 & R02/R03/77억 Math", () => {
  let root: Root;
  let container: HTMLDivElement;
  let originalFetch: typeof global.fetch;

  beforeEach(() => {
    originalFetch = global.fetch;
    mockReplace.mockReset();
    mockPush.mockReset();
    mockSearchParams = new URLSearchParams();
    window.localStorage.clear();
    window.sessionStorage.clear();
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

  it("UX-01 (COMMON-03 & IM-03): blocks missing ?buildingId= without fallback or URL rewrite, and shows meta in simple rows", async () => {
    mockSearchParams = new URLSearchParams("buildingId=missing-bld-999");
    window.localStorage.setItem(
      "credeal-w-im-v4",
      JSON.stringify([
        {
          id: "im-a",
          buildingId: "bld-a",
          title: "서교동 빌딩",
          address: "서울특별시 마포구 서교동 395-166",
          askingPriceManwon: 770000,
          grossYieldPct: 2.87,
          status: "draft",
          versionLabel: "작성 중",
          updatedAt: new Date().toISOString(),
        },
      ])
    );
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: true,
        ims: [
          {
            id: "im-a",
            buildingId: "bld-a",
            title: "서교동 빌딩",
            address: "서울특별시 마포구 서교동 395-166",
            askingPriceManwon: 770000,
            grossYieldPct: 2.87,
            status: "draft",
            versionLabel: "작성 중",
            updatedAt: new Date().toISOString(),
          },
        ],
      }),
    }) as unknown as typeof fetch;

    await act(async () => {
      root.render(<ImWorkspacePage />);
    });

    const missingBanner = container.querySelector('[data-testid="im-missing-target-banner"]');
    expect(missingBanner).not.toBeNull();
    expect(missingBanner?.textContent).toContain("이 제안서를 찾을 수 없습니다");
    expect(container.querySelector('[data-testid="im-missing-pick-list-btn"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="im-missing-create-new-btn"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="im-tab-panel-specs"]')).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();

    // Simple row has non-button meta with gu/dong & price, zero nested button
    const metaEl = container.querySelector('[data-testid="im-simple-meta-im-a"]');
    expect(metaEl?.textContent).toContain("마포구 서교동");
    expect(metaEl?.textContent).toContain("77억");
    expect(metaEl?.querySelector("button")).toBeNull();
  });

  it("UX-04 (R02): share-link never publishes dirty draft, draft export preserves publishedSnapshot, and failed publish preserves both", async () => {
    const publishedItem = {
      id: PUBLISHED_DOC_ID,
      buildingId: PUBLISHED_BID,
      documentId: PUBLISHED_DOC_ID,
      title: "역삼동 77억 빌딩",
      address: "서울특별시 강남구 역삼동 648-23",
      askingPriceManwon: 770000,
      grossYieldPct: 2.87,
      status: "published",
      versionLabel: "발행됨",
      updatedAt: new Date().toISOString(),
      hasUnpublishedEdits: true,
      isDirty: true,
      publishedBaseline: {
        title: "역삼동 77억 빌딩",
        askingPriceManwon: 770000,
        grossYieldPct: 2.87,
      },
      rentRoll: [
        {
          id: "r1",
          floor: "1F",
          unit: "101호",
          use: "카페",
          depositManwon: 21000,
          monthlyRentManwon: 1790,
          maintenanceManwon: 0,
          leaseExpiry: "28.05",
          status: "occupied",
        },
      ],
    };
    window.localStorage.setItem("credeal-w-im-v4", JSON.stringify([publishedItem]));
    mockSearchParams = new URLSearchParams(`buildingId=${PUBLISHED_BID}`);

    const quickGenCalls: any[] = [];
    const shareLinkCalls: any[] = [];
    let shouldFailNextPublish = false;

    global.fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      if (u.includes("/api/broker/workspace/summary")) {
        return {
          ok: true,
          json: async () => ({ ok: true, ims: [publishedItem] }),
        } as Response;
      }
      if (u.includes("/api/broker/share-link")) {
        shareLinkCalls.push(JSON.parse(String(init?.body || "{}")));
        return {
          ok: true,
          json: async () => ({ shareUrl: `/im-lite/${PUBLISHED_BID}?token=tok-live` }),
        } as Response;
      }
      if (u.includes("/api/broker/im-lite/quick-generate")) {
        quickGenCalls.push(JSON.parse(String(init?.body || "{}")));
        if (shouldFailNextPublish) {
          return {
            ok: false,
            status: 422,
            json: async () => ({
              ok: false,
              code: "STATUTORY_DISCLOSURE_INCOMPLETE",
              error: "법정 정보 누락",
            }),
          } as Response;
        }
        return {
          ok: true,
          json: async () => ({
            success: true,
            buildingId: PUBLISHED_BID,
            documentId: "33333333-4444-4444-8555-777777777777",
            publishStatus: "draft",
          }),
        } as Response;
      }
      if (u.includes("/pptx")) {
        return {
          ok: true,
          blob: async () => new Blob(["PK"], { type: "application/octet-stream" }),
        } as Response;
      }
      return { ok: true, json: async () => ({}) } as Response;
    }) as unknown as typeof fetch;

    await act(async () => {
      root.render(<ImWorkspacePage />);
    });

    // 1. Copy share link on published_dirty -> 0 quick-generate calls!
    const shareBtn = container.querySelector('[data-testid="im-copy-share-link-btn"]') as HTMLButtonElement;
    expect(shareBtn).not.toBeNull();
    await act(async () => {
      shareBtn.click();
    });
    expect(shareLinkCalls.length).toBe(1);
    expect(quickGenCalls.length).toBe(0);

    // 2. Download PPTX in draft scope -> sends publishStatus: "draft" & preservePublishedSnapshot: true, keeps published_dirty!
    const pptxBtn = container.querySelector('[data-testid="im-download-pptx-btn"]') as HTMLButtonElement;
    await act(async () => {
      pptxBtn.click();
    });
    expect(quickGenCalls.length).toBe(1);
    expect(quickGenCalls[0].publishStatus).toBe("draft");
    expect(quickGenCalls[0].preservePublishedSnapshot).toBe(true);
    expect(
      container.querySelector('[data-testid="preview-causality-bar"]')?.getAttribute("data-lifecycle")
    ).toBe("published_dirty");

    // 3. Switch to published scope -> 0 quick-generate calls!
    const pubScopeBtn = container.querySelector(
      '[data-testid="im-export-scope-published-btn"]'
    ) as HTMLButtonElement;
    expect(pubScopeBtn).not.toBeNull();
    await act(async () => {
      pubScopeBtn.click();
    });
    await act(async () => {
      pptxBtn.click();
    });
    expect(quickGenCalls.length).toBe(1);

    // 4. Failed publish preserves prior published status & hasUnpublishedEdits
    shouldFailNextPublish = true;
    const genBtn = container.querySelector('[data-testid="im-quick-generate-btn"]') as HTMLButtonElement;
    await act(async () => {
      genBtn.click();
    });
    expect(
      container.querySelector('[data-testid="preview-causality-bar"]')?.getAttribute("data-lifecycle")
    ).toBe("published_dirty");
    expect(container.textContent).toContain("기존 고객 공개본과 현재 작업 초안은 안전하게 보존되었습니다");
  });

  it("UX-04 backend persistence: preservePublishedSnapshot keeps existing publishedSnapshot and status=published intact", async () => {
    const body: Record<string, any> = {
      publishStatus: "published",
      preservePublishedSnapshot: true,
    };
    const gate = await evaluateQuickGeneratePublishGate({
      body,
      authUserId: "user-1",
      shouldPersistDb: false,
      persistedOwnerId: "user-1",
      fullDocBody: {},
      resolvedDisplayNameVal: "김대표",
      brokerOfficeObj: {
        name: "크리딜",
        representative: "김대표",
        registrationNo: "123",
        phone: "010-1111-2222",
        officeAddress: "서울 강남구 테헤란로 1",
        address: "서울 강남구 테헤란로 1",
      },
    });
    expect(gate.ok).toBe(true);
    if (gate.ok) {
      expect(gate.effectiveStatus).toBe("draft");
    }

    const upsertedPayloads: any[] = [];
    const existingWsRows = [
      {
        id: PUBLISHED_DOC_ID,
        owner_id: "user-1",
        kind: "im",
        building_id: PUBLISHED_BID,
        legacy_id: null,
        status: "published",
        title: "기존 공개본 제목",
        address: "서울 강남구 역삼동 648-23",
        price_band: "77억",
        draft_payload: {},
        published_snapshot: { title: "기존 공개본 제목", askingPriceManwon: 770000 },
        correction_notice: null,
        version: 1,
        doc_hash: "h0",
        published_at: "2026-01-01T00:00:00.000Z",
        revoked_at: null,
        deleted_at: null,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      },
    ];
    const makeWsQuery = (rows: any[]) => {
      const q: any = {
        select: () => q,
        or: () => q,
        eq: () => q,
        neq: () => q,
        in: () => q,
        is: () => q,
        order: () => q,
        limit: () => q,
        range: () => q,
        single: async () => ({ data: rows[0] ?? null, error: null }),
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        then: (cb: any, rej?: any) => Promise.resolve({ data: rows, error: null }).then(cb, rej),
      };
      return q;
    };
    const fakeSupabase = {
      from: (tbl: string) => {
        if (tbl === "workspace_items") {
          return {
            ...makeWsQuery(existingWsRows),
            insert: (payload: any) => {
              if (payload?.kind === "im") upsertedPayloads.push(payload);
              const inserted = Array.isArray(payload) ? payload : [payload];
              return makeWsQuery(inserted);
            },
            update: (payload: any) => {
              if (payload?.kind === "im" && payload?.status !== "archived") {
                upsertedPayloads.push(payload);
              }
              return makeWsQuery([{ ...existingWsRows[0], ...payload }]);
            },
          };
        }
        return {
          ...makeWsQuery([]),
          insert: async () => ({ data: null, error: null }),
          update: () => makeWsQuery([]),
        };
      },
    };

    await persistDocumentWorkspaceAndCompanionDealCard({
      supabase: fakeSupabase,
      strictPersist: false,
      authUserId: "user-1",
      persistedOwnerId: "user-1",
      isAdmin: false,
      buildingId: PUBLISHED_BID,
      documentId: "99999999-1111-4111-8111-111111111111",
      legacyBuildingId: null,
      linkedExistingLegacyDealCard: true,
      preResolvedDealCardWs: null,
      effectiveStatus: "draft",
      canPublishCompanionDealCard: false,
      resolvedTitle: "수정 중인 초안 제목",
      cleanAddress: "서울특별시 강남구 역삼동 648-23",
      priceNum: 800000,
      effectiveGfaSqm: 1000,
      effectiveLandSqm: 400,
      effectiveZoning: "일반상업지역",
      effectiveCompletionDate: "2020-01-01",
      effectiveFloorsAbove: 5,
      effectiveFloorsBelow: 1,
      bcrPct: 50,
      farPct: 300,
      basicImDoc: { facts: { valuation: { grossYieldPct: 2.8, capRatePct: 2.5 } }, docHash: "h1" },
      safeRentRollWithAreas: [],
      mappedFloorLeases: [],
      normalizedExpectedRentRoll: [],
      pptxSections: [],
      ssotSummary: {},
      defaultPhotos: [],
      fullDocBody: { card4: {} },
      card4: { priceBand: "80억", use: "근린생활시설", region: "역삼동", points: ["a", "b", "c"], card4_hash: "c1" } as any,
      card4ForPublic: { priceBand: "80억", use: "근린생활시설", region: "역삼동", points: ["a", "b", "c"], card4_hash: "c1" } as any,
      newSpecificMainPurpose: "근린생활시설",
      stripBlindIdentifiers: (s) => s,
      statutoryBrokerProfile: {},
      brokerExtrasFormInput: {},
      resolvedPnu: "",
      posture: "core_income",
    });

    expect(upsertedPayloads.length).toBeGreaterThan(0);
    expect(upsertedPayloads[0].status).toBe("published");
    expect(upsertedPayloads[0].published_snapshot).toEqual({
      title: "기존 공개본 제목",
      askingPriceManwon: 770000,
    });
  });

  it("UX-08 (IM-09, IM-10, D06): verifies 77억 / 2.87% / 2.65% / +26.9% / +79.7% math, stale highlight detection, and actual-first rendering", async () => {
    const actualRows = [
      {
        id: "r1",
        floor: "1F",
        unit: "101호",
        use: "카페",
        depositManwon: 10000,
        monthlyRentManwon: 1205,
        maintenanceManwon: 0,
        leaseExpiry: "28.01",
        status: "occupied" as const,
      },
      {
        id: "r2",
        floor: "2F",
        unit: "201호",
        use: "사무실",
        depositManwon: 11000,
        monthlyRentManwon: 585,
        maintenanceManwon: 0,
        leaseExpiry: "27.06",
        status: "occupied" as const,
      },
    ];
    // Total deposit = 21,000만 (2.1억), Total rent = 1,790만 (annual 21,480만 = 2억 1,480만)
    // Asking = 770,000만 (77억) -> Net Inv = 749,000만 -> 21480/749000*100 = 2.8678 -> 2.87%
    // NOI Cap Rate (5% opex on 77억) = (21480 * 0.95) / 770000 * 100 = 2.6501 -> 2.65%
    const rrHtml = renderToStaticMarkup(
      <RentRollGrid rows={actualRows} onChange={vi.fn()} askingPriceManwon={770000} />
    );
    expect(rrHtml).toContain("2.87%");
    expect(rrHtml).toContain("2.65%");
    expect(rrHtml).toContain("2억 1,480만");

    // Overall +26.9% (1,820 -> 2,310) & Adjusted rows +79.7% (615 -> 1,105)
    const base1820 = [
      { ...actualRows[0], id: "a1", monthlyRentManwon: 1205 },
      { ...actualRows[1], id: "a2", monthlyRentManwon: 615 },
    ];
    const exp2310 = [
      { ...actualRows[0], id: "a1", monthlyRentManwon: 1205 },
      { ...actualRows[1], id: "a2", monthlyRentManwon: 1105 },
    ];
    const cmp = computeExpectedRentComparison(base1820, exp2310);
    expect(cmp.actualRentManwon).toBe(1820);
    expect(cmp.expectedRentManwon).toBe(2310);
    expect(cmp.overallGrowthPct?.toFixed(1)).toBe("26.9");
    expect(cmp.adjustedRowCount).toBe(1);
    expect(cmp.adjustedActualRentManwon).toBe(615);
    expect(cmp.adjustedExpectedRentManwon).toBe(1105);
    expect(cmp.adjustedGrowthPct?.toFixed(1)).toBe("79.7");
    expect(cmp.depositChanged).toBe(false);

    // IM-09 stale highlight detector & refinement
    const stale = detectStaleHighlightNumbers(
      {
        headline: "보증금 차감 수익률 2.92% 확보",
        brief: "월세 1,820만 기준 안정 수익",
      },
      {
        askingPriceManwon: 770000,
        totalDepositManwon: 21000,
        totalRentManwon: 1790,
        calculatedYield: 2.8678,
        capRatePct: 2.6501,
      }
    );
    expect(stale.hasStale).toBe(true);
    expect(stale.staleTokens).toContain("2.92%");
    expect(stale.staleTokens).toContain("1,820만");
    const refined = refineHighlightTextWithLiveFacts(
      {
        headline: "보증금 차감 수익률 2.92% 확보",
        brief: "월세 1,820만 기준 안정 수익",
        tone: "sky",
      },
      {
        askingPriceManwon: 770000,
        totalDepositManwon: 21000,
        totalRentManwon: 1790,
        calculatedYield: 2.8678,
        capRatePct: 2.6501,
      }
    );
    expect(refined.headline).toContain("2.87%");
    expect(refined.brief).toContain("1,790만");

    // D06: slides-html-builder keeps actual yield primary even when expected_rent_roll exists
    const html = buildSlidesHtmlExport({
      buildingId: PUBLISHED_BID,
      title: "역삼동 빌딩",
      content: {
        askingPriceManwon: 770000,
        ssot_summary: {
          address: "서울특별시 강남구 역삼동 648-23",
          asking_price_manwon: 770000,
          gross_yield_pct: 2.87,
          cap_rate_pct: 2.65,
          total_deposit_manwon: 21000,
          monthly_rent_total_manwon: 1790,
        },
        heroCard: { grossYieldPct: 2.87, capRateBase: 2.65 },
        floor_leases: base1820.map((r) => ({
          floor: r.floor,
          tenant_name: "카페상호",
          tenant_type: r.use,
          deposit_manwon: r.depositManwon,
          rent_manwon: r.monthlyRentManwon,
        })),
        expected_rent_roll: exp2310.map((r) => ({
          floor: r.floor,
          tenant_name: "카페상호",
          tenant_type: r.use,
          deposit_manwon: r.depositManwon,
          rent_manwon: r.monthlyRentManwon,
        })),
      },
      building: {},
      brokerInfo: { displayName: "김대표", company: "크리딜", officeAddress: "서울 서초구 반포대로 58" },
    });
    expect(html).toContain('<div class="lbl">현행 임대수익률</div><div class="val">2.87%</div>');
    expect(html).toContain("증빙 필요");
  });

  it("UX-05 (R03): default hideAddressDetail & hideTenantNames masks lot numbers and tenant names across ALL 4 outputs while preserving broker officeAddress", async () => {
    const rawAddr = "서울특별시 강남구 역삼동 648-23";
    const brokerOffice = "서울특별시 서초구 테헤란로 999 (중개사무소)";
    expect(maskImAddressToDong(rawAddr, { hideAddressDetail: true, hideTenantNames: true })).toBe(
      "서울특별시 강남구 역삼동"
    );
    expect(
      maskImTenantDisplay(
        { tenantName: "고은약국", use: "약국", status: "occupied" },
        { hideAddressDetail: true, hideTenantNames: true }
      )
    ).toBe("약국");

    const rentRows = [
      {
        id: "r1",
        floor: "1F",
        unit: "101호",
        tenantName: "고은약국",
        use: "약국",
        depositManwon: 10000,
        monthlyRentManwon: 500,
        maintenanceManwon: 0,
        leaseExpiry: "28.05",
        status: "occupied" as const,
      },
    ];

    // Surface 1: ImPreviewPane & buildBasicImSlides
    const previewHtml = renderToStaticMarkup(
      <ImPreviewPane
        currentItem={undefined}
        previewLifecycle="live_draft"
        previewTab="mobile"
        isGenerating={false}
        isProvisioningSheet={false}
        onFocusEditorUnit={vi.fn()}
        onQuickGenerate={vi.fn()}
        onOpenFullscreen={vi.fn()}
        cleanCoverTitle="역삼동 근생빌딩"
        address={rawAddr}
        askingPriceManwon={770000}
        calculatedYield={2.87}
        postureKoreanLabel="임대수익용"
        photoEntries={[]}
        axiosHighlights={[{ headline: "핵심 입지", brief: "역세권", tone: "amber" }]}
        postitStyles={{
          amber: { bg: "#FEF9C3", border: "#FDE047", badgeBg: "#FEF08A", badgeText: "#854D0E", label: "입지" },
          sky: { bg: "#E0F2FE", border: "#7DD3FC", badgeBg: "#BAE6FD", badgeText: "#075985", label: "수익" },
          mint: { bg: "#DCFCE7", border: "#86EFAC", badgeBg: "#BBF7D0", badgeText: "#166534", label: "가치" },
        }}
        gfaSqm="1200"
        completionDate="2019-01-01"
        landAreaSqm="400"
        zoning="일반상업지역"
        rentRoll={rentRows}
        totalDepositManwon={10000}
        totalRentManwon={500}
        brokerageName="크리딜중개"
        brokerName="김대표"
        brokerPhone="010-1111-2222"
        handoverNote="협의"
        activeSlideFilter="all"
        onChangeSlideFilter={vi.fn()}
        basicImSlides={buildBasicImSlides({
          cleanCoverTitle: "역삼동 근생빌딩",
          address: rawAddr,
          askingPriceManwon: 770000,
          postureKoreanLabel: "임대수익용",
          axiosHighlights: [],
          calculatedYield: 2.87,
          gfaSqm: "1200",
          completionDate: "2019-01-01",
          rentRollLength: 1,
          landAreaSqm: "400",
          zoning: "일반상업지역",
          totalDepositManwon: 10000,
          totalRentManwon: 500,
          photoEntries: [],
          handoverNote: "협의",
          brokerageName: "크리딜중개",
          brokerName: "김대표",
          brokerPhone: "010-1111-2222",
        })}
        renderSlideCard={() => null}
        disclosurePolicy={{ hideAddressDetail: true, hideTenantNames: true }}
      />
    );
    expect(previewHtml).toContain("서울특별시 강남구 역삼동");
    expect(previewHtml).not.toContain("648-23");
    expect(previewHtml).not.toContain("고은약국");
    expect(previewHtml).toContain("약국");

    // Surface 2: MobileIMViewer
    const viewerHtml = renderToStaticMarkup(
      <MobileIMViewer
        buildingId={PUBLISHED_BID}
        isBroker={false}
        document={{
          id: PUBLISHED_DOC_ID,
          buildingId: PUBLISHED_BID,
          title: "역삼동 근생빌딩",
          resolved_address: rawAddr,
          disclosurePolicy: { hideAddressDetail: true, hideTenantNames: true },
          ssot_summary: {
            address: rawAddr,
            asking_price_manwon: 770000,
            total_deposit_manwon: 10000,
            monthly_rent_total_manwon: 500,
            gross_yield_pct: 2.87,
          },
          floor_leases: [
            { floor: "1F", tenant_name: "고은약국", tenant_type: "약국", deposit_manwon: 10000, rent_manwon: 500 },
          ],
          broker_contact: {
            name: "김대표",
            company: "크리딜중개",
            phone: "010-1111-2222",
            officeAddress: brokerOffice,
            registrationNo: "111-222",
          },
        } as any}
      />
    );
    expect(viewerHtml).toContain("서울특별시 강남구 역삼동");
    expect(viewerHtml).not.toContain("648-23");
    expect(viewerHtml).not.toContain("고은약국");
    expect(viewerHtml).toContain("테헤란로 999");

    // Surface 3 & 4: PPTX & Vector HTML + slides-html-builder
    const docBody = {
      tier: "basic",
      preset: "credeal_basic",
      resolved_address: rawAddr,
      disclosurePolicy: { hideAddressDetail: true, hideTenantNames: true },
      ssot_summary: {
        address: rawAddr,
        road_address: "서울특별시 강남구 테헤란로 152",
        jibun_address: rawAddr,
        asking_price_manwon: 770000,
        total_deposit_manwon: 10000,
        monthly_rent_total_manwon: 500,
        gross_yield_pct: 2.87,
        cap_rate_pct: 2.65,
      },
      floor_leases: [
        { floor: "1F", tenant_name: "고은약국", tenant_type: "약국", deposit_manwon: 10000, rent_manwon: 500 },
      ],
      sections: [],
    };

    const slidesHtml = buildSlidesHtmlExport({
      buildingId: PUBLISHED_BID,
      title: "역삼동 근생빌딩",
      content: docBody,
      building: { address: rawAddr },
      brokerInfo: { displayName: "김대표", company: "크리딜중개", officeAddress: brokerOffice },
    });
    expect(slidesHtml).not.toContain("648-23");
    expect(slidesHtml).not.toContain("고은약국");
    expect(slidesHtml).toContain("약국");

    const renderer = new MobileImPptxRenderer();
    const pptxInput = {
      buildingId: PUBLISHED_BID,
      tier: "basic" as const,
      preset: "credeal_basic",
      doc: { id: PUBLISHED_DOC_ID, body: docBody },
      building: { id: PUBLISHED_BID, address: rawAddr, total_area_sqm: 1200, land_area_sqm: 400 },
      broker: {
        display_name: "김대표",
        company_name: "크리딜중개",
        office_address: brokerOffice,
        phone: "010-1111-2222",
      },
    };
    const deck = await renderer.prepareDeck(pptxInput as any);
    const vectorHtml = await renderPreparedDeckToVectorHtml(deck, { embedFonts: false, autoprint: false });
    expect(vectorHtml).not.toContain("648-23");
    expect(vectorHtml).not.toContain("고은약국");
    expect(vectorHtml).toContain("테헤란로 999");

    const pptxOut = await renderer.render(pptxInput as any);
    const zip = await JSZip.loadAsync(pptxOut.buffer);
    const slideXmls = await Promise.all(
      Object.keys(zip.files)
        .filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
        .map((k) => zip.files[k].async("string"))
    );
    const allPptxText = slideXmls.join(" ");
    expect(allPptxText).not.toContain("648-23");
    expect(allPptxText).not.toContain("고은약국");
    expect(allPptxText).toContain("테헤란로 999");
  });

  it("UX-11, UX-12 (IM-11/IM-13), UX-14, UX-15 (IM-01/IM-08), UX-16, UX-17 checks", () => {
    // IM-11: decimal point is never clipped into '2'
    expect(extractBriefHeadlineClip("보증금 차감 기준 연 2.87% 수익률 확보. 도보 3분", 28)).toBe(
      "보증금 차감 기준 연 2.87% 수익률 확보"
    );
    expect(extractBriefHeadlineClip("월세 1,790만 기준 2.92% 유지", 28)).toContain("2.92%");

    // IM-13: make-hero reorders photo WITHOUT mutating interior category
    const onReorder = vi.fn();
    const onUpdateMeta = vi.fn();
    const onChangeTab = vi.fn();
    act(() => {
      root.render(
        <ImEditorPanels
          currentItem={undefined}
          selectedId="im-1"
          activeEditorTab="media_publish"
          onChangeEditorTab={onChangeTab}
          isProvisioningSheet={false}
          onOpenBottomSheet={vi.fn()}
          isDownloadingPptx={false}
          actionAlert={null}
          onClearActionAlert={vi.fn()}
          onNotifyEditorFocus={vi.fn()}
          onCreateNew={vi.fn()}
          normalizedPosture="income"
          onChangePosture={vi.fn()}
          imTitle="테스트"
          onChangeTitle={vi.fn()}
          address=""
          onChangeAddress={vi.fn()}
          isLookingUpAddress={false}
          onLookupAddress={vi.fn()}
          askingPriceManwon={0}
          priceBandStr=""
          formattedWonDisplay=""
          onWonFocus={vi.fn()}
          onWonBlur={vi.fn()}
          onWonPriceChange={vi.fn()}
          isPriceCalcOpen={false}
          onTogglePriceCalc={vi.fn()}
          onSetDirectAskingPriceManwon={vi.fn()}
          priceEokPart={0}
          priceManwonRemainder={0}
          onSplitPriceChange={vi.fn()}
          gfaSqm=""
          onChangeGfaSqm={vi.fn()}
          landAreaSqm=""
          onChangeLandAreaSqm={vi.fn()}
          onSwapGfaAndLand={vi.fn()}
          zoning=""
          onChangeZoning={vi.fn()}
          completionDate=""
          onChangeCompletionDate={vi.fn()}
          rentRoll={[]}
          onChangeRentRoll={vi.fn()}
          totalDepositManwon={0}
          totalRentManwon={0}
          calculatedYield={0}
          isRentRollImportOpen={false}
          onToggleRentRollImport={vi.fn()}
          onExcelRentRollImport={vi.fn()}
          axiosHighlights={[{ headline: "", brief: "", tone: "amber" }]}
          onChangeAxiosHighlights={vi.fn()}
          postitStyles={{
            amber: { bg: "#FEF9C3", border: "#FDE047", badgeBg: "#FEF08A", badgeText: "#854D0E", label: "입지" },
            sky: { bg: "#E0F2FE", border: "#7DD3FC", badgeBg: "#BAE6FD", badgeText: "#075985", label: "수익" },
            mint: { bg: "#DCFCE7", border: "#86EFAC", badgeBg: "#BBF7D0", badgeText: "#166534", label: "가치" },
          }}
          isAiPointsBusy={false}
          onReclusterImAxios={vi.fn()}
          isBrokerSectionOpen={false}
          onToggleBrokerSection={vi.fn()}
          onMarkBrokerSectionTouched={vi.fn()}
          handoverNote=""
          onChangeHandoverNote={vi.fn()}
          brokerageName=""
          onChangeBrokerageName={vi.fn()}
          brokerName=""
          onChangeBrokerName={vi.fn()}
          brokerPhone=""
          onChangeBrokerPhone={vi.fn()}
          photoEntries={[
            { id: "p0", name: "ext.jpg", category: "exterior" },
            { id: "p1", name: "int.jpg", category: "interior" },
          ]}
          photoNames={["ext.jpg", "int.jpg"]}
          isDraggingPhotos={false}
          onSetDraggingPhotos={vi.fn()}
          isCompressingPhotos={false}
          onFilesSelected={vi.fn()}
          onUpdatePhotoMeta={onUpdateMeta}
          onReorderPhoto={onReorder}
          onRemovePhotoAtIndex={vi.fn()}
          isGenerating={false}
          generateButtonLabel="저장"
          onQuickGenerate={vi.fn()}
        />
      );
    });

    // IM-01: im-next-to-rentroll-btn is NOT disabled when address & price are empty
    const nextToRentRollBtn = container.querySelector(
      '[data-testid="im-next-to-rentroll-btn"]'
    ) as HTMLButtonElement;
    expect(nextToRentRollBtn.disabled).toBe(false);
    act(() => {
      nextToRentRollBtn.click();
    });
    expect(onChangeTab).toHaveBeenCalledWith("rentroll", "next");

    // IM-13: click photo 1 edit -> make hero -> reorders ONLY, zero category overwrite
    const editPhoto1Btn = container.querySelector(
      '[data-testid="im-photo-edit-toggle-1"]'
    ) as HTMLButtonElement;
    act(() => {
      editPhoto1Btn.click();
    });
    const makeHeroBtn = container.querySelector(
      '[data-testid="im-photo-make-hero-1"]'
    ) as HTMLButtonElement;
    act(() => {
      makeHeroBtn.click();
    });
    expect(onReorder).toHaveBeenCalledWith(1, 0);
    expect(onUpdateMeta).not.toHaveBeenCalled();

    // IM-15: RentRollGrid placeholder="미입력" + contractGroup single count
    const gridHtml = renderToStaticMarkup(
      <RentRollGrid
        rows={[
          {
            id: "g1",
            floor: "2F",
            unit: "201호",
            use: "의원",
            contractGroup: "GRP-A",
            depositManwon: 5000,
            monthlyRentManwon: 400,
            maintenanceManwon: 0,
            leaseExpiry: "",
            status: "occupied",
          },
          {
            id: "g2",
            floor: "3F",
            unit: "301호",
            use: "의원",
            contractGroup: "GRP-A",
            depositManwon: 0,
            monthlyRentManwon: 0,
            maintenanceManwon: 0,
            leaseExpiry: "",
            status: "occupied",
          },
        ]}
        onChange={vi.fn()}
      />
    );
    expect(gridHtml).toContain('placeholder="미입력"');
    expect(gridHtml).toContain("상태 확인 2/2호실");
    expect(gridHtml).toContain("계산에 포함된 계약 1건");
    expect(gridHtml).not.toContain("임대 금액 미입력");
    expect(gridHtml).not.toContain("보증금·월세 모두 미입력");
    expect(gridHtml).not.toContain("계약 확인");
    expect(gridHtml).toContain("통합:GRP-A");

    // COMMON-01: resume key prefix check
    expect(IM_RESUME_STORAGE_PREFIX).toBe("credeal-im-resume-v1:");
  });
});
