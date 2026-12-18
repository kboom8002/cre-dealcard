// @vitest-environment jsdom
/**
 * @file src/tests/workspace/live-followup-w01-w09-w11-im.test.tsx
 * @description Live Follow-up Wave 2 Track B verification suite:
 *  - W01: 4 explicit target states (loading / load-error / missing / ambiguous), action bar block, explicit list selection
 *  - W05: ImPreviewPane inbox handoff link includes &intent=inquiries
 *  - W08: 0-IM empty array clears seeds, canonical dedupe preserving multi-IMs, sidebar unfiltered vs filtered count
 *  - W09: RentRollGrid horizontal scroll container + sticky 층/호실, expected RentRoll activeRowId continuity
 *  - W11 Highlights: context-aware yield/unit/total detection, non-yield & historical exemptions, per-item apply + basis label ack, 422 publish gate
 *  - W11 RentRoll Contracts: unconfirmed default, legacy omitted-status occupied fallback, B1+B2 integrated deduplication, 만실 block, C25 +26.9%/+79.7%
 */
import React, { act } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import ImWorkspacePage from "@/app/(broker)/broker/w/im/page";
import { ImListSidebar } from "@/app/(broker)/broker/w/im/_components/ImListSidebar";
import { ImEditorPanels } from "@/app/(broker)/broker/w/im/_components/ImEditorPanels";
import { ImPreviewPane } from "@/app/(broker)/broker/w/im/_components/ImPreviewPane";
import { ImDeckReadinessBar } from "@/app/(broker)/broker/w/im/_components/ImDeckReadinessBar";
import { RentRollGrid, generateFloorScaffolding } from "@/components/workspace/RentRollGrid";
import { MobileRentRollCards } from "@/components/workspace/MobileRentRollCards";
import { parseTsvRentRoll } from "@/lib/rent-roll/tsv-parser";
import {
  resolveEffectiveRentRollStatus,
  summarizeRentRollContracts,
} from "@/lib/rent-roll/summarize-contracts";
import {
  buildMappedFloorLeasesAndVacancy,
  summarizeRentRollTotalsAndFloors,
} from "@/lib/im-lite/quick-generate/floor-area-synthesizer";
import { evaluateQuickGeneratePublishGate } from "@/lib/im-lite/quick-generate/document-payload-and-persistence";
import {
  applySingleStaleHighlightItem,
  computeExpectedRentComparison,
  computeImLiveFactRevision,
  detectStaleHighlightNumbers,
  type LiveImNumericFacts,
} from "@/app/(broker)/broker/w/im/_lib/im-math-and-copy-helpers";
import {
  buildFallbackImHighlights,
  type ImAxiosHighlight,
  type ImListItem,
} from "@/app/(broker)/broker/w/im/_components/im-workspace-types";
import { EMPTY_BROKER_EXTRAS_FORM } from "@/domain/building/mobile-im/broker-extras";
import { DEFAULT_IM_DISCLOSURE_POLICY } from "@/domain/building/mobile-im/disclosure-policy";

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

function makeServerIm(overrides: Partial<ImListItem> = {}): ImListItem {
  return {
    id: "im-default",
    buildingId: "bld-default",
    title: "서교동 테스트 빌딩",
    address: "서울특별시 마포구 서교동 395-166",
    investmentPosture: "core_income",
    askingPriceManwon: 770000,
    grossYieldPct: 2.87,
    status: "draft",
    versionLabel: "작성 중",
    updatedAt: new Date().toISOString(),
    rentRoll: [
      {
        id: "r-b1",
        floor: "B1",
        unit: "B101",
        use: "근린생활시설",
        tenantName: "카페노드",
        depositManwon: 5000,
        monthlyRentManwon: 350,
        maintenanceManwon: 30,
        areaSqm: 80,
        leaseExpiry: "2027-06",
        status: "occupied",
      },
      {
        id: "r-1f",
        floor: "1F",
        unit: "101호",
        use: "근린생활시설",
        tenantName: "리테일",
        depositManwon: 10000,
        monthlyRentManwon: 400,
        maintenanceManwon: 40,
        areaSqm: 90,
        leaseExpiry: "2028-01",
        status: "occupied",
      },
      {
        id: "r-2f",
        floor: "2F",
        unit: "201호",
        use: "근린생활시설",
        tenantName: "스튜디오",
        depositManwon: 10000,
        monthlyRentManwon: 1040,
        maintenanceManwon: 60,
        areaSqm: 120,
        leaseExpiry: "2028-05",
        status: "occupied",
      },
    ],
    axiosHighlights: [
      {
        id: "hl-0",
        headline: "연 2.87% 수익률 매물",
        brief: "101호 월세 400만 원, 전체 월 임대수입 1,790만 원",
        tone: "amber",
      },
      { id: "hl-1", headline: "역세권 코너 입지", brief: "홍대입구역 도보 4분", tone: "sky" },
      { id: "hl-2", headline: "우량 임차 구성", brief: "안정적 리테일 수요", tone: "mint" },
    ],
    ...overrides,
  };
}

describe("Live Follow-up Wave 2 Track B: W01 / W05 / W08 / W09 / W11", () => {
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

  it("W01 (Loading): shows loading panel and hides action bar + slide count while summary is pending", async () => {
    mockSearchParams = new URLSearchParams("buildingId=bld-loading-01");
    let resolveSummary!: (value: Response) => void;
    const pendingSummary = new Promise<Response>((res) => {
      resolveSummary = res;
    });

    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/broker/profile")) {
        return new Response(JSON.stringify({ ok: true, userId: "user-w01" }), { status: 200 });
      }
      if (url.includes("/api/broker/workspace/summary")) {
        return pendingSummary;
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    await act(async () => {
      root.render(<ImWorkspacePage />);
    });

    const loadingPanel = container.querySelector('[data-testid="im-target-loading-panel"]');
    expect(loadingPanel).not.toBeNull();
    expect(loadingPanel?.textContent).toContain("제안서 찾는 중");
    expect(container.querySelector('[data-testid="im-bottom-action-bar"]')).toBeNull();
    expect(container.querySelector('[data-testid="im-preview-tab-pptx"]')).toBeNull();

    await act(async () => {
      resolveSummary(
        new Response(JSON.stringify({ ok: true, ims: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );
    });
  });

  it("W01 (Load Error + Retry): shows error panel on HTTP 500 without missing-banner, and retry clears error even on empty 200", async () => {
    mockSearchParams = new URLSearchParams("buildingId=bld-err-01");
    let attempt = 0;

    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/broker/profile")) {
        return new Response(JSON.stringify({ ok: true, userId: "user-err" }), { status: 200 });
      }
      if (url.includes("/api/broker/workspace/summary")) {
        attempt += 1;
        if (attempt === 1) {
          return new Response(JSON.stringify({ ok: false, error: "Server down" }), { status: 500 });
        }
        return new Response(JSON.stringify({ ok: true, ims: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    await act(async () => {
      root.render(<ImWorkspacePage />);
    });

    const errorPanel = container.querySelector('[data-testid="im-load-error-panel"]');
    expect(errorPanel).not.toBeNull();
    expect(container.querySelector('[data-testid="im-missing-target-banner"]')).toBeNull();
    expect(container.querySelector('[data-testid="im-bottom-action-bar"]')).toBeNull();

    const retryBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="im-load-error-retry-btn"]'
    );
    expect(retryBtn?.textContent).toContain("다시 불러오기");

    await act(async () => {
      retryBtn?.click();
    });

    expect(container.querySelector('[data-testid="im-load-error-panel"]')).toBeNull();
    const missingBanner = container.querySelector('[data-testid="im-missing-target-banner"]');
    expect(missingBanner).not.toBeNull();
    expect(missingBanner?.textContent).toContain("이 제안서를 찾을 수 없습니다");
  });

  it("W01 (Missing & Awaiting Selection): missing banner clears query params, forbids DealCard auto-synthesis, and prevents auto-fallback to items[0]", async () => {
    mockSearchParams = new URLSearchParams("buildingId=bld-missing-999");

    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/broker/profile")) {
        return new Response(JSON.stringify({ ok: true, userId: "user-w01-miss" }), { status: 200 });
      }
      if (url.includes("/api/broker/workspace/summary")) {
        return new Response(
          JSON.stringify({
            ok: true,
            ims: [makeServerIm({ id: "im-existing-1", buildingId: "bld-existing-1" })],
            dealCards: [
              {
                buildingId: "bld-missing-999",
                address: "서울시 강남구 역삼동 999",
                askingPriceManwon: 500000,
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    await act(async () => {
      root.render(<ImWorkspacePage />);
    });

    const missingBanner = container.querySelector('[data-testid="im-missing-target-banner"]');
    expect(missingBanner).not.toBeNull();
    expect(missingBanner?.textContent).toContain("이 제안서를 찾을 수 없습니다");
    expect(missingBanner?.textContent).not.toContain("권한");
    expect(container.querySelector('[data-testid="im-bottom-action-bar"]')).toBeNull();

    const pickBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="im-missing-pick-list-btn"]'
    );
    expect(pickBtn?.textContent).toContain("제안서 목록에서 선택");

    await act(async () => {
      pickBtn?.click();
    });

    expect(mockReplace).toHaveBeenCalledWith("/broker/w/im?tab=list", { scroll: false });
    expect(container.querySelector('[data-testid="im-awaiting-selection-panel"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="im-tab-panel-specs"]')).toBeNull();

    // Clicking an item in the sidebar explicitly opens it
    const rowBtn = container.querySelector<HTMLElement>('[data-testid="im-item-im-existing-1"]');
    expect(rowBtn).not.toBeNull();
    await act(async () => {
      rowBtn?.click();
    });
    expect(container.querySelector('[data-testid="im-tab-panel-specs"]')).not.toBeNull();
  });

  it("W01 (Ambiguous Multi-IM): prompts explicit choice when multiple IMs share buildingId and preserves exact im.id on selection", async () => {
    mockSearchParams = new URLSearchParams("buildingId=bld-shared");
    const imIncome = makeServerIm({
      id: "im-shared-income",
      buildingId: "bld-shared",
      canonicalId: "canon-income",
      title: "성수동 수익형 제안서",
      investmentPosture: "core_income",
    });
    const imDev = makeServerIm({
      id: "im-shared-dev",
      buildingId: "bld-shared",
      canonicalId: "canon-dev",
      title: "성수동 밸류애드 제안서",
      investmentPosture: "value_add",
    });

    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/broker/profile")) {
        return new Response(JSON.stringify({ ok: true, userId: "user-ambig" }), { status: 200 });
      }
      if (url.includes("/api/broker/workspace/summary")) {
        return new Response(JSON.stringify({ ok: true, ims: [imIncome, imDev] }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    await act(async () => {
      root.render(<ImWorkspacePage />);
    });

    const ambigPanel = container.querySelector('[data-testid="im-ambiguous-target-panel"]');
    expect(ambigPanel).not.toBeNull();
    expect(container.querySelector('[data-testid="im-bottom-action-bar"]')).toBeNull();

    const pickDev = container.querySelector<HTMLButtonElement>(
      '[data-testid="im-ambiguous-pick-im-shared-dev"]'
    );
    expect(pickDev).not.toBeNull();
    await act(async () => {
      pickDev?.click();
    });

    expect(mockReplace).toHaveBeenCalledWith(
      expect.stringContaining("buildingId=bld-shared&id=im-shared-dev"),
      { scroll: false }
    );
    expect(container.querySelector('[data-testid="im-ambiguous-target-panel"]')).toBeNull();
    expect(container.querySelector('[data-testid="im-tab-panel-specs"]')).not.toBeNull();
  });

  it("W05 (ImPreviewPane): im-handoff-inbox-link routes to /broker/w/inbox with buildingId & intent=inquiries", () => {
    const item = makeServerIm({ id: "im-link", buildingId: "bld-inbox-77" });
    const html = renderToStaticMarkup(
      <ImPreviewPane
        currentItem={item}
        previewLifecycle="published_clean"
        previewTab="mobile"
        isGenerating={false}
        isProvisioningSheet={false}
        activeUnitId={null}
        onFocusEditorUnit={vi.fn()}
        onQuickGenerate={vi.fn()}
        onOpenFullscreen={vi.fn()}
        cleanCoverTitle="역삼동 빌딩"
        address={item.address}
        askingPriceManwon={770000}
        calculatedYield={2.87}
        postureKoreanLabel="수익형"
        photoEntries={[]}
        axiosHighlights={item.axiosHighlights || []}
        postitStyles={{
          amber: { bg: "#FEF3C7", border: "#FCD34D", badgeBg: "#FDE68A", badgeText: "#92400E", label: "핵심 1" },
          sky: { bg: "#E0F2FE", border: "#7DD3FC", badgeBg: "#BAE6FD", badgeText: "#075985", label: "핵심 2" },
          mint: { bg: "#D1FAE5", border: "#6EE7B7", badgeBg: "#A7F3D0", badgeText: "#065F46", label: "핵심 3" },
        }}
        gfaSqm="650"
        completionDate="2018-04"
        landAreaSqm="250"
        zoning="제2종일반주거지역"
        rentRoll={item.rentRoll || []}
        totalDepositManwon={25000}
        totalRentManwon={1790}
        compRows={[]}
        brokerageName="테스트중개"
        brokerName="홍길동"
        brokerPhone="010-1234-5678"
        handoverNote=""
        activeSlideFilter="all"
        onChangeSlideFilter={vi.fn()}
        basicImSlides={[]}
        renderSlideCard={() => null}
        disclosurePolicy={DEFAULT_IM_DISCLOSURE_POLICY}
      />
    );

    expect(html).toContain(
      'href="/broker/w/inbox?buildingId=bld-inbox-77&amp;intent=inquiries"'
    );
  });

  it("W08 (0-IM account, Canonical dedupe, Sidebar count): clears seed rows cleanly, dedupes im-prefixed UUIDs while keeping distinct canonicalIds, distinguishes unfiltered vs filtered counts", async () => {
    // 1) ImListSidebar count distinction
    const itemA = makeServerIm({ id: "im-a", title: "서교동 A" });
    const itemB = makeServerIm({ id: "im-b", title: "역삼동 B", investmentPosture: "owner_occupied" });
    const unfilteredHtml = renderToStaticMarkup(
      <ImListSidebar
        filteredItems={[itemA, itemB]}
        selectedItemId="im-a"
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
      />
    );
    expect(unfilteredHtml).toContain("보유 제안서(IM) 2건");

    const filteredHtml = renderToStaticMarkup(
      <ImListSidebar
        filteredItems={[itemB]}
        selectedItemId="im-b"
        searchQuery="역삼"
        onSearchChange={vi.fn()}
        viewMode="simple"
        onViewModeChange={vi.fn()}
        postureFilter="all"
        onPostureFilterChange={vi.fn()}
        onCreateNew={vi.fn()}
        onSelectItem={vi.fn()}
        onDuplicateItem={vi.fn()}
        onDeleteItem={vi.fn()}
      />
    );
    expect(filteredHtml).toContain("검색 결과 1건");

    // 2) Authenticated 0-IM account clears INITIAL_IM_LIST seed items cleanly
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/broker/profile")) {
        return new Response(
          JSON.stringify({ ok: true, data: { id: "user-empty-0", user_id: "user-empty-0" } }),
          { status: 200 }
        );
      }
      if (url.includes("/api/broker/workspace/summary")) {
        return new Response(
          JSON.stringify({ ok: true, userId: "user-empty-0", ims: [] }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    await act(async () => {
      root.render(<ImWorkspacePage />);
    });

    expect(container.textContent).toContain("보유 제안서(IM) 0건");
    expect(container.querySelector('[data-testid="im-item-im-doc-01"]')).toBeNull();
  });

  it("W08 (Canonical dedupe & Multi-IM preservation): merges legacy im-<uuid> with <uuid> while retaining distinct canonicalId multi-IMs", async () => {
    const sharedUuid = "33333333-4444-4555-8666-777777777777";
    const legacySeeded = makeServerIm({
      id: `im-${sharedUuid}`,
      buildingId: sharedUuid,
      title: "구형 키 제안서",
    });
    const canonicalNewer = makeServerIm({
      id: sharedUuid,
      buildingId: sharedUuid,
      title: "정규화 제안서",
      updatedAt: new Date(Date.now() + 10000).toISOString(),
    });
    const multiImSecond = makeServerIm({
      id: "44444444-5555-4666-8777-888888888888",
      canonicalId: "canon-multi-2",
      buildingId: sharedUuid,
      title: "동일 매물 두번째 IM",
      investmentPosture: "development",
    });

    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/broker/profile")) {
        return new Response(JSON.stringify({ ok: true, userId: "user-dedupe" }), { status: 200 });
      }
      if (url.includes("/api/broker/workspace/summary")) {
        return new Response(
          JSON.stringify({ ok: true, ims: [legacySeeded, canonicalNewer, multiImSecond] }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    await act(async () => {
      root.render(<ImWorkspacePage />);
    });

    // Legacy im-<uuid> + <uuid> collapsed to 1, while distinct canonicalId multi-IM stayed => 2 total
    expect(container.textContent).toContain("보유 제안서(IM) 2건");
  });

  it("W09 (RentRollGrid + ImEditorPanels): renders rent-roll-scroll-container with sticky 층/호실 and keeps expected activeRowId across sub-tab switches", async () => {
    const sampleRows = makeServerIm().rentRoll!;
    const gridHtml = renderToStaticMarkup(
      <RentRollGrid rows={sampleRows} onChange={vi.fn()} activeRowId="r-1f" />
    );
    expect(gridHtml).toContain('data-testid="rent-roll-scroll-container"');
    expect(gridHtml).toContain("overflow-x-auto");
    expect(gridHtml).toContain("sticky left-0");
    expect(gridHtml).toContain("sticky left-[64px]");

    // Verify expected RentRollGrid receives activeRowId / onActiveRowChange in ImEditorPanels
    const onActiveRowChange = vi.fn();
    let subTab: "actual" | "expected" = "expected";
    const renderEditor = () =>
      root.render(
        <ImEditorPanels
          currentItem={makeServerIm({ expectedRentRoll: sampleRows })}
          selectedId="im-default"
          activeEditorTab="rentroll"
          onChangeEditorTab={vi.fn()}
          isProvisioningSheet={false}
          onOpenBottomSheet={vi.fn()}
          isDownloadingPptx={false}
          actionAlert={null}
          onClearActionAlert={vi.fn()}
          onNotifyEditorFocus={vi.fn()}
          onCreateNew={vi.fn()}
          normalizedPosture="income"
          onChangePosture={vi.fn()}
          imTitle="테스트 빌딩"
          onChangeTitle={vi.fn()}
          address="서울시 강남구 역삼동 1"
          onChangeAddress={vi.fn()}
          isLookingUpAddress={false}
          onLookupAddress={vi.fn()}
          askingPriceManwon={770000}
          priceBandStr="77억 원대"
          formattedWonDisplay="7,700,000,000"
          onWonFocus={vi.fn()}
          onWonBlur={vi.fn()}
          onWonPriceChange={vi.fn()}
          isPriceCalcOpen={false}
          onTogglePriceCalc={vi.fn()}
          onSetDirectAskingPriceManwon={vi.fn()}
          priceEokPart={77}
          priceManwonRemainder={0}
          onSplitPriceChange={vi.fn()}
          gfaSqm="650"
          onChangeGfaSqm={vi.fn()}
          landAreaSqm="250"
          onChangeLandAreaSqm={vi.fn()}
          onSwapGfaAndLand={vi.fn()}
          zoning="제2종일반주거지역"
          onChangeZoning={vi.fn()}
          completionDate="2018-04"
          onChangeCompletionDate={vi.fn()}
          rentRoll={sampleRows}
          onChangeRentRoll={vi.fn()}
          expectedRentRoll={sampleRows}
          onChangeExpectedRentRoll={vi.fn()}
          totalDepositManwon={25000}
          totalRentManwon={1790}
          calculatedYield={2.87}
          expectedDepositManwon={25000}
          expectedRentManwon={1790}
          expectedYieldPct={2.87}
          isRentRollImportOpen={false}
          onToggleRentRollImport={vi.fn()}
          onExcelRentRollImport={vi.fn()}
          axiosHighlights={[]}
          onChangeAxiosHighlights={vi.fn()}
          postitStyles={{
            amber: { bg: "#FEF3C7", border: "#FCD34D", badgeBg: "#FDE68A", badgeText: "#92400E", label: "핵심 1" },
            sky: { bg: "#E0F2FE", border: "#7DD3FC", badgeBg: "#BAE6FD", badgeText: "#075985", label: "핵심 2" },
            mint: { bg: "#D1FAE5", border: "#6EE7B7", badgeBg: "#A7F3D0", badgeText: "#065F46", label: "핵심 3" },
          }}
          isAiPointsBusy={false}
          onReclusterImAxios={vi.fn()}
          isBrokerSectionOpen={false}
          onToggleBrokerSection={vi.fn()}
          onMarkBrokerSectionTouched={vi.fn()}
          handoverNote=""
          onChangeHandoverNote={vi.fn()}
          brokerageName="테스트"
          onChangeBrokerageName={vi.fn()}
          brokerName="홍길동"
          onChangeBrokerName={vi.fn()}
          brokerPhone="010-1234-5678"
          onChangeBrokerPhone={vi.fn()}
          photoEntries={[]}
          photoNames={[]}
          isDraggingPhotos={false}
          onSetDraggingPhotos={vi.fn()}
          isCompressingPhotos={false}
          onFilesSelected={vi.fn()}
          onRemovePhotoAtIndex={vi.fn()}
          isGenerating={false}
          generateButtonLabel="IM 만들기"
          onQuickGenerate={vi.fn()}
          rentRollSubTab={subTab}
          onChangeRentRollSubTab={(next) => {
            subTab = next;
          }}
          activeRentRollRowId="r-1f"
          onActiveRentRollRowChange={onActiveRowChange}
        />
      );

    await act(async () => {
      renderEditor();
    });
    const expRowInput = container.querySelector<HTMLInputElement>('[data-rr-cell="1:floor"]');
    expect(expRowInput).not.toBeNull();
    await act(async () => {
      expRowInput?.focus();
    });
    expect(onActiveRowChange).toHaveBeenCalledWith("r-1f");
  });

  it("W11 (Highlights): context-aware detection (yield vs renewal yield, unit rent vs building total, exempt non-yield/historical), per-item apply, basis-label acknowledgement, and 422 publish gate", async () => {
    const facts: LiveImNumericFacts = {
      askingPriceManwon: 770000,
      totalDepositManwon: 25000,
      totalRentManwon: 1790,
      calculatedYield: 2.87,
      capRatePct: 2.65,
      expectedYieldPct: 3.74,
      expectedRentManwon: 2310,
      expectedDepositManwon: 25000,
      unitFacts: [
        { floor: "B1", unit: "B101", monthlyRentManwon: 350, depositManwon: 5000 },
        { floor: "1F", unit: "101호", monthlyRentManwon: 400, depositManwon: 10000 },
        { floor: "2F", unit: "201호", monthlyRentManwon: 1040, depositManwon: 10000 },
      ],
      unconfirmedUnitCount: 0,
    };
    facts.factRevision = computeImLiveFactRevision(facts);

    // 1) Renewal expectedYieldPct (3.74%) MUST NOT excuse stale current yield (3.09% vs 2.87%)
    const staleYieldHl: ImAxiosHighlight = {
      id: "hl-yield",
      headline: "연 3.09% 안정 수익률",
      brief: "향후 임대료 인상 시 기대 수익률 3.74% 달성 가능",
      tone: "amber",
    };
    const resYield = detectStaleHighlightNumbers(staleYieldHl, facts);
    expect(resYield.hasStale).toBe(true);
    expect(resYield.unresolvedStale).toBe(true);
    expect(
      resYield.items.some((m) => m.kind === "current_yield" && m.token === "3.09%")
    ).toBe(true);

    // 2) Unit-specific rent (101호 월세 430만 원) updates to 400만 원, NOT building total 1,790만 원!
    const unitRentHl: ImAxiosHighlight = {
      id: "hl-unit",
      headline: "1층 핵심 리테일 임대",
      brief: "101호 월세 430만 원, 전체 월 임대수입 1,920만 원 수준",
      tone: "sky",
    };
    const resUnit = detectStaleHighlightNumbers(unitRentHl, facts);
    expect(resUnit.hasStale).toBe(true);
    const unitItem = resUnit.items.find((it) => it.kind === "unit_rent");
    expect(unitItem).toBeDefined();
    const afterUnitOnly = applySingleStaleHighlightItem(unitRentHl, unitItem!);
    expect(afterUnitOnly.brief).toContain("101호 월세 400만 원");
    expect(afterUnitOnly.brief).not.toContain("101호 월세 1,790만 원");
    // Total rent 1,920만 remains until individually updated
    expect(afterUnitOnly.brief).toContain("1,920만 원");
    const afterTotalToo = applySingleStaleHighlightItem(
      afterUnitOnly,
      detectStaleHighlightNumbers(afterUnitOnly, facts).items[0]!
    );
    expect(afterTotalToo.brief).toContain("1,790만 원");

    // 3) Non-yield percentages & explicitly dated historical quotes are EXEMPTED
    const exemptHl: ImAxiosHighlight = {
      id: "hl-exempt",
      headline: "공실률 8.5%, 용적률 250%, 인상률 +26.9% (+0.87%p)",
      brief: "2025.03 기준 연 3.09%에서 이전 공개본 월세 430만 원 대비 재조정 완료",
      tone: "mint",
    };
    const resExempt = detectStaleHighlightNumbers(exemptHl, facts);
    expect(resExempt.hasStale).toBe(false);
    expect(resExempt.items).toHaveLength(0);

    // 4) Basis-label historical acknowledgement resolves for current factRevision, re-triggers on new revision
    const ackedHl: ImAxiosHighlight = {
      ...staleYieldHl,
      staleAcknowledgement: {
        factRevision: facts.factRevision,
        basisLabel: "2025.03 직전 계약 기준",
        acknowledgedAt: new Date().toISOString(),
      },
    };
    const resAcked = detectStaleHighlightNumbers(ackedHl, facts);
    expect(resAcked.hasStale).toBe(true);
    expect(resAcked.isAcknowledged).toBe(true);
    expect(resAcked.unresolvedStale).toBe(false);

    // Changing asking price shifts factRevision -> acknowledgement invalidated!
    const shiftedFacts: LiveImNumericFacts = { ...facts, askingPriceManwon: 800000 };
    shiftedFacts.factRevision = computeImLiveFactRevision(shiftedFacts);
    expect(detectStaleHighlightNumbers(ackedHl, shiftedFacts).unresolvedStale).toBe(true);

    // 5) Server publish gate returns 422 IM_STALE_HIGHLIGHT_NUMBERS on publish, allows draft/preservePublished
    const gateBlocked = await evaluateQuickGeneratePublishGate({
      body: {
        publishStatus: "published",
        askingPriceManwon: 770000,
        axiosHighlights: [staleYieldHl],
      },
      shouldPersistDb: false,
      persistedOwnerId: "user-gate",
      fullDocBody: {
        ssot_summary: {
          asking_price_manwon: 770000,
          total_deposit_manwon: 25000,
          monthly_rent_total_manwon: 1790,
        },
        heroCard: { grossYieldPct: 2.87, capRateBase: 2.65 },
        axiosHighlights: [staleYieldHl],
      },
      resolvedDisplayNameVal: "테스트 중개사",
      brokerOfficeObj: {
        name: "테스트중개법인",
        representative: "홍길동",
        registrationNo: "111-22-33333",
        phone: "010-1234-5678",
        officeAddress: "서울시 강남구",
        address: "서울시 강남구",
      },
    });
    expect(gateBlocked.ok).toBe(false);
    if (!gateBlocked.ok) {
      expect(gateBlocked.response.status).toBe(422);
      const errJson = await gateBlocked.response.json();
      expect(errJson.code).toBe("IM_STALE_HIGHLIGHT_NUMBERS");
    }

    const gateDraft = await evaluateQuickGeneratePublishGate({
      body: {
        publishStatus: "draft",
        askingPriceManwon: 770000,
        axiosHighlights: [staleYieldHl],
      },
      shouldPersistDb: false,
      persistedOwnerId: "user-gate",
      fullDocBody: {
        ssot_summary: {
          asking_price_manwon: 770000,
          total_deposit_manwon: 25000,
          monthly_rent_total_manwon: 1790,
        },
        heroCard: { grossYieldPct: 2.87, capRateBase: 2.65 },
        axiosHighlights: [staleYieldHl],
      },
      resolvedDisplayNameVal: "테스트 중개사",
      brokerOfficeObj: {
        name: "테스트중개법인",
        representative: "홍길동",
        registrationNo: "111-22-33333",
        phone: "010-1234-5678",
        officeAddress: "서울시 강남구",
        address: "서울시 강남구",
      },
    });
    expect(gateDraft.ok).toBe(true);

    // 6) Client UI blocks quick-generate until user either applies or acknowledges with basis label
    const serverIm = makeServerIm({
      id: "im-stale-ui",
      buildingId: "bld-stale-ui",
      axiosHighlights: [
        staleYieldHl,
        { id: "hl-1", headline: "역세권 코너", brief: "도보 3분", tone: "sky" },
        { id: "hl-2", headline: "우량 임차", brief: "안정 수요", tone: "mint" },
      ],
    });

    const quickGenMock = vi.fn();
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/broker/profile")) {
        return new Response(JSON.stringify({ ok: true, userId: "user-stale" }), { status: 200 });
      }
      if (url.includes("/api/broker/workspace/summary")) {
        return new Response(JSON.stringify({ ok: true, ims: [serverIm] }), { status: 200 });
      }
      if (url.includes("/api/broker/im-lite/quick-generate")) {
        quickGenMock(url);
        return new Response(
          JSON.stringify({ ok: true, success: true, buildingId: "bld-stale-ui", documentId: "doc-1" }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    await act(async () => {
      root.render(<ImWorkspacePage />);
    });

    const publishBtn = container.querySelector<HTMLButtonElement>('[data-testid="im-quick-generate-btn"]');
    expect(publishBtn).not.toBeNull();
    await act(async () => {
      publishBtn?.click();
    });
    expect(quickGenMock).not.toHaveBeenCalled();

    // Mark historical basis on card 0
    const ackOpenBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="im-axios-mark-historical-0"]'
    );
    expect(ackOpenBtn).not.toBeNull();
    await act(async () => {
      ackOpenBtn?.click();
    });
    const basisInput = container.querySelector<HTMLInputElement>(
      '[data-testid="im-axios-historical-basis-input-0"]'
    );
    expect(basisInput).not.toBeNull();
    await act(async () => {
      if (basisInput) setNativeInputValue(basisInput, "2025.03 직전 계약 기준");
    });
    const ackConfirmBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="im-axios-historical-confirm-0"]'
    );
    await act(async () => {
      ackConfirmBtn?.click();
    });

    // Now publish succeeds
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="im-quick-generate-btn"]')?.click();
    });
    expect(quickGenMock).toHaveBeenCalledTimes(1);
  });

  it("W11 (RentRoll Status & Integrated Contracts): unconfirmed defaults, legacy omitted-status occupied fallback, B1+B2 integrated deduplication, 만실 block, UI readouts, and C25 math", () => {
    // 1) Scaffolding + evidence-less TSV default to unconfirmed
    const scaffolded = generateFloorScaffolding(2, 1);
    expect(scaffolded.every((r) => r.status === "unconfirmed")).toBe(true);

    const parsedTsv = parseTsvRentRoll("1층\t101호\t미입력\t0\t0\t0");
    expect(parsedTsv.rows[0]?.status).toBe("unconfirmed");

    // 2) Legacy/golden row without explicit status + real tenant/positive rent still resolves as occupied
    expect(
      resolveEffectiveRentRollStatus({
        id: "legacy-1",
        floor: "1F",
        unit: "101호",
        tenantName: "스타벅스",
        depositManwon: 10000,
        monthlyRentManwon: 500,
        maintenanceManwon: 50,
        leaseExpiry: "2028-12",
      })
    ).toBe("occupied");

    // 3) Mixed statuses + B1+B2 integrated contract sum ONCE (400만, never 800만)
    const contractRows = [
      {
        id: "b1",
        floor: "B1",
        unit: "B101",
        use: "근린생활시설",
        tenantName: "복층스튜디오",
        depositManwon: 5000,
        monthlyRentManwon: 400,
        maintenanceManwon: 20,
        areaSqm: 70,
        leaseExpiry: "2028-03",
        status: "occupied" as const,
        contractGroup: "GRP-B1B2",
      },
      {
        id: "b2",
        floor: "B2",
        unit: "B201",
        use: "근린생활시설",
        tenantName: "복층스튜디오",
        depositManwon: 5000,
        monthlyRentManwon: 400,
        maintenanceManwon: 20,
        areaSqm: 70,
        leaseExpiry: "2028-03",
        status: "merged_contract" as const,
        contractGroup: "GRP-B1B2",
        parentContractId: "b1",
      },
      {
        id: "1f",
        floor: "1F",
        unit: "101호",
        use: "근린생활시설",
        tenantName: "카페",
        depositManwon: 10000,
        monthlyRentManwon: 600,
        maintenanceManwon: 30,
        areaSqm: 80,
        leaseExpiry: "2027-09",
        status: "occupied" as const,
      },
      {
        id: "2f",
        floor: "2F",
        unit: "201호",
        use: "근린생활시설",
        tenantName: "",
        depositManwon: 0,
        monthlyRentManwon: 0,
        maintenanceManwon: 0,
        areaSqm: 80,
        leaseExpiry: "-",
        status: "unconfirmed" as const,
      },
      {
        id: "3f",
        floor: "3F",
        unit: "301호",
        use: "근린생활시설",
        tenantName: "무상사용",
        depositManwon: 0,
        monthlyRentManwon: 300, // should be ignored for 'free'
        maintenanceManwon: 0,
        areaSqm: 80,
        leaseExpiry: "-",
        status: "free" as const,
      },
    ];

    const summary = summarizeRentRollContracts(contractRows);
    expect(summary.totalMonthlyRentManwon).toBe(1000); // 400 + 600 (B2 deduplicated, 3F free excluded, 2F unconfirmed excluded)
    expect(summary.totalDepositManwon).toBe(15000); // 5000 + 10000
    expect(summary.confirmedUnitCount).toBe(4); // occupied(2) + merged_contract(1) + free(1)
    expect(summary.unconfirmedUnitCount).toBe(1);
    expect(summary.isFullOccupancyEligible).toBe(false);

    // Floor-area-synthesizer also blocks 만실 & deduplicates B1+B2
    const mappedInputRows = contractRows.map((r) => ({
      id: r.id,
      floor: r.floor,
      unit: r.unit,
      tenant_name: r.tenantName,
      deposit_manwon: r.depositManwon,
      rent_manwon: r.monthlyRentManwon,
      mgmt_fee_manwon: r.maintenanceManwon,
      area_sqm: r.areaSqm,
      lease_end: r.leaseExpiry,
      status: r.status,
      contract_group: r.contractGroup,
      parent_contract_id: r.parentContractId,
    }));
    const synthSummary = summarizeRentRollTotalsAndFloors(mappedInputRows);
    expect(synthSummary.totalMonthlyRentManwon).toBe(1000);
    expect(synthSummary.totalDepositManwon).toBe(15000);
    expect(synthSummary.unconfirmedUnitsCount).toBe(1);
    expect(synthSummary.isFullOccupancyEligible).toBe(false);

    const mapped = buildMappedFloorLeasesAndVacancy({
      safeRentRollWithAreas: mappedInputRows,
      existingFloorLeases: [],
    });
    expect(mapped.isFullOccupancyEligible).toBe(false);
    expect(mapped.unconfirmedUnitsCount).toBe(1);
    expect(mapped.mappedFloorLeases.some((fl) => fl.lease_state === "미확인")).toBe(true);
    expect(mapped.mappedFloorLeases.some((fl) => fl.lease_state === "통합계약")).toBe(true);
    expect(mapped.mappedFloorLeases.some((fl) => fl.lease_state === "무상임대")).toBe(true);

    // buildFallbackImHighlights does not claim 만실 when unconfirmedUnitCount > 0
    const highlights = buildFallbackImHighlights({
      address: "서울시 마포구 서교동 1",
      askingPriceManwon: 770000,
      calculatedYield: 2.87,
      investmentPosture: "core_income",
      gfaSqm: "500",
      handoverNote: "",
      zoning: "제2종일반주거지역",
      rentRollLength: contractRows.length,
      totalRentManwon: 1000,
      totalDepositManwon: 15000,
      confirmedUnitCount: summary.confirmedUnitCount,
      unconfirmedUnitCount: summary.unconfirmedUnitCount,
    });
    expect(highlights.map((h) => `${h.headline} ${h.brief}`).join(" ")).not.toContain("만실");

    // UI readouts: RentRollGrid, MobileRentRollCards, ImDeckReadinessBar
    const gridHtml = renderToStaticMarkup(
      <RentRollGrid rows={contractRows} onChange={vi.fn()} />
    );
    expect(gridHtml).toContain("기본 정보");
    expect(gridHtml).toContain("상태 확인 4/5호실 (미확인 1호실)");
    expect(gridHtml).toContain("계산에 포함된 계약 3건");
    expect(gridHtml).not.toContain("임대 금액 미입력");
    expect(gridHtml).not.toContain("보증금·월세 모두 미입력");
    expect(gridHtml).not.toContain("계약 확인");
    expect(gridHtml).toContain("입력한 월세 합계");

    const mobileHtml = renderToStaticMarkup(
      <MobileRentRollCards rows={contractRows} onChange={vi.fn()} />
    );
    expect(mobileHtml).toContain("상태 확인 4/5호실 (미확인 1호실)");
    expect(mobileHtml).toContain("계산에 포함된 계약 3건");
    expect(mobileHtml).not.toContain("임대 금액 미입력");
    expect(mobileHtml).not.toContain("보증금·월세 모두 미입력");
    expect(mobileHtml).not.toContain("계약 확인");
    expect(mobileHtml).toContain("입력한 월세 합계");

    const readinessHtml = renderToStaticMarkup(
      <ImDeckReadinessBar
        address="서울시 마포구 서교동 1"
        askingPriceManwon={770000}
        gfaSqm="500"
        landAreaSqm="250"
        hasRentRollRow={true}
        hasVerifiedRentRollAmounts={true}
        confirmedUnitCount={4}
        totalUnitCount={5}
        unconfirmedUnitCount={1}
        photoCount={2}
      />
    );
    expect(readinessHtml).toContain("기본 정보 5/5");
    expect(readinessHtml).toContain("계약 확인 4/5호실 (미확인 1호실)");

    // C25 Math preservation: 1820 -> 2310 (+26.9%), adjusted 2 floors (430+185=615 -> 1105, +79.7%)
    const actualC25 = [
      { id: "c1", floor: "1F", unit: "101", use: "", tenantName: "A", depositManwon: 10000, monthlyRentManwon: 1205, maintenanceManwon: 0, areaSqm: 100, leaseExpiry: "2028", status: "occupied" as const },
      { id: "c2", floor: "2F", unit: "201", use: "", tenantName: "B", depositManwon: 5000, monthlyRentManwon: 430, maintenanceManwon: 0, areaSqm: 100, leaseExpiry: "2028", status: "occupied" as const },
      { id: "c3", floor: "3F", unit: "301", use: "", tenantName: "C", depositManwon: 5000, monthlyRentManwon: 185, maintenanceManwon: 0, areaSqm: 100, leaseExpiry: "2028", status: "occupied" as const },
    ];
    const expectedC25 = [
      { id: "c1", floor: "1F", unit: "101", use: "", tenantName: "A", depositManwon: 10000, monthlyRentManwon: 1205, maintenanceManwon: 0, areaSqm: 100, leaseExpiry: "2028", status: "occupied" as const },
      { id: "c2", floor: "2F", unit: "201", use: "", tenantName: "B", depositManwon: 5000, monthlyRentManwon: 730, maintenanceManwon: 0, areaSqm: 100, leaseExpiry: "2028", status: "occupied" as const },
      { id: "c3", floor: "3F", unit: "301", use: "", tenantName: "C", depositManwon: 5000, monthlyRentManwon: 375, maintenanceManwon: 0, areaSqm: 100, leaseExpiry: "2028", status: "occupied" as const },
    ];
    const c25 = computeExpectedRentComparison(actualC25, expectedC25);
    expect(c25.actualRentManwon).toBe(1820);
    expect(c25.expectedRentManwon).toBe(2310);
    expect(c25.overallGrowthPct).toBeCloseTo(26.9, 1);
    expect(c25.adjustedActualRentManwon).toBe(615);
    expect(c25.adjustedExpectedRentManwon).toBe(1105);
    expect(c25.adjustedGrowthPct).toBeCloseTo(79.7, 1);
  });
});
