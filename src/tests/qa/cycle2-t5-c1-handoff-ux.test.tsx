// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { Card4ConfirmCard } from "@/components/broker/deal-card/Card4ConfirmCard";
import type { Card4Data } from "@/lib/deal-card/card4-schema";
import { CTALadder } from "@/components/teaser/CTALadder";
import { ImEditorPanels } from "@/app/(broker)/broker/w/im/_components/ImEditorPanels";

describe("Cycle 2 T5 — C1 Handoff UX Connections & Mobile Physics Guards", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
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

  it("P1-2: CTALadder keeps side-by-side 56px buttons at 21px xlarge (no grid-cols-1 stacking)", () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ verified: false }), { status: 200 }));

    act(() => {
      root.render(
        <CTALadder
          buildingId="bld-c2-cta"
          teaserConfigId="tc-c2-cta"
          brokerPhone="02-555-0199"
          hasImDoc={true}
        />,
      );
    });

    const stickyCta = container.querySelector('[data-testid="public-dealcard-sticky-cta"]');
    expect(stickyCta).not.toBeNull();
    expect(stickyCta?.className).not.toContain("grid-cols-1");
    expect(container.querySelector('[data-testid="public-dealcard-call-btn"]')?.className).toContain("min-h-[56px]");
    expect(container.querySelector('[data-testid="public-dealcard-im-request-btn"]')?.className).toContain("min-h-[56px]");
    expect(fetchSpy).toHaveBeenCalled();
  });

  it("3-1 / 3-2 / 3-3 / 3-5: Card4ConfirmCard renders dealNote row only when present, collapsed editorNotices with gu-switch, and allowedSlots guard", () => {
    const baseCard: Card4Data = {
      posture: "income",
      region: "서울 마포구 서교동",
      use: "임대형 빌딩",
      area: "연면적 500~600평",
      priceBand: "90억대",
      headline: "서교동 역세권 코너 빌딩",
      points: [
        "합정역 도보 6분 입지",
        "1층 카페 등 업종 분산",
        "승강기·주차 여건 확보",
      ],
      pointCandidates: [
        { text: "추가 후보 1번 문구", axis: "yield", allowedSlots: [0] },
        { text: "추가 후보 2번 문구", axis: "location" },
        { text: "추가 후보 3번 문구", axis: "building" },
        { text: "추가 후보 4번 문구", axis: "value" },
      ],
      provenance: { points: ["public", "ai", "broker"] },
      card4_version: 1,
    };

    const onChange = vi.fn();
    const onNoticesChange = vi.fn();

    // Without dealNote & editorNotices: both must occupy 0px (not rendered)
    act(() => {
      root.render(
        <Card4ConfirmCard
          card4={baseCard}
          onChange={onChange}
          editorNotices={[]}
          onEditorNoticesChange={onNoticesChange}
        />,
      );
    });
    expect(container.querySelector('[data-testid="card4-deal-note-readonly"]')).toBeNull();
    expect(container.querySelector('[data-testid="card4-editor-notices-toggle"]')).toBeNull();

    // With dealNote + reidentification_high notice: both appear, notices collapsed by default
    act(() => {
      root.render(
        <Card4ConfirmCard
          card4={{ ...baseCard, dealNote: "참고: 일부 층 명도 소송 진행 중" }}
          onChange={onChange}
          editorNotices={[
            {
              code: "reidentification_high",
              text: "동 단위·층수·연식이 함께 들어가 건물이 특정될 수 있어요. 지역을 '구 단위'로 넓히는 것을 권장합니다.",
            },
          ]}
          onEditorNoticesChange={onNoticesChange}
        />,
      );
    });

    const dealNoteRow = container.querySelector('[data-testid="card4-deal-note-readonly"]');
    expect(dealNoteRow?.textContent).toContain("참고: 일부 층 명도 소송 진행 중");

    const noticeDetails = container.querySelector(
      '[data-testid="card4-editor-notices-toggle"]',
    ) as HTMLDetailsElement | null;
    expect(noticeDetails).not.toBeNull();
    expect(noticeDetails?.open).toBe(false);

    // 1-tap gu generalization button switches region & disclosurePolicy.regionLevel
    const guBtn = container.querySelector(
      '[data-testid="card4-generalize-gu-btn"]',
    ) as HTMLButtonElement | null;
    expect(guBtn).not.toBeNull();
    act(() => {
      guBtn?.click();
    });
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({
        region: "서울 마포구",
        disclosurePolicy: expect.objectContaining({ regionLevel: "gu" }),
      }),
    );
    expect(onNoticesChange).toHaveBeenCalledWith([]);

    // allowedSlots: [0] enables slot 0, disables slots 1 & 2
    const swap0 = container.querySelector(
      '[data-testid="card4-swap-candidate-0-to-0"]',
    ) as HTMLButtonElement | null;
    const swap1 = container.querySelector(
      '[data-testid="card4-swap-candidate-0-to-1"]',
    ) as HTMLButtonElement | null;
    expect(swap0?.disabled).toBe(false);
    expect(swap1?.disabled).toBe(true);

    // §4 #2: default shows 3 candidates with "더 보기" toggle
    expect(container.querySelector('[data-testid="card4-ai-candidate-2"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="card4-ai-candidate-3"]')).toBeNull();
    const moreBtn = container.querySelector(
      '[data-testid="card4-ai-candidates-more-btn"]',
    ) as HTMLButtonElement | null;
    expect(moreBtn?.textContent).toContain("후보 1개 더 보기");
    act(() => {
      moreBtn?.click();
    });
    expect(container.querySelector('[data-testid="card4-ai-candidate-3"]')).not.toBeNull();
  });

  it("3-4: ImEditorPanels Step 3 renders collapsed reserveHighlights tray and invokes swap callback", () => {
    const onSwapReserveHighlight = vi.fn();
    act(() => {
      root.render(
        <ImEditorPanels
          currentItem={null}
          selectedId="im-test"
          activeEditorTab="axios_brief"
          onChangeEditorTab={vi.fn()}
          isProvisioningSheet={false}
          onOpenBottomSheet={vi.fn()}
          isDownloadingPptx={false}
          onDownloadPptx={vi.fn()}
          onOpenStudio={vi.fn()}
          actionAlert={null}
          onClearActionAlert={vi.fn()}
          onNotifyEditorFocus={vi.fn()}
          onCreateNew={vi.fn()}
          normalizedPosture="core_income"
          onChangePosture={vi.fn()}
          imTitle="테스트 빌딩"
          onChangeTitle={vi.fn()}
          address="서울 마포구 서교동 395-12"
          onChangeAddress={vi.fn()}
          isLookingUpAddress={false}
          onLookupAddress={vi.fn()}
          askingPriceManwon={950000}
          priceBandStr="90억대"
          formattedWonDisplay="9,500,000,000"
          onWonFocus={vi.fn()}
          onWonBlur={vi.fn()}
          onWonPriceChange={vi.fn()}
          isPriceCalcOpen={false}
          onTogglePriceCalc={vi.fn()}
          onSetDirectAskingPriceManwon={vi.fn()}
          priceEokPart={95}
          priceManwonRemainder={0}
          onSplitPriceChange={vi.fn()}
          gfaSqm="1000"
          onChangeGfaSqm={vi.fn()}
          landAreaSqm="300"
          onChangeLandAreaSqm={vi.fn()}
          onSwapGfaAndLand={vi.fn()}
          zoning="제2종일반주거지역"
          onChangeZoning={vi.fn()}
          completionDate="2018-05-01"
          onChangeCompletionDate={vi.fn()}
          rentRoll={[]}
          onChangeRentRoll={vi.fn()}
          totalDepositManwon={0}
          totalRentManwon={0}
          calculatedYield={0}
          isRentRollImportOpen={false}
          onToggleRentRollImport={vi.fn()}
          onExcelRentRollImport={vi.fn()}
          axiosHighlights={[
            { headline: "핵심 1", brief: "설명 1", tone: "amber" },
            { headline: "핵심 2", brief: "설명 2", tone: "sky" },
            { headline: "핵심 3", brief: "설명 3", tone: "mint" },
          ]}
          onChangeAxiosHighlights={vi.fn()}
          postitStyles={{
            amber: { label: "노랑", bg: "", border: "", badge: "", text: "" },
            sky: { label: "하늘", bg: "", border: "", badge: "", text: "" },
            mint: { label: "초록", bg: "", border: "", badge: "", text: "" },
          } as any}
          isAiPointsBusy={false}
          onReclusterImAxios={vi.fn()}
          reserveHighlights={[
            { title: "대체 추천 제목", body: "대체 추천 설명 문장입니다." },
          ]}
          onSwapReserveHighlight={onSwapReserveHighlight}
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
          photoEntries={[]}
          photoNames={[]}
          isDraggingPhotos={false}
          onSetDraggingPhotos={vi.fn()}
          isCompressingPhotos={false}
          onFilesSelected={vi.fn()}
          onRemovePhotoAtIndex={vi.fn()}
          isGenerating={false}
          generateButtonLabel="생성"
          onQuickGenerate={vi.fn()}
        />,
      );
    });

    const tray = container.querySelector(
      '[data-testid="im-reserve-highlights-tray"]',
    ) as HTMLDetailsElement | null;
    expect(tray).not.toBeNull();
    expect(tray?.open).toBe(false);
    expect(tray?.textContent).toContain("다른 추천 문구 보기 (1)");

    const swapBtn = container.querySelector(
      '[data-testid="im-swap-reserve-0-to-1"]',
    ) as HTMLButtonElement | null;
    expect(swapBtn).not.toBeNull();
    act(() => {
      swapBtn?.click();
    });
    expect(onSwapReserveHighlight).toHaveBeenCalledWith(0, 1);
  });

  it("P1-3 ②: mobile-im-viewer mounts InAppBrowserBanner outside sticky floating-action-bar", () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/(public)/im-lite/[buildingId]/mobile-im-viewer.tsx"),
      "utf8",
    );
    expect(src).toContain("inAppWebView && dismissedWebViewBanner");
    expect(src).toContain("<InAppBrowserBanner compactCollapsible />");
  });
});
