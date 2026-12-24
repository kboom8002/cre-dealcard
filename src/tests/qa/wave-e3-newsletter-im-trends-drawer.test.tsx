// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import {
  ContextualMarketTrendsDrawer,
  resolveTrendRegionKeyFromText,
  type ContextualTrendInsertPayload,
} from "@/components/workspace/ContextualMarketTrendsDrawer";
import {
  WORKSPACE_COLLAPSE_LEFT_RAIL_EVENT,
  WORKSPACE_LEFT_RAIL_EXPANDED_EVENT,
} from "@/components/workspace/WorkspaceShell";
import { ImEditorHeaderActions } from "@/app/(broker)/broker/w/im/_components/ImEditorHeaderActions";
import { ImBottomActionBar } from "@/app/(broker)/broker/w/im/_components/ImBottomActionBar";
import { ImEditorPanels } from "@/app/(broker)/broker/w/im/_components/ImEditorPanels";
import MagazineEditorPage from "@/app/(broker)/broker/magazine-editor/page";
import type { CompactRegionalFactSheet } from "@/domain/trends/analysis-engine";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
  usePathname: () => "/broker/w/im",
  useSearchParams: () => new URLSearchParams(""),
}));

const MOCK_FACT_SHEET: CompactRegionalFactSheet = {
  regionKey: "gbd",
  regionLabel: "강남·서초",
  asOf: "2026-12-24T00:00:00.000Z",
  synthetic: false,
  items: [
    {
      topicKey: "tx_volume",
      label: "실거래 동향",
      headline: "강남·서초 최근 30일 14건 거래",
      primaryMetric: "14건",
      deltaText: "+2건",
      periodLabel: "최근 30일",
      asOf: "2026-12-24T00:00:00.000Z",
      availabilityState: "available",
      factLine: "최근 30일 강남·서초 일반건물 14건이 거래되었습니다.",
    },
    {
      topicKey: "price_per_pyeong",
      label: "평당가",
      headline: "토지 평당 1.42억 원",
      primaryMetric: "1.42억/평",
      deltaText: "+3.1%",
      periodLabel: "최근 30일",
      asOf: "2026-12-24T00:00:00.000Z",
      availabilityState: "available",
      factLine: "중위 토지 평당가는 1.42억 원으로 집계되었습니다.",
    },
    {
      topicKey: "interest_rate",
      label: "금리",
      headline: "한국은행 기준금리",
      primaryMetric: "3.00%",
      deltaText: "보합",
      periodLabel: "2026.12",
      asOf: "2026-12-24T00:00:00.000Z",
      availabilityState: "available",
      factLine: "한국은행 기준금리는 3.00%입니다.",
    },
    {
      topicKey: "vacancy",
      label: "공실",
      headline: "권역 공실률",
      primaryMetric: "자료 없음",
      deltaText: "",
      periodLabel: "2026.Q4",
      asOf: "2026-12-24T00:00:00.000Z",
      availabilityState: "no_data",
      factLine: "",
    },
  ],
};

function makeImPanelsProps(overrides: Record<string, unknown> = {}) {
  return {
    currentItem: {
      id: "im-test-1",
      buildingId: "bld-test-1",
      title: "역삼동 823 빌딩",
      address: "서울 강남구 역삼동 823",
      status: "draft" as const,
      versionLabel: "작성 중",
      updatedAt: "2026-12-24T00:00:00.000Z",
      isDirty: false,
      hasUnpublishedEdits: false,
      isSample: false,
      posture: "income",
    },
    selectedId: "im-test-1",
    activeEditorTab: "specs" as const,
    onChangeEditorTab: vi.fn(),
    isProvisioningSheet: false,
    onOpenBottomSheet: vi.fn(),
    isDownloadingPptx: false,
    actionAlert: null,
    onClearActionAlert: vi.fn(),
    onNotifyEditorFocus: vi.fn(),
    onCreateNew: vi.fn(),
    normalizedPosture: "income",
    onChangePosture: vi.fn(),
    imTitle: "역삼동 823 빌딩",
    onChangeTitle: vi.fn(),
    address: "서울 강남구 역삼동 823",
    onChangeAddress: vi.fn(),
    isLookingUpAddress: false,
    onLookupAddress: vi.fn(),
    askingPriceManwon: 950000,
    priceBandStr: "90억대",
    formattedWonDisplay: "9,500,000,000",
    onWonFocus: vi.fn(),
    onWonBlur: vi.fn(),
    onWonPriceChange: vi.fn(),
    isPriceCalcOpen: false,
    onTogglePriceCalc: vi.fn(),
    onSetDirectAskingPriceManwon: vi.fn(),
    priceEokPart: 95,
    priceManwonRemainder: 0,
    onSplitPriceChange: vi.fn(),
    gfaSqm: "1200",
    onChangeGfaSqm: vi.fn(),
    landAreaSqm: "400",
    onChangeLandAreaSqm: vi.fn(),
    onSwapGfaAndLand: vi.fn(),
    zoning: "제2종일반주거지역",
    onChangeZoning: vi.fn(),
    completionDate: "2018-05",
    onChangeCompletionDate: vi.fn(),
    rentRoll: [
      {
        id: "r1",
        floor: "1F",
        tenantName: "카페",
        depositManwon: 5000,
        monthlyRentManwon: 450,
        status: "occupied" as const,
      },
      {
        id: "r2",
        floor: "2F",
        tenantName: "사무실",
        depositManwon: 5000,
        monthlyRentManwon: 1400,
        status: "occupied" as const,
      },
    ],
    onChangeRentRoll: vi.fn(),
    totalDepositManwon: 10000,
    totalRentManwon: 1850,
    calculatedYield: 2.34,
    isRentRollImportOpen: false,
    onToggleRentRollImport: vi.fn(),
    onExcelRentRollImport: vi.fn(),
    axiosHighlights: [
      { id: "h1", tone: "amber" as const, headline: "역세권 코너", brief: "도보 3분", bullets: [] },
      { id: "h2", tone: "sky" as const, headline: "안정 임대", brief: "만실", bullets: [] },
      { id: "h3", tone: "mint" as const, headline: "", brief: "", bullets: [] },
    ],
    onChangeAxiosHighlights: vi.fn(),
    postitStyles: {
      amber: { bg: "bg-amber-50", border: "border-amber-200", badge: "bg-amber-100 text-amber-900" },
      sky: { bg: "bg-sky-50", border: "border-sky-200", badge: "bg-sky-100 text-sky-900" },
      mint: { bg: "bg-emerald-50", border: "border-emerald-200", badge: "bg-emerald-100 text-emerald-900" },
    },
    isAiPointsBusy: false,
    onReclusterImAxios: vi.fn(),
    isBrokerSectionOpen: false,
    onToggleBrokerSection: vi.fn(),
    onMarkBrokerSectionTouched: vi.fn(),
    handoverNote: "",
    onChangeHandoverNote: vi.fn(),
    brokerageName: "테스트중개",
    onChangeBrokerageName: vi.fn(),
    brokerName: "홍길동",
    onChangeBrokerName: vi.fn(),
    brokerPhone: "02-555-1234",
    onChangeBrokerPhone: vi.fn(),
    photoEntries: [
      { id: "p1", name: "front.jpg", url: "https://example.com/front.jpg", category: "exterior" as const },
    ],
    photoNames: ["front.jpg"],
    isDraggingPhotos: false,
    onSetDraggingPhotos: vi.fn(),
    isCompressingPhotos: false,
    onFilesSelected: vi.fn(),
    onRemovePhotoAtIndex: vi.fn(),
    isGenerating: false,
    generateButtonLabel: "다시 올리기",
    onQuickGenerate: vi.fn(),
    ...overrides,
  };
}

describe("Wave E3: Contextual Market Trends Drawer + IM 4-Line Accordion + Copy", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          ok: true,
          compactFactSheet: MOCK_FACT_SHEET,
        }),
      })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("1. resolveTrendRegionKeyFromText maps all 8 canonical regions cleanly", () => {
    expect(resolveTrendRegionKeyFromText("서울 강남구 역삼동")).toBe("gbd");
    expect(resolveTrendRegionKeyFromText("성동구 성수동2가")).toBe("seongsu");
    expect(resolveTrendRegionKeyFromText("영등포구 여의도동")).toBe("ybd");
    expect(resolveTrendRegionKeyFromText("마포구 서교동")).toBe("mapo");
    expect(resolveTrendRegionKeyFromText("송파구 잠실동")).toBe("songpa");
    expect(resolveTrendRegionKeyFromText("성남시 분당구 판교역로")).toBe("bundang");
    expect(resolveTrendRegionKeyFromText("중구 을지로2가")).toBe("cbd");
    expect(resolveTrendRegionKeyFromText("서울 전체")).toBe("seoul_all");
    expect(resolveTrendRegionKeyFromText("")).toBe("gbd");
  });

  it("2. ContextualMarketTrendsDrawer renders 4 cards, disables no_data, emits Claim-IR payload, and handles undo", async () => {
    const onInsertFact = vi.fn<(p: ContextualTrendInsertPayload) => void>();
    const onUndo = vi.fn();
    const onClose = vi.fn();
    const collapseListener = vi.fn();
    window.addEventListener(WORKSPACE_COLLAPSE_LEFT_RAIL_EVENT, collapseListener);

    render(
      <ContextualMarketTrendsDrawer
        open={true}
        onClose={onClose}
        contextHintText="성동구 성수동"
        workspace="im"
        onInsertFact={onInsertFact}
        onUndoLastInsert={onUndo}
        lastInsertedLabel="실거래 동향"
      />,
    );

    expect(collapseListener).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(screen.getByTestId("trends-drawer-card-tx_volume")).toBeTruthy();
    });

    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining("/api/broker/trends?region=seongsu"),
      expect.any(Object),
    );

    // Honest no_data badge and disabled insert button
    expect(screen.getByTestId("trends-drawer-nodata-vacancy").textContent).toContain("자료 없음");
    const vacancyInsertBtn = screen.getByTestId("trends-drawer-insert-vacancy") as HTMLButtonElement;
    expect(vacancyInsertBtn.disabled).toBe(true);

    // 1-tap insert emits Claim-IR metadata
    fireEvent.click(screen.getByTestId("trends-drawer-insert-tx_volume"));
    expect(onInsertFact).toHaveBeenCalledTimes(1);
    const inserted = onInsertFact.mock.calls[0][0];
    expect(inserted.asOf).toBe("2026-12-24T00:00:00.000Z");
    expect(inserted.periodLabel).toBe("최근 30일");
    expect(inserted.sourceCitation).toContain("공공 실거래/시장 DB");
    expect(inserted.formattedSnippet).toContain(inserted.factLine);

    // Undo button works
    fireEvent.click(screen.getByTestId("trends-drawer-undo-btn"));
    expect(onUndo).toHaveBeenCalledTimes(1);

    // 1-Drawer-at-a-Time: left rail expand event closes right drawer
    act(() => {
      window.dispatchEvent(new CustomEvent(WORKSPACE_LEFT_RAIL_EXPANDED_EVENT));
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    window.removeEventListener(WORKSPACE_COLLAPSE_LEFT_RAIL_EVENT, collapseListener);
  });

  it("3. ImEditorPanels renders 4-line summary accordion synced with active tab and live readouts", () => {
    const onChangeEditorTab = vi.fn();
    render(
      <ImEditorPanels
        {...(makeImPanelsProps({ onChangeEditorTab }) as unknown as React.ComponentProps<typeof ImEditorPanels>)}
      />,
    );

    expect(screen.getByTestId("im-4line-accordion")).toBeTruthy();
    expect(screen.getByTestId("im-editor-primary-tabs").getAttribute("data-accordion")).toBe("im-4line");

    expect(screen.getByTestId("im-accordion-summary-specs").textContent).toContain("강남구 역삼동");
    expect(screen.getByTestId("im-accordion-summary-specs").textContent).toContain("95억");
    expect(screen.getByTestId("im-accordion-summary-rentroll").textContent).toContain("2실");
    expect(screen.getByTestId("im-accordion-summary-rentroll").textContent).toContain("월 1,850만");
    expect(screen.getByTestId("im-accordion-summary-axios_brief").textContent).toContain("장점 2건");
    expect(screen.getByTestId("im-accordion-summary-media_publish").textContent).toContain("사진 1장");

    // 1 expanded panel at a time
    expect(screen.getByTestId("im-tab-panel-specs").className).toContain("block");
    expect(screen.getByTestId("im-tab-panel-rentroll").className).toContain("hidden");

    fireEvent.click(screen.getByTestId("im-editor-tab-rentroll"));
    expect(onChangeEditorTab).toHaveBeenCalledWith("rentroll", "direct");
  });

  it("4. ImEditorHeaderActions renders 시장동향 drawer trigger and ImBottomActionBar displays 다시 올리기", () => {
    const onOpenTrendsDrawer = vi.fn();
    render(
      <>
        <ImEditorHeaderActions
          currentItem={{
            id: "im-1",
            buildingId: "bld-1",
            title: "역삼동 빌딩",
            status: "published",
            versionLabel: "공개본",
            updatedAt: "2026-12-24T00:00:00.000Z",
            isDirty: true,
            hasUnpublishedEdits: true,
            isSample: false,
            posture: "income",
          } as unknown as React.ComponentProps<typeof ImEditorHeaderActions>["currentItem"]}
          onDuplicate={vi.fn()}
          onDelete={vi.fn()}
          onOpenTrendsDrawer={onOpenTrendsDrawer}
        />
        <ImBottomActionBar
          isGenerating={false}
          isProvisioningSheet={false}
          isDownloadingPptx={false}
          previewLifecycle="published_dirty"
          generateButtonLabel="다시 올리기"
          onQuickGenerate={vi.fn()}
          onCopyShareLink={vi.fn()}
          onDownloadPptx={vi.fn()}
          onOpenStudio={vi.fn()}
        />
      </>,
    );

    const trendsBtn = screen.getByTestId("im-open-trends-drawer-btn");
    expect(trendsBtn.textContent).toContain("시장동향");
    fireEvent.click(trendsBtn);
    expect(onOpenTrendsDrawer).toHaveBeenCalledTimes(1);

    expect(screen.getByTestId("im-quick-generate-btn").textContent).toBe("다시 올리기");
  });

  it("5. MagazineEditorPage defaults left rail collapsed, opens 시장동향 drawer, inserts fact, and supports undo", async () => {
    window.localStorage.clear();
    Element.prototype.scrollIntoView = vi.fn();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/api/broker/trends")) {
          return {
            ok: true,
            json: async () => ({
              ok: true,
              compactFactSheet: MOCK_FACT_SHEET,
            }),
          };
        }
        if (url.includes("/api/magazine/editions")) {
          return {
            ok: true,
            json: async () => ({
              ok: true,
              brokerId: "11111111-1111-4111-8111-111111111111",
              brokerSlug: "gangnam-ace",
              brokerName: "홍길동",
              brokerOffice: "테스트중개",
              brokerPhone: "02-555-1234",
              subscriberCount: 10,
              highInterestCount: 2,
              editions: [],
            }),
          };
        }
        if (url.includes("/api/broker/buildings")) {
          return {
            ok: true,
            json: async () => ({ ok: true, buildings: [] }),
          };
        }
        return {
          ok: true,
          json: async () => ({ ok: true, count: 0 }),
        };
      }),
    );

    render(<MagazineEditorPage />);

    // Default left rail collapsed when ?tab=list is absent
    const railToggle = await screen.findByTestId("workspace-rail-toggle");
    expect(railToggle.getAttribute("aria-expanded")).toBe("false");

    // Open contextual market trends drawer from Newsletter header
    fireEvent.click(screen.getByTestId("newsletter-open-trends-drawer-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("trends-drawer-card-tx_volume")).toBeTruthy();
    });

    // 1-tap insert activates undo bar inside drawer
    fireEvent.click(screen.getByTestId("trends-drawer-insert-tx_volume"));
    await waitFor(() => {
      expect(screen.getByTestId("trends-drawer-undo-bar").textContent).toContain("실거래 동향");
    });

    // Close drawer -> inline undo bar appears
    fireEvent.click(screen.getByTestId("trends-drawer-close-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("newsletter-trend-undo-bar").textContent).toContain("실거래 동향");
    });

    // Inline undo clears undo bar cleanly
    fireEvent.click(screen.getByTestId("newsletter-trend-inline-undo-btn"));
    await waitFor(() => {
      expect(screen.queryByTestId("newsletter-trend-undo-bar")).toBeNull();
    });
  });
});
