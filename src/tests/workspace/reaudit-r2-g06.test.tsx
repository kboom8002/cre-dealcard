// @vitest-environment jsdom
/**
 * @file src/tests/workspace/reaudit-r2-g06.test.tsx
 * @description R2-G06-01..06 acceptance verification for Newsletter DealSlotAssigner
 * responsive layout, preview sync safe scroll, selection limit & focus restore,
 * and narrow-column history offline reply form wrapping.
 */

import React, { act } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import {
  DealSlotAssigner,
  MAX_NEWSLETTER_FEATURED_DEALS,
  type AssignableDealItem,
} from "@/components/magazine-editor/DealSlotAssigner";
import { NewsletterHistoryStepPanel } from "@/app/(broker)/broker/magazine-editor/_components/NewsletterHistoryStepPanel";
import { useEditorPreviewSync } from "@/components/workspace/preview-sync/useEditorPreviewSync";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function build26CandidateDeals(): AssignableDealItem[] {
  return Array.from({ length: 26 }, (_, idx) => ({
    id: `deal-cand-${String(idx + 1).padStart(2, "0")}`,
    title: `서울 강남구 테헤란로 코너 프라임 사옥 ${idx + 1}호`,
    address: `서울특별시 강남구 역삼동 70${idx % 9}-1${idx % 7} 테헤란로변 코너`,
    price: `${95 + idx}억`,
    priceBand: `${90 + idx}억 ~ ${100 + idx}억`,
    areaLabel: "연면적 520평 (1,719㎡)",
    yield: `${(3.8 + (idx % 5) * 0.2).toFixed(1)}%`,
    photoUrl: null,
    areaSignal: "역삼동",
    assetType: "중소형 빌딩",
  }));
}

describe("R2-G06: Newsletter DealSlotAssigner, PreviewSync & History Narrow Column", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it("R2-G06-01: DealSlotAssigner uses responsive vertical stack below sm with Korean break-keep and concise single checkbox", async () => {
    const deals = build26CandidateDeals();

    await act(async () => {
      root.render(
        <DealSlotAssigner
          deals={deals}
          selectedDealIds={["deal-cand-01"]}
          onToggleDeal={vi.fn()}
          expanded={true}
        />,
      );
    });

    const listItems = container.querySelectorAll('[data-testid^="deal-slot-item-"]');
    expect(listItems).toHaveLength(26);

    const firstItem = container.querySelector('[data-testid="deal-slot-item-deal-cand-01"]')!;
    const labelEl = firstItem.querySelector("label")!;
    expect(labelEl.className).toContain("flex-col");
    expect(labelEl.className).toContain("sm:flex-row");

    // Title & summary preserve break-keep Korean word integrity
    const paragraphs = Array.from(firstItem.querySelectorAll("p"));
    expect(paragraphs.every((p) => p.className.includes("break-keep"))).toBe(true);
    expect(paragraphs[0].textContent).toContain("테헤란로 코너 프라임 사옥 1호");
    expect(paragraphs[1].textContent).toContain("연면적 520평");

    // Visual status badge inside label is aria-hidden so checkbox is announced once
    const badgeSpan = firstItem.querySelector('label > span[aria-hidden="true"]');
    expect(badgeSpan?.textContent).toContain("✓ 선택됨");
  });

  it("R2-G06-02 & R2-G06-03: useEditorPreviewSync jumps immediately and clears sticky top/bottom bars without clobbering user scroll", async () => {
    const scrollIntoViewMock = vi.fn();
    const scrollByMock = vi.fn();
    Object.defineProperty(window, "innerHeight", { value: 844, configurable: true });
    Object.defineProperty(window, "scrollBy", { value: scrollByMock, configurable: true });

    let focusUnitFn!: (unitId: string) => void;
    const onSelectTabSpy = vi.fn();

    function SyncHarness() {
      const [activeTab, setActiveTab] = React.useState<"intro" | "content">("intro");
      const units = React.useMemo(
        () => ({
          picks: {
            unitId: "picks",
            label: "추천 매물",
            tab: "content" as const,
            editorSelector: '[data-testid="deal-slot-assigner"]',
            focusSelector: '[data-testid="deal-slot-assigner"]',
          },
        }),
        [],
      );
      const api = useEditorPreviewSync<"intro" | "content">({
        units,
        activeTab,
        onSelectTab: (tab) => {
          onSelectTabSpy(tab);
          setActiveTab(tab);
        },
      });
      focusUnitFn = api.focusEditorUnit;
      return (
        <div>
          <header data-testid="workspace-topbar" style={{ height: "64px" }} />
          <div data-testid="workspace-primary-action-mirror" style={{ height: "76px" }} />
          <div data-testid="deal-slot-assigner" tabIndex={-1}>
            추천 매물 영역
          </div>
        </div>
      );
    }

    await act(async () => {
      root.render(<SyncHarness />);
    });

    const topbar = container.querySelector<HTMLElement>('[data-testid="workspace-topbar"]')!;
    const mirrorBar = container.querySelector<HTMLElement>('[data-testid="workspace-primary-action-mirror"]')!;
    const targetEl = container.querySelector<HTMLElement>('[data-testid="deal-slot-assigner"]')!;

    vi.spyOn(topbar, "getBoundingClientRect").mockReturnValue({
      top: 0,
      bottom: 64,
      height: 64,
      left: 0,
      right: 390,
      width: 390,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    vi.spyOn(mirrorBar, "getBoundingClientRect").mockReturnValue({
      top: 768,
      bottom: 844,
      height: 76,
      left: 0,
      right: 390,
      width: 390,
      x: 0,
      y: 768,
      toJSON: () => ({}),
    });
    // Simulate element overlapping the bottom mirror bar after initial scroll
    vi.spyOn(targetEl, "getBoundingClientRect").mockReturnValue({
      top: 740,
      bottom: 830,
      height: 90,
      left: 0,
      right: 390,
      width: 390,
      x: 0,
      y: 740,
      toJSON: () => ({}),
    });
    targetEl.scrollIntoView = scrollIntoViewMock;

    await act(async () => {
      focusUnitFn("picks");
      await new Promise((resolve) => setTimeout(resolve, 60));
    });
    expect(onSelectTabSpy).toHaveBeenCalledWith("content");

    expect(scrollIntoViewMock).toHaveBeenCalledWith(
      expect.objectContaining({ behavior: "auto", block: "center" }),
    );
    // Because target bottom (830) > safeBottom (768 - 14 = 754), scrollBy adjusts downward
    expect(scrollByMock).toHaveBeenCalled();
  });

  it("R2-G06-04 & R2-G06-06: DealSlotAssigner enforces 6-deal cap, preserves selection order & restores focus after toggle", async () => {
    const deals = build26CandidateDeals();
    const initialSelected = deals.slice(0, 5).map((d) => d.id);
    const onToggle = vi.fn();
    const onReplace = vi.fn();

    function StatefulAssigner() {
      const [selected, setSelected] = React.useState<string[]>(initialSelected);
      return (
        <DealSlotAssigner
          deals={deals}
          selectedDealIds={selected}
          expanded={true}
          onToggleDeal={(id) => {
            onToggle(id);
            setSelected((prev) =>
              prev.includes(id)
                ? prev.filter((x) => x !== id)
                : prev.length >= MAX_NEWSLETTER_FEATURED_DEALS
                  ? prev
                  : [...prev, id],
            );
          }}
          onRequestReplaceDeal={onReplace}
        />
      );
    }

    await act(async () => {
      root.render(<StatefulAssigner />);
    });

    const sixthCheckbox = document.getElementById("deal-checkbox-deal-cand-06") as HTMLInputElement;
    const rafMock = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((cb: FrameRequestCallback) => {
        cb(0);
        return 1;
      });

    await act(async () => {
      sixthCheckbox.focus();
      sixthCheckbox.click();
    });

    expect(onToggle).toHaveBeenCalledWith("deal-cand-06");
    expect(
      container.querySelector('[data-testid="deal-slot-selected-count"]')?.textContent,
    ).toContain("6/6");

    // Focus remains on the toggled checkbox even after picked-first reorder
    const reorderedSixthCheckbox = document.getElementById("deal-checkbox-deal-cand-06");
    expect(document.activeElement).toBe(reorderedSixthCheckbox);
    rafMock.mockRestore();

    // 7th candidate is disabled and exposes explicit replace button instead of auto-replacing
    const seventhCheckbox = document.getElementById("deal-checkbox-deal-cand-07") as HTMLInputElement;
    expect(seventhCheckbox.disabled).toBe(true);
    const replaceBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="deal-slot-replace-trigger-deal-cand-07"]',
    )!;
    expect(replaceBtn.textContent).toContain("기존 6개 중 1개와 바꾸기");

    await act(async () => {
      replaceBtn.click();
    });
    expect(onReplace).toHaveBeenCalledWith("deal-cand-07");
  });

  it("R2-G06-05: NewsletterHistoryStepPanel wraps offline reply inputs and submit button cleanly inside narrow column without horizontal overflow", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true, subscribers: [] }), { status: 200 }),
    );
    const onIncrement = vi.fn();
    await act(async () => {
      root.render(
        <div style={{ width: "460px" }}>
          <NewsletterHistoryStepPanel
            historyReceipts={[]}
            historyDistributions={[]}
            historyLoading={false}
            historyError={null}
            cancellingSchedule={false}
            onRefreshHistory={vi.fn()}
            onCancelSchedule={vi.fn()}
            insightsTab="subscribers"
            onChangeInsightsTab={vi.fn()}
            brokerSlug="kim-broker"
            brokerName="김중개"
            sendDisabled={false}
            issueDateStr="2026-12-15"
            editionId="ed-long-01"
            editionLabel="제48호 · 2026년 12월 긴 제목의 상업용 부동산 월간 리포트"
            headline="역삼동·삼성동 중소형 빌딩 시세 동향"
            deals={[{ id: "d-1", title: "가상 매물 A" }]}
            onIncrementOfflineInquiry={onIncrement}
          />
        </div>,
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    fetchSpy.mockRestore();

    const formGrid = container.querySelector<HTMLElement>('[data-testid="offline-reply-form-grid"]')!;
    expect(formGrid.className).toContain("flex-col");
    expect(formGrid.className).toContain("max-w-full");
    expect(formGrid.className).not.toContain("grid-cols-[1fr_auto_1.4fr_auto]");

    const submitBtn = container.querySelector<HTMLButtonElement>(
      '[data-testid="increment-offline-inquiry-btn"]',
    )!;
    expect(submitBtn).not.toBeNull();
    expect(submitBtn.type).toBe("button");
  });
});
