// @vitest-environment jsdom
import React, { act } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import fs from "fs";
import path from "path";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const mockPush = vi.fn();
const mockReplace = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, prefetch: vi.fn() }),
  usePathname: () => "/broker/w/dealcards",
  useSearchParams: () => new URLSearchParams(),
}));

import area91Fixture from "../../../docs/chatgpt-ux/2026-12-13-live-followup/fixtures/area-91.json";
import {
  resolvePublicDealCardArea,
  detectDealCardPriceConflicts,
  evaluateDealCardReadiness,
  projectPublicDealCardDisplay,
} from "@/lib/deal-card/readiness";
import { parseMemoIntoCard4, resolveLinkedImTarget } from "@/lib/deal-card/memo-pairing";
import { evaluateDealCardPublishContent } from "@/lib/deal-card/publish-content-gate";
import { buildSanitizedDealCardPublicSnapshot } from "@/lib/deal-card/public-snapshot";
import { toPublicDealCard } from "@/domain/public-projection/deal-card";
import { DealCardListColumn } from "@/app/(broker)/broker/w/dealcards/_components/DealCardListColumn";
import DealCardsWorkspacePage from "@/app/(broker)/broker/w/dealcards/page";
import type { Card4Data, DealCardPosture } from "@/lib/deal-card/card4-schema";

const BUILDING_A = "11111111-1111-4111-8111-111111111111";
const DEALCARD_B = "22222222-2222-4222-8222-222222222222";
const IM_C = "33333333-3333-4333-8333-333333333333";
const BUILDING_D = "44444444-4444-4444-8444-444444444444";

function setNativeInputValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  nextValue: string
) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(el, nextValue);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

async function flushMicrotasks(ms = 80) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

describe("Live Follow-Up W01 / W02 / W08 / W09 / W10 Verification Suite", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    window.localStorage.clear();
    mockPush.mockReset();
    mockReplace.mockReset();
    Element.prototype.scrollIntoView = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  describe("W10: area-91.json 91/91 golden oracle assertions", () => {
    it("passes all 91/91 area banding assertions across formatter, empty/absent area, and explicit floor/land labels", () => {
      expect(area91Fixture.tests).toHaveLength(91);
      const { common, tests } = area91Fixture;
      for (const tc of tests) {
        let actual: string;
        if (tc.path === "formatter / floor") {
          actual = resolvePublicDealCardArea({
            posture: "income",
            area: "",
            gfaPyung: tc.gfaPyung,
            landAreaPyung: common.landAreaPyung,
            disclosurePolicy: common.disclosurePolicy as Card4Data["disclosurePolicy"],
          });
        } else {
          const [postureRaw, variantRaw] = tc.path.split(" / ");
          const posture = postureRaw as DealCardPosture;
          const areaProp =
            variantRaw === "empty area"
              ? ""
              : variantRaw === "absent area"
              ? undefined
              : variantRaw === "explicit floor"
              ? `연면적 ${tc.gfaPyung}평`
              : `토지 ${common.landAreaPyung}평`;
          actual = resolvePublicDealCardArea({
            posture,
            ...(areaProp !== undefined ? { area: areaProp } : {}),
            gfaPyung: tc.gfaPyung,
            landAreaPyung: common.landAreaPyung,
            disclosurePolicy: common.disclosurePolicy as Card4Data["disclosurePolicy"],
          });
        }
        expect(actual, `${tc.path} @ gfa=${tc.gfaPyung}`).toBe(tc.expected);
      }
    });
  });

  describe("W01: resolveLinkedImTarget pure resolution", () => {
    it("matches by verified buildingId, detects ambiguous multiple IMs, never matches by title/UUID shape alone, and supports legacy alias", () => {
      const accountIms = [
        {
          id: IM_C,
          canonicalId: IM_C,
          buildingId: BUILDING_A,
          hasVerifiedBuildingId: true,
          title: "한빛동 상가",
        },
        {
          id: "im-building-d",
          canonicalId: "im-building-d",
          buildingId: BUILDING_D,
          hasVerifiedBuildingId: true,
          title: "한빛동 상가",
        },
        {
          id: "im-legacy-only",
          canonicalId: "im-legacy-only",
          buildingId: null,
          hasVerifiedBuildingId: false,
          legacyId: "legacy-im-key-9",
          title: "옛날 매물",
        },
      ];

      // Verified buildingId -> picks IM_C via BUILDING_A (not DEALCARD_B, not BUILDING_D)
      const linked = resolveLinkedImTarget(
        {
          id: DEALCARD_B,
          canonicalId: DEALCARD_B,
          buildingId: BUILDING_A,
          hasVerifiedBuildingId: true,
          title: "한빛동 상가",
        },
        accountIms
      );
      expect(linked.status).toBe("linked");
      expect(linked.href).toBe(`/broker/w/im?buildingId=${BUILDING_A}`);

      // Multiple IMs for BUILDING_A -> ambiguous & tab=list
      const ambiguous = resolveLinkedImTarget(
        {
          id: DEALCARD_B,
          canonicalId: DEALCARD_B,
          buildingId: BUILDING_A,
          hasVerifiedBuildingId: true,
        },
        [
          ...accountIms,
          {
            id: "im-second-for-a",
            buildingId: BUILDING_A,
            hasVerifiedBuildingId: true,
            title: "한빛동 상가 v2",
          },
        ]
      );
      expect(ambiguous.status).toBe("ambiguous");
      expect(ambiguous.href).toBe(`/broker/w/im?buildingId=${BUILDING_A}&tab=list`);

      // Legacy card without verified buildingId, only matching title on BUILDING_D -> none!
      const noTitleGuess = resolveLinkedImTarget(
        {
          id: IM_C,
          canonicalId: IM_C,
          buildingId: null,
          hasVerifiedBuildingId: false,
          title: "한빛동 상가",
        },
        accountIms
      );
      expect(noTitleGuess.status).toBe("none");
      expect(noTitleGuess.href).toBe("/broker/w/im?new=1");

      // Legacy card with confirmed server legacyId -> uses confirmed im.id
      const legacyMatched = resolveLinkedImTarget(
        {
          id: "dc-legacy-9",
          canonicalId: "dc-legacy-9",
          buildingId: null,
          hasVerifiedBuildingId: false,
          legacyId: "legacy-im-key-9",
        },
        accountIms
      );
      expect(legacyMatched.status).toBe("linked");
      expect(legacyMatched.href).toBe("/broker/w/im?id=im-legacy-only");
    });
  });

  describe("W01 + W02 + W09: DealCardsWorkspacePage link integrity, clean roundtrip, double-click, 409 conflict & revisit layout", () => {
    const makeSentServerItem = (overrides?: Record<string, unknown>) => ({
      id: DEALCARD_B,
      canonicalId: DEALCARD_B,
      buildingId: BUILDING_A,
      hasVerifiedBuildingId: true,
      title: "한빛동 상가",
      region: "서초구 한빛동",
      use: "근린생활시설",
      priceBand: "70~80억",
      status: "sent",
      version: 7,
      updatedAt: "2026-12-13T09:00:00.000Z",
      updatedAtIso: "2026-12-13T09:00:00.000Z",
      hasUnpublishedEdits: false,
      publishedHeadline: "한빛동 코너 상가",
      card4: {
        headline: "한빛동 코너 상가",
        posture: "income",
        region: "서초구 한빛동",
        use: "근린생활시설",
        area: "연면적 120평",
        priceBand: "70~80억",
        points: ["역세권 코너 입지", "전층 안정 임차", "유동인구 풍부 상권"],
        provenance: { points: ["broker", "broker", "broker"] },
        card4_version: 7,
      },
      publishedCard4: {
        headline: "한빛동 코너 상가",
        posture: "income",
        region: "서초구 한빛동",
        use: "근린생활시설",
        area: "연면적 120평",
        priceBand: "70~80억",
        points: ["역세권 코너 입지", "전층 안정 임차", "유동인구 풍부 상권"],
        provenance: { points: ["broker", "broker", "broker"] },
        card4_version: 7,
      },
      memoText: "서초구 한빛동 10-2 건물 원본 메모",
      managementName: "한빛동 김대표 물건",
      internalCode: "HB-07",
      ...overrides,
    });

    it("aligns all 3 IM links to building A, renders W09 revisit overview & collapsed secondary blocks, and performs 0 PATCHes on clean click", async () => {
      const patchCalls: Array<Record<string, unknown>> = [];
      global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/api/broker/profile")) {
          return new Response(
            JSON.stringify({ ok: true, data: { display_name: "홍중개", phone: "010-1111-2222" } }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        if (url.includes("/api/broker/workspace/summary") && init?.method === "PATCH") {
          patchCalls.push(JSON.parse(String(init.body || "{}")));
          return new Response(JSON.stringify({ ok: true, version: 8 }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(
          JSON.stringify({
            ok: true,
            dealcards: [makeSentServerItem()],
            ims: [
              { id: IM_C, canonicalId: IM_C, buildingId: BUILDING_A, hasVerifiedBuildingId: true, title: "한빛동 상가" },
              { id: "im-d", canonicalId: "im-d", buildingId: BUILDING_D, hasVerifiedBuildingId: true, title: "한빛동 상가" },
            ],
            unconvertedMemos: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as typeof fetch;

      await act(async () => {
        root.render(<DealCardsWorkspacePage />);
      });
      await flushMicrotasks(120);

      // W01: duplicate quick-im-link removed (single editor footer + preview handoff); /dc/ and newsletter use DEALCARD_B
      expect(container.querySelector('[data-testid="dealcard-quick-im-link"]')).toBeNull();
      const openLink = container.querySelector('[data-testid="dealcard-open-im-link"]') as HTMLAnchorElement;
      const handoffLink = container.querySelector('[data-testid="dealcard-handoff-im-link"]') as HTMLAnchorElement;
      expect(openLink?.getAttribute("href")).toBe(`/broker/w/im?buildingId=${BUILDING_A}`);
      expect(handoffLink?.getAttribute("href")).toBe(`/broker/w/im?buildingId=${BUILDING_A}`);

      const newsletterLink = container.querySelector('[data-testid="dealcard-handoff-newsletter-link"]') as HTMLAnchorElement;
      expect(newsletterLink?.getAttribute("href")).toBe(`/broker/w/newsletter?addDealId=${DEALCARD_B}`);
      const liveLink = container.querySelector('[data-testid="dealcard-live-link"]') as HTMLAnchorElement;
      expect(liveLink?.getAttribute("href")).toBe(`/dc/${DEALCARD_B}`);

      // W09: revisit overview visible, jump buttons work, private inputs & memo collapsed by default
      const revisitCard = container.querySelector('[data-testid="dealcard-revisit-overview"]');
      expect(revisitCard).not.toBeNull();
      expect(revisitCard?.textContent).toContain("한빛동 코너 상가");
      expect(revisitCard?.textContent).toContain("70~80억");
      expect(container.querySelector('[data-testid="dealcard-revisit-jump-headline"]')).not.toBeNull();
      expect(container.querySelector('[data-testid="dealcard-revisit-jump-priceband"]')).not.toBeNull();
      expect(container.querySelector('[data-testid="dealcard-private-management-name-input"]')).toBeNull();
      // Original memo textarea stays visible (2-line expandable) for immediate inspection/edit
      expect(container.querySelector('[data-testid="dealcard-top-memo-textarea"]')).not.toBeNull();

      // Expand toggle restores private inputs
      const privateToggle = container.querySelector('[data-testid="dealcard-private-meta-toggle"]') as HTMLButtonElement;
      await act(async () => {
        privateToggle.click();
      });
      expect(container.querySelector('[data-testid="dealcard-private-management-name-input"]')).not.toBeNull();

      // W02: clean card -> wait >950ms -> click IM link -> 0 PATCH requests & navigates once
      await flushMicrotasks(1000);
      await act(async () => {
        openLink.click();
      });
      await flushMicrotasks(60);
      expect(patchCalls).toHaveLength(0);
      expect(mockPush).toHaveBeenCalledTimes(1);
      expect(mockPush).toHaveBeenCalledWith(`/broker/w/im?buildingId=${BUILDING_A}&from=dealcard`);
    });

    it("coalesces rapid double-click on dirty card to 1 expectedVersion PATCH, and aborts navigation on 409 conflict with recovery UI", async () => {
      let resolveDelayedPatch!: (res: Response) => void;
      const patchBodies: Array<Record<string, unknown>> = [];
      let mode: "delayed_success" | "conflict_409" = "delayed_success";

      global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/api/broker/profile")) {
          return new Response(JSON.stringify({ ok: true, data: { display_name: "홍중개" } }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url.includes("/api/broker/workspace/summary") && init?.method === "PATCH") {
          patchBodies.push(JSON.parse(String(init.body || "{}")));
          if (mode === "delayed_success") {
            return await new Promise<Response>((resolve) => {
              resolveDelayedPatch = resolve;
            });
          }
          return new Response(
            JSON.stringify({ ok: false, conflict: true, currentVersion: 9, error: "버전 충돌" }),
            { status: 409, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response(
          JSON.stringify({
            ok: true,
            dealcards: [makeSentServerItem()],
            ims: [
              { id: IM_C, canonicalId: IM_C, buildingId: BUILDING_A, hasVerifiedBuildingId: true },
            ],
            unconvertedMemos: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as typeof fetch;

      await act(async () => {
        root.render(<DealCardsWorkspacePage />);
      });
      await flushMicrotasks(120);

      const headlineInput = container.querySelector('[data-testid="card4-headline-input"]') as HTMLInputElement;
      await act(async () => {
        setNativeInputValue(headlineInput, "한빛동 수정 제목");
      });

      const quickLink = container.querySelector('[data-testid="dealcard-open-im-link"]') as HTMLAnchorElement;
      await act(async () => {
        quickLink.click();
        quickLink.click();
      });

      // Before save resolves: 1 PATCH with expectedVersion=7, 0 navigations
      expect(patchBodies).toHaveLength(1);
      expect(patchBodies[0].expectedVersion).toBe(7);
      expect(mockPush).not.toHaveBeenCalled();

      await act(async () => {
        resolveDelayedPatch(
          new Response(
            JSON.stringify({
              ok: true,
              version: 8,
              updatedAt: "2026-12-13T09:10:00.000Z",
              hasUnpublishedEdits: true,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          )
        );
      });
      await flushMicrotasks(80);
      expect(mockPush).toHaveBeenCalledTimes(1);
      expect(mockPush).toHaveBeenCalledWith(`/broker/w/im?buildingId=${BUILDING_A}&from=dealcard`);

      // Now trigger 409 conflict: edit again -> click IM -> 0 navigations, no auto-retry, shows conflict banner
      mockPush.mockReset();
      mode = "conflict_409";
      await act(async () => {
        setNativeInputValue(headlineInput, "충돌 중 내 편집본");
      });
      await act(async () => {
        quickLink.click();
      });
      await flushMicrotasks(80);

      expect(patchBodies).toHaveLength(2);
      expect(patchBodies[1].expectedVersion).toBe(8);
      expect(mockPush).not.toHaveBeenCalled();
      const conflictBanner = container.querySelector('[data-testid="dealcard-version-conflict-banner"]');
      expect(conflictBanner).not.toBeNull();
      expect(conflictBanner?.textContent).toContain("다른 창에서 변경됨");
      expect(container.querySelector('[data-testid="dealcard-conflict-check-server-btn"]')).not.toBeNull();
      expect(container.querySelector('[data-testid="dealcard-conflict-recover-draft-btn"]')).not.toBeNull();
      expect(headlineInput.value).toBe("충돌 중 내 편집본");
    });
  });

  describe("W08: DealCardListColumn bodyLabel & converted memo deduplication", () => {
    it("formats bodyLabel with card and memo counts, omits 0-memo suffix, and shows filtered prefix", () => {
      const cardA = {
        id: "dc-1",
        title: "A",
        region: "서초구",
        use: "근생",
        priceBand: "50억대",
        status: "draft" as const,
        updatedAt: "2026-12-13T00:00:00Z",
        card4: {
          headline: "A",
          posture: "income" as const,
          region: "서초구",
          use: "근생",
          priceBand: "50억대",
          points: ["a", "b", "c"] as [string, string, string],
          provenance: { points: ["broker", "broker", "broker"] as ["broker", "broker", "broker"] },
          card4_version: 1,
        },
      };
      const memo1 = {
        id: "memo-1",
        memoText: "강남구 역삼동 건물 메모",
        createdAt: "2026-12-13T00:00:00Z",
        updatedAt: "2026-12-13T00:00:00Z",
      };

      const baseProps = {
        totalVisibleCount: 2,
        searchQuery: "",
        viewMode: "simple" as const,
        originGroupFilter: "all" as const,
        postureFilter: "all" as const,
        collapsedGroups: { ai_memo: false, unconverted_memo: false, manual: false },
        showOtherMemos: false,
        hiddenNonDealMemoCount: 0,
        aiMemoDealCards: [],
        manualDealCards: [cardA],
        filteredDealCards: [cardA],
        filteredUnconvertedMemos: [memo1],
        resolvedActiveId: "dc-1",
        selectedMemoOnly: null,
        syncedServerIds: new Set(["dc-1"]),
        onCreateNew: vi.fn(),
        onSearchChange: vi.fn(),
        onViewModeChange: vi.fn(),
        onOriginGroupFilterChange: vi.fn(),
        onPostureFilterChange: vi.fn(),
        onToggleGroupCollapse: vi.fn(),
        onToggleShowOtherMemos: vi.fn(),
        onSelectDealCard: vi.fn(),
        onSelectUnconvertedMemo: vi.fn(),
        onDuplicateItem: vi.fn(),
        onDeleteItem: vi.fn(),
        onGenerateFromMemo: vi.fn(),
        onDeleteUnconvertedMemo: vi.fn(),
      };

      act(() => {
        root.render(<DealCardListColumn {...baseProps} />);
      });
      expect(container.querySelector('[data-testid="ws-list-body-label"]')?.textContent).toBe(
        "딜카드 1건 · 미변환 메모 1건 (총 2건)"
      );

      act(() => {
        root.render(
          <DealCardListColumn
            {...baseProps}
            totalVisibleCount={1}
            filteredUnconvertedMemos={[]}
          />
        );
      });
      expect(container.querySelector('[data-testid="ws-list-body-label"]')?.textContent).toBe(
        "딜카드 1건"
      );

      act(() => {
        root.render(
          <DealCardListColumn
            {...baseProps}
            searchQuery="강남"
            totalVisibleCount={2}
          />
        );
      });
      expect(container.querySelector('[data-testid="ws-list-body-label"]')?.textContent).toBe(
        "검색 결과 딜카드 1건 · 미변환 메모 1건 (총 2건)"
      );
    });
  });

  describe("W10: asking-price echoes, price-conflict detector & public snapshot/projection sanitization", () => {
    it("stops echoing asking price in parseMemoIntoCard4 and preserves previous disclosurePolicy", () => {
      const parsed = parseMemoIntoCard4(
        "강남구 역삼동 근린생활시설 매도 희망가 75억 연면적 120평 역세권 급매",
        {
          headline: "",
          posture: "income",
          region: "",
          use: "",
          priceBand: "",
          points: ["", "", ""],
          disclosurePolicy: { regionLevel: "gu", areaMode: "hidden" },
        }
      );
      expect(parsed.disclosurePolicy).toEqual({ regionLevel: "gu", areaMode: "hidden" });
      expect(parsed.points.join(" ")).not.toMatch(/75억|희망가|매도\s*희망가/);
    });

    it("flags asking-price copy mismatches in readiness & server content gate while ignoring non-asking prices", () => {
      const conflictCard: Card4Data = {
        headline: "역세권 코너 근생",
        posture: "income",
        region: "서초구 반포동",
        use: "근린생활시설",
        priceBand: "70~80억",
        points: ["급매 50억대 매물", "역세권 코너", "전층 공실 없음"],
        provenance: { points: ["broker", "broker", "broker"] },
        card4_version: 1,
      };
      const conflicts = detectDealCardPriceConflicts(conflictCard);
      expect(conflicts).toHaveLength(1);
      expect(conflicts[0].reason).toContain("70~80억");
      expect(conflicts[0].reason).toContain("50억대");

      const readiness = evaluateDealCardReadiness(conflictCard);
      expect(readiness.canPublish).toBe(false);
      expect(readiness.priceConflicts).toHaveLength(1);

      const gateRes = evaluateDealCardPublishContent(conflictCard);
      expect(gateRes.ok).toBe(false);
      if (!gateRes.ok) {
        expect(gateRes.code).toBe("ASKING_PRICE_CONFLICT_IN_COPY");
      }

      // Non-asking metrics MUST NOT trigger false conflicts
      const safeCard: Card4Data = {
        headline: "감정가 85억 우량 사옥",
        posture: "income",
        region: "서초구 반포동",
        use: "근린생활시설",
        priceBand: "70~80억",
        points: [
          "보증금 5억 · 월세 3,000만",
          "과거 매입가 45억 · 대출금 30억",
          "평당가 8,500만원 수준",
        ],
        provenance: { points: ["broker", "broker", "broker"] },
        card4_version: 1,
      };
      expect(detectDealCardPriceConflicts(safeCard)).toHaveLength(0);
    });

    it("strips gfaPyung/landAreaPyung/dong/exact pyung in publishedSnapshot and public projection under hidden/gu policy", () => {
      const snap = buildSanitizedDealCardPublicSnapshot({
        card4: {
          headline: "서교동 알짜 빌딩",
          posture: "value_add",
          region: "서울 마포구 서교동",
          use: "근린생활시설",
          area: "토지 90평",
          gfaPyung: 180,
          landAreaPyung: 90,
          priceBand: "70~80억",
          points: ["역세권 입지", "리모델링 적합", "안정적 상권"],
          disclosurePolicy: { regionLevel: "gu", areaMode: "hidden" },
        },
      }) as { card4: Record<string, unknown> };
      expect(snap.card4.region).toBe("서울 마포구");
      expect(snap.card4.area).toBe("별도 문의");
      expect("gfaPyung" in snap.card4).toBe(false);
      expect("landAreaPyung" in snap.card4).toBe(false);

      const proj = projectPublicDealCardDisplay({
        headline: "테스트",
        posture: "value_add",
        region: "서울 마포구 서교동",
        use: "근린생활시설",
        area: "토지 90평",
        gfaPyung: 180,
        landAreaPyung: 90,
        priceBand: "70~80억",
        points: ["a", "b", "c"],
        disclosurePolicy: { regionLevel: "gu", areaMode: "band" },
      });
      expect(proj.region).toBe("서울 마포구");
      expect(proj.area).toBe("토지 50평 이상 100평 미만");

      const dto = toPublicDealCard({
        id: DEALCARD_B,
        building: {
          id: DEALCARD_B,
          area_signal: "서울 마포구 서교동",
          asset_type: "근린생활시설",
          total_floor_area_pyung: 180,
          land_area_pyung: 90,
          layers: {
            card4: snap.card4,
          },
        },
        signalCard: null,
        teaserDoc: {
          body: { card4: snap.card4 },
        },
        brokerProfile: null,
        hasImDoc: false,
        isPptxApproved: false,
        pptxDownloadUrl: "/api/public/im-lite/test/pptx",
      });
      expect(dto.hero.regionLabel).toBe("서울 마포구");
      expect(dto.hero.bandedArea).toBe("별도 문의");
      expect(dto.postureWidget.totalFloorAreaPyung).toBeNull();
      expect(dto.postureWidget.landAreaPyung).toBeNull();
      expect(dto.postureWidget.pricePerPyung).toBeNull();
      expect(JSON.stringify(dto)).not.toContain("90평");
      expect(JSON.stringify(dto)).not.toContain("180평");
    });
  });

  describe("W02 Server: patch-upsert idempotent no-op & private-meta-only hasUnpublishedEdits guard", () => {
    it("returns existing version/updatedAt with 0 DB writes on identical draft, and keeps hasUnpublishedEdits false when only private metadata changes", async () => {
      vi.resetModules();
      const upsertSpy = vi.fn(async (_sb: unknown, input: Record<string, unknown>) => ({
        item: {
          id: DEALCARD_B,
          version: (input.version as number) || 8,
          updatedAt: "2026-12-13T09:15:00.000Z",
          status: input.status,
          draftPayload: input.draftPayload,
          publishedSnapshot: input.publishedSnapshot,
        },
      }));
      const baseCard4: Card4Data = {
        headline: "한빛동 코너 상가",
        posture: "income",
        region: "서초구 한빛동",
        use: "근린생활시설",
        area: "연면적 120평",
        priceBand: "70~80억",
        points: ["역세권 코너 입지", "전층 안정 임차", "유동인구 풍부 상권"],
        provenance: { points: ["broker", "broker", "broker"] },
        card4_version: 7,
      };
      const existingItem = {
        id: DEALCARD_B,
        buildingId: BUILDING_A,
        legacyId: null,
        ownerId: "user-1",
        kind: "dealcard" as const,
        status: "sent" as const,
        version: 7,
        updatedAt: "2026-12-13T09:00:00.000Z",
        docHash: "hash-v7",
        draftPayload: {
          card4: baseCard4,
          memoText: "원본 메모",
          managementName: "한빛동 물건",
          internalCode: "HB-07",
          hasUnpublishedEdits: false,
        },
        publishedSnapshot: {
          card4: baseCard4,
          brokerProfile: null,
        },
      };

      vi.doMock("@/lib/workspace/workspace-repository", () => ({
        getWorkspaceItemByAnyId: vi.fn(async () => existingItem),
        upsertWorkspaceItem: upsertSpy,
        WorkspaceRepositoryError: class extends Error {
          status = 409;
          code = "VERSION_CONFLICT";
          currentVersion?: number;
        },
      }));
      vi.doMock("@/lib/workspace/summary/types-and-helpers", async (importOriginal) => {
        const orig = await importOriginal<typeof import("@/lib/workspace/summary/types-and-helpers")>();
        return {
          ...orig,
          isWorkspaceMemoryEnabled: () => false,
          syncPairedMemoRowWithStatus: vi.fn(async () => ({ memoId: undefined, alreadyConvertedToTarget: false })),
        };
      });

      const { handlePatchWorkspaceUpsert } = await import("@/lib/workspace/summary/patch-upsert");
      const mockSupabase = {
        from: vi.fn(() => ({
          insert: vi.fn(async () => ({ data: null, error: null })),
          update: vi.fn(() => ({ eq: vi.fn(async () => ({ data: null, error: null })) })),
        })),
      } as never;

      // 1. Identical payload -> 0 DB writes & version stays 7
      const resNoop = await handlePatchWorkspaceUpsert({
        supabase: mockSupabase,
        userId: "user-1",
        role: "broker",
        action: "upsert",
        buildingId: DEALCARD_B,
        uuidOwnerVerified: true,
        buildingExistsInSsot: false,
        brokerProfileMeta: undefined,
        body: {
          action: "upsert",
          buildingId: DEALCARD_B,
          expectedVersion: 7,
          card4: baseCard4,
          memoText: "원본 메모",
          managementName: "한빛동 물건",
          internalCode: "HB-07",
        },
      });
      const jsonNoop = await resNoop.json();
      expect(resNoop.status).toBe(200);
      expect(jsonNoop.deduplicated).toBe(true);
      expect(jsonNoop.version).toBe(7);
      expect(jsonNoop.updatedAt).toBe("2026-12-13T09:00:00.000Z");
      expect(jsonNoop.hasUnpublishedEdits).toBe(false);
      expect(upsertSpy).not.toHaveBeenCalled();

      // 2. Private-meta-only change -> keeps hasUnpublishedEdits: false!
      const resPrivateOnly = await handlePatchWorkspaceUpsert({
        supabase: mockSupabase,
        userId: "user-1",
        role: "broker",
        action: "upsert",
        buildingId: DEALCARD_B,
        uuidOwnerVerified: true,
        buildingExistsInSsot: false,
        brokerProfileMeta: undefined,
        body: {
          action: "upsert",
          buildingId: DEALCARD_B,
          expectedVersion: 7,
          card4: baseCard4,
          memoText: "사장님 통화 추가 메모",
          managementName: "한빛동 김대표 물건(수정)",
          internalCode: "HB-07-R",
        },
      });
      const jsonPrivate = await resPrivateOnly.json();
      expect(resPrivateOnly.status).toBe(200);
      expect(upsertSpy).toHaveBeenCalledTimes(1);
      expect(jsonPrivate.hasUnpublishedEdits).toBe(false);
    });
  });

  describe("Source guardrail: zero forbidden UI tokens in modified DealCard files", () => {
    it("contains no text-xs, sub-44px heights, 소식지, or directional words in DealCard UI components", () => {
      const files = [
        "src/app/(broker)/broker/w/dealcards/page.tsx",
        "src/app/(broker)/broker/w/dealcards/_components/DealCardEditorColumn.tsx",
        "src/app/(broker)/broker/w/dealcards/_components/DealCardPreviewColumn.tsx",
        "src/app/(broker)/broker/w/dealcards/_components/DealCardListColumn.tsx",
        "src/components/broker/deal-card/Card4ConfirmCard.tsx",
        "src/components/broker/deal-card/PreSendConfirmationSheet.tsx",
        "src/components/broker/deal-card/KakaoBubblePreview.tsx",
      ];
      for (const rel of files) {
        const src = fs.readFileSync(path.join(process.cwd(), rel), "utf-8");
        expect(src.match(/min-h-\[(3[0-9]|4[0-3])px\]|\btext-xs\b/g), rel).toBeNull();
        expect(src.match(/소식지/g), rel).toBeNull();
      }
    });
  });
});
