// @vitest-environment jsdom
import React, { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as XLSX from "xlsx";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

import {
  buildSimpleRentRollTemplateWorkbook,
  consolidateRegisterFloorsForRentRoll,
  mergeRentRollWithLedgerFloors,
} from "@/lib/rent-roll/ledger-floor-reconciler";
import { parseRentRollWorkbook } from "@/lib/rentroll/parse-rentroll-workbook";
import { RentRollGrid } from "@/components/workspace/RentRollGrid";
import { RentRollUnifiedIntake } from "@/components/workspace/RentRollUnifiedIntake";
import type { RentRollRowItem } from "@/lib/rent-roll/tsv-parser";

describe("RentRoll Ledger Consolidation, Unified Intake & Excel-Like UX", () => {
  beforeEach(() => {
    window.localStorage.clear();
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("1. consolidates ledger floors (filters common rooms, sums same floor) and merges without data loss", () => {
    const consolidated = consolidateRegisterFloorsForRentRoll([
      { flrGbCdNm: "지상", flrNo: 1, mainPurpsCdNm: "근린생활시설(약국)", areaSqm: 60 },
      { flrGbCdNm: "지상", flrNo: 1, mainPurpsCdNm: "소매점", areaSqm: 40 },
      { flrGbCdNm: "지상", flrNo: 2, mainPurpsCdNm: "업무시설", areaSqm: 110 },
      { flrGbCdNm: "지상", flrNo: 2, mainPurpsCdNm: "계단실", areaSqm: 15 },
      { flrGbCdNm: "지하", flrNo: 1, mainPurpsCdNm: "기계실·주차장", areaSqm: 90 },
      { flrGbCdNm: "옥탑", flrNo: 1, mainPurpsCdNm: "물탱크실", areaSqm: 12 },
    ]);

    expect(consolidated.map((r) => r.floor)).toEqual(["2F", "1F"]);
    expect(consolidated[0]?.areaSqm).toBe(110);
    expect(consolidated[1]?.areaSqm).toBe(100);

    const existing: RentRollRowItem[] = [
      {
        id: "r-1f",
        floor: "1F",
        unit: "101호",
        tenantName: "메가커피",
        use: "휴게음식점",
        depositManwon: 5000,
        monthlyRentManwon: 400,
        maintenanceManwon: 30,
        leaseExpiry: "2027-12-31",
        status: "occupied",
      },
    ];

    const merged = mergeRentRollWithLedgerFloors(existing, consolidated);
    expect(merged.rows.map((r) => r.floor)).toEqual(["2F", "1F"]);
    expect(merged.rows.find((r) => r.floor === "1F")?.tenantName).toBe("메가커피");
    expect(merged.rows.find((r) => r.floor === "1F")?.monthlyRentManwon).toBe(400);
    expect(merged.summary.addedFloors).toEqual(["2F"]);
    expect(merged.summary.updatedAreaFloors).toEqual(["1F"]);
  });

  it("2. generates a 6-column simple Excel workbook parseable cleanly by parseRentRollWorkbook", () => {
    const bytes = buildSimpleRentRollTemplateWorkbook();
    expect(bytes.byteLength).toBeGreaterThan(100);
    const wb = XLSX.read(bytes, { type: "array" });
    expect(wb.SheetNames).toContain("렌트롤");
    const parsed = parseRentRollWorkbook(wb);
    expect(parsed.parsedRows.some((r) => r.floor === "2F")).toBe(true);
  });

  it("3. RentRollGrid supports clean [sqm | pyeong] unit toggle, empty starter cards, and Undo history", async () => {
    const onRequestLookup = vi.fn();
    const onOpenIntake = vi.fn();

    function EmptyHarness() {
      const [rows, setRows] = useState<RentRollRowItem[]>([]);
      return (
        <RentRollGrid
          rows={rows}
          onChange={setRows}
          disableAutoScaffold={true}
          onRequestAddressLookup={onRequestLookup}
          onOpenUnifiedIntake={onOpenIntake}
        />
      );
    }

    const { unmount } = render(<EmptyHarness />);
    expect(screen.getByTestId("rentroll-starter-cards")).toBeTruthy();
    expect(screen.queryByText("301호")).toBeNull();
    fireEvent.click(screen.getByTestId("rentroll-starter-ledger-btn"));
    expect(onRequestLookup).toHaveBeenCalledTimes(1);
    unmount();

    let latestRows: RentRollRowItem[] = [];
    function PopulatedHarness() {
      const [rows, setRows] = useState<RentRollRowItem[]>([
        {
          id: "r1",
          floor: "2F",
          unit: "201호",
          use: "사무실",
          areaSqm: 66.12,
          depositManwon: 2000,
          monthlyRentManwon: 200,
          maintenanceManwon: 20,
          leaseExpiry: "",
          status: "occupied",
        },
        {
          id: "r2",
          floor: "1F",
          unit: "101호",
          use: "카페",
          areaSqm: 66.12,
          depositManwon: 5000,
          monthlyRentManwon: 400,
          maintenanceManwon: 30,
          leaseExpiry: "",
          status: "occupied",
        },
      ]);
      latestRows = rows;
      return <RentRollGrid rows={rows} onChange={setRows} disableAutoScaffold={true} />;
    }

    render(<PopulatedHarness />);
    const pyeongBtn = screen.getByTestId("rent-roll-area-unit-pyeong");
    await act(async () => {
      fireEvent.click(pyeongBtn);
    });

    const firstAreaInput = document.querySelector(
      'input[data-rr-row="0"][data-rr-col="areaSqm"]',
    ) as HTMLInputElement;
    expect(firstAreaInput.value).toBe("20");

    // Edit area in pyeong (30 평) -> stored canonically in sqm (~99.17)
    await act(async () => {
      fireEvent.change(firstAreaInput, { target: { value: "30" } });
      fireEvent.blur(firstAreaInput);
    });
    expect(latestRows[0]?.areaSqm).toBeGreaterThan(99);
    expect(latestRows[0]?.areaSqm).toBeLessThan(99.2);

    // Delete 1 row -> Undo restores 2 rows
    const menuBtn = screen.getByTestId("rr-row-menu-btn-0");
    await act(async () => {
      fireEvent.click(menuBtn);
    });
    const deleteMenuItem = screen.getByTestId("rentroll-delete-row-0");
    await act(async () => {
      fireEvent.click(deleteMenuItem);
    });
    expect(latestRows).toHaveLength(1);

    const undoBtn = screen.getByTestId("rent-roll-undo-btn");
    await act(async () => {
      fireEvent.click(undoBtn);
    });
    expect(latestRows).toHaveLength(2);
  });

  it("4. RentRollUnifiedIntake previews Excel, Text, PDF (including scanned 422), and Vision OCR before applying", async () => {
    const onImport = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/api/broker/rent-roll/parse-pdf")) {
          return Response.json(
            { ok: false, error: "스캔본 PDF입니다. 사진 캡처 후 업로드해 주세요." },
            { status: 422 },
          );
        }
        if (url.includes("/api/broker/rent-roll/vision-ocr")) {
          return Response.json({
            ok: true,
            floorLeases: [
              { floor: "1층", unit_label: "101호", tenant_name: "약국", deposit_manwon: 8000, rent_manwon: 500 },
            ],
          });
        }
        if (url.includes("/api/broker/rent-roll/parse-text")) {
          return Response.json({
            ok: true,
            floorLeases: [
              { floor: "1층", unit_label: "101호", tenant_name: "카페", deposit_manwon: 5000, rent_manwon: 400 },
              { floor: "2층", unit_label: "201호", tenant_name: "병원", deposit_manwon: 3000, rent_manwon: 250 },
            ],
          });
        }
        return Response.json({ ok: true });
      }),
    );

    render(<RentRollUnifiedIntake existingRows={[]} onImport={onImport} />);

    // 4-1: Excel upload (.xlsx via SheetJS buffer)
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ["층", "호실", "임차인/업종", "보증금(만원)", "월세(만원)"],
      ["1F", "101호", "스타벅스 / 카페", 10000, 750],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, "렌트롤");
    const xlsxBytes = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    const xlsxFile = new File([xlsxBytes], "my_rentroll.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    Object.defineProperty(xlsxFile, "arrayBuffer", {
      value: async () => xlsxBytes,
    });

    const fileInput = screen.getByTestId("rentroll-file-input") as HTMLInputElement;
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [xlsxFile] } });
    });

    await waitFor(() => {
      const preview = screen.getByTestId("rentroll-intake-preview");
      expect(preview.textContent).toContain("스타벅스");
    });
    expect(onImport).not.toHaveBeenCalled();

    // 4-2: Scanned PDF returns 422 guidance
    const pdfFile = new File(["%PDF-1.4"], "scan.pdf", { type: "application/pdf" });
    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [pdfFile] } });
    });
    await waitFor(() => {
      expect(screen.getByTestId("rentroll-intake-error").textContent).toContain("스캔본 PDF");
    });

    // 4-3: Text AI parse + explicit confirm triggers onImport
    const textarea = screen.getByTestId("rentroll-unified-text-input");
    fireEvent.change(textarea, {
      target: { value: "1층 카페 5000/400, 2층 병원 3000/250" },
    });
    fireEvent.click(screen.getByTestId("rentroll-unified-parse-text-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("rentroll-intake-preview").textContent).toContain("2개 호실");
    });
    expect(onImport).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("rentroll-intake-apply-btn"));
    expect(onImport).toHaveBeenCalledTimes(1);
    expect(onImport.mock.calls[0]?.[0]).toHaveLength(2);
  });
});
