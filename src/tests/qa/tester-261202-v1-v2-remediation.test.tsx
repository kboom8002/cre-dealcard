// @vitest-environment jsdom
import React from "react";
import fs from "fs";
import path from "path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { cleanup, render, screen } from "@testing-library/react";

const {
  mockRequireBroker,
  mockServiceClientFactory,
  mockAssertPublishable,
  mockListWorkspaceItemsForOwner,
  mockUpdateWorkspaceItemState,
} = vi.hoisted(() => ({
  mockRequireBroker: vi.fn(),
  mockServiceClientFactory: vi.fn(),
  mockAssertPublishable: vi.fn(),
  mockListWorkspaceItemsForOwner: vi.fn(),
  mockUpdateWorkspaceItemState: vi.fn(),
}));

vi.mock("@/lib/auth-guard", () => ({
  requireBroker: mockRequireBroker,
}));

vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: mockServiceClientFactory,
}));

vi.mock("@/lib/legal/publish-gate", () => ({
  assertPublishable: mockAssertPublishable,
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/workspace/workspace-repository", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/workspace/workspace-repository")>();
  return {
    ...actual,
    listWorkspaceItemsForOwner: (...args: unknown[]) => mockListWorkspaceItemsForOwner(...args),
    updateWorkspaceItemState: (...args: unknown[]) => mockUpdateWorkspaceItemState(...args),
  };
});

import nextConfig from "../../../next.config";
import { cleanBlindPoints, validateBlindPoints } from "@/lib/deal-card/blind-guard";
import {
  POSTURE_HEADLINE_POOL,
  deriveDealCardHeadlineCandidates,
} from "@/lib/deal-card/copy-limits";
import {
  EMPTY_CARD4,
  INITIAL_BUILDINGS,
  SAMPLE_CARD4,
  computeDealCardListTier,
  hydrateItem,
  type BuildingListItem,
} from "@/app/(broker)/broker/w/dealcards/_components/dealcards-types";
import {
  mergeWorkspaceDealCard,
  mergeWorkspaceIm,
} from "@/lib/workspace/summary/get-summary-mergers";
import { handlePatchWorkspaceLifecycle } from "@/lib/workspace/summary/patch-lifecycle";
import { GET as getBuildings } from "@/app/api/broker/buildings/route";
import { PreviewEditableUnit } from "@/components/workspace/preview-sync/PreviewEditableUnit";
import type { WorkspaceItemRecord } from "@/lib/workspace/workspace-repository";
import type { createServiceClient } from "@/lib/supabase/service";

const BROKER_UID = "ba89ab53-203d-4c24-a9fe-36c0e0864959";
const UUID_RED_BLD = "17d812aa-6059-4c76-9f28-8ad12872cf9e";
const UUID_DELETED_SEOGYO = "c663acf6-2222-4222-8222-222222222222";
const UUID_SHARED_DONGGYO = "b2738b89-3333-4333-8333-333333333333";
const UUID_WS_DEALCARD = "98554ea7-4444-4444-8444-444444444444";

describe("Tester 이상덕 2026-12-02 v1 + v2 Comprehensive Regression Suite", () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    mockRequireBroker.mockResolvedValue({
      user: { id: BROKER_UID, email: "yaky99@naver.com" },
      role: "broker",
      error: null,
    });
    mockAssertPublishable.mockResolvedValue({ ok: true });
  });

  it("RCA-V2-01: mergeWorkspaceDealCard/Im expose workspace_items.version & mark_sent returns aligned version (fixes 409 VERSION_CONFLICT)", async () => {
    const wsRecord: WorkspaceItemRecord = {
      id: UUID_WS_DEALCARD,
      ownerId: BROKER_UID,
      kind: "dealcard",
      buildingId: null,
      legacyId: "bld-1764630000-abcd",
      status: "sent",
      title: "강남구 역삼동 근린생활시설",
      address: "강남구 역삼동",
      priceBand: "140~160억",
      draftPayload: {
        card4: {
          ...SAMPLE_CARD4,
          region: "강남구 역삼동",
          priceBand: "140~160억",
          card4_version: 3,
        },
      },
      publishedSnapshot: {
        card4: {
          ...SAMPLE_CARD4,
          region: "강남구 역삼동",
          priceBand: "140~160억",
          card4_version: 3,
        },
      },
      version: 5,
      correctionNotice: null,
      docHash: null,
      revokedAt: null,
      deletedAt: null,
      publishedAt: "2026-12-02T01:00:00.000Z",
      createdAt: "2026-12-02T00:50:00.000Z",
      updatedAt: "2026-12-02T01:00:00.000Z",
    };

    const dealcardsOut: Array<Record<string, unknown>> = [];
    mergeWorkspaceDealCard(wsRecord, dealcardsOut);
    expect(dealcardsOut[0]?.version).toBe(5);

    const imListOut: Array<Record<string, unknown>> = [];
    mergeWorkspaceIm(
      { ...wsRecord, kind: "im", status: "published" },
      imListOut as never,
      null
    );
    expect(imListOut[0]?.version).toBe(5);

    mockUpdateWorkspaceItemState.mockResolvedValueOnce({
      item: {
        ...wsRecord,
        version: 6,
      },
    });

    const fakeSupabase = {
      from: vi.fn(() => ({
        insert: vi.fn().mockResolvedValue({ error: null }),
        update: vi.fn(() => ({
          eq: vi.fn(() => ({
            eq: vi.fn().mockResolvedValue({ error: null }),
          })),
        })),
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn().mockResolvedValue({ data: null }),
          })),
        })),
      })),
    } as unknown as ReturnType<typeof createServiceClient>;

    const res = await handlePatchWorkspaceLifecycle({
      supabase: fakeSupabase,
      userId: BROKER_UID,
      role: "broker",
      action: "mark_sent",
      buildingId: UUID_WS_DEALCARD,
      uuidOwnerVerified: false,
      buildingExistsInSsot: false,
      brokerProfileMeta: undefined,
      body: {
        action: "mark_sent",
        buildingId: UUID_WS_DEALCARD,
        card4: {
          ...SAMPLE_CARD4,
          region: "강남구 역삼동",
          priceBand: "140~160억",
          card4_version: 5,
        },
      },
    });

    expect(res).not.toBeNull();
    const json = await res!.json();
    expect(json.ok).toBe(true);
    expect(json.version).toBe(6);
    expect(json.card4.card4_version).toBe(6);
  });

  it("v1 RCA-1/2: hydrateItem recovers missing region/area/priceBand/points from memoText when !awaitingMemoGeneration", () => {
    const brokenServerCard = {
      id: UUID_WS_DEALCARD,
      title: "새 딜카드",
      region: "",
      use: "",
      priceBand: "",
      status: "draft" as const,
      updatedAt: "2026-12-02T02:00:00.000Z",
      card4: { ...EMPTY_CARD4 },
      memoText:
        "서울특별시 강남구 역삼동 823-33 대지 439.3평 연면적 4,312.6평 매매 148억 역삼역 도보 3분 코너 전층 만실",
      awaitingMemoGeneration: false,
    };

    const hydrated = hydrateItem(brokenServerCard);
    expect(hydrated.card4.region).toContain("강남구");
    expect(hydrated.card4.priceBand).toBeTruthy();
    expect(hydrated.card4.area).toContain("평");
    expect(hydrated.card4.points.some((p) => p.trim().length > 0)).toBe(true);

    // Must NOT auto-populate when awaitingMemoGeneration === true
    const awaitingStarter = hydrateItem({
      ...brokenServerCard,
      awaitingMemoGeneration: true,
    });
    expect(awaitingStarter.card4.region).toBe("");
    expect(awaitingStarter.card4.priceBand).toBe("");
  });

  it("RCA-V2-06: 100% of built-in POSTURE_HEADLINE_POOL headlines (including '만실 기반 안정 임대수익 빌딩' and '우량 임차 빌딩') pass validateBlindPoints without false positives", () => {
    const allPoolHeadlines = [
      ...POSTURE_HEADLINE_POOL.income,
      ...POSTURE_HEADLINE_POOL.owner_occupied,
      ...POSTURE_HEADLINE_POOL.value_add,
      "영등포 코너 우량 임차 빌딩",
      ...deriveDealCardHeadlineCandidates({
        posture: "income",
        points: ["합정역 도보 3분 코너", "전층 만실 운영", "연 4.2% 임대수익"],
      }),
    ];

    expect(allPoolHeadlines).toContain("만실 기반 안정 임대수익 빌딩");

    for (const headline of allPoolHeadlines) {
      const check = validateBlindPoints([headline], {
        region: "마포구 동교동",
        assetType: "근린생활시설",
      });
      expect(
        check.violations,
        `Expected zero blind-guard violations for built-in headline: "${headline}"`
      ).toEqual([]);
      expect(check.isValid).toBe(true);
      expect(cleanBlindPoints([headline])[0]).toBe(headline);
    }

    // Real building names must STILL be caught (Rule 73: never weaken security/blind oracle)
    const realNameCheck = validateBlindPoints(["호산당빌딩 코너 매물", "더 레드 빌딩 매각"]);
    expect(realNameCheck.isValid).toBe(false);
    expect(realNameCheck.violations.length).toBeGreaterThanOrEqual(2);
  });

  it("RCA-V2-02: /api/broker/buildings deduplicates im-<uuid> vs <uuid>, honors deleted tombstones while preserving active siblings, and returns canonical UUIDs", async () => {
    const makeChain = (rows: unknown[]) => {
      const resolved = Promise.resolve({ data: rows, error: null });
      const chain: Record<string, unknown> = {};
      const passthrough = () => chain;
      chain.select = passthrough;
      chain.eq = passthrough;
      chain.neq = passthrough;
      chain.in = passthrough;
      chain.or = passthrough;
      chain.is = passthrough;
      chain.order = passthrough;
      chain.limit = passthrough;
      chain.maybeSingle = () => Promise.resolve({ data: rows[0] ?? null, error: null });
      chain.then = resolved.then.bind(resolved);
      return chain;
    };

    mockServiceClientFactory.mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "building_ssot_lite") {
          return makeChain([
            {
              id: UUID_RED_BLD,
              owner_id: BROKER_UID,
              building_name: "더레드빌딩",
              road_address: "서울특별시 마포구 양화로 100",
              jibun_address: "서울특별시 마포구 서교동 395-1",
              asking_price_won: 9_500_000_000,
              gross_floor_area_sqm: 1451.2,
              land_area_sqm: 419.8,
              main_purpose: "제2종근린생활시설",
              updated_at: "2026-12-02T01:00:00.000Z",
              created_by: BROKER_UID,
            },
            {
              id: UUID_DELETED_SEOGYO,
              owner_id: BROKER_UID,
              building_name: "마포구 서교동 삭제매물",
              road_address: "서울특별시 마포구 서교동",
              jibun_address: "서울특별시 마포구 서교동",
              asking_price_won: 9_000_000_000,
              gross_floor_area_sqm: 1200,
              land_area_sqm: 350,
              main_purpose: "근린생활시설",
              updated_at: "2026-12-01T22:00:00.000Z",
              created_by: BROKER_UID,
            },
            {
              id: UUID_SHARED_DONGGYO,
              owner_id: BROKER_UID,
              building_name: "마포구 동교동 공유매물",
              road_address: "서울특별시 마포구 동교동",
              jibun_address: "서울특별시 마포구 동교동",
              asking_price_won: 7_700_000_000,
              gross_floor_area_sqm: 499.2,
              land_area_sqm: 261.2,
              main_purpose: "제2종근린생활시설",
              updated_at: "2026-12-02T01:30:00.000Z",
              created_by: BROKER_UID,
            },
          ]);
        }
        if (table === "document_objects") {
          return makeChain([]);
        }
        if (table === "activity_events") {
          return makeChain([
            {
              event_type: "im_deleted",
              entity_id: UUID_DELETED_SEOGYO,
              metadata: { building_id: UUID_DELETED_SEOGYO },
              created_at: "2026-12-01T23:00:00.000Z",
            },
            {
              event_type: "dealcard_upserted",
              entity_id: BROKER_UID,
              metadata: {
                building_id: "bld-orphan-ghost",
                card4: { ...SAMPLE_CARD4, region: "강남구 논현동", priceBand: "80~90억" },
              },
              created_at: "2026-12-01T20:00:00.000Z",
            },
          ]);
        }
        return makeChain([]);
      }),
    });

    mockListWorkspaceItemsForOwner.mockResolvedValue({
      tableAvailable: true,
      items: [
        {
          id: "77777777-7777-4777-8777-777777777777",
          ownerId: BROKER_UID,
          kind: "im",
          buildingId: null,
          legacyId: `im-${UUID_RED_BLD}`,
          status: "published",
          title: "더레드빌딩",
          address: "마포구 서교동",
          priceBand: "95억",
          draftPayload: { im: { title: "더레드빌딩", region: "마포구 서교동", price: "95억" } },
          publishedSnapshot: null,
          hasUnpublishedEdits: false,
          version: 2,
          deletedAt: null,
          publishedAt: "2026-12-02T01:10:00.000Z",
          createdAt: "2026-12-02T01:00:00.000Z",
          updatedAt: "2026-12-02T01:10:00.000Z",
        },
        {
          id: "88888888-8888-4888-8888-888888888888",
          ownerId: BROKER_UID,
          kind: "im",
          buildingId: UUID_SHARED_DONGGYO,
          legacyId: `im-${UUID_SHARED_DONGGYO}`,
          status: "draft",
          title: "마포구 동교동 공유매물",
          address: "마포구 동교동",
          priceBand: "77억",
          draftPayload: {},
          publishedSnapshot: null,
          hasUnpublishedEdits: false,
          version: 1,
          deletedAt: "2026-12-02T01:40:00.000Z",
          publishedAt: null,
          createdAt: "2026-12-02T01:30:00.000Z",
          updatedAt: "2026-12-02T01:40:00.000Z",
        },
        {
          id: "99999999-9999-4999-8999-999999999999",
          ownerId: BROKER_UID,
          kind: "dealcard",
          buildingId: UUID_SHARED_DONGGYO,
          legacyId: null,
          status: "sent",
          title: "마포구 동교동 근린생활시설",
          address: "마포구 동교동",
          priceBand: "75~80억",
          draftPayload: {
            card4: { ...SAMPLE_CARD4, region: "마포구 동교동", priceBand: "75~80억" },
          },
          publishedSnapshot: null,
          hasUnpublishedEdits: false,
          version: 2,
          deletedAt: null,
          publishedAt: "2026-12-02T01:35:00.000Z",
          createdAt: "2026-12-02T01:30:00.000Z",
          updatedAt: "2026-12-02T01:35:00.000Z",
        },
        {
          id: UUID_WS_DEALCARD,
          ownerId: BROKER_UID,
          kind: "dealcard",
          buildingId: null,
          legacyId: "bld-1764631234-xyz1",
          status: "sent",
          title: "강남구 역삼동 근린생활시설",
          address: "강남구 역삼동",
          priceBand: "140~160억",
          draftPayload: {
            card4: { ...SAMPLE_CARD4, region: "강남구 역삼동", priceBand: "140~160억" },
          },
          publishedSnapshot: null,
          hasUnpublishedEdits: false,
          version: 2,
          deletedAt: null,
          publishedAt: "2026-12-02T01:50:00.000Z",
          createdAt: "2026-12-02T01:45:00.000Z",
          updatedAt: "2026-12-02T01:50:00.000Z",
        },
        {
          id: "66666666-6666-4666-8666-666666666666",
          ownerId: BROKER_UID,
          kind: "dealcard",
          buildingId: null,
          legacyId: "bld-blank-shell",
          status: "draft",
          title: "새 딜카드",
          address: "",
          priceBand: "",
          draftPayload: { awaitingMemoGeneration: true, card4: EMPTY_CARD4 },
          publishedSnapshot: null,
          hasUnpublishedEdits: false,
          version: 1,
          deletedAt: null,
          publishedAt: null,
          createdAt: "2026-12-02T01:55:00.000Z",
          updatedAt: "2026-12-02T01:55:00.000Z",
        },
      ] as unknown as WorkspaceItemRecord[],
    });

    const req = new NextRequest("https://credeal.net/api/broker/buildings");
    const res = await getBuildings(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    const ids: string[] = body.buildings.map((b: { id: string }) => b.id);

    expect(ids.filter((id) => id.includes(UUID_RED_BLD))).toEqual([UUID_RED_BLD]);
    expect(ids).not.toContain(UUID_DELETED_SEOGYO);
    expect(ids).toContain(UUID_SHARED_DONGGYO);
    expect(ids).toContain(UUID_WS_DEALCARD);
    expect(ids.some((id) => id.startsWith("bld-"))).toBe(false);
  });

  it("RCA-V2-03 & RCA-V2-04: magazine_editions filters UUID[] column safely & PPTX route synthesizes from DB in production", () => {
    const issuesSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/magazine/issues/route.ts"),
      "utf8"
    );
    const publishSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/magazine/editions/[id]/publish/route.ts"),
      "utf8"
    );
    const editionsSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/magazine/editions/route.ts"),
      "utf8"
    );
    expect(issuesSrc).toContain("uuidFeaturedDealIds");
    expect(publishSrc).toContain("rawPayloadColumns.featured_deal_ids.filter");
    expect(editionsSrc).toContain(
      "parsed.data.featured_deal_ids.filter((dealId) => isUuid(dealId))"
    );

    const pptxRouteSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/public/im-lite/[buildingId]/pptx/route.ts"),
      "utf8"
    );
    expect(pptxRouteSrc).toContain(
      "await resolveOrSynthesizeQuickImRecord(buildingId, supabase, docId"
    );
    expect(pptxRouteSrc).not.toMatch(
      /if\s*\(\s*allowDealPublicMemoryFallback\(\)\s*\)\s*\{\s*const\s*\{[^}]*resolveOrSynthesizeQuickImRecord/
    );
  });

  it("v1 RCA-3 & RCA-V2-05: CSP allows Kakao form-action and kakao-v2 OG route keeps 1200x630 with safe-zone margin", async () => {
    const headersList = await nextConfig.headers!();
    const globalHeaders = headersList.find((h) => h.source === "/:path*");
    const cspHeader = globalHeaders?.headers.find(
      (h) => h.key === "Content-Security-Policy"
    );
    expect(cspHeader?.value).toContain("form-action 'self' https://sharer.kakao.com");

    const kakaoOgSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/og/deal/[id]/kakao-v2/route.tsx"),
      "utf8"
    );
    expect(kakaoOgSrc).toContain("width: 1200");
    expect(kakaoOgSrc).toContain("height: 630");
    expect(kakaoOgSrc).toContain("padding: '38px 56px'");
  });

  it("RCA-V2-07: computeDealCardListTier ranks Ready Drafts (0) > Sent (1) > Unselected Blank Drafts (2) > Pure Samples (3)", () => {
    const readyDraft: BuildingListItem = {
      id: "dc-ready",
      title: "강남구 역삼동 근린생활시설",
      region: "강남구 역삼동",
      use: "근린생활시설",
      priceBand: "140~160억",
      status: "draft",
      updatedAt: "2026-12-02T01:00:00.000Z",
      card4: { ...SAMPLE_CARD4, region: "강남구 역삼동", priceBand: "140~160억" },
      awaitingMemoGeneration: false,
    };
    const sentCard: BuildingListItem = {
      ...readyDraft,
      id: "dc-sent",
      status: "sent",
    };
    const blankDraft: BuildingListItem = {
      id: "dc-blank",
      title: "새 딜카드",
      region: "",
      use: "",
      priceBand: "",
      status: "draft",
      updatedAt: "2026-12-02T02:00:00.000Z",
      card4: { ...EMPTY_CARD4 },
      awaitingMemoGeneration: true,
    };
    const sampleCard: BuildingListItem = { ...INITIAL_BUILDINGS[0] };

    expect(computeDealCardListTier(readyDraft)).toBe(0);
    expect(computeDealCardListTier(sentCard)).toBe(1);
    expect(computeDealCardListTier(blankDraft)).toBe(2);
    expect(computeDealCardListTier(sampleCard)).toBe(3);

    expect(
      computeDealCardListTier(blankDraft, { activeId: "dc-blank", userInteracted: true })
    ).toBe(0);
  });

  it("RCA-V2-08 & RCA-V2-09: PreviewEditableUnit enforces pure white active badge + nested hover suppression, and Stage 1 QA kit includes explicit S1-05/S1-06 steps", () => {
    render(
      <PreviewEditableUnit
        unitId="parent-unit"
        label="추천 매물 고르기"
        testId="parent-unit"
        isActive={true}
        onActivate={() => {}}
      >
        <PreviewEditableUnit
          unitId="child-unit"
          label="개별 매물 추천글"
          testId="child-unit"
          isActive={false}
          onActivate={() => {}}
        >
          <span>매물 카드 본문</span>
        </PreviewEditableUnit>
      </PreviewEditableUnit>
    );

    const parentEl = screen.getByTestId("parent-unit");
    const parentBadge = parentEl.querySelector('span[aria-hidden="true"]') as HTMLElement;
    expect(parentBadge.getAttribute("data-active-pill")).toBe("true");
    expect(parentBadge.style.color).toBe("rgb(255, 255, 255)");

    const childEl = screen.getByTestId("child-unit");
    const childBadge = childEl.querySelector('span[aria-hidden="true"]') as HTMLElement;
    expect(childBadge.className).toContain("group-hover/unit:opacity-100");
    cleanup();
    render(
      <PreviewEditableUnit
        unitId="inactive-parent"
        label="추천 매물 고르기"
        testId="inactive-parent"
        isActive={false}
        onActivate={() => {}}
      >
        <div>내용</div>
      </PreviewEditableUnit>
    );
    const inactiveBadge = screen
      .getByTestId("inactive-parent")
      .querySelector('span[aria-hidden="true"]') as HTMLElement;
    expect(inactiveBadge.className).toContain(
      "group-has-[[data-preview-unit-id]:hover]/unit:opacity-0"
    );

    const globalsCss = fs.readFileSync(
      path.join(process.cwd(), "src/app/globals.css"),
      "utf8"
    );
    expect(globalsCss).toContain(".bg-\\[\\#0055D4\\]");

    const stage1Html = fs.readFileSync(
      path.join(process.cwd(), "docs/beta-test/01-stage1-planner-qa-kit.html"),
      "utf8"
    );
    expect(stage1Html).toContain("1단계 표지·기본정보");
    expect(stage1Html).toContain("텍스트로 한 번에 붙여넣기");
    expect(stage1Html).toContain("2. 내용");
    expect(stage1Html).toContain("시장 브리핑");
  });
});
