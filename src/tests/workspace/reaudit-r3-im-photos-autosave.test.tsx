// @vitest-environment jsdom
import React, { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import ImWorkspacePage from "@/app/(broker)/broker/w/im/page";
import { ImBottomActionBar } from "@/app/(broker)/broker/w/im/_components/ImBottomActionBar";
import { ImEditorPanels } from "@/app/(broker)/broker/w/im/_components/ImEditorPanels";
import { ImPreviewPane } from "@/app/(broker)/broker/w/im/_components/ImPreviewPane";
import { ImSlideVisualCard } from "@/app/(broker)/broker/w/im/_components/ImSlideVisualCard";
import * as ImWorkspaceTypes from "@/app/(broker)/broker/w/im/_components/im-workspace-types";
import {
  DEFAULT_IM_AXIOS_HIGHLIGHTS,
  buildAddedPhotoEntries,
  buildBasicImSlides,
  buildPhotosPayloadFromEntries,
  sanitizePhotosForSync,
  type ImListItem,
  type ImPhotoEntry,
} from "@/app/(broker)/broker/w/im/_components/im-workspace-types";
import { EMPTY_BROKER_EXTRAS_FORM } from "@/domain/building/mobile-im/broker-extras";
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
    id: "im-r3-test",
    buildingId: "11111111-2222-4333-8444-555555555555",
    documentId: "aaaa1111-2222-4333-8444-555555555555",
    title: "가상 테스트 빌딩",
    address: "서울특별시 마포구 동교동",
    askingPriceManwon: 750_000,
    grossYieldPct: 4.1,
    status: "draft",
    versionLabel: "작성 중",
    updatedAt: "2026-12-01T09:00:00.000Z",
    updatedAtIso: "2026-12-01T09:00:00.000Z",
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
    brokerageName: "가상중개법인",
    brokerPhone: "02-555-1234",
    isDirty: false,
    hasUnpublishedEdits: false,
    isSample: false,
    ...overrides,
  };
}

function makeBaseEditorProps(overrides?: Partial<React.ComponentProps<typeof ImEditorPanels>>) {
  const item = createTestImItem();
  return {
    currentItem: item,
    selectedId: item.id,
    activeEditorTab: "media_publish" as const,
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
    imTitle: item.title,
    onChangeTitle: vi.fn(),
    address: item.address,
    onChangeAddress: vi.fn(),
    isLookingUpAddress: false,
    onLookupAddress: vi.fn(),
    askingPriceManwon: item.askingPriceManwon ?? 0,
    priceBandStr: "75억",
    formattedWonDisplay: "7,500,000,000",
    onWonFocus: vi.fn(),
    onWonBlur: vi.fn(),
    onWonPriceChange: vi.fn(),
    isPriceCalcOpen: false,
    onTogglePriceCalc: vi.fn(),
    onSetDirectAskingPriceManwon: vi.fn(),
    priceEokPart: 75,
    priceManwonRemainder: 0,
    onSplitPriceChange: vi.fn(),
    gfaSqm: item.gfaSqm ?? "",
    onChangeGfaSqm: vi.fn(),
    landAreaSqm: item.landAreaSqm ?? "",
    onChangeLandAreaSqm: vi.fn(),
    onSwapGfaAndLand: vi.fn(),
    zoning: item.zoning ?? "",
    onChangeZoning: vi.fn(),
    completionDate: item.completionDate ?? "",
    onChangeCompletionDate: vi.fn(),
    rentRoll: SAMPLE_RENT_ROLL,
    onChangeRentRoll: vi.fn(),
    totalDepositManwon: 5000,
    totalRentManwon: 380,
    calculatedYield: 4.1,
    isRentRollImportOpen: false,
    onToggleRentRollImport: vi.fn(),
    onExcelRentRollImport: vi.fn(),
    axiosHighlights: DEFAULT_IM_AXIOS_HIGHLIGHTS,
    onChangeAxiosHighlights: vi.fn(),
    postitStyles: {
      amber: { bg: "#fff", border: "#ccc", badgeBg: "#eee", badgeText: "#111", label: "01" },
      sky: { bg: "#fff", border: "#ccc", badgeBg: "#eee", badgeText: "#111", label: "02" },
      mint: { bg: "#fff", border: "#ccc", badgeBg: "#eee", badgeText: "#111", label: "03" },
    },
    isAiPointsBusy: false,
    onReclusterImAxios: vi.fn(),
    isBrokerSectionOpen: false,
    onToggleBrokerSection: vi.fn(),
    onMarkBrokerSectionTouched: vi.fn(),
    handoverNote: item.handoverNote ?? "",
    onChangeHandoverNote: vi.fn(),
    brokerageName: item.brokerageName ?? "",
    onChangeBrokerageName: vi.fn(),
    brokerName: item.brokerName ?? "",
    onChangeBrokerName: vi.fn(),
    brokerPhone: item.brokerPhone ?? "",
    onChangeBrokerPhone: vi.fn(),
    photoEntries: [],
    photoNames: [],
    isDraggingPhotos: false,
    onSetDraggingPhotos: vi.fn(),
    isCompressingPhotos: false,
    onFilesSelected: vi.fn(),
    onUpdatePhotoMeta: vi.fn(),
    onReorderPhoto: vi.fn(),
    onRemovePhotoAtIndex: vi.fn(),
    isGenerating: false,
    generateButtonLabel: "고객 IM 만들기",
    onQuickGenerate: vi.fn(),
    layoutProfile: "v2.0" as const,
    onChangeLayoutProfile: vi.fn(),
    v25Fields: EMPTY_BROKER_EXTRAS_FORM.v25Fields,
    onChangeV25Fields: vi.fn(),
    targetRent: "",
    onChangeTargetRent: vi.fn(),
    privateBrokerMemo: EMPTY_BROKER_EXTRAS_FORM.privateBrokerMemo,
    onChangePrivateBrokerMemo: vi.fn(),
    locationGrades: EMPTY_BROKER_EXTRAS_FORM.locationGrades,
    onChangeLocationGrades: vi.fn(),
    ...overrides,
  };
}

describe("CRE DealCard R3 — IM Photos, Autosave & Preview (A07–A09, A13–A16)", () => {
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

  it("A07-1: sanitizePhotosForSyncDetailed & buildPhotosPayloadDetailed explicitly report rejected budget/upload entries while keeping backwards-compatible wrappers", () => {
    const detailedFn = (ImWorkspaceTypes as Record<string, unknown>).sanitizePhotosForSyncDetailed as
      | ((entries: ImPhotoEntry[]) => {
          synced: ImPhotoEntry[];
          dropped: Array<{ id?: string; name: string; reason: string }>;
          failedEntries: ImPhotoEntry[];
          totalInlineChars: number;
          budgetLimit: number;
        })
      | undefined;
    const payloadDetailedFn = (ImWorkspaceTypes as Record<string, unknown>).buildPhotosPayloadDetailed as
      | ((entries: ImPhotoEntry[]) => {
          payload: ReturnType<typeof buildPhotosPayloadFromEntries>;
          dropped: Array<{ id?: string; name: string; reason: string }>;
          failedEntries: ImPhotoEntry[];
          totalInlineChars: number;
          budgetLimit: number;
        })
      | undefined;

    expect(typeof detailedFn).toBe("function");
    expect(typeof payloadDetailedFn).toBe("function");

    const chunk300k = `data:image/jpeg;base64,${"A".repeat(300_000)}`;
    const sevenInlinePhotos: ImPhotoEntry[] = Array.from({ length: 7 }, (_, i) => ({
      id: `p-${i + 1}`,
      name: `photo_${i + 1}.jpg`,
      dataUrl: chunk300k,
      url: chunk300k,
      category: i === 0 ? "exterior" : "interior",
    }));

    const syncResult = detailedFn!(sevenInlinePhotos);
    expect(syncResult.budgetLimit).toBe(1_600_000);
    expect(syncResult.synced.length).toBe(5);
    expect(syncResult.dropped.length).toBe(2);
    expect(syncResult.failedEntries.length).toBe(2);
    expect(syncResult.dropped.map((d) => d.name)).toEqual(["photo_6.jpg", "photo_7.jpg"]);
    expect(syncResult.dropped.every((d) => d.reason === "failed_budget")).toBe(true);
    expect(syncResult.failedEntries.every((e) => e.syncStatus === "failed_budget")).toBe(true);
    expect(syncResult.totalInlineChars).toBeLessThanOrEqual(1_600_000);

    // Backwards-compatible wrappers
    expect(sanitizePhotosForSync(sevenInlinePhotos)).toHaveLength(5);
    expect(buildPhotosPayloadFromEntries(sevenInlinePhotos)).toHaveLength(5);

    const payloadResult = payloadDetailedFn!(sevenInlinePhotos);
    expect(payloadResult.payload).toHaveLength(5);
    expect(payloadResult.dropped).toHaveLength(2);
    expect(payloadResult.failedEntries).toHaveLength(2);
  });

  it("A07-2: Workspace shows per-photo failure status/retry/exclude, skips duplicate fingerprints, revokes blob URLs, and blocks publish/export while failed photos exist", async () => {
    const item = createTestImItem();
    localStorage.setItem(`credeal-w-im-v4::u-r3`, JSON.stringify([item]));
    mockSearchParams = new URLSearchParams(`buildingId=${item.buildingId}`);

    const revokeSpy = vi.fn();
    let blobSeq = 0;
    const createObjectUrlSpy = vi.fn(() => `blob:test-url-${++blobSeq}`);
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = createObjectUrlSpy;
    URL.revokeObjectURL = revokeSpy;

    let uploadAttempt = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/broker/profile")) {
        return new Response(JSON.stringify({ ok: true, data: { id: "u-r3", display_name: "김중개" } }), { status: 200 });
      }
      if (url.includes("/api/broker/workspace/summary") && (!init?.method || init.method === "GET")) {
        return new Response(JSON.stringify({ ok: true, viewerUserId: "u-r3", ims: [item], dealcards: [] }), { status: 200 });
      }
      if (url.includes("/api/broker/workspace/summary") && init?.method === "PATCH") {
        return new Response(JSON.stringify({ ok: true, version: 2 }), { status: 200 });
      }
      if (url.includes("/api/broker/im/upload-photo")) {
        uploadAttempt += 1;
        if (uploadAttempt === 1) {
          return new Response(JSON.stringify({ ok: false, message: "업로드 오류" }), { status: 500 });
        }
        return new Response(
          JSON.stringify({ ok: true, url: "https://example.com/retried.jpg" }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    // Mock FileReader so readAndCompressPhotoFile resolves empty -> forces failed upload in jsdom
    class EmptyFileReader {
      result: string | ArrayBuffer | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      readAsDataURL() {
        this.result = "";
        this.onload?.();
      }
    }
    vi.stubGlobal("FileReader", EmptyFileReader);
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0");

    try {
      render(<ImWorkspacePage />);
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20));
      });

      // Navigate to Step 4
      fireEvent.click(screen.getByTestId("im-editor-tab-media_publish"));

      const fileInput = document.querySelector<HTMLInputElement>('input[type="file"][multiple]')!;
      const f1 = new File(["img1"], "ext_front.jpg", { type: "image/jpeg", lastModified: 1001 });
      await act(async () => {
        fireEvent.change(fileInput, { target: { files: [f1] } });
        await Promise.resolve();
        await Promise.resolve();
      });

      // Failed upload should NOT be silently dropped; banner + per-photo retry/exclude must show
      const warningBanner = screen.getByTestId("im-photo-sync-warning-banner");
      expect(warningBanner.textContent).toContain("원고 저장됨 · 사진 1장 미저장");
      expect(screen.getByTestId("im-photo-retry-0")).toBeTruthy();
      expect(screen.getByTestId("im-photo-exclude-0")).toBeTruthy();
      expect(screen.getByTestId("im-photo-card-0").textContent).toContain("미저장");

      // Duplicate fingerprint must be skipped with user-visible notice
      const f1Dup = new File(["img1"], "ext_front.jpg", { type: "image/jpeg", lastModified: 1001 });
      await act(async () => {
        fireEvent.change(fileInput, { target: { files: [f1Dup] } });
        await Promise.resolve();
      });
      expect(screen.getAllByTestId(/^im-photo-card-\d+$/)).toHaveLength(1);
      expect(screen.getByTestId("im-photo-duplicate-notice").textContent).toContain("ext_front.jpg");

      // Publish & PPTX download MUST be blocked while failed photo exists
      const quickGenCallsBefore = fetchMock.mock.calls.filter((c) =>
        String(c[0]).includes("quick-generate"),
      ).length;
      const pptxCallsBefore = fetchMock.mock.calls.filter((c) =>
        String(c[0]).includes("/pptx"),
      ).length;
      await act(async () => {
        fireEvent.click(screen.getAllByTestId("im-quick-generate-btn")[0]);
        fireEvent.click(screen.getAllByTestId("im-download-pptx-btn")[0]);
        await Promise.resolve();
      });
      const quickGenCallsAfter = fetchMock.mock.calls.filter((c) =>
        String(c[0]).includes("quick-generate"),
      ).length;
      const pptxCallsAfter = fetchMock.mock.calls.filter((c) =>
        String(c[0]).includes("/pptx"),
      ).length;
      expect(quickGenCallsAfter).toBe(quickGenCallsBefore);
      expect(pptxCallsAfter).toBe(pptxCallsBefore);

      // Clicking retry promotes the failed photo to '저장됨', revokes old blob URL, and clears warning banner
      await act(async () => {
        fireEvent.click(screen.getByTestId("im-photo-retry-0"));
        await new Promise((r) => setTimeout(r, 20));
      });
      expect(screen.getByTestId("im-photo-card-0").textContent).toContain("저장됨");
      expect(screen.queryByTestId("im-photo-sync-warning-banner")).toBeNull();
      expect(revokeSpy).toHaveBeenCalled();

      // Add another failing upload and test [목록에서 제외]
      uploadAttempt = 0;
      const f2 = new File(["img2"], "int_lobby.jpg", { type: "image/jpeg", lastModified: 2002 });
      await act(async () => {
        fireEvent.change(fileInput, { target: { files: [f2] } });
        await new Promise((r) => setTimeout(r, 20));
      });
      expect(screen.getByTestId("im-photo-sync-warning-banner").textContent).toContain("사진 1장 미저장");
      fireEvent.click(screen.getByTestId("im-photo-exclude-1"));
      expect(screen.getAllByTestId(/^im-photo-card-\d+$/)).toHaveLength(1);
      expect(screen.queryByTestId("im-photo-sync-warning-banner")).toBeNull();
    } finally {
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
  });

  it("A08: buildAddedPhotoEntries never copies raw filename into customer caption and classifies ambiguous files as 'general' (미분류)", () => {
    const fileWithPrivateName = new File(["x"], "가상동 123-45 가상상호 전경.jpg", {
      type: "image/jpeg",
    });
    const ambiguousFile = new File(["y"], "IMG_001.jpg", { type: "image/jpeg" });

    const added = buildAddedPhotoEntries([fileWithPrivateName, ambiguousFile], []);
    expect(added[0].name).toBe("가상동 123-45 가상상호 전경.jpg");
    expect(added[0].caption).toBe("");
    expect(added[1].name).toBe("IMG_001.jpg");
    expect(added[1].category).toBe("general");
    expect(added[1].caption).toBe("");

    // UI renders '미분류' for general category and keeps raw filename out of customer preview
    const onUpdateMeta = vi.fn();
    render(
      <div>
        <ImEditorPanels
          {...makeBaseEditorProps({
            photoEntries: added,
            photoNames: added.map((p) => p.name),
            onUpdatePhotoMeta: onUpdateMeta,
          })}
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
          cleanCoverTitle="가상 빌딩"
          address="서울특별시 마포구 동교동"
          askingPriceManwon={750_000}
          calculatedYield={4.1}
          postureKoreanLabel="임대수익용"
          photoEntries={added}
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
          brokerageName="가상중개법인"
          brokerName="김중개"
          brokerPhone="02-555-1234"
          handoverNote="협의 가능"
          activeSlideFilter="all"
          onChangeSlideFilter={vi.fn()}
          basicImSlides={buildBasicImSlides({
            cleanCoverTitle: "가상 빌딩",
            address: "서울특별시 마포구 동교동",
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
            photoEntries: added,
            handoverNote: "협의 가능",
            brokerageName: "가상중개법인",
            brokerName: "김중개",
            brokerPhone: "02-555-1234",
          })}
          renderSlideCard={() => null}
        />
      </div>,
    );

    const card1 = screen.getByTestId("im-photo-card-1");
    expect(card1.textContent).toContain("미분류");
    expect(screen.getByTestId("im-mobile-section-09").textContent).not.toContain("가상상호");
  });

  it("A09: tab navigation triggers zero phantom /api/broker/profile or PATCH autosave calls, preserves timestamp, and does not show '저장됨 ✓' when dirty", async () => {
    const item = createTestImItem({ isDirty: true, updatedAt: "2026-12-01T09:00:00.000Z" });
    localStorage.setItem(`credeal-w-im-v4::u-r3`, JSON.stringify([item]));
    mockSearchParams = new URLSearchParams(`buildingId=${item.buildingId}`);

    let profileCalls = 0;
    let patchCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/api/broker/profile")) {
          profileCalls += 1;
          return new Response(
            JSON.stringify({ ok: true, data: { id: "u-r3", display_name: "김중개" } }),
            { status: 200 },
          );
        }
        if (url.includes("/api/broker/workspace/summary") && init?.method === "PATCH") {
          patchCalls += 1;
          return new Response(JSON.stringify({ ok: true, version: 2 }), { status: 200 });
        }
        if (url.includes("/api/broker/workspace/summary")) {
          return new Response(JSON.stringify({ ok: true, viewerUserId: "u-r3", ims: [item], dealcards: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );

    const { rerender } = render(<ImWorkspacePage />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    const initialProfileCalls = profileCalls;
    const initialPatchCalls = patchCalls;

    // isDirty === true must NOT show "저장됨 ✓"
    expect(document.body.textContent).not.toContain("저장됨 ✓");

    // Simulate switching steps & URL tabParam/editorTabParam
    fireEvent.click(screen.getByTestId("im-editor-tab-rentroll"));
    fireEvent.click(screen.getByTestId("im-editor-tab-media_publish"));
    fireEvent.click(screen.getByTestId("im-preview-tab-pptx"));
    fireEvent.click(screen.getByTestId("im-preview-tab-mobile"));
    mockSearchParams = new URLSearchParams(`buildingId=${item.buildingId}&editorTab=specs&preview=mobile`);
    rerender(<ImWorkspacePage />);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(profileCalls).toBe(initialProfileCalls);
    expect(patchCalls).toBe(initialPatchCalls);
  });

  it("A13: ImBottomActionBar export accordion starts collapsed on media_publish, button tokens match spec, and primary '+ 사진 추가' is unobstructed at 390px @21px", () => {
    setViewportAndRootFont(390, 844, 21);

    render(
      <div>
        <ImEditorPanels {...makeBaseEditorProps()} />
        <ImBottomActionBar
          activeEditorTab="media_publish"
          previewTab="mobile"
          isGenerating={false}
          isProvisioningSheet={false}
          isDownloadingPptx={false}
          previewLifecycle="live_draft"
          generateButtonLabel="고객 IM 만들기"
          onChangeEdition={vi.fn()}
          onQuickGenerate={vi.fn()}
          onDownloadPptx={vi.fn()}
          onDownloadPdf={vi.fn()}
          onOpenStudio={vi.fn()}
        />
      </div>,
    );

    const exportDetails = screen.getByTestId("im-export-disclosure") as HTMLDetailsElement;
    expect(exportDetails.open).toBe(false);

    const quickBtn = screen.getByTestId("im-quick-generate-btn");
    expect(quickBtn.className).toContain("min-h-[56px]");
    expect(quickBtn.className).toContain("rounded-lg");
    expect(screen.getByTestId("im-download-pptx-btn").className).toContain("min-h-[48px]");
    expect(screen.getByTestId("im-download-pptx-btn").className).toContain("rounded-lg");
    expect(screen.getByTestId("im-pptx-edition-select").className).toContain("rounded-md");

    const addPhotoBtn = screen.getByTestId("im-photo-select-btn");
    expect(addPhotoBtn.textContent?.trim()).toBe("+ 사진 추가");
    expect(addPhotoBtn.className).toContain("min-h-[53px]");

    const categoryDisclosure = screen.getByTestId("im-photo-category-upload-disclosure") as HTMLDetailsElement;
    expect(categoryDisclosure.open).toBe(false);
  });

  it("A14 & A15: renders explicit cover badge independently of caption/category, supports 위로/아래로 & direct 표지로 지정 with focus preservation, and undo-restores deleted photo at exact original index", async () => {
    // Part 1: Cover badge & Up/Down focus preservation in ImEditorPanels
    const initialPhotos: ImPhotoEntry[] = [
      { id: "p1", name: "a.jpg", category: "general", caption: "" },
      { id: "p2", name: "b.jpg", category: "interior", caption: "1층 로비" },
      { id: "p3", name: "c.jpg", category: "exterior", caption: "측면 외관" },
    ];

    function ReorderHarness() {
      const [photos, setPhotos] = React.useState(initialPhotos);
      return (
        <ImEditorPanels
          {...makeBaseEditorProps({
            photoEntries: photos,
            photoNames: photos.map((p) => p.name),
            onReorderPhoto: (fromIdx, toIdx) => {
              setPhotos((prev) => {
                const next = [...prev];
                const [moved] = next.splice(fromIdx, 1);
                next.splice(toIdx, 0, moved);
                return next;
              });
            },
          })}
        />
      );
    }

    const { unmount } = render(<ReorderHarness />);
    expect(screen.getByTestId("im-photo-cover-badge").textContent).toContain("01 · 표지로 사용 중");
    expect(screen.getByTestId("im-photo-move-up-1").textContent?.trim()).toBe("위로");
    expect(screen.getByTestId("im-photo-move-down-1").textContent?.trim()).toBe("아래로");
    // Direct 표지로 지정 without expanding accordion
    expect(screen.getByTestId("im-photo-make-hero-2").textContent).toContain("표지로 지정");

    // Move photo index 2 up to index 1 -> focus stays on moved photo's move-up button (now index 1)
    fireEvent.click(screen.getByTestId("im-photo-move-up-2"));
    expect(screen.getByTestId("im-photo-card-1").textContent).toContain("측면 외관");
    expect(document.activeElement).toBe(screen.getByTestId("im-photo-move-up-1"));
    unmount();

    // Part 2: Delete Undo in ImWorkspacePage restores exact original index & cover role
    const itemWithThreePhotos = createTestImItem({
      photos: [
        {
          id: "ph-0",
          name: "01_동교동_THEPARK_전면외관.jpg",
          category: "exterior",
          caption: "전면 외관",
          url: "https://example.com/0.jpg",
        },
        {
          id: "ph-1",
          name: "02_동교동_THEPARK_1층출입구.jpg",
          category: "interior",
          caption: "로비",
          url: "https://example.com/1.jpg",
        },
      ],
      photoNames: ["01_동교동_THEPARK_전면외관.jpg", "02_동교동_THEPARK_1층출입구.jpg"],
    });
    localStorage.setItem(`credeal-w-im-v4::u-r3`, JSON.stringify([itemWithThreePhotos]));
    mockSearchParams = new URLSearchParams(`buildingId=${itemWithThreePhotos.buildingId}`);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/api/broker/profile")) {
          return new Response(JSON.stringify({ ok: true, data: { id: "u-r3" } }), { status: 200 });
        }
        if (url.includes("/api/broker/workspace/summary")) {
          return new Response(JSON.stringify({ ok: true, viewerUserId: "u-r3", ims: [itemWithThreePhotos], dealcards: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );

    render(<ImWorkspacePage />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    fireEvent.click(screen.getByTestId("im-editor-tab-media_publish"));

    expect(screen.getAllByTestId(/^im-photo-card-\d+$/)).toHaveLength(2);
    // Delete cover photo at index 0
    fireEvent.click(screen.getByLabelText("전면 외관 삭제"));
    expect(screen.getAllByTestId(/^im-photo-card-\d+$/)).toHaveLength(1);
    expect(screen.getByTestId("im-photo-card-0").textContent).toContain("로비");

    const undoBtn = screen.getByTestId("im-photo-undo-delete-btn");
    fireEvent.click(undoBtn);
    expect(screen.getAllByTestId(/^im-photo-card-\d+$/)).toHaveLength(2);
    expect(screen.getByTestId("im-photo-card-0").textContent).toContain("전면 외관");
    expect(screen.getByTestId("im-photo-cover-badge")).toBeTruthy();
  });

  it("A16: photo count breakdown aligns PPT slide parity with buildBasicImSlides, ImPreviewPane shows overflow indicator, and Slide 6 active pill is inline in top header (never overlapping Row 0)", () => {
    const fifteenPhotos: ImPhotoEntry[] = Array.from({ length: 15 }, (_, i) => ({
      id: `p-${i}`,
      name: `photo_${i}.jpg`,
      url: `https://example.com/${i}.jpg`,
      category: i < 14 ? "exterior" : "interior", // 14 ext, 1 int -> buildBasicImSlides gives 1 slide (not 2!)
      caption: `사진 ${i + 1}`,
    }));

    const slides = buildBasicImSlides({
      cleanCoverTitle: "가상 빌딩",
      address: "서울특별시 마포구 동교동",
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
      photoEntries: fifteenPhotos,
      handoverNote: "협의",
      brokerageName: "가상중개법인",
      brokerName: "김중개",
      brokerPhone: "02-555-1234",
    });
    const photoSlideCount = slides.filter((s) => s.unitId === "im-unit-photos").length;
    expect(photoSlideCount).toBe(1);

    render(
      <div>
        <ImEditorPanels
          {...makeBaseEditorProps({
            photoEntries: fifteenPhotos,
            photoNames: fifteenPhotos.map((p) => p.name),
          })}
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
          cleanCoverTitle="가상 빌딩"
          address="서울특별시 마포구 동교동"
          askingPriceManwon={750_000}
          calculatedYield={4.1}
          postureKoreanLabel="임대수익용"
          photoEntries={fifteenPhotos}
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
          brokerageName="가상중개법인"
          brokerName="김중개"
          brokerPhone="02-555-1234"
          handoverNote="협의"
          activeSlideFilter="all"
          onChangeSlideFilter={vi.fn()}
          basicImSlides={slides}
          renderSlideCard={() => null}
        />
        <ImSlideVisualCard
          slide={slides.find((s) => s.id === "06")!}
          totalSlides={slides.length}
          activeUnitId="im-unit-rentroll"
          onFocusUnit={vi.fn()}
          postureKoreanLabel="임대수익용"
          axiosHighlights={DEFAULT_IM_AXIOS_HIGHLIGHTS}
          rentRoll={SAMPLE_RENT_ROLL}
          photoEntries={[]}
          zoning="제2종일반주거지역"
          gfaSqm="1088.6"
          totalRentManwon={380}
          brokerageName="가상중개법인"
          disclosurePolicy={{ hideAddressDetail: true, hideTenantNames: true }}
        />
      </div>,
    );

    const banner = screen.getByTestId("im-photo-slide-allocation-banner");
    expect(banner.textContent).toContain("총 15장");
    expect(banner.textContent).toContain("미리보기 4장 · +11장");
    expect(banner.textContent).toContain("PPTX 앞 12장 반영 · 제외 3장");
    expect(banner.textContent).toContain("PPT 1면");

    const overflowIndicator = screen.getByTestId("im-mobile-photos-overflow-indicator");
    expect(overflowIndicator.textContent).toContain("총 15장 중 4장 미리보기");
    expect(overflowIndicator.textContent).toContain("+11장 더보기");

    const pill = screen.getByTestId("im-slide-active-pill-06");
    expect(pill.className).not.toContain("absolute");
    expect(pill.className).toContain("shrink-0");
    expect(pill.closest('[data-theme-lock="dark"]')).not.toBeNull();
  });
});
