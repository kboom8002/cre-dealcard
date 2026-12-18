// @vitest-environment jsdom
import React, { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  parseManwonCellInput,
  type RentRollRowItem,
} from "@/lib/rent-roll/tsv-parser";
import { summarizeRentRollContracts } from "@/lib/rent-roll/summarize-contracts";
import { RentRollGrid } from "@/components/workspace/RentRollGrid";
import { MobileRentRollCards } from "@/components/workspace/MobileRentRollCards";

function makeBaseRows(): RentRollRowItem[] {
  return [
    {
      id: "U1",
      floor: "1F",
      unit: "101호",
      use: "카페",
      tenantName: "테넌트1",
      depositManwon: 5000,
      monthlyRentManwon: 380,
      maintenanceManwon: 20,
      leaseExpiry: "2027-05",
      status: "occupied",
      depositInputState: "entered",
      monthlyRentInputState: "entered",
    },
    {
      id: "U2",
      floor: "2F",
      unit: "201호",
      use: "의원",
      tenantName: "테넌트2",
      depositManwon: 4000,
      monthlyRentManwon: 290,
      maintenanceManwon: 15,
      leaseExpiry: "2027-11",
      status: "occupied",
      depositInputState: "entered",
      monthlyRentInputState: "entered",
    },
    {
      id: "U3",
      floor: "3F",
      unit: "301호",
      use: "사무실",
      tenantName: "테넌트3",
      depositManwon: 4000,
      monthlyRentManwon: 270,
      maintenanceManwon: 10,
      leaseExpiry: "2028-02",
      status: "occupied",
      depositInputState: "entered",
      monthlyRentInputState: "entered",
    },
  ];
}

function setViewportWidth(width: number) {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    writable: true,
    value: width,
  });
  window.dispatchEvent(new Event("resize"));
}

function setNativeInputValue(el: HTMLInputElement, nextValue: string) {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value",
    )?.set;
    setter?.call(el, nextValue);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

function createPasteEvent(text: string): {
  clipboardData: { getData: (type: string) => string };
} {
  return {
    clipboardData: {
      getData: (type: string) => (type === "text" || type === "text/plain" ? text : ""),
    },
  };
}

describe("CRE DealCard R3 — RentRoll P0 Units, Paste & UX (A01–A06, A10–A12)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setViewportWidth(1440);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("A01–A04: SSOT parseManwonCellInput handles explicit 원, non-10k precision, compound units, unitless >=100k guard, slashes/negatives, and 0 vs missing", () => {
    // Explicit trailing "원" exact 10,000 multiples regardless of threshold
    expect(parseManwonCellInput("5,000,000원")).toMatchObject({ manwon: 500, inputState: "entered" });
    expect(parseManwonCellInput("50,000,000원")).toMatchObject({ manwon: 5000, inputState: "entered" });
    expect(parseManwonCellInput("200,000원")).toMatchObject({ manwon: 20, inputState: "entered" });
    expect(parseManwonCellInput("380,000원")).toMatchObject({ manwon: 38, inputState: "entered" });
    expect(parseManwonCellInput("250,000원")).toMatchObject({ manwon: 25, inputState: "entered" });
    expect(parseManwonCellInput("10,000,000원")).toMatchObject({ manwon: 1000, inputState: "entered" });
    expect(parseManwonCellInput("0원")).toMatchObject({ manwon: 0, inputState: "entered" });
    expect(parseManwonCellInput("0")).toEqual({
      manwon: 0,
      inputState: "entered",
      isSuspiciousUnitMistake: false,
    });
    expect(parseManwonCellInput("")).toEqual({
      manwon: 0,
      inputState: "missing",
      isSuspiciousUnitMistake: false,
    });

    // Non-10k-multiple "원" -> invalid + precision_confirmation_needed
    for (const [raw, suggested] of [
      ["249,999원", 25],
      ["250,001원", 25],
      ["9,999,999원", 1000],
      ["10,000,001원", 1000],
    ] as const) {
      const res = parseManwonCellInput(raw);
      expect(res.inputState).toBe("invalid");
      expect(res.errorKind).toBe("precision_confirmation_needed");
      expect(res.suggestedManwon).toBe(suggested);
    }

    // Compound Korean units
    expect(parseManwonCellInput("1억2천500만원")).toMatchObject({ manwon: 12500, inputState: "entered" });
    expect(parseManwonCellInput("500만원")).toMatchObject({ manwon: 500, inputState: "entered" });
    expect(parseManwonCellInput("500만")).toMatchObject({ manwon: 500, inputState: "entered" });

    // Bare integer/decimal without unit: < 100,000 = manwon; >= 100,000 = unit_confirmation_needed
    expect(parseManwonCellInput("380")).toMatchObject({ manwon: 380, inputState: "entered" });
    expect(parseManwonCellInput("5000")).toMatchObject({ manwon: 5000, inputState: "entered" });

    const bare5m = parseManwonCellInput("5000000");
    expect(bare5m.inputState).toBe("invalid");
    expect(bare5m.errorKind).toBe("unit_confirmation_needed");
    expect(bare5m.suggestedManwon).toBe(500);

    const bare200k = parseManwonCellInput("200000");
    expect(bare200k.inputState).toBe("invalid");
    expect(bare200k.errorKind).toBe("unit_confirmation_needed");
    expect(bare200k.suggestedManwon).toBe(20);

    // Multiple numbers / slashes / negatives / non-numeric -> strictly invalid (never parseFloat("280/300")->280)
    expect(parseManwonCellInput("280/300").inputState).toBe("invalid");
    expect(parseManwonCellInput("-30").inputState).toBe("invalid");
    expect(parseManwonCellInput("오류").inputState).toBe("invalid");
    expect(parseManwonCellInput("280 300").inputState).toBe("invalid");
  });

  it("A01–A04: PC & Mobile share unified SSOT parsing, preserve invalid raw input on blur with aria-invalid, offer confirmation actions, and block yield", () => {
    function ParityHarness() {
      const [rows, setRows] = useState<RentRollRowItem[]>(() => makeBaseRows());
      return (
        <RentRollGrid
          rows={rows}
          askingPriceManwon={770000}
          disableAutoScaffold={true}
          onChange={setRows}
        />
      );
    }

    // 1) PC (1440px): 5,000,000원 deposit -> 500; 200,000원 rent -> 20 (monthly sum 580)
    setViewportWidth(1440);
    render(<ParityHarness />);
    const pcDep0 = screen.getByTestId("rent-roll-grid").querySelector<HTMLInputElement>(
      'input[data-rr-cell="0:depositManwon"]',
    )!;
    const pcRent0 = screen.getByTestId("rent-roll-grid").querySelector<HTMLInputElement>(
      'input[data-rr-cell="0:monthlyRentManwon"]',
    )!;

    fireEvent.focus(pcDep0);
    setNativeInputValue(pcDep0, "5,000,000원");
    fireEvent.blur(pcDep0);
    expect(pcDep0.value).toBe("500");

    fireEvent.focus(pcRent0);
    setNativeInputValue(pcRent0, "200,000원");
    fireEvent.blur(pcRent0);
    expect(pcRent0.value).toBe("20");
    expect(
      screen.getByTestId("rent-roll-total-monthly-rent").getAttribute("data-monthly-rent-manwon"),
    ).toBe("580");

    // 2) Invalid slash input "280/300" preserves raw text on blur, sets aria-invalid="true", blocks yield
    fireEvent.focus(pcRent0);
    setNativeInputValue(pcRent0, "280/300");
    fireEvent.blur(pcRent0);
    expect(pcRent0.value).toBe("280/300");
    expect(pcRent0.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByTestId("rent-roll-yield-pending")).toBeTruthy();

    // 3) Unitless >= 100,000 ("200000") offers [원 기준 -> 20만 원] confirmation and applies cleanly
    fireEvent.focus(pcRent0);
    setNativeInputValue(pcRent0, "200000");
    fireEvent.blur(pcRent0);
    expect(pcRent0.value).toBe("200000");
    expect(pcRent0.getAttribute("aria-invalid")).toBe("true");
    const useWonBtn = screen.getByRole("button", { name: /원 기준.*20만 원/ });
    fireEvent.click(useWonBtn);
    expect(pcRent0.value).toBe("20");
    expect(
      screen.getByTestId("rent-roll-total-monthly-rent").getAttribute("data-monthly-rent-manwon"),
    ).toBe("580");

    // 4) Non-10k precision ("249,999원") blocks until user clicks rounding confirmation ("반올림 적용")
    fireEvent.focus(pcRent0);
    setNativeInputValue(pcRent0, "249,999원");
    fireEvent.blur(pcRent0);
    expect(pcRent0.value).toBe("249,999원");
    expect(pcRent0.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByTestId("rent-roll-yield-pending")).toBeTruthy();
    const applyRoundingBtn = screen.getByRole("button", { name: /반올림 적용/ });
    fireEvent.click(applyRoundingBtn);
    expect(pcRent0.value).toBe("25");
    expect(
      screen.getByTestId("rent-roll-total-monthly-rent").getAttribute("data-monthly-rent-manwon"),
    ).toBe("585");
    cleanup();

    // 5) Mobile (390px) parity for 5,000,000원 & 200,000원 & invalid preservation + compound units
    setViewportWidth(390);
    render(<ParityHarness />);
    const mobDep = screen.getByTestId("mobile-rr-deposit-input") as HTMLInputElement;
    const mobRent = screen.getByTestId("mobile-rr-rent-input") as HTMLInputElement;
    fireEvent.focus(mobDep);
    setNativeInputValue(mobDep, "1억2천500만원");
    fireEvent.blur(mobDep);
    expect(mobDep.value).toBe("12500");

    fireEvent.focus(mobDep);
    setNativeInputValue(mobDep, "5,000,000원");
    fireEvent.blur(mobDep);
    expect(mobDep.value).toBe("500");

    fireEvent.focus(mobRent);
    setNativeInputValue(mobRent, "200,000원");
    fireEvent.blur(mobRent);
    expect(mobRent.value).toBe("20");
    expect(
      screen.getByTestId("mobile-rent-roll-total-monthly-rent").getAttribute("data-monthly-rent-manwon"),
    ).toBe("580");

    fireEvent.focus(mobRent);
    setNativeInputValue(mobRent, "-30");
    fireEvent.blur(mobRent);
    expect(mobRent.value).toBe("-30");
    expect(mobRent.getAttribute("aria-invalid")).toBe("true");
  });

  it("A01–A04: summarizeRentRollContracts exposes invalidAmountRowCount, missingRentRowIds, missingDepositRowIds, and excludes provisional duplicates", () => {
    const rows: RentRollRowItem[] = [
      { ...makeBaseRows()[0], id: "R1", monthlyRentManwon: 0, monthlyRentInputState: "invalid", monthlyRentRawInput: "280/300" },
      { ...makeBaseRows()[1], id: "R2", depositManwon: 0, depositInputState: "missing" },
      { ...makeBaseRows()[2], id: "R3", monthlyRentManwon: 0, monthlyRentInputState: "missing" },
      { ...makeBaseRows()[0], id: "R4-dup", isProvisionalDuplicate: true },
    ];
    const summary = summarizeRentRollContracts(rows);
    expect(summary.invalidAmountRowCount).toBe(1);
    expect(summary.hasInvalidAmount).toBe(true);
    expect(summary.missingDepositRowIds).toEqual(["R2"]);
    expect(summary.missingRentRowIds).toEqual(["R3"]);
    expect(summary.totalMonthlyRentManwon).toBe(290); // excludes R4-dup (380) and invalid R1
    expect(summary.totalDepositManwon).toBe(9000); // 5000 + 4000, excludes R4-dup
  });

  it("A05–A06: single-column paste preserves blank lines, prevents window double-handle (no 380F), opens diff dialog, and reverts atomically via general undo button", () => {
    const onChangeSpy = vi.fn();
    function PasteHarness() {
      const [rows, setRows] = useState<RentRollRowItem[]>(() => makeBaseRows());
      return (
        <RentRollGrid
          docScopeKey="doc-paste-1"
          rows={rows}
          disableAutoScaffold={true}
          onChange={(next) => {
            onChangeSpy(next);
            setRows(next);
          }}
        />
      );
    }

    setViewportWidth(1440);
    render(<PasteHarness />);
    const rent0 = screen.getByTestId("rent-roll-grid").querySelector<HTMLInputElement>(
      'input[data-rr-cell="0:monthlyRentManwon"]',
    )!;
    fireEvent.focus(rent0);

    // Paste "380\n\n280" -> must NOT mutate rows immediately, must open confirmation dialog with blank line preserved
    fireEvent.paste(rent0, createPasteEvent("380\n\n280"));
    expect(onChangeSpy).not.toHaveBeenCalled();

    const dialog = screen.getByTestId("rentroll-paste-confirm-dialog");
    expect(dialog.textContent).toContain("기존 값 유지");
    expect(dialog.textContent).toContain("940");
    expect(dialog.textContent).toContain("950");

    fireEvent.click(screen.getByTestId("rentroll-paste-confirm-apply"));
    expect(onChangeSpy).toHaveBeenCalledTimes(1);
    const updatedRows = onChangeSpy.mock.calls[0][0] as RentRollRowItem[];
    expect(updatedRows.map((r) => r.id)).toEqual(["U1", "U2", "U3"]);
    expect(updatedRows.map((r) => r.floor)).toEqual(["1F", "2F", "3F"]);
    expect(updatedRows.map((r) => r.monthlyRentManwon)).toEqual([380, 290, 280]);
    expect(
      screen.getByTestId("rent-roll-total-monthly-rent").getAttribute("data-monthly-rent-manwon"),
    ).toBe("950");

    // 1 click of general undo button reverts all cells cleanly (950 -> 940)
    const generalUndoBtn = screen.getByTestId("rentroll-general-undo-btn");
    expect(generalUndoBtn.textContent).toContain("되돌리기");
    fireEvent.click(generalUndoBtn);
    expect(
      screen.getByTestId("rent-roll-total-monthly-rent").getAttribute("data-monthly-rent-manwon"),
    ).toBe("940");

    // Window paste with editable target or defaultPrevented does NOT overwrite table with 380F
    const rawWindowPaste = new Event("paste", { bubbles: true, cancelable: true }) as unknown as ClipboardEvent;
    Object.defineProperty(rawWindowPaste, "clipboardData", {
      value: { getData: () => "380\n\n280" },
    });
    act(() => {
      rent0.dispatchEvent(rawWindowPaste);
    });
    expect(onChangeSpy).toHaveBeenCalledTimes(2); // unchanged from prior apply + undo

    // Unitless >= 100,000 single-col paste ("3800000\n2900000\n2700000") offers [원 기준 일괄 적용]
    fireEvent.focus(rent0);
    fireEvent.paste(rent0, createPasteEvent("3800000\n2900000\n2700000"));
    const unitDialog = screen.getByTestId("rentroll-paste-confirm-dialog");
    expect(unitDialog.textContent).toContain("단위 확인 필요");
    fireEvent.click(screen.getByTestId("rentroll-paste-confirm-won"));
    expect(
      screen.getByTestId("rent-roll-total-monthly-rent").getAttribute("data-monthly-rent-manwon"),
    ).toBe("940");
  });

  it("A05–A06: single-column paste with invalid line ('380\\n오류\\n280') keeps existing row floors/IDs, blocks invalid line, and multi-column TSV paste offers append/replace/cancel + mobile undo", () => {
    function PasteMultiHarness() {
      const [rows, setRows] = useState<RentRollRowItem[]>(() => makeBaseRows());
      return (
        <RentRollGrid
          docScopeKey="doc-paste-2"
          rows={rows}
          disableAutoScaffold={true}
          onChange={setRows}
        />
      );
    }

    setViewportWidth(1440);
    render(<PasteMultiHarness />);
    const rent0 = screen.getByTestId("rent-roll-grid").querySelector<HTMLInputElement>(
      'input[data-rr-cell="0:monthlyRentManwon"]',
    )!;
    fireEvent.focus(rent0);

    fireEvent.paste(rent0, createPasteEvent("380\n오류\n280"));
    const dialog = screen.getByTestId("rentroll-paste-confirm-dialog");
    expect(dialog.textContent).toContain("오류");
    fireEvent.click(screen.getByTestId("rentroll-paste-confirm-apply"));
    const rowsAfterInvalid = Array.from(
      screen.getByTestId("rent-roll-grid").querySelectorAll('input[data-rr-col="floor"]'),
    ).map((i) => (i as HTMLInputElement).value);
    expect(rowsAfterInvalid).toEqual(["1F", "2F", "3F"]);
    expect(
      screen.getByTestId("rent-roll-total-monthly-rent").getAttribute("data-monthly-rent-manwon"),
    ).toBe("950"); // 380 + 290 (preserved) + 280

    // Undo back to 940
    fireEvent.click(screen.getByTestId("rentroll-general-undo-btn"));
    expect(
      screen.getByTestId("rent-roll-total-monthly-rent").getAttribute("data-monthly-rent-manwon"),
    ).toBe("940");

    // Multi-column TSV paste when existing rows exist
    const multiTsv = "층\t호실\t업종\t면적\t보증금\t월세\n5층\t501호\t시험\t150\t5000\t200\n6층\t601호\t가상\t100\t6000\t300";
    fireEvent.paste(rent0, createPasteEvent(multiTsv));
    const multiDialog = screen.getByTestId("rentroll-paste-confirm-dialog");
    expect(screen.getByTestId("rentroll-paste-confirm-append").textContent).toContain("기존 행 뒤에 추가");
    expect(screen.getByTestId("rentroll-paste-confirm-replace").textContent).toContain("기존 표 교체");
    expect(screen.getByTestId("rentroll-paste-confirm-cancel").textContent).toContain("취소");
    expect(multiDialog.textContent).toContain("500");

    // Append -> 5 rows (940 + 500 = 1440), then switch to mobile width and verify general undo works on Mobile!
    fireEvent.click(screen.getByTestId("rentroll-paste-confirm-append"));
    expect(
      screen.getByTestId("rent-roll-total-monthly-rent").getAttribute("data-monthly-rent-manwon"),
    ).toBe("1440");

    act(() => {
      setViewportWidth(390);
    });
    const mobileGeneralUndoBtn = screen.getByTestId("rentroll-general-undo-btn");
    expect(mobileGeneralUndoBtn.textContent).toContain("되돌리기");
    fireEvent.click(mobileGeneralUndoBtn);
    expect(
      screen.getByTestId("mobile-rent-roll-total-monthly-rent").getAttribute("data-monthly-rent-manwon"),
    ).toBe("940");
  });

  it("A10–A12: last-row Enter does not add 4F 401호; row menu stays open without stealing focus; duplicate row is provisional until confirmed", () => {
    function DesktopUxHarness() {
      const [rows, setRows] = useState<RentRollRowItem[]>(() => makeBaseRows());
      return (
        <RentRollGrid
          docScopeKey="doc-ux"
          rows={rows}
          disableAutoScaffold={true}
          onChange={setRows}
        />
      );
    }

    setViewportWidth(1440);
    render(<DesktopUxHarness />);

    // Last row (index 2) Enter must NOT create a 4th row
    const rentLast = screen.getByTestId("rent-roll-grid").querySelector<HTMLInputElement>(
      'input[data-rr-cell="2:monthlyRentManwon"]',
    )!;
    fireEvent.focus(rentLast);
    fireEvent.keyDown(rentLast, { key: "Enter" });
    expect(screen.getByTestId("rent-roll-grid").querySelectorAll("tbody tr")).toHaveLength(3);
    expect(document.activeElement).toBe(screen.getByTestId("rent-roll-add-floor-btn"));

    // Row menu opens and stays open when clicked (onFocusCapture/focusGridCell does not steal focus)
    const menuSummary = screen.getByTestId("rr-row-menu-btn-0");
    const detailsEl = menuSummary.closest("details") as HTMLDetailsElement;
    fireEvent.click(menuSummary);
    expect(detailsEl.open).toBe(true);

    // Escape closes menu cleanly
    fireEvent.keyDown(window, { key: "Escape" });
    expect(detailsEl.open).toBe(false);

    // Re-open and test Duplicate row -> cloned row is provisional duplicate so sum stays 940 until confirmed
    fireEvent.click(menuSummary);
    expect(detailsEl.open).toBe(true);
    fireEvent.click(screen.getByTestId("rentroll-duplicate-row-0"));
    expect(screen.getByTestId("rent-roll-grid").querySelectorAll("tbody tr")).toHaveLength(4);
    expect(
      screen.getByTestId("rent-roll-total-monthly-rent").getAttribute("data-monthly-rent-manwon"),
    ).toBe("940");

    const confirmDupBtn = screen.getByTestId("rentroll-confirm-duplicate-1");
    expect(confirmDupBtn.textContent).toContain("새 호실 번호 확인 후 합계에 반영");
    fireEvent.click(confirmDupBtn);
    expect(
      screen.getByTestId("rent-roll-total-monthly-rent").getAttribute("data-monthly-rent-manwon"),
    ).toBe("1320");
  });

  it("A11–A12: MobileRentRollCards renders distinct floor+unit tabs, deposit/rent at top of card, collapsible secondary statuses, partial-missing jump, single empty add button, and role-specific radii", () => {
    // 1) Same floor 101호 & 102호 + 201호 partial missing (deposit entered, rent missing)
    const rows: RentRollRowItem[] = [
      { ...makeBaseRows()[0], id: "M1", floor: "1F", unit: "101호" },
      { ...makeBaseRows()[0], id: "M2", floor: "1F", unit: "102호", monthlyRentManwon: 350 },
      {
        ...makeBaseRows()[1],
        id: "M3",
        floor: "2F",
        unit: "201호",
        depositManwon: 4000,
        depositInputState: "entered",
        monthlyRentManwon: 0,
        monthlyRentInputState: "missing",
      },
    ];

    const { rerender } = render(
      <MobileRentRollCards rows={rows} onChange={vi.fn()} onAddFloor={vi.fn()} />,
    );

    // Distinct floor+unit tabs
    expect(screen.getByTestId("mobile-rr-floor-tab-M1").textContent).toContain("1F 101호");
    expect(screen.getByTestId("mobile-rr-floor-tab-M2").textContent).toContain("1F 102호");

    // Partial-missing: eliminates contradictory "0호실" banner, shows "201호 월세 입력하기", and clicking focuses rent input on 201호
    expect(screen.queryByTestId("mobile-rent-roll-unentered-zero")).toBeNull();
    expect(screen.queryByTestId("mobile-rent-roll-unentered-jump-btn")).toBeNull();
    const partialJumpBtn = screen.getByTestId("mobile-rent-roll-missing-field-jump-btn");
    expect(partialJumpBtn.textContent).toContain("201호 월세 입력하기");
    fireEvent.click(partialJumpBtn);
    expect(screen.getByTestId("mobile-rr-active-card").getAttribute("data-rr-row-id")).toBe("M3");
    expect(document.activeElement).toBe(screen.getByTestId("mobile-rr-rent-input"));

    // Reset back to M1 for layout assertions
    fireEvent.click(screen.getByTestId("mobile-rr-floor-tab-M1"));

    // Card order: Deposit & Rent inputs appear BEFORE status section & tenant/use inputs in DOM
    const card = screen.getByTestId("mobile-rr-active-card");
    const depInput = screen.getByTestId("mobile-rr-deposit-input");
    const rentInput = screen.getByTestId("mobile-rr-rent-input");
    const statusToggleBtn = screen.getByTestId("mobile-rr-extra-status-toggle");
    const tenantInput = screen.getByTestId("mobile-rr-tenant-input");

    expect(
      Boolean(depInput.compareDocumentPosition(statusToggleBtn) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
    expect(
      Boolean(rentInput.compareDocumentPosition(statusToggleBtn) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
    expect(
      Boolean(statusToggleBtn.compareDocumentPosition(tenantInput) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);

    // Role-specific radius & min-h-[54px] on inputs
    expect(card.className).toContain("rounded-xl");
    expect(depInput.className).toContain("rounded-md");
    expect(depInput.className).toContain("min-h-[54px]");
    expect(rentInput.className).toContain("rounded-md");
    expect(rentInput.className).toContain("min-h-[54px]");
    expect(statusToggleBtn.className).toContain("rounded-lg");

    // Empty state: ONE "+ 첫 호실 추가" button (no duplicate "+ 층 추가" tab button)
    rerender(<MobileRentRollCards rows={[]} onChange={vi.fn()} onAddFloor={vi.fn()} />);
    const emptyState = screen.getByTestId("mobile-rr-empty-state");
    expect(emptyState.textContent).toContain("+ 첫 호실 추가");
    const addButtons = screen.getAllByRole("button", { name: /호실 추가|층 추가/ });
    expect(addButtons).toHaveLength(1);
  });
});
