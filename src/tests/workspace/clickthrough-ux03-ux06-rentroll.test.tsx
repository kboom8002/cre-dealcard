// @vitest-environment jsdom
/**
 * @file src/tests/workspace/clickthrough-ux03-ux06-rentroll.test.tsx
 * @description Clickthrough Audit Remediation Suite for UX-03 (P0) & UX-06 (P1):
 *  - UX-03 (C03-1..C03-4, X07): Shared mobile+desktop deletion ledger, docScopeKey isolation,
 *    merged_contract anchor & last-row delete confirmation, delta inverse-operation undo
 *    preserving subsequent edits, single consumption across 639px<->640px resize & Ctrl+Z,
 *    and delayed save response survival via useWorkspaceAutosave.
 *  - UX-06 (C06-1..C06-4, X04): Single summarizeRentRollContracts SSOT across desktop & mobile,
 *    3 distinct units (상태 확인 X/Y호실, 집계 계약 Z건, 임대 금액 미입력 W호실),
 *    clickable jump-to-first-missing-amount row, and "어떻게 셌나요?" disclosure.
 */

import React, { act, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";

import fixtures from "../../../docs/chatgpt-ux/2026-12-15-clickthrough/qa/fixtures.json";
import { RentRollGrid } from "@/components/workspace/RentRollGrid";
import { MobileRentRollCards } from "@/components/workspace/MobileRentRollCards";
import { summarizeRentRollContracts } from "@/lib/rent-roll/summarize-contracts";
import type { RentRollRowItem, RentRollStatus } from "@/lib/rent-roll/tsv-parser";
import { useWorkspaceAutosave } from "@/lib/hooks/useWorkspaceAutosave";
import {
  ImEditorPanels,
  type ImEditorPanelsProps,
} from "@/app/(broker)/broker/w/im/_components/ImEditorPanels";
import type { ImListItem } from "@/app/(broker)/broker/w/im/_components/im-workspace-types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function setViewportWidth(widthPx: number) {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    writable: true,
    value: widthPx,
  });
  window.dispatchEvent(new Event("resize"));
}

function setNativeInputValue(el: HTMLInputElement, nextValue: string) {
  const setter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    "value"
  )?.set;
  setter?.call(el, nextValue);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function makeFixtureBaseRows(): RentRollRowItem[] {
  return fixtures.rent.map((r) => ({
    id: r.id,
    floor: r.floor,
    unit: r.unit,
    use: "근린생활시설",
    tenantName: `임차인-${r.id}`,
    depositManwon: r.depositManwon,
    monthlyRentManwon: r.monthlyRentManwon,
    maintenanceManwon: 0,
    leaseExpiry: "2028-12",
    status: r.status as RentRollStatus,
    contractGroup: r.group,
  }));
}

function makeMinimalImEditorProps(
  item: ImListItem,
  rentRoll: RentRollRowItem[],
  onChangeRentRoll: (rows: RentRollRowItem[]) => void
): ImEditorPanelsProps {
  const summary = summarizeRentRollContracts(rentRoll);
  return {
    currentItem: item,
    selectedId: item.id,
    activeEditorTab: "rentroll",
    onChangeEditorTab: vi.fn(),
    isProvisioningSheet: false,
    onOpenBottomSheet: vi.fn(),
    isDownloadingPptx: false,
    actionAlert: null,
    onClearActionAlert: vi.fn(),
    onNotifyEditorFocus: vi.fn(),
    onCreateNew: vi.fn(),
    normalizedPosture: "core_income",
    onChangePosture: vi.fn(),
    imTitle: item.title,
    onChangeTitle: vi.fn(),
    address: item.address,
    onChangeAddress: vi.fn(),
    isLookingUpAddress: false,
    onLookupAddress: vi.fn(),
    askingPriceManwon: item.askingPriceManwon ?? 750000,
    priceBandStr: "70~80억",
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
    gfaSqm: "990",
    onChangeGfaSqm: vi.fn(),
    landAreaSqm: "330",
    onChangeLandAreaSqm: vi.fn(),
    onSwapGfaAndLand: vi.fn(),
    zoning: "제2종일반주거지역",
    onChangeZoning: vi.fn(),
    completionDate: "2019-06",
    onChangeCompletionDate: vi.fn(),
    rentRoll,
    onChangeRentRoll,
    totalDepositManwon: summary.totalDepositManwon,
    totalRentManwon: summary.totalMonthlyRentManwon,
    calculatedYield: 2.5,
    isRentRollImportOpen: false,
    onToggleRentRollImport: vi.fn(),
    onExcelRentRollImport: vi.fn(),
    axiosHighlights: [],
    onChangeAxiosHighlights: vi.fn(),
    postitStyles: {
      amber: {
        bg: "bg-amber-50",
        border: "border-amber-200",
        badgeBg: "bg-amber-100",
        badgeText: "text-amber-900",
        label: "핵심 1",
      },
      sky: {
        bg: "bg-sky-50",
        border: "border-sky-200",
        badgeBg: "bg-sky-100",
        badgeText: "text-sky-900",
        label: "핵심 2",
      },
      mint: {
        bg: "bg-emerald-50",
        border: "border-emerald-200",
        badgeBg: "bg-emerald-100",
        badgeText: "text-emerald-900",
        label: "핵심 3",
      },
    },
    isAiPointsBusy: false,
    onReclusterImAxios: vi.fn(),
    isBrokerSectionOpen: false,
    onToggleBrokerSection: vi.fn(),
    onMarkBrokerSectionTouched: vi.fn(),
    handoverNote: "",
    onChangeHandoverNote: vi.fn(),
    brokerageName: "가상중개법인",
    onChangeBrokerageName: vi.fn(),
    brokerName: "김중개",
    onChangeBrokerName: vi.fn(),
    brokerPhone: "010-0000-0000",
    onChangeBrokerPhone: vi.fn(),
    photoEntries: [],
    photoNames: [],
    isDraggingPhotos: false,
    onSetDraggingPhotos: vi.fn(),
    isCompressingPhotos: false,
    onFilesSelected: vi.fn(),
    onRemovePhotoAtIndex: vi.fn(),
    isGenerating: false,
    generateButtonLabel: "IM 발행",
    onQuickGenerate: vi.fn(),
  };
}

describe("Clickthrough UX-03 & UX-06 RentRoll Remediation", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    setViewportWidth(1440);
    window.localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("UX-03: Shared Mobile + Desktop Deletion Ledger & Delta Undo", () => {
    it("C03-1 (390px mobile): deletes 301호 (940 -> 670), restores via undo bar & recent-delete disclosure (670 -> 940, deposit 13,000), preserves ID/group/order/focus, and survives reopen", () => {
      setViewportWidth(390);
      let persistedStore: RentRollRowItem[] = makeFixtureBaseRows();

      function ControlledHarness() {
        const [rows, setRows] = useState<RentRollRowItem[]>(() =>
          persistedStore.map((r) => ({ ...r }))
        );
        return (
          <RentRollGrid
            docScopeKey="im-A"
            rows={rows}
            onChange={(next) => {
              persistedStore = next.map((r) => ({ ...r }));
              setRows(next);
            }}
          />
        );
      }

      act(() => {
        root.render(<ControlledHarness />);
      });

      // Verify initial 390px mobile summary: 940만 원 & deposit 13,000 (1억 3,000만 원)
      const getMobileRentEl = () =>
        container.querySelector('[data-testid="mobile-rent-roll-total-monthly-rent"]')!;
      const getMobileDepEl = () =>
        container.querySelector('[data-testid="mobile-rent-roll-total-deposit"]')!;

      expect(getMobileRentEl().getAttribute("data-monthly-rent-manwon")).toBe(
        String(fixtures.expected.base)
      );
      expect(getMobileRentEl().textContent).toContain("940만 원");
      expect(getMobileDepEl().getAttribute("data-deposit-manwon")).toBe(
        String(fixtures.expected.deposit)
      );

      // Select 3F (U3 / 301호) tab on mobile and delete it
      const tabU3 = container.querySelector<HTMLButtonElement>(
        '[data-testid="mobile-rr-floor-tab-U3"]'
      )!;
      expect(tabU3).not.toBeNull();
      act(() => {
        tabU3.click();
      });

      const deleteBtn = container.querySelector<HTMLButtonElement>(
        '[data-testid="mobile-rr-delete-row-btn"]'
      )!;
      expect(deleteBtn).not.toBeNull();
      act(() => {
        deleteBtn.click();
      });

      // Sum drops 940 -> 670
      expect(getMobileRentEl().getAttribute("data-monthly-rent-manwon")).toBe(
        String(fixtures.expected.deleteOriginal301)
      );
      expect(getMobileRentEl().textContent).toContain("670만 원");
      expect(persistedStore.map((r) => r.id)).toEqual(["U1", "U2"]);

      // Non-obscured undo banner & persistent recent-delete chip both render on 390px mobile
      const undoBanner = container.querySelector('[data-testid="rentroll-undo-delete-banner"]')!;
      const undoBtn = container.querySelector<HTMLButtonElement>(
        '[data-testid="rentroll-undo-delete-btn"]'
      )!;
      const recentToggle = container.querySelector<HTMLButtonElement>(
        '[data-testid="rentroll-recent-deletes-toggle"]'
      )!;
      expect(undoBanner).not.toBeNull();
      expect(undoBanner.textContent).toContain("3층 301호를 삭제했어요");
      expect(undoBtn.textContent).toBe("되돌리기");
      expect(undoBtn.className).toContain("min-h-[44px]");
      expect(recentToggle.className).toContain("min-h-[44px]");

      // Click [되돌리기] -> restores 940만 원, deposit 13,000, exact ID/group/order, and focus on U3
      act(() => {
        undoBtn.click();
      });

      expect(getMobileRentEl().getAttribute("data-monthly-rent-manwon")).toBe(
        String(fixtures.expected.restoreOriginal301)
      );
      expect(getMobileRentEl().textContent).toContain("940만 원");
      expect(getMobileDepEl().getAttribute("data-deposit-manwon")).toBe("13000");
      expect(persistedStore.map((r) => r.id)).toEqual(["U1", "U2", "U3"]);
      expect(persistedStore[2]).toMatchObject({
        id: "U3",
        floor: "3F",
        unit: "301호",
        contractGroup: "K2",
        depositManwon: 4000,
        monthlyRentManwon: 270,
      });

      const restoredTabU3 = container.querySelector<HTMLButtonElement>(
        '[data-testid="mobile-rr-floor-tab-U3"]'
      )!;
      expect(document.activeElement).toBe(restoredTabU3);

      // Also verify recovery via "최근 삭제 복구" disclosure even after folding immediate banner
      act(() => {
        container
          .querySelector<HTMLButtonElement>('[data-testid="mobile-rr-delete-row-btn"]')!
          .click();
      });
      expect(persistedStore).toHaveLength(2);
      act(() => {
        container
          .querySelector<HTMLButtonElement>('[data-testid="rentroll-undo-banner-dismiss-btn"]')!
          .click();
      });
      expect(container.querySelector('[data-testid="rentroll-undo-delete-banner"]')).toBeNull();
      act(() => {
        container
          .querySelector<HTMLButtonElement>('[data-testid="rentroll-recent-deletes-toggle"]')!
          .click();
      });
      const recentRestoreBtn = container.querySelector<HTMLButtonElement>(
        '[data-testid^="rentroll-recent-restore-btn-"]'
      )!;
      expect(recentRestoreBtn).not.toBeNull();
      act(() => {
        recentRestoreBtn.click();
      });
      expect(persistedStore.map((r) => r.id)).toEqual(["U1", "U2", "U3"]);

      // Unmount and reopen from persistedStore -> 3 rows, 940만 원, 13,000만 원 preserved
      act(() => {
        root.unmount();
      });
      root = createRoot(container);
      act(() => {
        root.render(<ControlledHarness />);
      });
      expect(getMobileRentEl().getAttribute("data-monthly-rent-manwon")).toBe("940");
      expect(getMobileDepEl().getAttribute("data-deposit-manwon")).toBe("13000");
      expect(persistedStore.map((r) => r.id)).toEqual(["U1", "U2", "U3"]);
    });

    it("C03-2 (639px <-> 640px resize): banner button and Ctrl+Z consume the same deletion event once with 0 duplicate rows in both resize directions", () => {
      let latestRows: RentRollRowItem[] = makeFixtureBaseRows();

      function ResizeHarness() {
        const [rows, setRows] = useState<RentRollRowItem[]>(() => makeFixtureBaseRows());
        return (
          <RentRollGrid
            docScopeKey="im-resize"
            rows={rows}
            onChange={(next) => {
              latestRows = next;
              setRows(next);
            }}
          />
        );
      }

      // Direction A: Delete at 639px (mobile) -> resize to 640px (desktop) -> click banner + press Ctrl+Z
      setViewportWidth(639);
      act(() => {
        root.render(<ResizeHarness />);
      });
      expect(container.querySelector('[data-testid="mobile-rent-roll-cards"]')).not.toBeNull();

      act(() => {
        container
          .querySelector<HTMLButtonElement>('[data-testid="mobile-rr-floor-tab-U3"]')!
          .click();
      });
      act(() => {
        container
          .querySelector<HTMLButtonElement>('[data-testid="mobile-rr-delete-row-btn"]')!
          .click();
      });
      expect(latestRows.map((r) => r.id)).toEqual(["U1", "U2"]);

      // Resize to 640px desktop
      act(() => {
        setViewportWidth(640);
      });
      expect(container.querySelector('[data-testid="rent-roll-grid"]')).not.toBeNull();
      const desktopUndoBtn = container.querySelector<HTMLButtonElement>(
        '[data-testid="rentroll-undo-delete-btn"]'
      )!;
      expect(desktopUndoBtn).not.toBeNull();

      // Undo #1 via banner button
      act(() => {
        desktopUndoBtn.click();
      });
      expect(latestRows.map((r) => r.id)).toEqual(["U1", "U2", "U3"]);

      // Undo #2 via Ctrl+Z -> MUST NOT duplicate U3
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true })
        );
      });
      expect(latestRows.map((r) => r.id)).toEqual(["U1", "U2", "U3"]);
      expect(latestRows.filter((r) => r.id === "U3")).toHaveLength(1);

      // Direction B: Delete at 640px (desktop) -> resize to 639px (mobile) -> press Ctrl+Z twice
      const desktopDeleteU3 = container.querySelector<HTMLButtonElement>(
        '[data-testid="rentroll-delete-row-2"]'
      )!;
      act(() => {
        desktopDeleteU3.click();
      });
      expect(latestRows.map((r) => r.id)).toEqual(["U1", "U2"]);

      act(() => {
        setViewportWidth(639);
      });
      expect(container.querySelector('[data-testid="mobile-rent-roll-cards"]')).not.toBeNull();
      expect(container.querySelector('[data-testid="rentroll-undo-delete-banner"]')).not.toBeNull();

      // Undo #1 via Ctrl+Z on mobile width
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true })
        );
      });
      expect(latestRows.map((r) => r.id)).toEqual(["U1", "U2", "U3"]);
      expect(container.querySelector('[data-testid="rentroll-undo-delete-banner"]')).toBeNull();

      // Undo #2 via Ctrl+Z again -> 0 duplicates
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true })
        );
      });
      expect(latestRows.map((r) => r.id)).toEqual(["U1", "U2", "U3"]);
      expect(latestRows.filter((r) => r.id === "U3")).toHaveLength(1);
    });

    it("C03-3 & X07: deleting 301호 (270), editing 201호 to 300, restoring 301호 preserves 201호=300 + 301호=270 (total 950만 원) even when earlier delete save response resolves late", async () => {
      vi.useFakeTimers();
      setViewportWidth(390);

      let serverSavedRows: RentRollRowItem[] = makeFixtureBaseRows();
      const saveCallOrder: Array<{ label: string; sum: number }> = [];
      let resolveFirstDeleteSave: (() => void) | null = null;

      function AutosaveRentRollHarness() {
        const [rows, setRows] = useState<RentRollRowItem[]>(() => makeFixtureBaseRows());
        useWorkspaceAutosave<RentRollRowItem[]>({
          id: "im-A",
          ready: true,
          enabled: true,
          data: rows,
          debounceMs: 50,
          onSave: async ({ data }) => {
            const sum = summarizeRentRollContracts(data).totalMonthlyRentManwon;
            if (sum === 670 && !resolveFirstDeleteSave) {
              saveCallOrder.push({ label: "delete-request-started", sum });
              await new Promise<void>((res) => {
                resolveFirstDeleteSave = res;
              });
              serverSavedRows = data.map((r) => ({ ...r }));
              saveCallOrder.push({ label: "delete-response-arrived-late", sum });
              return { savedData: data };
            }
            saveCallOrder.push({ label: "subsequent-save-completed", sum });
            serverSavedRows = data.map((r) => ({ ...r }));
            return { savedData: data };
          },
        });

        return <RentRollGrid docScopeKey="im-A" rows={rows} onChange={setRows} />;
      }

      act(() => {
        root.render(<AutosaveRentRollHarness />);
      });

      // 1) Delete 301호 (U3, 270만 원) -> sum = 670, kick off slow save #1
      act(() => {
        container
          .querySelector<HTMLButtonElement>('[data-testid="mobile-rr-floor-tab-U3"]')!
          .click();
      });
      act(() => {
        container
          .querySelector<HTMLButtonElement>('[data-testid="mobile-rr-delete-row-btn"]')!
          .click();
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60);
      });
      expect(resolveFirstDeleteSave).not.toBeNull();

      // 2) Edit 201호 (U2) monthly rent from 290 -> 300 while delete save #1 is still in flight
      act(() => {
        container
          .querySelector<HTMLButtonElement>('[data-testid="mobile-rr-floor-tab-U2"]')!
          .click();
      });
      const mobileRentInput = container.querySelector<HTMLInputElement>(
        '[data-testid="mobile-rr-rent-input"]'
      )!;
      expect(mobileRentInput.value).toBe("290");
      act(() => {
        setNativeInputValue(mobileRentInput, "300");
      });

      // 3) Restore 301호 via [되돌리기] -> delta undo keeps 201호=300 and restores 301호=270 (total = 950)
      act(() => {
        container
          .querySelector<HTMLButtonElement>('[data-testid="rentroll-undo-delete-btn"]')!
          .click();
      });

      const mobileRentReadout = container.querySelector(
        '[data-testid="mobile-rent-roll-total-monthly-rent"]'
      )!;
      expect(mobileRentReadout.getAttribute("data-monthly-rent-manwon")).toBe(
        String(fixtures.expected.edit201To300AndRestoreOriginal301)
      );
      expect(mobileRentReadout.textContent).toContain("950만 원");

      // Schedule debounce for the 950 state while save #1 (670) is still unresolved
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60);
      });

      // 4) Now let the delayed delete save response (670) resolve late!
      await act(async () => {
        resolveFirstDeleteSave?.();
        await Promise.resolve();
        await vi.advanceTimersByTimeAsync(60);
      });

      // UI AND re-queried serverSavedRows must BOTH reflect 201호=300 + 301호=270 = 950만 원!
      expect(mobileRentReadout.getAttribute("data-monthly-rent-manwon")).toBe("950");
      const serverSummary = summarizeRentRollContracts(serverSavedRows);
      expect(serverSummary.totalMonthlyRentManwon).toBe(950);
      expect(serverSummary.totalDepositManwon).toBe(13000);
      expect(serverSavedRows.map((r) => ({ id: r.id, rent: r.monthlyRentManwon }))).toEqual([
        { id: "U1", rent: 380 },
        { id: "U2", rent: 300 },
        { id: "U3", rent: 270 },
      ]);
      expect(saveCallOrder.at(-1)).toEqual({ label: "subsequent-save-completed", sum: 950 });
    });

    it("C03-4: confirms before deleting merged_contract anchor or last row (cancel preserves all), restores integrated contract cleanly (1x sum, 0 orphans), and isolates history when switching Building A -> B", () => {
      const buildingAInitial: RentRollRowItem[] = [
        {
          id: "A-1F",
          floor: "1F",
          unit: "101호",
          use: "카페",
          tenantName: "강변카페",
          depositManwon: 5000,
          monthlyRentManwon: 400,
          maintenanceManwon: 20,
          leaseExpiry: "2028-06",
          status: "occupied",
          contractGroup: "GRP-12",
        },
        {
          id: "A-2F",
          floor: "2F",
          unit: "201호",
          use: "카페(2층)",
          tenantName: "강변카페",
          depositManwon: 5000,
          monthlyRentManwon: 400,
          maintenanceManwon: 20,
          leaseExpiry: "2028-06",
          status: "merged_contract",
          contractGroup: "GRP-12",
          parentContractId: "A-1F",
        },
        {
          id: "A-3F",
          floor: "3F",
          unit: "301호",
          use: "사무실",
          tenantName: "동교기획",
          depositManwon: 3000,
          monthlyRentManwon: 250,
          maintenanceManwon: 15,
          leaseExpiry: "2027-11",
          status: "occupied",
        },
      ];

      const buildingBInitial: RentRollRowItem[] = [
        {
          id: "B-1F",
          floor: "1F",
          unit: "101호",
          use: "약국",
          tenantName: "도화약국",
          depositManwon: 6000,
          monthlyRentManwon: 320,
          maintenanceManwon: 10,
          leaseExpiry: "2028-03",
          status: "occupied",
        },
      ];

      let rowsA = buildingAInitial.map((r) => ({ ...r }));
      let rowsB = buildingBInitial.map((r) => ({ ...r }));
      const onChangeASpy = vi.fn((next: RentRollRowItem[]) => {
        rowsA = next;
      });
      const onChangeBSpy = vi.fn((next: RentRollRowItem[]) => {
        rowsB = next;
      });

      const itemA: ImListItem = {
        id: fixtures.deals[0].im,
        buildingId: fixtures.deals[0].building,
        title: fixtures.deals[0].title,
        address: "서울특별시 마포구 동교동 1",
        askingPriceManwon: 750000,
        grossYieldPct: 2.5,
        status: "draft",
        versionLabel: "작성 중",
        updatedAt: "2026-12-15T00:00:00.000Z",
      };
      const itemB: ImListItem = {
        id: fixtures.deals[1].im,
        buildingId: fixtures.deals[1].building,
        title: fixtures.deals[1].title,
        address: "서울특별시 마포구 도화동 2",
        askingPriceManwon: 750000,
        grossYieldPct: 2.5,
        status: "draft",
        versionLabel: "작성 중",
        updatedAt: "2026-12-15T00:00:00.000Z",
      };

      function DualPropertyHarness({ activeDoc }: { activeDoc: "A" | "B" }) {
        const [, setTick] = useState(0);
        const isA = activeDoc === "A";
        return (
          <ImEditorPanels
            {...makeMinimalImEditorProps(
              isA ? itemA : itemB,
              isA ? rowsA : rowsB,
              (next) => {
                if (isA) onChangeASpy(next);
                else onChangeBSpy(next);
                setTick((t) => t + 1);
              }
            )}
          />
        );
      }

      act(() => {
        root.render(<DualPropertyHarness activeDoc="A" />);
      });

      // 1) Request deleting merged_contract anchor row A-1F -> confirmation dialog appears, 0 mutations yet
      act(() => {
        container
          .querySelector<HTMLButtonElement>('[data-testid="rentroll-delete-row-0"]')!
          .click();
      });

      const confirmDialog = container.querySelector(
        '[data-testid="rentroll-delete-confirm-dialog"]'
      )!;
      expect(confirmDialog).not.toBeNull();
      expect(
        container.querySelector('[data-testid="rentroll-delete-affected-rooms"]')?.textContent
      ).toContain("영향받는 통합계약 호실: 2층 201호");
      expect(onChangeASpy).not.toHaveBeenCalled();

      // Click [취소] -> zero change to rows or totals (650만 원, 집계 계약 2건)
      const cancelBtn = container.querySelector<HTMLButtonElement>(
        '[data-testid="rentroll-delete-confirm-cancel"]'
      )!;
      expect(cancelBtn.className).toContain("min-h-[44px]");
      act(() => {
        cancelBtn.click();
      });
      expect(container.querySelector('[data-testid="rentroll-delete-confirm-dialog"]')).toBeNull();
      expect(onChangeASpy).not.toHaveBeenCalled();
      expect(summarizeRentRollContracts(rowsA).totalMonthlyRentManwon).toBe(650);

      // 2) Delete anchor A-1F and confirm [삭제] -> 0 orphan merged_contract rows remain
      act(() => {
        container
          .querySelector<HTMLButtonElement>('[data-testid="rentroll-delete-row-0"]')!
          .click();
      });
      const submitDeleteBtn = container.querySelector<HTMLButtonElement>(
        '[data-testid="rentroll-delete-confirm-submit"]'
      )!;
      expect(submitDeleteBtn.className).toContain("min-h-[44px]");
      act(() => {
        submitDeleteBtn.click();
      });

      expect(rowsA).toHaveLength(2);
      expect(rowsA.some((r) => r.status === "merged_contract")).toBe(false);
      expect(summarizeRentRollContracts(rowsA).totalMonthlyRentManwon).toBe(250);

      // 3) Restore anchor via [되돌리기] -> integrated contract summed ONCE (650, NOT 1050) and 0 orphans
      act(() => {
        container
          .querySelector<HTMLButtonElement>('[data-testid="rentroll-undo-delete-btn"]')!
          .click();
      });
      expect(rowsA.map((r) => r.id)).toEqual(["A-1F", "A-2F", "A-3F"]);
      expect(rowsA[1]).toMatchObject({
        id: "A-2F",
        status: "merged_contract",
        contractGroup: "GRP-12",
        parentContractId: "A-1F",
      });
      const restoredSummaryA = summarizeRentRollContracts(rowsA);
      expect(restoredSummaryA.totalMonthlyRentManwon).toBe(650);
      expect(restoredSummaryA.confirmedContractCount).toBe(2);
      expect(restoredSummaryA.confirmedUnitCount).toBe(3);

      // 4) Delete A-3F on Property A (leaving an unconsumed deletion on A), then switch to Property B
      act(() => {
        container
          .querySelector<HTMLButtonElement>('[data-testid="rentroll-delete-row-2"]')!
          .click();
      });
      expect(container.querySelector('[data-testid="rentroll-undo-delete-banner"]')).not.toBeNull();

      // Switch to Property B (same title "가상 강변빌딩", different docScopeKey im-B)
      act(() => {
        root.render(<DualPropertyHarness activeDoc="B" />);
      });

      // A's undo banner, recent-delete toggle, and toolbar undo MUST NOT leak into B!
      expect(container.querySelector('[data-testid="rentroll-undo-delete-banner"]')).toBeNull();
      expect(container.querySelector('[data-testid="rentroll-recent-deletes-toggle"]')).toBeNull();
      expect(container.querySelector('[data-testid="rent-roll-undo-btn"]')).toBeNull();

      // Pressing Ctrl+Z on B must NOT apply A's history to B
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true })
        );
      });
      expect(onChangeBSpy).not.toHaveBeenCalled();
      expect(rowsB.map((r) => r.id)).toEqual(["B-1F"]);

      // Also verify last-row confirmation on B (1 remaining row)
      act(() => {
        container
          .querySelector<HTMLButtonElement>('[data-testid="rentroll-delete-row-0"]')!
          .click();
      });
      const lastRowConfirm = container.querySelector(
        '[data-testid="rentroll-delete-confirm-dialog"]'
      )!;
      expect(lastRowConfirm).not.toBeNull();
      expect(lastRowConfirm.textContent).toContain("마지막 남은 호실(1층 101호)");
      act(() => {
        container
          .querySelector<HTMLButtonElement>('[data-testid="rentroll-delete-confirm-cancel"]')!
          .click();
      });
      expect(rowsB).toHaveLength(1);
    });
  });

  describe("UX-06: Distinct Unit Status, Aggregated Contracts & Unentered Rent Counts", () => {
    it("C06-1: 4 occupied rooms with empty amounts show '상태 확인 4/4호실 · 계산에 포함된 계약 0건 · 보증금·월세 모두 미입력 4호실', omit '계약 확인', and jump/focus first missing row on PC & mobile", () => {
      const emptyOccupiedRows: RentRollRowItem[] = [1, 2, 3, 4].map((n) => ({
        id: `occ-${n}`,
        floor: `${n}F`,
        unit: `${n}01호`,
        use: "사무실",
        tenantName: "",
        depositManwon: 0,
        monthlyRentManwon: 0,
        maintenanceManwon: 0,
        leaseExpiry: "",
        status: "occupied",
      }));

      // 1) Desktop (1440px)
      setViewportWidth(1440);
      act(() => {
        root.render(<RentRollGrid rows={emptyOccupiedRows} onChange={vi.fn()} />);
      });

      const desktopCounts = container.querySelector('[data-testid="rent-roll-contract-counts"]')!;
      const desktopText = desktopCounts.textContent || "";
      expect(desktopText).toContain("상태 확인 4/4호실");
      expect(desktopText).toContain("계산에 포함된 계약 0건");
      expect(desktopText).toContain("보증금·월세 모두 미입력 4호실");
      expect(container.textContent).not.toContain("계약 확인");

      // Semantic order check: 상태 확인 -> 계산에 포함된 계약 -> 보증금·월세 모두 미입력
      expect(desktopText.indexOf("상태 확인 4/4호실")).toBeLessThan(
        desktopText.indexOf("계산에 포함된 계약 0건")
      );
      expect(desktopText.indexOf("계산에 포함된 계약 0건")).toBeLessThan(
        desktopText.indexOf("보증금·월세 모두 미입력 4호실")
      );

      // Clicking "보증금·월세 모두 미입력 4호실" focuses row 0 depositManwon input
      const desktopJumpBtn = container.querySelector<HTMLButtonElement>(
        '[data-testid="rent-roll-unentered-jump-btn"]'
      )!;
      expect(desktopJumpBtn.className).toContain("min-h-[44px]");
      act(() => {
        desktopJumpBtn.click();
      });
      const firstDepositInput = container.querySelector<HTMLInputElement>(
        'input[data-rr-cell="0:depositManwon"]'
      )!;
      expect(document.activeElement).toBe(firstDepositInput);

      // 2) Mobile (390px)
      act(() => {
        setViewportWidth(390);
        root.render(<RentRollGrid rows={emptyOccupiedRows} onChange={vi.fn()} />);
      });

      const mobileSummary = container.querySelector('[data-testid="mobile-rent-roll-summary"]')!;
      const mobileText = mobileSummary.textContent || "";
      expect(mobileText).toContain("상태 확인 4/4호실");
      expect(mobileText).toContain("계산에 포함된 계약 0건");
      expect(mobileText).toContain("보증금·월세 모두 미입력 4호실");
      expect(container.textContent).not.toContain("계약 확인");

      // Switch to 4F card first, then click "보증금·월세 모두 미입력 4호실" -> jumps back to 1F (occ-1) deposit input
      act(() => {
        container
          .querySelector<HTMLButtonElement>('[data-testid="mobile-rr-floor-tab-occ-4"]')!
          .click();
      });
      expect(
        container.querySelector('[data-testid="mobile-rr-active-card"]')?.getAttribute(
          "data-rr-row-id"
        )
      ).toBe("occ-4");

      const mobileJumpBtn = container.querySelector<HTMLButtonElement>(
        '[data-testid="mobile-rent-roll-unentered-jump-btn"]'
      )!;
      expect(mobileJumpBtn.className).toContain("min-h-[54px]");
      act(() => {
        mobileJumpBtn.click();
      });
      expect(
        container.querySelector('[data-testid="mobile-rr-active-card"]')?.getAttribute(
          "data-rr-row-id"
        )
      ).toBe("occ-1");
      expect(document.activeElement).toBe(
        container.querySelector('[data-testid="mobile-rr-deposit-input"]')
      );
    });

    it("C06-2: 8 independent occupied rooms (6 with positive monthly rent, 2 empty) -> entering deposit-only on 7th updates 계산에 포함된 계약 6->7건, 보증금·월세 모두 미입력 2->1호실, 상태 확인 8/8, monthly sum unchanged", () => {
      const initialEight: RentRollRowItem[] = fixtures.overflowRows.map((r, idx) => ({
        id: r.id,
        floor: r.floor,
        unit: r.unit,
        use: "업무시설",
        tenantName: `임차-${idx + 1}`,
        depositManwon: idx < 6 ? r.depositManwon : 0,
        monthlyRentManwon: idx < 6 ? r.monthlyRentManwon : 0,
        maintenanceManwon: 0,
        leaseExpiry: "2028-09",
        status: "occupied",
      }));

      function EightRoomHarness() {
        const [rows, setRows] = useState<RentRollRowItem[]>(initialEight);
        return <RentRollGrid rows={rows} onChange={setRows} />;
      }

      act(() => {
        root.render(<EightRoomHarness />);
      });

      const expectedSixMonthSum = 120 + 130 + 140 + 150 + 160 + 170; // 870
      expect(
        container.querySelector('[data-testid="rent-roll-status-units"]')?.textContent
      ).toBe("상태 확인 8/8호실");
      expect(
        container.querySelector('[data-testid="rent-roll-aggregated-contracts"]')?.textContent
      ).toBe("계산에 포함된 계약 6건");
      expect(
        container.querySelector('[data-testid="rent-roll-unentered-jump-btn"]')?.textContent
      ).toContain("보증금·월세 모두 미입력 2호실");
      expect(
        container
          .querySelector('[data-testid="rent-roll-total-monthly-rent"]')
          ?.getAttribute("data-monthly-rent-manwon")
      ).toBe(String(expectedSixMonthSum));

      // Enter deposit-only (8,000만 원 전세) on 7th room (row index 6) with monthly rent kept at 0
      const row7DepositInput = container.querySelector<HTMLInputElement>(
        'input[data-rr-cell="6:depositManwon"]'
      )!;
      act(() => {
        setNativeInputValue(row7DepositInput, "8000");
      });

      expect(
        container.querySelector('[data-testid="rent-roll-status-units"]')?.textContent
      ).toBe("상태 확인 8/8호실");
      expect(
        container.querySelector('[data-testid="rent-roll-aggregated-contracts"]')?.textContent
      ).toBe("계산에 포함된 계약 7건");
      expect(
        container.querySelector('[data-testid="rent-roll-unentered-jump-btn"]')?.textContent
      ).toContain("보증금·월세 모두 미입력 1호실");
      // Monthly rent sum does NOT increase
      expect(
        container
          .querySelector('[data-testid="rent-roll-total-monthly-rent"]')
          ?.getAttribute("data-monthly-rent-manwon")
      ).toBe(String(expectedSixMonthSum));

      // Jumping now targets the 8th room (row index 7)
      act(() => {
        container
          .querySelector<HTMLButtonElement>('[data-testid="rent-roll-unentered-jump-btn"]')!
          .click();
      });
      expect(document.activeElement).toBe(
        container.querySelector('input[data-rr-cell="7:depositManwon"]')
      );
    });

    it("C06-3: 공실·자가·무상·미확인 1 row each -> 상태 확인 3/4호실 (미확인 1호실), 계산에 포함된 계약 2건, missing banner hidden, and '계산 기준' disclosure works on PC & mobile", () => {
      const mixedFourRows: RentRollRowItem[] = [
        {
          id: "m-vac",
          floor: "1F",
          unit: "101호",
          use: "공실",
          depositManwon: 0,
          monthlyRentManwon: 0,
          maintenanceManwon: 0,
          leaseExpiry: "",
          status: "vacant",
        },
        {
          id: "m-own",
          floor: "2F",
          unit: "201호",
          use: "사옥",
          tenantName: "자가사용",
          depositManwon: 0,
          monthlyRentManwon: 0,
          maintenanceManwon: 0,
          leaseExpiry: "",
          status: "owner",
        },
        {
          id: "m-free",
          floor: "3F",
          unit: "301호",
          use: "창고",
          tenantName: "무상사용",
          depositManwon: 0,
          monthlyRentManwon: 0,
          maintenanceManwon: 0,
          leaseExpiry: "",
          status: "free",
        },
        {
          id: "m-unc",
          floor: "4F",
          unit: "401호",
          use: "업무시설",
          depositManwon: 0,
          monthlyRentManwon: 0,
          maintenanceManwon: 0,
          leaseExpiry: "",
          status: "unconfirmed",
        },
      ];

      // Desktop
      setViewportWidth(1440);
      act(() => {
        root.render(<RentRollGrid rows={mixedFourRows} onChange={vi.fn()} />);
      });

      expect(
        container.querySelector('[data-testid="rent-roll-status-units"]')?.textContent
      ).toBe("상태 확인 3/4호실 (미확인 1호실)");
      expect(
        container.querySelector('[data-testid="rent-roll-aggregated-contracts"]')?.textContent
      ).toBe("계산에 포함된 계약 2건");
      expect(container.querySelector('[data-testid="rent-roll-unentered-zero"]')).toBeNull();

      const helpBtn = container.querySelector<HTMLButtonElement>(
        '[data-testid="rent-roll-count-help-btn"]'
      )!;
      expect(helpBtn.className).toContain("min-h-[44px]");
      expect(helpBtn.getAttribute("aria-expanded")).toBe("false");
      act(() => {
        helpBtn.click();
      });
      expect(helpBtn.getAttribute("aria-expanded")).toBe("true");
      const helpPanel = container.querySelector('[data-testid="rent-roll-count-help-panel"]')!;
      expect(helpPanel.textContent).toContain("상태 확인 호실");
      expect(helpPanel.textContent).toContain("계산에 포함된 계약");
      expect(helpPanel.textContent).toContain("보증금·월세 모두 미입력");

      // Mobile standalone card check
      act(() => {
        root.render(<MobileRentRollCards rows={mixedFourRows} onChange={vi.fn()} />);
      });
      expect(
        container.querySelector('[data-testid="mobile-rent-roll-status-units"]')?.textContent
      ).toBe("상태 확인 3/4호실 (미확인 1호실)");
      expect(
        container.querySelector('[data-testid="mobile-rent-roll-aggregated-contracts"]')
          ?.textContent
      ).toBe("계산에 포함된 계약 2건");
      expect(container.querySelector('[data-testid="mobile-rent-roll-unentered-zero"]')).toBeNull();

      const mobileHelpBtn = container.querySelector<HTMLButtonElement>(
        '[data-testid="mobile-rent-roll-count-help-btn"]'
      )!;
      expect(mobileHelpBtn.className).toContain("min-h-[48px]");
      act(() => {
        mobileHelpBtn.click();
      });
      expect(
        container.querySelector('[data-testid="mobile-rent-roll-count-help-panel"]')?.textContent
      ).toContain("통합계약 묶음은 1건으로 합산");
    });

    it("C06-4 & X04: integrated contract anchor + subsidiary row distinguishes 2호실 vs 계산에 포함된 계약 1건 with single-counted rent, and X04 edit 301호 270->280 yields 950만 원 / 13,000만 원", () => {
      const integratedTwoRows: RentRollRowItem[] = [
        {
          id: "int-b1",
          floor: "B1",
          unit: "B101호",
          use: "스튜디오",
          tenantName: "통합임차인",
          depositManwon: 5000,
          monthlyRentManwon: 400,
          maintenanceManwon: 30,
          leaseExpiry: "2028-04",
          status: "occupied",
          contractGroup: "GRP-B1B2",
        },
        {
          id: "int-b2",
          floor: "B2",
          unit: "B201호",
          use: "스튜디오",
          tenantName: "통합임차인",
          depositManwon: 5000,
          monthlyRentManwon: 400,
          maintenanceManwon: 30,
          leaseExpiry: "2028-04",
          status: "merged_contract",
          contractGroup: "GRP-B1B2",
          parentContractId: "int-b1",
        },
      ];

      setViewportWidth(1440);
      act(() => {
        root.render(<RentRollGrid rows={integratedTwoRows} onChange={vi.fn()} />);
      });
      expect(
        container.querySelector('[data-testid="rent-roll-status-units"]')?.textContent
      ).toBe("상태 확인 2/2호실");
      expect(
        container.querySelector('[data-testid="rent-roll-aggregated-contracts"]')?.textContent
      ).toBe("계산에 포함된 계약 1건");
      expect(container.querySelector('[data-testid="rent-roll-unentered-zero"]')).toBeNull();
      expect(
        container
          .querySelector('[data-testid="rent-roll-total-monthly-rent"]')
          ?.getAttribute("data-monthly-rent-manwon")
      ).toBe("400");

      // X04 connected check on 3-row base fixture: editing 301호 from 270 -> 280 updates total 940 -> 950, deposit 13,000 unchanged
      function X04Harness() {
        const [rows, setRows] = useState<RentRollRowItem[]>(() => makeFixtureBaseRows());
        return <RentRollGrid rows={rows} onChange={setRows} />;
      }
      act(() => {
        root.render(<X04Harness />);
      });
      const rent301Input = container.querySelector<HTMLInputElement>(
        'input[data-rr-cell="2:monthlyRentManwon"]'
      )!;
      act(() => {
        setNativeInputValue(rent301Input, "280");
      });
      expect(
        container
          .querySelector('[data-testid="rent-roll-total-monthly-rent"]')
          ?.getAttribute("data-monthly-rent-manwon")
      ).toBe(String(fixtures.expected.edit301To280));
      expect(
        container
          .querySelector('[data-testid="rent-roll-total-deposit"]')
          ?.getAttribute("data-deposit-manwon")
      ).toBe(String(fixtures.expected.deposit));
      expect(
        container.querySelector('[data-testid="rent-roll-status-units"]')?.textContent
      ).toBe("상태 확인 3/3호실");
      expect(
        container.querySelector('[data-testid="rent-roll-aggregated-contracts"]')?.textContent
      ).toBe("계산에 포함된 계약 3건");
    });
  });
});
