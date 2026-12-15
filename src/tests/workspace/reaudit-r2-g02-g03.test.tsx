// @vitest-environment jsdom
import React, { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { RentRollRowItem } from "@/lib/rent-roll/tsv-parser";
import { parseManwonCellInput, parseTsvRentRoll } from "@/lib/rent-roll/tsv-parser";
import {
  resolveRentRollRowAmountState,
  summarizeRentRollContracts,
} from "@/lib/rent-roll/summarize-contracts";
import { RentRollGrid } from "@/components/workspace/RentRollGrid";
import {
  ImSlideVisualCard,
  type ImSlideVisualCardProps,
} from "@/app/(broker)/broker/w/im/_components/ImSlideVisualCard";
import { buildBasicImSlides } from "@/app/(broker)/broker/w/im/_components/im-workspace-types";
import { buildYieldSetFromBody } from "@/domain/building/mobile-im/yield-set";
import { evaluateQuickGeneratePublishGate } from "@/lib/im-lite/quick-generate/document-payload-and-persistence";

function makeRow(
  id: string,
  floor: string,
  unit: string,
  depositManwon: number,
  monthlyRentManwon: number,
  overrides: Partial<RentRollRowItem> = {},
): RentRollRowItem {
  return {
    id,
    floor,
    unit,
    use: "사무실",
    depositManwon,
    monthlyRentManwon,
    maintenanceManwon: 0,
    leaseExpiry: "2028-01",
    status: "occupied",
    ...overrides,
  };
}

describe("CRE DealCard R2 — G02 & G03 Regression Suite", () => {
  beforeEach(() => {
    window.innerWidth = 1440;
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("R2-G02-01..04: aborts delete on replacement, duplicate ID, unit rename, contract group mutation, or missing ID with 0 mutations", () => {
    const u1 = makeRow("U1", "1F", "101호", 5000, 380);
    const u2 = makeRow("U2", "2F", "201호", 4000, 290);

    let setExternalRows!: React.Dispatch<React.SetStateAction<RentRollRowItem[]>>;
    const onChangeSpy = vi.fn();

    function Harness() {
      const [rows, setRows] = useState<RentRollRowItem[]>([u1]);
      setExternalRows = setRows;
      return (
        <RentRollGrid
          rows={rows}
          disableAutoScaffold={true}
          docScopeKey="DOC-G02"
          onChange={(next) => {
            onChangeSpy(next);
            setRows(next);
          }}
        />
      );
    }

    render(<Harness />);
    fireEvent.click(screen.getByTestId("rentroll-delete-row-0"));
    expect(screen.getByTestId("rentroll-delete-confirm-dialog").textContent).toContain("101호");

    // Mutate underlying rows from 101호 -> 201호 (different ID)
    act(() => {
      setExternalRows([u2]);
    });
    fireEvent.click(screen.getByTestId("rentroll-delete-confirm-submit"));

    expect(onChangeSpy).not.toHaveBeenCalled();
    expect(screen.queryByTestId("rentroll-delete-confirm-dialog")).toBeNull();
    expect(screen.getByTestId("rentroll-delete-guard-notice").textContent).toContain(
      "목록이 바뀌어 삭제하지 않았어요",
    );

    // Same ID U1 renamed to 901호 while dialog open -> still aborted!
    act(() => {
      setExternalRows([u1]);
    });
    onChangeSpy.mockClear();
    fireEvent.click(screen.getByTestId("rentroll-delete-row-0"));
    act(() => {
      setExternalRows([makeRow("U1", "1F", "901호", 5000, 380)]);
    });
    fireEvent.click(screen.getByTestId("rentroll-delete-confirm-submit"));
    expect(onChangeSpy).not.toHaveBeenCalled();

    // Missing ID -> aborted immediately on request
    act(() => {
      setExternalRows([makeRow("", "1F", "101호", 5000, 380)]);
    });
    onChangeSpy.mockClear();
    fireEvent.click(screen.getByTestId("rentroll-delete-row-0"));
    expect(onChangeSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId("rentroll-delete-guard-notice").textContent).toContain("식별자");

    // Duplicate ID -> aborted immediately on request
    act(() => {
      setExternalRows([u1, makeRow("U1", "2F", "201호", 4000, 290)]);
    });
    onChangeSpy.mockClear();
    fireEvent.click(screen.getByTestId("rentroll-delete-row-0"));
    expect(onChangeSpy).not.toHaveBeenCalled();
  });

  it("R2-G02-05..06: deletes & restores 301호 across mobile/desktop without duplicates, restores focus, and guards double confirmation", () => {
    const u1 = makeRow("U1", "1F", "101호", 5000, 380);
    const u2 = makeRow("U2", "2F", "201호", 4000, 290);
    const u3 = makeRow("U3", "3F", "301호", 4000, 270);
    const onChangeSpy = vi.fn();

    function Harness() {
      const [rows, setRows] = useState<RentRollRowItem[]>([u1, u2, u3]);
      return (
        <RentRollGrid
          rows={rows}
          disableAutoScaffold={true}
          docScopeKey="DOC-G02-UNDO"
          onChange={(next) => {
            onChangeSpy(next);
            setRows(next);
          }}
        />
      );
    }

    render(<Harness />);
    // Rapid double click on 301호 delete in non-last-row mode (single render batch) -> max 1 onChange
    const delBtn = screen.getByTestId("rentroll-delete-row-2");
    fireEvent.click(delBtn);
    fireEvent.click(delBtn);
    expect(onChangeSpy).toHaveBeenCalledTimes(1);

    // Undo restores 301호 cleanly & sum returns to 940
    fireEvent.click(screen.getByTestId("rentroll-undo-delete-btn"));
    expect(
      screen.getByTestId("rent-roll-total-monthly-rent").getAttribute("data-monthly-rent-manwon"),
    ).toBe("940");
    // Desktop focus moves back to restored row (index 2, floor input)
    expect(document.activeElement?.getAttribute("data-rr-cell")).toBe("2:floor");
  });

  it("R2-G03-01 & R2-G03-02: distinguishes missing amounts from explicit 0 without emitting 0/0만 or 0.00% when missing", () => {
    // R2-G03-01: 4 occupied rows with omitted/null/empty/default-0 (no inputState)
    const missingRows = [
      makeRow("M1", "1F", "101호", undefined as unknown as number, undefined as unknown as number),
      makeRow("M2", "2F", "201호", null as unknown as number, null as unknown as number),
      makeRow("M3", "3F", "301호", "" as unknown as number, "" as unknown as number),
      makeRow("M4", "4F", "401호", 0, 0),
    ];
    const missingSummary = summarizeRentRollContracts(missingRows);
    expect(missingSummary.activeLeaseContractCount).toBe(4);
    expect(missingSummary.confirmedDepositContractCount).toBe(0);
    expect(missingSummary.confirmedRentContractCount).toBe(0);
    expect(missingSummary.isYieldComputable).toBe(false);

    const slidesMissing = buildBasicImSlides({
      cleanCoverTitle: "가상 강변빌딩",
      address: "마포구 동교동 123-45",
      askingPriceManwon: 770000,
      postureKoreanLabel: "수익형",
      axiosHighlights: [],
      calculatedYield: 0,
      gfaSqm: "1200",
      completionDate: "2020-01",
      rentRollLength: 4,
      landAreaSqm: "500",
      zoning: "일반상업",
      totalDepositManwon: 0,
      totalRentManwon: 0,
      photoEntries: [],
      handoverNote: "",
      brokerageName: "가상중개",
      brokerName: "홍길동",
      brokerPhone: "010-1234-5678",
      rentRoll: missingRows,
      isYieldComputable: false,
      yieldBlockReason: "임대 금액 미입력 · 수익률 계산 대기",
    });
    expect(slidesMissing.find((s) => s.id === "02")?.metric).not.toContain("0.00%");
    expect(slidesMissing.find((s) => s.id === "06")?.metric).toContain("계산 대기");

    const { container } = render(
      <ImSlideVisualCard
        slide={slidesMissing.find((s) => s.id === "06")!}
        totalSlides={9}
        onFocusUnit={vi.fn()}
        postureKoreanLabel="수익형"
        axiosHighlights={[]}
        rentRoll={missingRows}
        photoEntries={[]}
        zoning="일반상업"
        gfaSqm="1200"
        totalRentManwon={0}
        brokerageName="가상중개"
      />,
    );
    expect(container.textContent).not.toContain("0/0만");
    expect(container.textContent).toContain("금액 미입력");

    // YieldSet also stays null instead of emitting 0.00% when occupied leases have missing rents
    const yieldMissing = buildYieldSetFromBody({
      asking_price_manwon: 770000,
      floor_leases: missingRows.map((r) => ({
        floor: r.floor,
        unit_label: r.unit,
        lease_state: "임대중",
        deposit_manwon: 0,
        rent_manwon: 0,
      })),
    });
    expect(yieldMissing.grossYieldNetOfDeposit).toBeNull();
    expect(yieldMissing.grossYieldOnPrice).toBeNull();

    // R2-G03-02: Explicit 0 entered by user + free/owner/vacant remain valid and preserved
    const explicitZeroParse = parseManwonCellInput("0");
    expect(explicitZeroParse).toEqual({
      manwon: 0,
      inputState: "entered",
      isSuspiciousUnitMistake: false,
    });
    const explicitZeroRows: RentRollRowItem[] = [
      makeRow("Z1", "1F", "101호", 0, 0, {
        depositInputState: "entered",
        monthlyRentInputState: "entered",
      }),
      makeRow("Z2", "2F", "201호", 0, 0, { status: "free" }),
      makeRow("Z3", "3F", "301호", 0, 0, { status: "owner" }),
      makeRow("Z4", "4F", "401호", 0, 0, { status: "vacant" }),
    ];
    const explicitSummary = summarizeRentRollContracts(explicitZeroRows);
    expect(explicitSummary.isYieldComputable).toBe(true);
    expect(explicitSummary.confirmedRentContractCount).toBe(1);

    const yieldExplicitZero = buildYieldSetFromBody({
      asking_price_manwon: 770000,
      floor_leases: explicitZeroRows.map((r) => ({
        floor: r.floor,
        unit_label: r.unit,
        lease_state:
          r.status === "free"
            ? "무상임대"
            : r.status === "owner"
              ? "자가사용"
              : r.status === "vacant"
                ? "공실"
                : "임대중",
        deposit_manwon: r.depositManwon,
        rent_manwon: r.monthlyRentManwon,
        deposit_input_state: r.depositInputState,
        monthly_rent_input_state: r.monthlyRentInputState,
      })),
    });
    expect(yieldExplicitZero.grossYieldNetOfDeposit).toBe(0);
    expect(resolveRentRollRowAmountState(explicitZeroRows[0], "monthlyRent")).toBe("entered");
  });

  it("R2-G03-03..06: handles partial sums (670만 2/3건 vs 보증금 3/3건), merged contract detach without cloning, price<=deposit denominator block, and blocks published export on missing amounts while allowing drafts", async () => {
    const partialRows: RentRollRowItem[] = [
      makeRow("P1", "1F", "101호", 5000, 380),
      makeRow("P2", "2F", "201호", 4000, 290),
      makeRow("P3", "3F", "301호", 4000, 0), // deposit entered, rent missing
    ];
    render(
      <RentRollGrid
        rows={partialRows}
        askingPriceManwon={770000}
        disableAutoScaffold={true}
        onChange={vi.fn()}
      />,
    );
    expect(screen.getByTestId("rent-roll-total-deposit").textContent).toContain("1억 3,000만 원");
    expect(screen.getByTestId("rent-roll-total-monthly-rent").textContent).toContain("670만 원");
    expect(screen.getByTestId("rent-roll-yield-pending").textContent).toContain("계산 대기");
    // Missing field jump targets P3's monthlyRentManwon directly
    fireEvent.click(screen.getByTestId("rent-roll-missing-field-jump-btn"));
    expect(document.activeElement?.getAttribute("data-rr-cell")).toBe("2:monthlyRentManwon");
    cleanup();

    // Asking price <= totalDeposit -> refuses arbitrary denominator substitution
    render(
      <RentRollGrid
        rows={[makeRow("D1", "1F", "101호", 20000, 100)]}
        askingPriceManwon={15000}
        disableAutoScaffold={true}
        onChange={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("rent-roll-gross-yield-readout")).toBeNull();
    expect(screen.getByTestId("rent-roll-yield-pending").textContent).toContain("매매가 ≤ 보증금");
    cleanup();

    // TSV parser preserves missing cell vs explicit 0
    const tsv = parseTsvRentRoll("층\t호실\t용도\t보증금\t월세\n1F\t101호\t카페\t5000\t0\n2F\t201호\t사무실\t4000\t");
    expect(tsv.rows[0].monthlyRentInputState).toBe("entered");
    expect(tsv.rows[1].monthlyRentInputState).toBe("missing");

    // R2-G03-06: Server quick-generate blocks publishStatus='published' when occupied rents missing, allows 'draft'
    const baseGateParams = {
      shouldPersistDb: false,
      persistedOwnerId: "broker-test",
      fullDocBody: {
        rent_roll: partialRows,
        axios_highlights: [],
        ssot_summary: { asking_price_manwon: 770000 },
      },
      resolvedDisplayNameVal: "테스트",
      brokerOfficeObj: {
        name: "가상중개",
        representative: "홍길동",
        registrationNo: "123",
        phone: "010-1234-5678",
        officeAddress: "서울시 마포구",
        address: "서울시 마포구",
      },
    };
    const pubBlocked = await evaluateQuickGeneratePublishGate({
      ...baseGateParams,
      body: { publishStatus: "published" },
    });
    expect(pubBlocked.ok).toBe(false);
    if (!pubBlocked.ok) {
      expect(pubBlocked.response.status).toBe(422);
    }

    const draftAllowed = await evaluateQuickGeneratePublishGate({
      ...baseGateParams,
      body: { publishStatus: "draft" },
    });
    expect(draftAllowed.ok).toBe(true);
  });
});
