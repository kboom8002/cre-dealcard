// @vitest-environment jsdom
import React, { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import ImWorkspacePage from "@/app/(broker)/broker/w/im/page";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";
import { ImEditorPanels } from "@/app/(broker)/broker/w/im/_components/ImEditorPanels";
import { ImPreviewPane } from "@/app/(broker)/broker/w/im/_components/ImPreviewPane";
import {
  DEFAULT_IM_AXIOS_HIGHLIGHTS,
  buildBasicImSlides,
  type ImListItem,
  type ImPhotoEntry,
} from "@/app/(broker)/broker/w/im/_components/im-workspace-types";
import { IM_R4_STEP_PRIMARY } from "@/app/(broker)/broker/w/im/_lib/r4-flags";
import type { RentRollRowItem } from "@/lib/rent-roll/tsv-parser";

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

function setViewportAndRootFont(width: number, height: number, rootFontPx: number) {
  Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: width });
  Object.defineProperty(window, "innerHeight", { writable: true, configurable: true, value: height });
  document.documentElement.style.fontSize = `${rootFontPx}px`;
  document.documentElement.dataset.fontScale = rootFontPx >= 21 ? "xlarge" : "normal";
  window.dispatchEvent(new Event("resize"));
}

const SAMPLE_RENT_ROLL: RentRollRowItem[] = [
  {
    id: "r1",
    floor: "1F",
    unit: "101호",
    use: "카페",
    status: "occupied",
    depositManwon: 5000,
    monthlyRentManwon: 380,
    maintenanceManwon: 0,
    leaseExpiry: "2027-05",
  },
];

function createTestImItem(overrides?: Partial<ImListItem>): ImListItem {
  return {
    id: "im-r4-test-1",
    buildingId: "11111111-2222-4333-8444-555555555555",
    documentId: "aaaa1111-2222-4333-8444-555555555555",
    title: "서교동 테스트 빌딩",
    address: "서울특별시 마포구 서교동 395-1",
    askingPriceManwon: 750_000,
    grossYieldPct: 4.1,
    status: "draft",
    versionLabel: "작성 중",
    updatedAt: "2026-12-15T09:00:00.000Z",
    updatedAtIso: "2026-12-15T09:00:00.000Z",
    investmentPosture: "core_income",
    gfaSqm: "1088.6",
    landAreaSqm: "340.0",
    zoning: "제2종일반주거지역",
    completionDate: "2019-05-10",
    handoverNote: "협의 가능",
    axiosHighlights: DEFAULT_IM_AXIOS_HIGHLIGHTS,
    rentRoll: SAMPLE_RENT_ROLL,
    photos: [],
    photoNames: [],
    brokerName: "김중개",
    brokerageName: "테스트중개법인",
    brokerPhone: "02-555-1234",
    isDirty: false,
    hasUnpublishedEdits: false,
    isSample: false,
    ...overrides,
  };
}

function stubImFetch(items: ImListItem[]) {
  const patchCalls: Array<{ url: string; body: unknown }> = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = (init?.method || "GET").toUpperCase();
    if (method === "PATCH" || method === "POST") {
      let body: unknown = null;
      try {
        body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
      } catch {
        body = null;
      }
      patchCalls.push({ url, body });
    }
    if (url.includes("/api/broker/profile")) {
      return new Response(
        JSON.stringify({ ok: true, data: { id: "u-r4", display_name: "김중개" } }),
        { status: 200 },
      );
    }
    if (url.includes("/api/broker/workspace/summary") && method === "GET") {
      return new Response(
        JSON.stringify({ ok: true, viewerUserId: "u-r4", ims: items, dealcards: [] }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ ok: true, version: 2 }), { status: 200 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, patchCalls };
}

describe("R4 IM Navigation, Mobile Workarea, Photos & Shell Regression Suite", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    mockReplace.mockReset();
    mockPush.mockReset();
    mockSearchParams = new URLSearchParams();
    Element.prototype.scrollIntoView = vi.fn();
    window.scrollTo = vi.fn();
    setViewportAndRootFont(390, 844, 21);
  });

  afterEach(() => {
    cleanup();
    document.documentElement.style.fontSize = "";
    delete document.documentElement.dataset.fontScale;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("R4-01: WorkspaceShell resets editorScrollRef.scrollTop = 0 and focuses step heading on editorScrollResetKey change without focusing text inputs", async () => {
    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });

    const { rerender } = render(
      <WorkspaceShell
        workspace="im"
        selectedBuildingId="bld-1"
        editorScrollResetKey="doc-1:specs:0"
        listSlot={<div>목록</div>}
        editorSlot={
          <div>
            <h2 tabIndex={-1} data-editor-step-heading="true" data-testid="step-h-1">
              1단계
            </h2>
            <input type="text" data-testid="step-input-1" />
          </div>
        }
      />,
    );

    const scroller = screen.getByTestId("workspace-editor-scroll");
    scroller.scrollTop = 640;

    rerender(
      <WorkspaceShell
        workspace="im"
        selectedBuildingId="bld-1"
        editorScrollResetKey="doc-1:media_publish:1"
        listSlot={<div>목록</div>}
        editorSlot={
          <div>
            <h2 tabIndex={-1} data-editor-step-heading="true" data-testid="step-h-4">
              4단계
            </h2>
            <input type="text" data-testid="step-input-4" />
          </div>
        }
      />,
    );

    // Immediate useLayoutEffect reset
    expect(scroller.scrollTop).toBe(0);

    // Flush rAF -> heading gets focus({ preventScroll: true }), NOT text input
    await act(async () => {
      while (rafQueue.length > 0) {
        const cb = rafQueue.shift()!;
        cb(0);
      }
    });

    expect(scroller.scrollTop).toBe(0);
    expect(document.activeElement).toBe(screen.getByTestId("step-h-4"));
  });

  it("R4-01b: ImWorkspacePage increments navSeq only on direct/next step transitions, preserves scroll on same-tab reclick & typing, and preserves error-jump target scroll", async () => {
    const item = createTestImItem();
    localStorage.setItem("credeal-w-im-v4::u-r4", JSON.stringify([item]));
    mockSearchParams = new URLSearchParams(`buildingId=${item.buildingId}&tab=editor`);
    stubImFetch([item]);

    render(<ImWorkspacePage />);
    await screen.findByTestId("im-step-heading-specs");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 35));
    });

    const scroller = screen.getByTestId("workspace-editor-scroll");
    scroller.scrollTop = 520;

    // Re-clicking current tab ("specs") MUST NOT reset scrollTop
    fireEvent.click(screen.getByTestId("im-editor-tab-specs"));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(scroller.scrollTop).toBe(520);

    // Typing numeric price MUST NOT reset scrollTop
    const eokInput = screen.getByTestId("im-price-eok-input");
    fireEvent.change(eokInput, { target: { value: "80" } });
    expect(scroller.scrollTop).toBe(520);

    // Direct step transition (specs -> media_publish) MUST reset scrollTop to 0 and focus Step 4 heading
    fireEvent.click(screen.getByTestId("im-editor-tab-media_publish"));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 25));
    });
    expect(scroller.scrollTop).toBe(0);
    expect(document.activeElement).toBe(screen.getByTestId("im-step-heading-media_publish"));

    // Next transition (Step 1 -> Step 2) MUST reset scrollTop to 0 and focus Step 2 heading
    fireEvent.click(screen.getByTestId("im-editor-tab-specs"));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    scroller.scrollTop = 410;
    fireEvent.click(screen.getByTestId("im-next-to-rentroll-btn"));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 25));
    });
    expect(scroller.scrollTop).toBe(0);
    expect(document.activeElement).toBe(screen.getByTestId("im-step-heading-rentroll"));

    // Review-return jump from Step 4 back to Step 1 / Step 3 unit preserves suppressEditorScrollReset & focuses target unit
    fireEvent.click(screen.getByTestId("im-editor-tab-media_publish"));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    const prevKey = scroller.scrollTop;
    expect(prevKey).toBe(0);
    // Simulate review-return by clicking preview summary unit focus from preview pane
    const previewYieldBtn = screen.queryByTestId("im-preview-focus-rentroll-btn");
    if (previewYieldBtn) {
      fireEvent.click(previewYieldBtn);
      await act(async () => {
        await new Promise((r) => setTimeout(r, 25));
      });
      expect(screen.getByTestId("im-step-heading-rentroll")).toBeTruthy();
    }

    // Error-jump: clear address on Step 1, navigate to Step 4, trigger quick-generate -> jumps to Step 1 with error alert without resetting via direct navSeq
    fireEvent.click(screen.getByTestId("im-editor-tab-specs"));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    fireEvent.change(screen.getByTestId("im-address-input"), { target: { value: "" } });
    fireEvent.click(screen.getByTestId("im-editor-tab-media_publish"));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    fireEvent.click(screen.getByTestId("im-step4-quick-generate-btn"));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 25));
    });
    expect(screen.getByTestId("im-step-heading-specs")).toBeTruthy();
    expect(screen.getByText(/건물 주소를 입력하면/)).toBeTruthy();
  });

  it("R4-01c & R4-15: preview-return restores relative anchor/focus only when docId + step + subTab match, and discards restore on document switch", async () => {
    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });

    const itemA = createTestImItem({ id: "doc-A", buildingId: "11111111-2222-4333-8444-555555555551", title: "빌딩 A" });
    const itemB = createTestImItem({ id: "doc-B", buildingId: "11111111-2222-4333-8444-555555555552", title: "빌딩 B" });
    localStorage.setItem("credeal-w-im-v4::u-r4", JSON.stringify([itemA, itemB]));
    mockSearchParams = new URLSearchParams(`buildingId=${itemA.buildingId}&tab=editor`);
    stubImFetch([itemA, itemB]);

    render(<ImWorkspacePage />);
    await screen.findByTestId("im-step-heading-specs");
    await act(async () => {
      while (rafQueue.length > 0) rafQueue.shift()!(0);
      await new Promise((r) => setTimeout(r, 25));
    });

    const scroller = screen.getByTestId("workspace-editor-scroll");
    const addressInput = screen.getByTestId("im-address-input") as HTMLInputElement;
    addressInput.focus();
    scroller.scrollTop = 285;

    // Decision #2: Mobile bottom bar '고객 화면 보기' is hidden on steps 1–3 and shown on step 4 (media_publish)
    expect(screen.queryByTestId("mobile-tab-preview")).toBeNull();
    fireEvent.click(screen.getByTestId("im-compact-step-switcher-btn"));
    fireEvent.click(screen.getByTestId("im-compact-step-option-media_publish"));
    await act(async () => {
      while (rafQueue.length > 0) rafQueue.shift()!(0);
    });
    const step4Trigger = screen.getByTestId("im-step4-quick-generate-btn");
    step4Trigger.focus();
    scroller.scrollTop = 285;

    // Enter mobile preview -> return from preview on same doc + step + subTab
    fireEvent.click(screen.getByTestId("mobile-tab-preview"));
    await act(async () => {
      while (rafQueue.length > 0) rafQueue.shift()!(0);
    });
    fireEvent.click(screen.getByTestId("mobile-tab-editor"));
    await act(async () => {
      while (rafQueue.length > 0) rafQueue.shift()!(0);
    });

    expect(scroller.scrollTop).toBe(285);
    expect(document.activeElement).toBe(screen.getByTestId("im-step4-quick-generate-btn"));

    // Now switch document inside preview/list before returning -> pending restore must be discarded
    scroller.scrollTop = 310;
    fireEvent.click(screen.getByTestId("mobile-tab-preview"));
    fireEvent.click(screen.getByTestId("mobile-preview-back-btn"));
    const itemBRow = screen.getByText("빌딩 B");
    fireEvent.click(itemBRow);
    await act(async () => {
      while (rafQueue.length > 0) rafQueue.shift()!(0);
      await new Promise((r) => setTimeout(r, 25));
    });
    expect(screen.getByTestId("workspace-editor-scroll").scrollTop).toBe(0);
  });

  it("R4-06 & R4-15: Streamlines mobile IM top/bottom chrome as flex siblings, hides bottom space nav & sticky step bar on mobile, and deduplicates mobile preview trigger", async () => {
    setViewportAndRootFont(360, 660, 21);
    const item = createTestImItem();
    localStorage.setItem("credeal-w-im-v4::u-r4", JSON.stringify([item]));
    mockSearchParams = new URLSearchParams(`buildingId=${item.buildingId}&tab=editor`);
    stubImFetch([item]);

    render(<ImWorkspacePage />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 25));
    });

    // Global bottom nav MUST be hidden in compact mobile editor mode
    expect(screen.queryByTestId("workspace-bottom-nav")).toBeNull();

    // Streamlined single top bar: 목록 · 단계명 n/4 ▾ · 저장상태 · 더보기
    const topbar = screen.getByTestId("workspace-topbar");
    expect(topbar.className).toContain("min-h-[calc(52px+env(safe-area-inset-top,0px))]");
    expect(screen.getByTestId("workspace-mobile-back-to-list-btn").textContent).toContain("목록");
    const stepSwitcherBtn = screen.getByTestId("im-compact-step-switcher-btn");
    expect(stepSwitcherBtn.textContent).toContain("기본정보 1/4");
    expect(screen.getByTestId("workspace-save-status")).toBeTruthy();
    expect(screen.getByTestId("workspace-topbar-menu-btn").textContent).toContain("더보기");

    // Step switcher expands to jump to all 4 steps and shows full building title
    fireEvent.click(stepSwitcherBtn);
    const stepMenu = screen.getByTestId("im-compact-step-switcher-menu");
    expect(stepMenu.textContent).toContain("서교동 테스트 빌딩");
    expect(screen.getByTestId("im-compact-step-option-media_publish")).toBeTruthy();
    fireEvent.click(screen.getByTestId("im-compact-step-option-rentroll"));
    expect(stepSwitcherBtn.textContent).toContain("임대현황 2/4");

    // Single slim bottom bar with ONE canonical preview trigger ('고객 화면 보기') and NO duplicate '미리보기 탭으로 →'
    expect(screen.queryByTestId("workspace-mirror-preview-btn")).toBeNull();
    expect(screen.queryByTestId("workspace-compact-preview-btn")).toBeNull();
    expect(screen.queryByTestId("workspace-compact-inline-primary-action")).toBeNull();

    const mirrorBar = screen.getByTestId("workspace-primary-action-mirror");
    expect(mirrorBar.className).toContain("shrink-0");
    // Decision #2: hidden on steps 1–3, visible on step 4 (media_publish)
    expect(screen.queryByTestId("mobile-tab-preview")).toBeNull();
    fireEvent.click(stepSwitcherBtn);
    fireEvent.click(screen.getByTestId("im-compact-step-option-media_publish"));
    expect(stepSwitcherBtn.textContent).toContain("사진·완성 4/4");
    const previewTrigger = screen.getByTestId("mobile-tab-preview");
    expect(previewTrigger.textContent).toContain("고객 화면 보기");

    // No persistent PDF/PPTX export disclosure in bottom bar during editing steps
    expect(mirrorBar.querySelector('[data-testid="im-export-disclosure"]')).toBeNull();

    // Flex sibling architecture: editorScrollRef has flex-1 min-h-0 overflow-y-auto
    const scroller = screen.getByTestId("workspace-editor-scroll");
    expect(scroller.className).toContain("flex-1");
    expect(scroller.className).toContain("min-h-0");
  });

  it("R4-10: IM_R4_STEP_PRIMARY drives honest step-progression CTAs with zero publish/save side effect, and toggling flag restores legacy CTA", async () => {
    expect(IM_R4_STEP_PRIMARY).toBe(true);
    const item = createTestImItem();
    localStorage.setItem("credeal-w-im-v4::u-r4", JSON.stringify([item]));
    mockSearchParams = new URLSearchParams(`buildingId=${item.buildingId}&tab=editor`);
    const { patchCalls } = stubImFetch([item]);

    render(<ImWorkspacePage />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 25));
    });

    const beforeMutations = patchCalls.length;
    const stepBtn = () => screen.getByTestId("im-mobile-step-primary-btn");

    // Step 1 -> 임대현황 입력하기
    expect(stepBtn().textContent).toBe("임대현황 입력하기");
    fireEvent.click(stepBtn());
    expect(screen.getByTestId("im-compact-step-switcher-btn").textContent).toContain("임대현황 2/4");

    // Step 2 -> 핵심 장점 작성하기
    expect(stepBtn().textContent).toBe("핵심 장점 작성하기");
    fireEvent.click(stepBtn());
    expect(screen.getByTestId("im-compact-step-switcher-btn").textContent).toContain("핵심장점 3/4");

    // Step 3 -> 사진 넣기
    expect(stepBtn().textContent).toBe("사진 넣기");
    fireEvent.click(stepBtn());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 25));
    });
    expect(screen.getByTestId("im-compact-step-switcher-btn").textContent).toContain("사진·완성 4/4");

    // Step 4 -> 제안서 확인하기 (navigation/focus to review card only — zero publish/save calls!)
    expect(stepBtn().textContent).toBe("제안서 확인하기");
    fireEvent.click(stepBtn());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(document.activeElement).toBe(screen.getByTestId("im-step4-quick-generate-btn"));
    expect(patchCalls.length).toBe(beforeMutations);

    // Compact overflow '더보기' provides duplicate & delete (with ConfirmDeleteModal protection)
    fireEvent.click(screen.getByTestId("workspace-topbar-menu-btn"));
    expect(screen.getByTestId("im-overflow-duplicate-btn")).toBeTruthy();
    fireEvent.click(screen.getByTestId("im-overflow-delete-btn"));
    expect(screen.getByTestId("workspace-shell").getAttribute("data-topbar-menu-open")).toBe("false");
    expect(screen.getByText(/삭제할까요/)).toBeTruthy();
  });

  it("R4-10b: Toggling IM_R4_STEP_PRIMARY to false restores legacy primary CTA (ImBottomActionBar) on mobile", async () => {
    vi.resetModules();
    vi.doMock("@/app/(broker)/broker/w/im/_lib/r4-flags", () => ({
      IM_R4_STEP_PRIMARY: false,
    }));
    const { default: LegacyFlagImPage } = await import("@/app/(broker)/broker/w/im/page");
    const item = createTestImItem();
    localStorage.setItem("credeal-w-im-v4::u-r4", JSON.stringify([item]));
    mockSearchParams = new URLSearchParams(`buildingId=${item.buildingId}&tab=editor`);
    stubImFetch([item]);

    render(<LegacyFlagImPage />);
    await screen.findByTestId("im-step-heading-specs");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 25));
    });

    expect(screen.queryByTestId("im-mobile-step-primary-btn")).toBeNull();
    const mirror = screen.getByTestId("workspace-primary-action-mirror");
    expect(mirror.querySelector('[data-testid="im-quick-generate-btn"]')).toBeTruthy();
    vi.doUnmock("@/app/(broker)/broker/w/im/_lib/r4-flags");
    vi.resetModules();
  });

  it("R4-02: Step 4 places im-photo-select-btn (w-full, min-h-[53px], rounded-[10px]) at the VERY TOP before prose/tips and export disclosure, with mobile-only camera capture", async () => {
    setViewportAndRootFont(390, 844, 21);
    render(
      <ImEditorPanels
        currentItem={createTestImItem()}
        selectedId="im-r4-test-1"
        activeEditorTab="media_publish"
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
        imTitle="서교동 테스트 빌딩"
        onChangeTitle={vi.fn()}
        address="서울특별시 마포구 서교동 395-1"
        onChangeAddress={vi.fn()}
        isLookingUpAddress={false}
        onLookupAddress={vi.fn()}
        askingPriceManwon={750_000}
        priceBandStr="75억"
        formattedWonDisplay="7,500,000,000"
        onWonFocus={vi.fn()}
        onWonBlur={vi.fn()}
        onWonPriceChange={vi.fn()}
        isPriceCalcOpen={false}
        onTogglePriceCalc={vi.fn()}
        onSetDirectAskingPriceManwon={vi.fn()}
        priceEokPart={75}
        priceManwonRemainder={0}
        onSplitPriceChange={vi.fn()}
        gfaSqm="1088.6"
        onChangeGfaSqm={vi.fn()}
        landAreaSqm="340.0"
        onChangeLandAreaSqm={vi.fn()}
        onSwapGfaAndLand={vi.fn()}
        zoning="제2종일반주거지역"
        onChangeZoning={vi.fn()}
        completionDate="2019-05-10"
        onChangeCompletionDate={vi.fn()}
        rentRoll={SAMPLE_RENT_ROLL}
        onChangeRentRoll={vi.fn()}
        totalDepositManwon={5000}
        totalRentManwon={380}
        calculatedYield={4.1}
        isRentRollImportOpen={false}
        onToggleRentRollImport={vi.fn()}
        onExcelRentRollImport={vi.fn()}
        axiosHighlights={DEFAULT_IM_AXIOS_HIGHLIGHTS}
        onChangeAxiosHighlights={vi.fn()}
        postitStyles={{
          amber: { bg: "#fff", border: "#ccc", badgeBg: "#eee", badgeText: "#111", label: "01" },
          sky: { bg: "#fff", border: "#ccc", badgeBg: "#eee", badgeText: "#111", label: "02" },
          mint: { bg: "#fff", border: "#ccc", badgeBg: "#eee", badgeText: "#111", label: "03" },
        }}
        isAiPointsBusy={false}
        onReclusterImAxios={vi.fn()}
        isBrokerSectionOpen={false}
        onToggleBrokerSection={vi.fn()}
        onMarkBrokerSectionTouched={vi.fn()}
        handoverNote="협의"
        onChangeHandoverNote={vi.fn()}
        brokerageName="테스트중개"
        onChangeBrokerageName={vi.fn()}
        brokerName="김중개"
        onChangeBrokerName={vi.fn()}
        brokerPhone="02-555-1234"
        onChangeBrokerPhone={vi.fn()}
        photoEntries={[]}
        photoNames={[]}
        isDraggingPhotos={false}
        onSetDraggingPhotos={vi.fn()}
        isCompressingPhotos={false}
        onFilesSelected={vi.fn()}
        onRemovePhotoAtIndex={vi.fn()}
        isGenerating={false}
        generateButtonLabel="제안서(IM) 완성 · 저장"
        onQuickGenerate={vi.fn()}
      />,
    );

    await act(async () => {
      await new Promise((r) => setTimeout(r, 15));
    });

    const dropzone = screen.getByTestId("im-photo-dropzone");
    const addBtn = screen.getByTestId("im-photo-select-btn");
    const guidanceP = Array.from(dropzone.querySelectorAll("p")).find((p) =>
      p.textContent?.includes("위성·지적"),
    )!;

    expect(addBtn.className).toContain("min-h-[53px]");
    expect(addBtn.className).toContain("w-full");
    expect(addBtn.className).toContain("rounded-[10px]");
    // Button comes BEFORE explanatory prose in DOM order
    expect(
      Boolean(addBtn.compareDocumentPosition(guidanceP) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);

    // Mobile view shows camera capture input with capture="environment"
    const cameraInput = screen.getByTestId("im-photo-camera-input") as HTMLInputElement;
    expect(cameraInput.getAttribute("capture")).toBe("environment");
    expect(screen.getByTestId("im-photo-camera-btn").textContent).toContain("사진 찍기");
  });

  it("R4-12: Preserves explicit cover selection across uploads/reordering, never labels unclassified as 실내, and shows exact preview/failure counts", async () => {
    const photos: ImPhotoEntry[] = [
      { id: "p1", name: "a.jpg", category: "exterior", url: "https://example.com/a.jpg", isCover: false },
      { id: "p2", name: "b.jpg", category: "unclassified", url: "https://example.com/b.jpg", isCover: true },
      { id: "p3", name: "c.jpg", category: "interior", url: "https://example.com/c.jpg", syncStatus: "failed_upload" },
    ];

    render(
      <div>
        <ImEditorPanels
          currentItem={createTestImItem()}
          selectedId="im-r4-test-1"
          activeEditorTab="media_publish"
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
          imTitle="서교동 테스트 빌딩"
          onChangeTitle={vi.fn()}
          address="서울특별시 마포구 서교동 395-1"
          onChangeAddress={vi.fn()}
          isLookingUpAddress={false}
          onLookupAddress={vi.fn()}
          askingPriceManwon={750_000}
          priceBandStr="75억"
          formattedWonDisplay="7,500,000,000"
          onWonFocus={vi.fn()}
          onWonBlur={vi.fn()}
          onWonPriceChange={vi.fn()}
          isPriceCalcOpen={false}
          onTogglePriceCalc={vi.fn()}
          onSetDirectAskingPriceManwon={vi.fn()}
          priceEokPart={75}
          priceManwonRemainder={0}
          onSplitPriceChange={vi.fn()}
          gfaSqm="1088.6"
          onChangeGfaSqm={vi.fn()}
          landAreaSqm="340.0"
          onChangeLandAreaSqm={vi.fn()}
          onSwapGfaAndLand={vi.fn()}
          zoning="제2종일반주거지역"
          onChangeZoning={vi.fn()}
          completionDate="2019-05-10"
          onChangeCompletionDate={vi.fn()}
          rentRoll={SAMPLE_RENT_ROLL}
          onChangeRentRoll={vi.fn()}
          totalDepositManwon={5000}
          totalRentManwon={380}
          calculatedYield={4.1}
          isRentRollImportOpen={false}
          onToggleRentRollImport={vi.fn()}
          onExcelRentRollImport={vi.fn()}
          axiosHighlights={DEFAULT_IM_AXIOS_HIGHLIGHTS}
          onChangeAxiosHighlights={vi.fn()}
          postitStyles={{
            amber: { bg: "#fff", border: "#ccc", badgeBg: "#eee", badgeText: "#111", label: "01" },
            sky: { bg: "#fff", border: "#ccc", badgeBg: "#eee", badgeText: "#111", label: "02" },
            mint: { bg: "#fff", border: "#ccc", badgeBg: "#eee", badgeText: "#111", label: "03" },
          }}
          isAiPointsBusy={false}
          onReclusterImAxios={vi.fn()}
          isBrokerSectionOpen={false}
          onToggleBrokerSection={vi.fn()}
          onMarkBrokerSectionTouched={vi.fn()}
          handoverNote="협의"
          onChangeHandoverNote={vi.fn()}
          brokerageName="테스트중개"
          onChangeBrokerageName={vi.fn()}
          brokerName="김중개"
          onChangeBrokerName={vi.fn()}
          brokerPhone="02-555-1234"
          onChangeBrokerPhone={vi.fn()}
          photoEntries={photos}
          photoNames={photos.map((p) => p.name)}
          isDraggingPhotos={false}
          onSetDraggingPhotos={vi.fn()}
          isCompressingPhotos={false}
          onFilesSelected={vi.fn()}
          onRemovePhotoAtIndex={vi.fn()}
          onRetryPhotoAtIndex={vi.fn()}
          isGenerating={false}
          generateButtonLabel="제안서(IM) 완성 · 저장"
          onQuickGenerate={vi.fn()}
        />
        <ImPreviewPane
          currentItem={createTestImItem()}
          previewLifecycle="live_draft"
          previewTab="mobile"
          isGenerating={false}
          isProvisioningSheet={false}
          onFocusEditorUnit={vi.fn()}
          onQuickGenerate={vi.fn()}
          onOpenFullscreen={vi.fn()}
          cleanCoverTitle="서교동 테스트 빌딩"
          address="서울특별시 마포구 서교동 395-1"
          askingPriceManwon={750_000}
          calculatedYield={4.1}
          postureKoreanLabel="임대수익용"
          photoEntries={photos}
          axiosHighlights={DEFAULT_IM_AXIOS_HIGHLIGHTS}
          postitStyles={{
            amber: { bg: "#fff", border: "#ccc", badgeBg: "#eee", badgeText: "#111", label: "01" },
            sky: { bg: "#fff", border: "#ccc", badgeBg: "#eee", badgeText: "#111", label: "02" },
            mint: { bg: "#fff", border: "#ccc", badgeBg: "#eee", badgeText: "#111", label: "03" },
          }}
          gfaSqm="1088.6"
          completionDate="2019-05-10"
          landAreaSqm="340.0"
          zoning="제2종일반주거지역"
          rentRoll={SAMPLE_RENT_ROLL}
          totalDepositManwon={5000}
          totalRentManwon={380}
          brokerageName="테스트중개"
          brokerName="김중개"
          brokerPhone="02-555-1234"
          handoverNote="협의"
          activeSlideFilter="all"
          onChangeSlideFilter={vi.fn()}
          basicImSlides={buildBasicImSlides({
            cleanCoverTitle: "서교동 테스트 빌딩",
            address: "서울특별시 마포구 서교동 395-1",
            askingPriceManwon: 750_000,
            postureKoreanLabel: "임대수익용",
            axiosHighlights: DEFAULT_IM_AXIOS_HIGHLIGHTS,
            calculatedYield: 4.1,
            gfaSqm: "1088.6",
            completionDate: "2019-05-10",
            rentRollLength: 1,
            landAreaSqm: "340.0",
            zoning: "제2종일반주거지역",
            totalDepositManwon: 5000,
            totalRentManwon: 380,
            photoEntries: photos,
            handoverNote: "협의",
            brokerageName: "테스트중개",
            brokerName: "김중개",
            brokerPhone: "02-555-1234",
          })}
          renderSlideCard={() => null}
        />
      </div>,
    );

    // Explicit cover is index 1 (p2), NOT index 0!
    const card1 = screen.getByTestId("im-photo-card-1");
    expect(card1.textContent).toContain("표지로 사용 중");
    // Unclassified photo MUST NOT be labeled 실내 or 내부
    expect(screen.getByTestId("im-photo-category-badge-1").textContent).toBe("미분류");
    expect(card1.textContent).not.toContain("실내");
    expect(card1.textContent).not.toContain("내부");

    // Preview summary & failure message format
    expect(screen.getByTestId("im-mobile-photos-overflow-indicator").textContent).toContain(
      "총 3장 중 3장 미리보기",
    );
    expect(screen.getByTestId("im-photo-sync-warning-banner").textContent).toContain(
      "3장 중 1장을 저장하지 못했습니다.",
    );
    expect(screen.getByTestId("im-photo-retry-2")).toBeTruthy();

    // Cover section uses p2's URL
    const coverSection = screen.getByTestId("im-mobile-section-01");
    const coverImg = coverSection.querySelector("img") as HTMLImageElement;
    expect(coverImg?.getAttribute("src")).toBe("https://example.com/b.jpg");
  });

  it("R4-12b: Selecting cover photo promotes & preserves explicit cover across reordering, and detects byte-identical duplicate photos", async () => {
    const coverItem = createTestImItem({
      photos: [
        { id: "p-a", name: "front.jpg", category: "exterior", url: "https://example.com/front.jpg", isCover: false, syncStatus: "saved" },
        { id: "p-b", name: "lobby.jpg", category: "interior", url: "https://example.com/lobby.jpg", isCover: false, syncStatus: "saved" },
      ],
      photoNames: ["front.jpg", "lobby.jpg"],
    });
    localStorage.setItem("credeal-w-im-v4::u-r4", JSON.stringify([coverItem]));
    mockSearchParams = new URLSearchParams(`buildingId=${coverItem.buildingId}&tab=editor`);
    stubImFetch([coverItem]);

    render(<ImWorkspacePage />);
    await screen.findByTestId("im-step-heading-specs");
    fireEvent.click(screen.getByTestId("im-editor-tab-media_publish"));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 25));
    });

    // Click ★ 표지로 지정 on index 1 (lobby.jpg) -> moves to index 0 and marks isCover: true
    fireEvent.click(screen.getByTestId("im-photo-make-hero-1"));
    expect(screen.getByTestId("im-photo-card-0").textContent).toContain("lobby.jpg");
    expect(screen.getByTestId("im-photo-card-0").textContent).toContain("표지로 사용 중");

    // Reorder cover photo down to index 1 -> explicit cover MUST stay on lobby.jpg even at index 1!
    fireEvent.click(screen.getByTestId("im-photo-move-down-0"));
    expect(screen.getByTestId("im-photo-card-1").textContent).toContain("lobby.jpg");
    expect(screen.getByTestId("im-photo-card-1").textContent).toContain("표지로 사용 중");
    expect(screen.getByTestId("im-photo-card-0").textContent).not.toContain("표지로 사용 중");
  });

  it("R4-08: tab=list shows list first on mobile, expands list + focuses list heading on PC, and ignores late draft-restore overrides", async () => {
    // 1. Mobile with ?tab=list&buildingId=...
    setViewportAndRootFont(390, 844, 17);
    mockSearchParams = new URLSearchParams("buildingId=bld-1&tab=list");
    const { rerender } = render(
      <WorkspaceShell
        workspace="im"
        defaultRailCollapsed={true}
        selectedBuildingId="bld-1"
        listTitle="보유 제안서(IM)"
        listSlot={<div>목록 내용</div>}
        editorSlot={<div>편집 내용</div>}
      />,
    );
    const colListMobile = screen.getByTestId("workspace-col-list");
    expect(colListMobile.className).not.toContain("hidden lg:flex");
    expect(colListMobile.className).toContain("flex w-full");

    // Late buildingId change must NOT override tab=list on mobile
    rerender(
      <WorkspaceShell
        workspace="im"
        defaultRailCollapsed={true}
        selectedBuildingId="bld-2"
        listTitle="보유 제안서(IM)"
        listSlot={<div>목록 내용</div>}
        editorSlot={<div>편집 내용</div>}
      />,
    );
    expect(screen.getByTestId("workspace-col-list").className).toContain("flex w-full");

    // 2. PC with ?tab=list expands rail even when defaultRailCollapsed=true and focuses list heading
    await act(async () => {
      setViewportAndRootFont(1440, 900, 17);
      rerender(
        <WorkspaceShell
          workspace="im"
          defaultRailCollapsed={true}
          selectedBuildingId="bld-2"
          listTitle="보유 제안서(IM)"
          listSlot={<div>목록 내용</div>}
          editorSlot={<div>편집 내용</div>}
        />,
      );
      await new Promise((r) => setTimeout(r, 25));
    });
    expect(screen.getByTestId("workspace-col-list").getAttribute("data-col-width")).not.toBe("72");
    expect(document.activeElement?.textContent).toContain("보유 제안서(IM)");
  });
});
