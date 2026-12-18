// @vitest-environment jsdom
import React, { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  parseManwonCellInput,
  parseTsvRentRoll,
  type RentRollRowItem,
} from "@/lib/rent-roll/tsv-parser";
import {
  formatCanonicalRentRollAmountReadout,
  resolveCanonicalRentRollAmountState,
  summarizeRentRollContracts,
} from "@/lib/rent-roll/summarize-contracts";
import { RentRollGrid } from "@/components/workspace/RentRollGrid";
import { MobileRentRollCards } from "@/components/workspace/MobileRentRollCards";

function makeGt02BaseRows(): RentRollRowItem[] {
  return [
    {
      id: "gt-101",
      floor: "1F",
      unit: "101호",
      use: "카페",
      tenantName: "임차인101",
      depositManwon: 5000,
      monthlyRentManwon: 380,
      maintenanceManwon: 20,
      leaseExpiry: "2027-05",
      status: "occupied",
      depositInputState: "entered",
      monthlyRentInputState: "entered",
    },
    {
      id: "gt-201",
      floor: "2F",
      unit: "201호",
      use: "의원",
      tenantName: "임차인201",
      depositManwon: 4000,
      monthlyRentManwon: 290,
      maintenanceManwon: 15,
      leaseExpiry: "2027-11",
      status: "occupied",
      depositInputState: "entered",
      monthlyRentInputState: "entered",
    },
    {
      id: "gt-301",
      floor: "3F",
      unit: "301호",
      use: "사무실",
      tenantName: "임차인301",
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

describe("CRE DealCard R4 — RentRoll Amounts, Paste & GT-02 Regression (R4-04, R4-11, GT-02)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setViewportWidth(1440);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("R4-04: canonical amount-state resolver separates missing, explicitZero, value, invalid, and inactive identically across PC & Mobile without '= 0원' on blank/invalid", () => {
    const rows: RentRollRowItem[] = [
      {
        id: "r-missing",
        floor: "1F",
        unit: "101호",
        use: "카페",
        depositManwon: 0,
        monthlyRentManwon: 0,
        maintenanceManwon: 0,
        leaseExpiry: "",
        status: "occupied",
        depositInputState: "missing",
        monthlyRentInputState: "missing",
      },
      {
        id: "r-zero",
        floor: "2F",
        unit: "201호",
        use: "사무실",
        depositManwon: 0,
        monthlyRentManwon: 0,
        maintenanceManwon: 0,
        leaseExpiry: "",
        status: "occupied",
        depositInputState: "entered",
        monthlyRentInputState: "entered",
      },
      {
        id: "r-val",
        floor: "3F",
        unit: "301호",
        use: "의원",
        depositManwon: 5000,
        monthlyRentManwon: 380,
        maintenanceManwon: 20,
        leaseExpiry: "2028-01",
        status: "occupied",
        depositInputState: "entered",
        monthlyRentInputState: "entered",
      },
      {
        id: "r-inv",
        floor: "4F",
        unit: "401호",
        use: "학원",
        depositManwon: 0,
        monthlyRentManwon: 0,
        maintenanceManwon: 0,
        leaseExpiry: "",
        status: "occupied",
        depositInputState: "entered",
        monthlyRentInputState: "invalid",
        monthlyRentRawInput: "280/300",
        monthlyRentParseError: "invalid_format",
      },
      {
        id: "r-vac",
        floor: "5F",
        unit: "501호",
        use: "공실",
        depositManwon: 0,
        monthlyRentManwon: 0,
        maintenanceManwon: 0,
        leaseExpiry: "",
        status: "vacant",
      },
    ];

    expect(resolveCanonicalRentRollAmountState(rows[0], "monthlyRent")).toBe("missing");
    expect(resolveCanonicalRentRollAmountState(rows[1], "monthlyRent")).toBe("explicitZero");
    expect(resolveCanonicalRentRollAmountState(rows[2], "monthlyRent")).toBe("value");
    expect(resolveCanonicalRentRollAmountState(rows[3], "monthlyRent")).toBe("invalid");
    expect(resolveCanonicalRentRollAmountState(rows[4], "monthlyRent")).toBe("inactive");

    expect(formatCanonicalRentRollAmountReadout(rows[0], "monthlyRent").text).toBe("아직 입력하지 않음");
    expect(formatCanonicalRentRollAmountReadout(rows[1], "monthlyRent").text).toBe("0원");
    expect(formatCanonicalRentRollAmountReadout(rows[2], "monthlyRent").text).toBe("= 380만 원");
    expect(formatCanonicalRentRollAmountReadout(rows[3], "monthlyRent").text).not.toContain("0원");
    expect(formatCanonicalRentRollAmountReadout(rows[4], "monthlyRent").text).not.toContain("0원");

    // Mobile: missing card must show '아직 입력하지 않음', NEVER '= 0원'
    setViewportWidth(390);
    const { rerender } = render(
      <MobileRentRollCards rows={rows} onChange={vi.fn()} onAddFloor={vi.fn()} />,
    );
    const activeCard = screen.getByTestId("mobile-rr-active-card");
    expect(activeCard.textContent).toContain("아직 입력하지 않음");
    expect(activeCard.textContent).not.toContain("= 0원");

    // Explicit 0 card displays '0원' (not vacant, not '= 0원' for missing)
    fireEvent.click(screen.getByTestId("mobile-rr-floor-tab-r-zero"));
    expect(screen.getByTestId("mobile-rr-active-card").textContent).toContain("0원");
    expect(screen.getByTestId("mobile-rr-active-card").textContent).toContain("임대 중");

    // Invalid card preserves raw text with aria-invalid="true" & fix action, excludes from conversions
    fireEvent.click(screen.getByTestId("mobile-rr-floor-tab-r-inv"));
    const mobRentInv = screen.getByTestId("mobile-rr-rent-input") as HTMLInputElement;
    expect(mobRentInv.value).toBe("280/300");
    expect(mobRentInv.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByTestId("mobile-rr-monthlyRent-error-actions")).toBeTruthy();
    expect(screen.getByTestId("mobile-rr-active-card").textContent).not.toContain("= 0원");

    // Inactive (vacant) card never shows '= 0원'
    fireEvent.click(screen.getByTestId("mobile-rr-floor-tab-r-vac"));
    expect(screen.getByTestId("mobile-rr-active-card").textContent).not.toContain("= 0원");

    // Desktop parity: active-row-readout uses canonical readout & yield blocked on invalid
    act(() => {
      setViewportWidth(1440);
    });
    rerender(<RentRollGrid rows={rows} askingPriceManwon={770000} onChange={vi.fn()} />);
    cleanup();
    render(<RentRollGrid rows={rows} askingPriceManwon={770000} onChange={vi.fn()} />);
    expect(screen.getByTestId("rent-roll-yield-pending")).toBeTruthy();
    const firstRentInput = screen.getByTestId("rent-roll-grid").querySelector<HTMLInputElement>(
      'input[data-rr-cell="0:monthlyRentManwon"]',
    )!;
    expect(firstRentInput.value).toBe("");
    const invRentInput = screen.getByTestId("rent-roll-grid").querySelector<HTMLInputElement>(
      'input[data-rr-cell="3:monthlyRentManwon"]',
    )!;
    expect(invRentInput.value).toBe("280/300");
    expect(invRentInput.getAttribute("aria-invalid")).toBe("true");
  });

  it("R4-04: eliminates E04 contradiction on partial missing (650만 · 3건 중 2건 확인 + '201호 월세 입력하기'), aligns copy.csv badges, hides banner at 0 missing, and sums integrated contracts once", () => {
    const partialRows = makeGt02BaseRows();
    partialRows[1] = {
      ...partialRows[1],
      monthlyRentManwon: 0,
      monthlyRentInputState: "missing",
    };

    // 1) Mobile partial missing
    setViewportWidth(390);
    const { rerender } = render(
      <MobileRentRollCards rows={partialRows} onChange={vi.fn()} onAddFloor={vi.fn()} />,
    );
    const mobSummary = screen.getByTestId("mobile-rent-roll-summary");
    expect(mobSummary.textContent).toContain("상태 확인 3/3호실");
    expect(mobSummary.textContent).toContain("계산에 포함된 계약 3건");
    expect(mobSummary.textContent).not.toContain("임대 금액 미입력 0호실");
    expect(mobSummary.textContent).not.toContain("보증금·월세 모두 미입력 0호실");
    expect(screen.getByTestId("mobile-rent-roll-total-monthly-rent").textContent).toContain(
      "월세 650만 원 · 3건 중 2건 확인",
    );
    const mobJump = screen.getByTestId("mobile-rent-roll-missing-field-jump-btn");
    expect(mobJump.textContent).toContain("201호 월세 입력하기");
    fireEvent.click(mobJump);
    expect(screen.getByTestId("mobile-rr-active-card").getAttribute("data-rr-row-id")).toBe("gt-201");
    expect(document.activeElement).toBe(screen.getByTestId("mobile-rr-rent-input"));

    // 2) Mobile 0 missing hides missing-count banner cleanly
    rerender(
      <MobileRentRollCards rows={makeGt02BaseRows()} onChange={vi.fn()} onAddFloor={vi.fn()} />,
    );
    expect(screen.queryByTestId("mobile-rent-roll-unentered-jump-btn")).toBeNull();
    expect(screen.queryByTestId("mobile-rent-roll-missing-field-jump-btn")).toBeNull();
    expect(screen.queryByTestId("mobile-rent-roll-unentered-zero")).toBeNull();

    // 3) Desktop partial missing + integrated contract 1x sum
    cleanup();
    setViewportWidth(1440);
    render(<RentRollGrid rows={partialRows} askingPriceManwon={770000} onChange={vi.fn()} />);
    const pcCounts = screen.getByTestId("rent-roll-contract-counts");
    expect(pcCounts.textContent).toContain("상태 확인 3/3호실");
    expect(pcCounts.textContent).toContain("계산에 포함된 계약 3건");
    expect(pcCounts.textContent).not.toContain("임대 금액 미입력 0호실");
    expect(screen.getByTestId("rent-roll-total-monthly-rent").textContent).toContain(
      "월세 650만 원 · 3건 중 2건 확인",
    );
    const pcJump = screen.getByTestId("rent-roll-missing-field-jump-btn");
    expect(pcJump.textContent).toContain("201호 월세 입력하기");
    fireEvent.click(pcJump);
    expect(document.activeElement?.getAttribute("data-rr-cell")).toBe("1:monthlyRentManwon");

    // Integrated multi-floor contract sharing contractGroup sums once
    const integratedRows: RentRollRowItem[] = [
      {
        id: "grp-1",
        floor: "B1",
        unit: "B101호",
        use: "스튜디오",
        depositManwon: 5000,
        monthlyRentManwon: 0,
        monthlyRentInputState: "missing",
        depositInputState: "entered",
        maintenanceManwon: 0,
        leaseExpiry: "2028-01",
        status: "occupied",
        contractGroup: "G-B1B2",
      },
      {
        id: "grp-2",
        floor: "B2",
        unit: "B201호",
        use: "스튜디오",
        depositManwon: 5000,
        monthlyRentManwon: 400,
        depositInputState: "entered",
        monthlyRentInputState: "entered",
        maintenanceManwon: 0,
        leaseExpiry: "2028-01",
        status: "occupied",
        contractGroup: "G-B1B2",
      },
    ];
    const integratedSum = summarizeRentRollContracts(integratedRows);
    expect(integratedSum.activeLeaseContractCount).toBe(1);
    expect(integratedSum.totalDepositManwon).toBe(5000);
    expect(integratedSum.totalMonthlyRentManwon).toBe(400);
  });

  it("R4-11: MobileRentRollCards leads with '{floor} {unit} · 임대 중', 53px+ targets, #64748B/#0F172A/tabular-nums, '+ 첫 호실 추가', separated Prev/Next vs '+ 호실 추가', and persistent '예상' indicator", () => {
    setViewportWidth(390);
    const rows = makeGt02BaseRows();
    const { rerender } = render(
      <MobileRentRollCards
        rows={rows}
        onChange={vi.fn()}
        onAddFloor={vi.fn()}
        analysisMode="expected"
      />,
    );

    const card = screen.getByTestId("mobile-rr-active-card");
    expect(card.textContent).toContain("1F 101호 · 임대 중");
    expect(card.textContent).toContain("예상");
    expect(screen.getByTestId("mobile-rent-roll-summary").textContent).toContain("예상");

    const depInput = screen.getByTestId("mobile-rr-deposit-input");
    const rentInput = screen.getByTestId("mobile-rr-rent-input");
    expect(depInput.className).toContain("min-h-[54px]");
    expect(depInput.className).toContain("border-[#64748B]");
    expect(depInput.className).toContain("text-[#0F172A]");
    expect(depInput.className).toContain("tabular-nums");
    expect(rentInput.className).toContain("min-h-[54px]");
    expect(rentInput.className).toContain("border-[#64748B]");
    expect(rentInput.className).toContain("text-[#0F172A]");
    expect(rentInput.className).toContain("tabular-nums");

    // Navigate to last unit (3F 301호): Prev & Next remain separate from '+ 호실 추가'
    fireEvent.click(screen.getByTestId("mobile-rr-floor-tab-gt-301"));
    const nextBtn = screen.getByTestId("mobile-rr-next-unit-btn") as HTMLButtonElement;
    expect(nextBtn).toBeTruthy();
    expect(nextBtn.disabled).toBe(true);
    expect(nextBtn.textContent).toContain("다음");
    expect(screen.getByTestId("mobile-rr-add-unit-btn").textContent).toContain("+ 호실 추가");

    // Empty list shows '+ 첫 호실 추가' first
    rerender(<MobileRentRollCards rows={[]} onChange={vi.fn()} onAddFloor={vi.fn()} />);
    expect(screen.getByTestId("mobile-rr-empty-add-btn").textContent).toContain("+ 첫 호실 추가");
  });

  it("R4-11: paste preview dialog handles 380\\n290\\n280 + undo, 380\\n\\n280, 380\\n오류\\n280, 4-line overflow confirmation, TSV append/replace/cancel, and list-mutation re-confirm", () => {
    let setExternalRows!: React.Dispatch<React.SetStateAction<RentRollRowItem[]>>;

    function PasteSuiteHarness() {
      const [rows, setRows] = useState<RentRollRowItem[]>(() => makeGt02BaseRows());
      setExternalRows = setRows;
      return (
        <RentRollGrid
          docScopeKey="r4-paste-test"
          rows={rows}
          askingPriceManwon={770000}
          disableAutoScaffold={true}
          onChange={setRows}
        />
      );
    }

    setViewportWidth(1440);
    render(<PasteSuiteHarness />);
    const getRent0 = () =>
      screen.getByTestId("rent-roll-grid").querySelector<HTMLInputElement>(
        'input[data-rr-cell="0:monthlyRentManwon"]',
      )!;

    // 1) 380\n290\n280 -> preview shows starting field, target units, 만 원, 950만 -> apply & undo -> 940만
    fireEvent.focus(getRent0());
    fireEvent.paste(getRent0(), createPasteEvent("380\n290\n280"));
    const dialog1 = screen.getByTestId("rentroll-paste-confirm-dialog");
    expect(dialog1.textContent).toContain("월세");
    expect(dialog1.textContent).toContain("101호");
    expect(dialog1.textContent).toContain("301호");
    expect(dialog1.textContent).toContain("만 원");
    expect(dialog1.textContent).toContain("950만");
    fireEvent.click(screen.getByTestId("rentroll-paste-confirm-apply"));
    expect(
      screen.getByTestId("rent-roll-total-monthly-rent").getAttribute("data-monthly-rent-manwon"),
    ).toBe("950");

    fireEvent.click(screen.getByTestId("rentroll-general-undo-btn"));
    expect(
      screen.getByTestId("rent-roll-total-monthly-rent").getAttribute("data-monthly-rent-manwon"),
    ).toBe("940");

    // 2) 380\n\n280 -> preserves row 2's 290 -> 950
    fireEvent.focus(getRent0());
    fireEvent.paste(getRent0(), createPasteEvent("380\n\n280"));
    fireEvent.click(screen.getByTestId("rentroll-paste-confirm-apply"));
    expect(
      (
        screen.getByTestId("rent-roll-grid").querySelector<HTMLInputElement>(
          'input[data-rr-cell="1:monthlyRentManwon"]',
        )!
      ).value,
    ).toBe("290");
    fireEvent.click(screen.getByTestId("rentroll-general-undo-btn"));

    // 3) 380\n오류\n280 -> requests review, does NOT apply corrupt line
    fireEvent.focus(getRent0());
    fireEvent.paste(getRent0(), createPasteEvent("380\n오류\n280"));
    const errDialog = screen.getByTestId("rentroll-paste-confirm-dialog");
    expect(errDialog.textContent).toContain("오류");
    expect(errDialog.textContent).toContain("기존 값을 유지");
    fireEvent.click(screen.getByTestId("rentroll-paste-confirm-apply"));
    expect(
      (
        screen.getByTestId("rent-roll-grid").querySelector<HTMLInputElement>(
          'input[data-rr-cell="1:monthlyRentManwon"]',
        )!
      ).value,
    ).toBe("290");
    fireEvent.click(screen.getByTestId("rentroll-general-undo-btn"));

    // 4) 4 lines (380\n290\n280\n300) -> requests overflow row confirmation
    fireEvent.focus(getRent0());
    fireEvent.paste(getRent0(), createPasteEvent("380\n290\n280\n300"));
    const overflowDialog = screen.getByTestId("rentroll-paste-confirm-dialog");
    expect(overflowDialog.textContent).toContain("초과");
    expect(overflowDialog.textContent).toContain("300");
    const addOverflowBtn = screen.getByTestId("rentroll-paste-confirm-add-overflow");
    fireEvent.click(addOverflowBtn);
    expect(screen.getByTestId("rent-roll-grid").querySelectorAll("tbody tr")).toHaveLength(4);
    expect(
      screen.getByTestId("rent-roll-total-monthly-rent").getAttribute("data-monthly-rent-manwon"),
    ).toBe("1250");
    fireEvent.click(screen.getByTestId("rentroll-general-undo-btn"));
    expect(screen.getByTestId("rent-roll-grid").querySelectorAll("tbody tr")).toHaveLength(3);

    // 5) List reordering/mutation while preview open forces re-confirm
    fireEvent.focus(getRent0());
    fireEvent.paste(getRent0(), createPasteEvent("380\n290\n280"));
    expect(screen.getByTestId("rentroll-paste-confirm-dialog")).toBeTruthy();
    act(() => {
      setExternalRows((prev) => [prev[2], prev[0], prev[1]]);
    });
    expect(screen.getByTestId("rentroll-paste-stale-warning")).toBeTruthy();
    expect(screen.queryByTestId("rentroll-paste-confirm-apply")).toBeNull();
    fireEvent.click(screen.getByTestId("rentroll-paste-reconfirm-btn"));
    expect(screen.getByTestId("rentroll-paste-confirm-apply")).toBeTruthy();
    fireEvent.click(screen.getByTestId("rentroll-paste-confirm-cancel"));

    // 6) TSV table -> cancel, append, replace
    const tsv = "층\t호실\t업종\t보증금\t월세\n4F\t401호\t약국\t5000\t300";
    fireEvent.paste(getRent0(), createPasteEvent(tsv));
    expect(screen.getByTestId("rentroll-paste-confirm-append")).toBeTruthy();
    expect(screen.getByTestId("rentroll-paste-confirm-replace")).toBeTruthy();
    expect(screen.getByTestId("rentroll-paste-confirm-cancel")).toBeTruthy();
    fireEvent.click(screen.getByTestId("rentroll-paste-confirm-cancel"));
    expect(screen.getByTestId("rent-roll-grid").querySelectorAll("tbody tr")).toHaveLength(3);
  });

  it("GT-02: regression cases (base 940/13000, 200,000원->580, 380,000원->598, missing 101->560, explicit 0->3 confirmed 560, missing 201->650, 5-unit variant, deposits, 249,999원 precision guard)", () => {
    function Gt02Harness({ initial }: { initial: RentRollRowItem[] }) {
      const [rows, setRows] = useState<RentRollRowItem[]>(initial);
      return (
        <RentRollGrid
          rows={rows}
          askingPriceManwon={770000}
          disableAutoScaffold={true}
          onChange={setRows}
        />
      );
    }

    // 1) Base 3 units: 940 / 13000
    render(<Gt02Harness initial={makeGt02BaseRows()} />);
    expect(
      screen.getByTestId("rent-roll-total-monthly-rent").getAttribute("data-monthly-rent-manwon"),
    ).toBe("940");
    expect(
      screen.getByTestId("rent-roll-total-deposit").getAttribute("data-deposit-manwon"),
    ).toBe("13000");

    const rent0 = () =>
      screen.getByTestId("rent-roll-grid").querySelector<HTMLInputElement>(
        'input[data-rr-cell="0:monthlyRentManwon"]',
      )!;
    const dep0 = () =>
      screen.getByTestId("rent-roll-grid").querySelector<HTMLInputElement>(
        'input[data-rr-cell="0:depositManwon"]',
      )!;

    // 101호 200,000원 -> 580
    fireEvent.focus(rent0());
    setNativeInputValue(rent0(), "200,000원");
    fireEvent.blur(rent0());
    expect(
      screen.getByTestId("rent-roll-total-monthly-rent").getAttribute("data-monthly-rent-manwon"),
    ).toBe("580");

    // 101호 380,000원 -> 598
    fireEvent.focus(rent0());
    setNativeInputValue(rent0(), "380,000원");
    fireEvent.blur(rent0());
    expect(
      screen.getByTestId("rent-roll-total-monthly-rent").getAttribute("data-monthly-rent-manwon"),
    ).toBe("598");

    // Missing 101호 -> confirmed 560 (2/3 confirmed)
    fireEvent.focus(rent0());
    setNativeInputValue(rent0(), "");
    fireEvent.blur(rent0());
    expect(
      screen.getByTestId("rent-roll-total-monthly-rent").getAttribute("data-monthly-rent-manwon"),
    ).toBe("560");
    expect(screen.getByTestId("rent-roll-total-monthly-rent").textContent).toContain("3건 중 2건 확인");

    // Explicit 0 -> 3 confirmed 560
    fireEvent.focus(rent0());
    setNativeInputValue(rent0(), "0");
    fireEvent.blur(rent0());
    expect(
      screen.getByTestId("rent-roll-total-monthly-rent").getAttribute("data-monthly-rent-manwon"),
    ).toBe("560");
    expect(screen.queryByTestId("rent-roll-yield-pending")).toBeNull();

    // Restore 101호 = 380 and clear 201호 -> 650 (2/3 confirmed)
    fireEvent.focus(rent0());
    setNativeInputValue(rent0(), "380");
    fireEvent.blur(rent0());
    const rent1 = () =>
      screen.getByTestId("rent-roll-grid").querySelector<HTMLInputElement>(
        'input[data-rr-cell="1:monthlyRentManwon"]',
      )!;
    fireEvent.focus(rent1());
    setNativeInputValue(rent1(), "");
    fireEvent.blur(rent1());
    expect(
      screen.getByTestId("rent-roll-total-monthly-rent").getAttribute("data-monthly-rent-manwon"),
    ).toBe("650");
    expect(screen.getByTestId("rent-roll-total-monthly-rent").textContent).toContain("3건 중 2건 확인");
    expect(screen.getByTestId("rent-roll-missing-field-jump-btn").textContent).toContain(
      "201호 월세 입력하기",
    );
    fireEvent.focus(rent1());
    setNativeInputValue(rent1(), "290");
    fireEvent.blur(rent1());

    // Precision-loss guard: 249,999원 MUST trigger confirmation instead of silent rounding
    fireEvent.focus(rent0());
    setNativeInputValue(rent0(), "249,999원");
    fireEvent.blur(rent0());
    expect(rent0().getAttribute("aria-invalid")).toBe("true");
    expect(rent0().value).toBe("249,999원");
    expect(screen.getByTestId("rr-cell-error-0-monthlyRent")).toBeTruthy();

    // Deposits: 5,000,000원 -> 500, 50,000,000원 -> 5000, 1억2천500만원 -> 12500
    fireEvent.focus(dep0());
    setNativeInputValue(dep0(), "5,000,000원");
    fireEvent.blur(dep0());
    expect(dep0().value).toBe("500");

    fireEvent.focus(dep0());
    setNativeInputValue(dep0(), "50,000,000원");
    fireEvent.blur(dep0());
    expect(dep0().value).toBe("5000");

    fireEvent.focus(dep0());
    setNativeInputValue(dep0(), "1억2천500만원");
    fireEvent.blur(dep0());
    expect(dep0().value).toBe("12500");

    // '280/300' & '-30' -> invalid
    expect(parseManwonCellInput("280/300").inputState).toBe("invalid");
    expect(parseManwonCellInput("-30").inputState).toBe("invalid");

    // 5-unit variant: 1F 101호, 1F 102호 vacant (null), 3F 302호 explicit 0
    cleanup();
    const fiveUnitRows: RentRollRowItem[] = [
      { ...makeGt02BaseRows()[0], id: "u-101", floor: "1F", unit: "101호" },
      {
        id: "u-102",
        floor: "1F",
        unit: "102호",
        use: "공실",
        depositManwon: 0,
        monthlyRentManwon: 0,
        maintenanceManwon: 0,
        leaseExpiry: "",
        status: "vacant",
      },
      { ...makeGt02BaseRows()[1], id: "u-201", floor: "2F", unit: "201호" },
      { ...makeGt02BaseRows()[2], id: "u-301", floor: "3F", unit: "301호" },
      {
        id: "u-302",
        floor: "3F",
        unit: "302호",
        use: "창고",
        depositManwon: 1000,
        monthlyRentManwon: 0,
        depositInputState: "entered",
        monthlyRentInputState: "entered",
        maintenanceManwon: 0,
        leaseExpiry: "2028-05",
        status: "occupied",
      },
    ];
    const fiveSum = summarizeRentRollContracts(fiveUnitRows);
    expect(fiveSum.totalUnitCount).toBe(5);
    expect(fiveSum.vacantUnitCount).toBe(1);
    expect(fiveSum.activeLeaseContractCount).toBe(4);
    expect(fiveSum.confirmedRentContractCount).toBe(4);
    expect(fiveSum.totalMonthlyRentManwon).toBe(940);
    expect(fiveSum.isYieldComputable).toBe(true);

    // 102호 vacant, 302호 explicit 0 check in Mobile tabs
    setViewportWidth(390);
    render(<MobileRentRollCards rows={fiveUnitRows} onChange={vi.fn()} />);
    expect(screen.getByTestId("mobile-rr-floor-tab-u-101").textContent).toContain("1F 101호");
    expect(screen.getByTestId("mobile-rr-floor-tab-u-102").textContent).toContain("1F 102호");
    fireEvent.click(screen.getByTestId("mobile-rr-floor-tab-u-302"));
    expect(screen.getByTestId("mobile-rr-active-card").textContent).toContain("3F 302호 · 임대 중");
    expect(screen.getByTestId("mobile-rr-active-card").textContent).toContain("0원");
  });
});
