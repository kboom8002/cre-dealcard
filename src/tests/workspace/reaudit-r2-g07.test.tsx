// @vitest-environment jsdom
import React, { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRoot, type Root } from "react-dom/client";
import ImWorkspacePage from "@/app/(broker)/broker/w/im/page";
import { RentRollGrid } from "@/components/workspace/RentRollGrid";
import { ImSlideVisualCard } from "@/app/(broker)/broker/w/im/_components/ImSlideVisualCard";
import {
  buildBasicImSlides,
  DEFAULT_IM_AXIOS_HIGHLIGHTS,
  type ImListItem,
} from "@/app/(broker)/broker/w/im/_components/im-workspace-types";
import type { RentRollRowItem } from "@/lib/rent-roll/tsv-parser";
import { summarizeRentRollContracts } from "@/lib/rent-roll/summarize-contracts";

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

const FIXTURE_RENT_3_ROWS: RentRollRowItem[] = [
  {
    id: "U1",
    floor: "1F",
    unit: "101호",
    use: "카페",
    tenantName: "TEST-PRIVATE-SHOP-Q",
    status: "occupied",
    depositManwon: 5000,
    monthlyRentManwon: 380,
    maintenanceManwon: 0,
    contractGroup: "K0",
    leaseExpiry: "2027-05",
  },
  {
    id: "U2",
    floor: "2F",
    unit: "201호",
    use: "의원",
    tenantName: "TEST-PRIVATE-SHOP-Q",
    status: "occupied",
    depositManwon: 4000,
    monthlyRentManwon: 290,
    maintenanceManwon: 0,
    contractGroup: "K1",
    leaseExpiry: "2027-11",
  },
  {
    id: "U3",
    floor: "3F",
    unit: "301호",
    use: "오피스",
    tenantName: "TEST-PRIVATE-SHOP-Q",
    status: "occupied",
    depositManwon: 4000,
    monthlyRentManwon: 270,
    maintenanceManwon: 0,
    contractGroup: "K2",
    leaseExpiry: "2028-02",
  },
];

const FIXTURE_OVERFLOW_8_ROWS: RentRollRowItem[] = [
  { id: "H1", floor: "1F", unit: "101호", use: "근린생활시설", tenantName: "TEST-PRIVATE-SHOP-Q", status: "occupied", depositManwon: 1000, monthlyRentManwon: 120, maintenanceManwon: 0, leaseExpiry: "" },
  { id: "H2", floor: "2F", unit: "201호", use: "근린생활시설", tenantName: "TEST-PRIVATE-SHOP-Q", status: "occupied", depositManwon: 1000, monthlyRentManwon: 130, maintenanceManwon: 0, leaseExpiry: "" },
  { id: "H3", floor: "3F", unit: "301호", use: "업무시설", tenantName: "TEST-PRIVATE-SHOP-Q", status: "occupied", depositManwon: 1000, monthlyRentManwon: 140, maintenanceManwon: 0, leaseExpiry: "" },
  { id: "H4", floor: "4F", unit: "401호", use: "업무시설", tenantName: "TEST-PRIVATE-SHOP-Q", status: "occupied", depositManwon: 1000, monthlyRentManwon: 150, maintenanceManwon: 0, leaseExpiry: "" },
  { id: "H5", floor: "5F", unit: "501호", use: "업무시설", tenantName: "TEST-PRIVATE-SHOP-Q", status: "occupied", depositManwon: 1000, monthlyRentManwon: 160, maintenanceManwon: 0, leaseExpiry: "" },
  { id: "H6", floor: "6F", unit: "601호", use: "업무시설", tenantName: "TEST-PRIVATE-SHOP-Q", status: "occupied", depositManwon: 1000, monthlyRentManwon: 170, maintenanceManwon: 0, leaseExpiry: "" },
  { id: "H7", floor: "7F", unit: "701호", use: "업무시설", tenantName: "TEST-PRIVATE-SHOP-Q", status: "occupied", depositManwon: 1000, monthlyRentManwon: 180, maintenanceManwon: 0, leaseExpiry: "" },
  { id: "H8", floor: "8F", unit: "801호", use: "업무시설", tenantName: "TEST-PRIVATE-SHOP-Q", status: "occupied", depositManwon: 1000, monthlyRentManwon: 190, maintenanceManwon: 0, leaseExpiry: "" },
];

function setViewportAndRootFont(width: number, height: number, rootFontPx: number) {
  Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: width });
  Object.defineProperty(window, "innerHeight", { writable: true, configurable: true, value: height });
  document.documentElement.style.fontSize = `${rootFontPx}px`;
  window.dispatchEvent(new Event("resize"));
}

function setNativeInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
  descriptor?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function buildSlide6Summary(rows: RentRollRowItem[], totalSlides = 9) {
  const summary = summarizeRentRollContracts(rows);
  const slides = buildBasicImSlides({
    cleanCoverTitle: "가상 강변빌딩",
    address: "서울특별시 마포구 동교동",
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
    handoverNote: "명도 일정 협의 가능",
    brokerageName: "가상중개법인",
    brokerName: "김시험",
    brokerPhone: "02-000-0000",
    disclosurePolicy: { hideAddressDetail: true, hideTenantNames: true },
  });
  return {
    slide6: slides.find((s) => s.id === "06")!,
    totalSlides,
    contractSummary: summary,
  };
}

describe("CRE DealCard R2 — G07: RentRoll & Slide 6 Unit/Amount Readability", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    mockReplace.mockReset();
    mockPush.mockReset();
    mockSearchParams = new URLSearchParams();
    Element.prototype.scrollIntoView = vi.fn();
    window.scrollTo = vi.fn();
    setViewportAndRootFont(1440, 900, 17);
  });

  afterEach(() => {
    cleanup();
    document.documentElement.style.fontSize = "";
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("R2-G07-01 (1440×900·17px PC): missing-field jump dynamically measures sticky topbars + step tabs and keeps target row label, input, 보증금·월세 units, and 5+ table column headers unobstructed below sticky tabs", () => {
    setViewportAndRootFont(1440, 900, 17);

    const rowsWithMissingRent: RentRollRowItem[] = [
      { id: "R1", floor: "1F", unit: "101호", use: "카페", status: "occupied", depositManwon: 5000, monthlyRentManwon: 0, monthlyRentInputState: "missing", maintenanceManwon: 0, leaseExpiry: "" },
      { id: "R2", floor: "2F", unit: "201호", use: "의원", status: "occupied", depositManwon: 4000, monthlyRentManwon: 290, maintenanceManwon: 0, leaseExpiry: "" },
      { id: "R3", floor: "3F", unit: "301호", use: "오피스", status: "occupied", depositManwon: 4000, monthlyRentManwon: 270, maintenanceManwon: 0, leaseExpiry: "" },
    ];

    render(
      <div>
        <header data-testid="workspace-topbar">상단바</header>
        <div data-testid="workspace-editor-scroll" className="overflow-y-auto">
          <div data-testid="im-editor-primary-tabs">단계 탭</div>
          <RentRollGrid
            rows={rowsWithMissingRent}
            disableAutoScaffold={true}
            askingPriceManwon={750_000}
            onChange={vi.fn()}
          />
        </div>
      </div>,
    );

    const topbar = screen.getByTestId("workspace-topbar");
    const editorScroll = screen.getByTestId("workspace-editor-scroll");
    const stepTabs = screen.getByTestId("im-editor-primary-tabs");
    const grid = screen.getByTestId("rent-roll-grid");
    const thead = grid.querySelector("thead")!;
    const targetInput = grid.querySelector<HTMLInputElement>(
      'input[data-rr-row="0"][data-rr-col="monthlyRentManwon"]',
    )!;
    const targetRow = targetInput.closest("tr")!;

    // Simulate user scrolled down to bottom of table (scrollTop=420) where thead & row 0 are behind sticky step tabs
    editorScroll.scrollTop = 420;

    const makeRect = (top: number, height: number, left = 320, width = 760): DOMRect =>
      ({
        top,
        bottom: top + height,
        left,
        right: left + width,
        width,
        height,
        x: left,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect;

    topbar.getBoundingClientRect = () => makeRect(0, 56, 0, 1440);
    editorScroll.getBoundingClientRect = () => makeRect(56, 844, 310, 740);
    // Sticky step tabs stuck at top of editorScroll (56..118)
    stepTabs.getBoundingClientRect = () => makeRect(56, 62, 320, 720);
    // Natural content offsets inside editorScroll: thead @ 160 (44px), row0 @ 204 (56px)
    thead.getBoundingClientRect = () => makeRect(56 + 160 - editorScroll.scrollTop, 44, 320, 720);
    targetRow.getBoundingClientRect = () => makeRect(56 + 204 - editorScroll.scrollTop, 56, 320, 720);
    targetInput.getBoundingClientRect = () => makeRect(56 + 210 - editorScroll.scrollTop, 44, 720, 90);

    // Click missing-field jump
    fireEvent.click(screen.getByTestId("rent-roll-missing-field-jump-btn"));

    // Dynamic scrollMarginTop accounts for sticky tabs (62) + thead (44) + buffer (16) = 122px
    expect(Number.parseInt(targetInput.style.scrollMarginTop || "0", 10)).toBeGreaterThanOrEqual(120);
    expect(Number.parseInt(targetRow.style.scrollMarginTop || "0", 10)).toBeGreaterThanOrEqual(120);

    // Verify post-jump bounding boxes: thead AND row0 AND target input are ALL below sticky stepTabs.bottom (118)
    const stickyBottom = stepTabs.getBoundingClientRect().bottom;
    expect(thead.getBoundingClientRect().top).toBeGreaterThanOrEqual(stickyBottom);
    expect(targetRow.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      thead.getBoundingClientRect().bottom,
    );
    expect(targetInput.getBoundingClientRect().top).toBeGreaterThanOrEqual(stickyBottom);
    expect(targetInput.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      editorScroll.getBoundingClientRect().bottom,
    );

    // All 5+ table column headers + 보증금(만)/월세(만) units & row label remain present
    const headerTexts = Array.from(thead.querySelectorAll("th")).map((th) => th.textContent?.trim());
    expect(headerTexts).toEqual(
      expect.arrayContaining(["층", "임차인", "업종/용도", "보증금(만)", "월세(만)", "상태"]),
    );
    expect((targetRow.querySelector('input[data-rr-col="floor"]') as HTMLInputElement).value).toBe("1F");
    expect(document.activeElement).toBe(targetInput);
  });

  it("R2-G07-02 (390×844·21px): places '8호실 모두 보기' outside Slide 6 preview box ahead of totals readout & clear of sticky bottom bar, and emits 0 save/PATCH requests", async () => {
    setViewportAndRootFont(390, 844, 21);

    const BLD_UUID = "11111111-2222-4333-8444-555555555555";
    const DOC_ID = "aaaa1111-2222-4333-8444-555555555555";
    mockSearchParams = new URLSearchParams(`buildingId=${BLD_UUID}&editorTab=rentroll&preview=pptx`);

    const overflowItem: ImListItem = {
      id: "im-overflow",
      buildingId: BLD_UUID,
      documentId: DOC_ID,
      title: "가상 강변빌딩",
      address: "서울특별시 마포구 동교동",
      investmentPosture: "core_income",
      askingPriceManwon: 750_000,
      grossYieldPct: 1.98,
      status: "draft",
      versionLabel: "작성 중",
      updatedAt: "2026-12-15T01:00:00.000Z",
      updatedAtIso: "2026-12-15T01:00:00.000Z",
      gfaSqm: "1088.6",
      landAreaSqm: "340.0",
      zoning: "제2종일반주거지역",
      completionDate: "2019-05-10",
      handoverNote: "명도 일정 협의 가능",
      axiosHighlights: DEFAULT_IM_AXIOS_HIGHLIGHTS,
      rentRoll: FIXTURE_OVERFLOW_8_ROWS.map((r) => ({ ...r })),
      isDirty: false,
      hasUnpublishedEdits: false,
      isSample: false,
    };

    const saveRequests: Array<{ url: string; method: string }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const method = (init?.method || "GET").toUpperCase();
        if (method !== "GET") {
          saveRequests.push({ url, method });
        }
        if (url.includes("/api/broker/workspace/summary") && method === "GET") {
          return new Response(
            JSON.stringify({
              ok: true,
              viewerUserId: "broker-a-test",
              ims: [overflowItem],
              dealcards: [],
              brokerProfile: {
                displayName: "김시험",
                companyName: "가상중개법인",
                phone: "02-000-0000",
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root: Root = createRoot(container);

    await act(async () => {
      root.render(<ImWorkspacePage />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Switch to mobile preview tab if currently in editor view
    const mobilePreviewTab = container.querySelector(
      '[data-testid="mobile-tab-preview"]',
    ) as HTMLButtonElement | null;
    if (mobilePreviewTab && mobilePreviewTab.getAttribute("aria-pressed") !== "true") {
      await act(async () => {
        mobilePreviewTab.click();
      });
    }

    const slideFrame = container.querySelector('[data-testid="im-slide-preview-06"]')!;
    const summaryFooter = container.querySelector('[data-testid="im-slide6-summary-footer"]')!;
    const omissionSummary = container.querySelector('[data-testid="im-slide6-omission-summary"]')!;
    const viewAllBtn = container.querySelector('[data-testid="im-slide6-view-all-btn"]') as HTMLButtonElement;
    const totalsReadout = container.querySelector('[data-testid="im-slide6-totals-readout"]')!;

    expect(slideFrame).not.toBeNull();
    expect(slideFrame.contains(summaryFooter)).toBe(false);
    expect(slideFrame.contains(viewAllBtn)).toBe(false);
    expect(omissionSummary.textContent).toBe("8호실 전체 합계 · 4호실 표시");
    expect(viewAllBtn.textContent).toBe("8호실 모두 보기");
    expect(totalsReadout.textContent).toContain("보증금 합계 8,000만 원");
    expect(totalsReadout.textContent).toContain("월세 합계 1,240만 원");

    // View-all bar is placed FIRST inside summaryFooter (before totalsReadout) so it sits clear above bottom action bar
    expect(summaryFooter.firstElementChild?.contains(viewAllBtn)).toBe(true);
    expect(
      Boolean(
        viewAllBtn.compareDocumentPosition(totalsReadout) & Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);

    const beforeSaveCount = saveRequests.length;
    await act(async () => {
      viewAllBtn.click();
    });
    expect(document.querySelector('[data-testid="im-slide6-full-table-modal"]')).not.toBeNull();
    expect(saveRequests.length).toBe(beforeSaveCount);
    expect(saveRequests).toHaveLength(0);

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("R2-G07-03 (390×844 & 639px narrow): full view puts unit name + monthly rent on same line with deposit + status underneath, 0 horizontal scroll table, matching all 8 row keys & order", () => {
    setViewportAndRootFont(390, 844, 21);

    const { slide6, contractSummary } = buildSlide6Summary(FIXTURE_OVERFLOW_8_ROWS, 9);
    render(
      <ImSlideVisualCard
        slide={slide6}
        totalSlides={9}
        onFocusUnit={vi.fn()}
        postureKoreanLabel="임대수익용"
        axiosHighlights={DEFAULT_IM_AXIOS_HIGHLIGHTS}
        rentRoll={FIXTURE_OVERFLOW_8_ROWS}
        photoEntries={[]}
        zoning="제2종일반주거지역"
        gfaSqm="1088.6"
        totalRentManwon={contractSummary.totalMonthlyRentManwon}
        brokerageName="가상중개법인"
        disclosurePolicy={{ hideAddressDetail: true, hideTenantNames: true }}
      />,
    );

    fireEvent.click(screen.getByTestId("im-slide6-view-all-btn"));

    // Mobile stacked comparison list renders instead of wide table (no horizontal scroll needed)
    expect(screen.queryByTestId("im-slide6-modal-table")).toBeNull();
    const mobileList = screen.getByTestId("im-slide6-modal-mobile-list");
    expect(mobileList).not.toBeNull();

    const renderedIds: string[] = [];
    for (let idx = 0; idx < 8; idx += 1) {
      const rowEl = screen.getByTestId(`im-slide6-modal-row-${idx}`);
      renderedIds.push(rowEl.getAttribute("data-row-id") || "");
      const primaryLine = screen.getByTestId(`im-slide6-modal-row-primary-${idx}`);
      const secondaryLine = screen.getByTestId(`im-slide6-modal-row-secondary-${idx}`);

      // Same line: unit name + monthly rent
      expect(primaryLine.textContent).toContain(`${idx + 1}F · ${idx + 1}01호`);
      expect(primaryLine.textContent).toContain(`월세 ${120 + idx * 10}만 원`);
      // Underneath: status/tenant + deposit
      expect(secondaryLine.textContent).toContain("보증금 1,000만 원");
      expect(secondaryLine.textContent).toMatch(/근린생활시설|업무시설/);
    }
    expect(renderedIds).toEqual(FIXTURE_OVERFLOW_8_ROWS.map((r) => r.id));

    const tfoot = screen.getByTestId("im-slide6-modal-tfoot");
    expect(tfoot.textContent).toContain("전체 8호실 합계");
    expect(tfoot.textContent).toContain("8,000만 원");
    expect(tfoot.textContent).toContain("1,240만 원");
  });

  it("R2-G07-04: bounds across 0/1/3/4/5/8 rows & 639/640px transitions never clip last row, synthesize empty filler rows, or lose hidden rows", () => {
    const rowCounts = [0, 1, 3, 4, 5, 8] as const;

    for (const count of rowCounts) {
      const subset = FIXTURE_OVERFLOW_8_ROWS.slice(0, count);
      const { slide6, contractSummary } = buildSlide6Summary(subset, 9);

      setViewportAndRootFont(639, 844, 17);
      const { rerender, unmount } = render(
        <ImSlideVisualCard
          slide={slide6}
          totalSlides={9}
          onFocusUnit={vi.fn()}
          postureKoreanLabel="임대수익용"
          axiosHighlights={DEFAULT_IM_AXIOS_HIGHLIGHTS}
          rentRoll={subset}
          photoEntries={[]}
          zoning="제2종일반주거지역"
          gfaSqm="1088.6"
          totalRentManwon={contractSummary.totalMonthlyRentManwon}
          brokerageName="가상중개법인"
          disclosurePolicy={{ hideAddressDetail: true, hideTenantNames: true }}
        />,
      );

      if (count === 0) {
        expect(screen.getByTestId("im-slide6-empty-notice")).not.toBeNull();
        expect(screen.queryAllByTestId(/^im-slide6-preview-row-/)).toHaveLength(0);
        expect(screen.queryByTestId("im-slide6-view-all-btn")).toBeNull();
      } else {
        const previewRows = screen.queryAllByTestId(/^im-slide6-preview-row-/);
        expect(previewRows).toHaveLength(Math.min(4, count));

        if (count <= 4) {
          expect(screen.queryByTestId("im-slide6-view-all-btn")).toBeNull();
        } else {
          fireEvent.click(screen.getByTestId("im-slide6-view-all-btn"));
          expect(screen.getByTestId("im-slide6-modal-mobile-list")).not.toBeNull();
          expect(screen.queryAllByTestId(/^im-slide6-modal-row-\d+$/)).toHaveLength(count);
          const lastRowNarrow = screen.getByTestId(`im-slide6-modal-row-${count - 1}`);
          expect(lastRowNarrow.textContent).toContain(`${count}01호`);
          expect(screen.getByTestId("im-slide6-modal-body").className).toContain("pb-6");

          // Resize 639 -> 640 while modal is open: transitions cleanly to table with exact row count & last row intact
          act(() => {
            setViewportAndRootFont(640, 844, 17);
          });
          expect(screen.queryByTestId("im-slide6-modal-mobile-list")).toBeNull();
          expect(screen.getByTestId("im-slide6-modal-table")).not.toBeNull();
          expect(screen.queryAllByTestId(/^im-slide6-modal-row-\d+$/)).toHaveLength(count);
          expect(screen.getByTestId(`im-slide6-modal-row-${count - 1}`).textContent).toContain(
            `${count}01호`,
          );

          // Resize back 640 -> 639: transitions cleanly back to mobile list without clipping
          act(() => {
            setViewportAndRootFont(639, 844, 17);
          });
          expect(screen.getByTestId("im-slide6-modal-mobile-list")).not.toBeNull();
          expect(screen.queryAllByTestId(/^im-slide6-modal-row-\d+$/)).toHaveLength(count);
        }
      }

      // Also verify RentRollGrid 639 <-> 640 transition never synthesizes empty filler rows
      const gridOnChange = vi.fn();
      const { rerender: rerenderGrid, unmount: unmountGrid } = render(
        <RentRollGrid
          rows={subset}
          disableAutoScaffold={true}
          onChange={gridOnChange}
        />,
      );
      expect(screen.getByTestId("rent-roll-mobile-container")).not.toBeNull();
      act(() => {
        setViewportAndRootFont(640, 844, 17);
      });
      rerenderGrid(
        <RentRollGrid
          rows={subset}
          disableAutoScaffold={true}
          onChange={gridOnChange}
        />,
      );
      expect(screen.getByTestId("rent-roll-grid")).not.toBeNull();
      const desktopRows = screen.getByTestId("rent-roll-grid").querySelectorAll("tbody tr");
      if (count === 0) {
        expect(screen.getByTestId("rentroll-starter-cards")).not.toBeNull();
      } else {
        expect(desktopRows).toHaveLength(count);
      }
      expect(gridOnChange).not.toHaveBeenCalled();

      unmountGrid();
      rerender(<></>);
      unmount();
    }
  });

  it("R2-G07-05 (1180×820 drawer & 390×844 mobile): '6면' parity across active pill, aria-label, and full-table heading; closing restores Slide 6 & focus with 0 unintended saves", () => {
    for (const [vw, vh] of [
      [1180, 820],
      [390, 844],
    ] as const) {
      setViewportAndRootFont(vw, vh, 17);
      const onFocusUnit = vi.fn();
      const { slide6, contractSummary } = buildSlide6Summary(FIXTURE_OVERFLOW_8_ROWS, 9);

      const { unmount } = render(
        <ImSlideVisualCard
          slide={slide6}
          totalSlides={9}
          activeUnitId="im-unit-rentroll"
          onFocusUnit={onFocusUnit}
          postureKoreanLabel="임대수익용"
          axiosHighlights={DEFAULT_IM_AXIOS_HIGHLIGHTS}
          rentRoll={FIXTURE_OVERFLOW_8_ROWS}
          photoEntries={[]}
          zoning="제2종일반주거지역"
          gfaSqm="1088.6"
          totalRentManwon={contractSummary.totalMonthlyRentManwon}
          brokerageName="가상중개법인"
          disclosurePolicy={{ hideAddressDetail: true, hideTenantNames: true }}
        />,
      );

      const slideFrame = screen.getByTestId("im-slide-preview-06");
      const activePill = screen.getByTestId("im-slide-active-pill-06");
      const viewAllBtn = screen.getByTestId("im-slide6-view-all-btn");

      expect(slideFrame.textContent).toContain("6 / 9면");
      expect(activePill.textContent).toContain("6면");
      expect(slideFrame.getAttribute("aria-label")).toContain("6면");

      viewAllBtn.focus();
      fireEvent.click(viewAllBtn);

      const modalTitle = document.getElementById("im-slide6-full-table-title");
      const closeBtn = screen.getByTestId("im-slide6-modal-close-btn");
      expect(modalTitle?.textContent).toContain("6면");
      expect(screen.getByTestId("im-slide6-modal-slide-indicator").textContent).toBe("6 / 9면");
      expect(closeBtn.textContent).toContain("6면");

      // Close via '6면으로 돌아가기' button -> restores active Slide 6 & focus, 0 onFocusUnit
      fireEvent.click(closeBtn);
      expect(screen.queryByTestId("im-slide6-full-table-modal")).toBeNull();
      expect(document.activeElement).toBe(viewAllBtn);
      expect(slideFrame.getAttribute("data-preview-active")).toBe("true");
      expect(slideFrame.textContent).toContain("6 / 9면");
      expect(onFocusUnit).not.toHaveBeenCalled();

      // Re-open and close via Escape -> same restoration
      fireEvent.click(viewAllBtn);
      fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.queryByTestId("im-slide6-full-table-modal")).toBeNull();
      expect(document.activeElement).toBe(viewAllBtn);
      expect(onFocusUnit).not.toHaveBeenCalled();

      unmount();
    }
  });

  it("R2-G07-06: editing 3층 270 -> 280 updates Slide 6 row (280) & modified total (950) while distinguishing published customer total (940) and keeping 280 when returning to editor", async () => {
    setViewportAndRootFont(1440, 900, 17);

    const PUBLISHED_BLD_UUID = "11111111-2222-4333-8444-555555555555";
    const PUBLISHED_DOC_ID = "aaaa1111-2222-4333-8444-555555555555";
    mockSearchParams = new URLSearchParams(`buildingId=${PUBLISHED_BLD_UUID}`);

    const publishedItem: ImListItem = {
      id: "im-A",
      buildingId: PUBLISHED_BLD_UUID,
      documentId: PUBLISHED_DOC_ID,
      title: "가상 강변빌딩",
      address: "서울특별시 마포구 동교동 123-45",
      investmentPosture: "core_income",
      askingPriceManwon: 750_000,
      grossYieldPct: 1.53,
      status: "published",
      versionLabel: "v1 공개 중 ★",
      updatedAt: "2026-12-15T01:00:00.000Z",
      updatedAtIso: "2026-12-15T01:00:00.000Z",
      gfaSqm: "1088.6",
      landAreaSqm: "340.0",
      zoning: "제2종일반주거지역",
      completionDate: "2019-05-10",
      handoverNote: "명도 일정 협의 가능",
      axiosHighlights: DEFAULT_IM_AXIOS_HIGHLIGHTS,
      rentRoll: FIXTURE_RENT_3_ROWS.map((r) => ({ ...r })),
      publishedBaseline: {
        title: "가상 강변빌딩",
        askingPriceManwon: 750_000,
        totalRentManwon: 940,
        grossYieldPct: 1.53,
        rentRollCount: 3,
        photoCount: 0,
      },
      isDirty: false,
      hasUnpublishedEdits: false,
      isSample: false,
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        const method = (init?.method || "GET").toUpperCase();
        if (url.includes("/api/broker/workspace/summary") && method === "GET") {
          return new Response(
            JSON.stringify({
              ok: true,
              viewerUserId: "broker-a-test",
              ims: [publishedItem],
              dealcards: [],
              brokerProfile: {
                displayName: "김시험",
                companyName: "가상중개법인",
                phone: "02-000-0000",
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root: Root = createRoot(container);

    await act(async () => {
      root.render(<ImWorkspacePage />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Open Step 2 (임대현황) and edit 3F 270 -> 280
    const rentRollStepBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("임대현황"),
    )!;
    await act(async () => {
      rentRollStepBtn.click();
    });

    const rentInput3F = container.querySelector(
      'input[data-rr-cell="2:monthlyRentManwon"]',
    ) as HTMLInputElement;
    expect(rentInput3F.value.replace(/,/g, "")).toBe("270");

    await act(async () => {
      setNativeInputValue(rentInput3F, "280");
    });

    // Switch preview to 발표자료 (Slide 6 auto-selected)
    await act(async () => {
      (container.querySelector('[data-testid="im-preview-tab-pptx"]') as HTMLButtonElement).click();
    });

    const slide6Card = container.querySelector('[data-testid="im-slide6-card"]')!;
    const dirtyBanner = container.querySelector('[data-testid="im-pptx-published-dirty-banner"]')!;
    const slide6Diff = container.querySelector('[data-testid="im-slide6-published-comparison"]')!;

    expect(slide6Card.textContent).toContain("3F");
    expect(slide6Card.textContent).toContain("4,000/280만");
    expect(slide6Card.textContent).toContain("월세 합계 950만 원");
    expect(dirtyBanner.textContent).toContain("기존 고객본 940만");
    expect(dirtyBanner.textContent).toContain("수정 합계 950만");
    expect(slide6Diff.textContent).toContain("수정 합계 950만 원");
    expect(slide6Diff.textContent).toContain("기존 고객본 940만 원");

    // Switch back to editor (Step 1 -> Step 2) & confirm 280 persists
    await act(async () => {
      (container.querySelector('[data-testid="im-editor-tab-specs"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (container.querySelector('[data-testid="im-slide-preview-06"]') as HTMLElement).click();
    });
    const rentInputAfterReturn = container.querySelector(
      'input[data-rr-cell="2:monthlyRentManwon"]',
    ) as HTMLInputElement;
    expect(rentInputAfterReturn.value.replace(/,/g, "")).toBe("280");

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
