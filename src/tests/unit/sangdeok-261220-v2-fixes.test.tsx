// @vitest-environment jsdom
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import {
  convertIncompleteRowsToMergedContract,
  detectLikelyIntegratedSiblingMap,
} from "@/lib/rent-roll/convert-incomplete-to-unconfirmed";
import { summarizeRentRollContracts } from "@/lib/rent-roll/summarize-contracts";
import { formatExpiryRemainingLabel } from "@/lib/rent-roll/format-expiry-remaining";
import {
  reorderPhotoEntryList,
  type ImPhotoEntry,
} from "@/app/(broker)/broker/w/im/_components/im-workspace-types";
import {
  UndoToastProvider,
  showUndoToast,
} from "@/components/workspace/UndoConfirmToast";
import type { RentRollRowItem } from "@/lib/rent-roll/tsv-parser";

describe("Sangdeok 26-12-20 v2 regression guards", () => {
  it("detects and converts B1-B2 integrated lease sibling (그랑핸드) to merged_contract so yield becomes computable", () => {
    const rows: RentRollRowItem[] = [
      {
        id: "scaffold-4f",
        floor: "4F",
        unit: "401호",
        use: "2종근생",
        tenantName: "돌디 스튜디오",
        depositManwon: 3000,
        monthlyRentManwon: 190,
        maintenanceManwon: 17.5,
        leaseExpiry: "2026.12.01",
        status: "occupied",
      },
      {
        id: "scaffold-3f",
        floor: "3F",
        unit: "301호",
        use: "2종근생",
        tenantName: "연을담다 미용실",
        depositManwon: 2000,
        monthlyRentManwon: 231,
        maintenanceManwon: 17.5,
        leaseExpiry: "27-10-05",
        status: "occupied",
      },
      {
        id: "scaffold-2f",
        floor: "2F",
        unit: "201호",
        use: "1종근생",
        tenantName: "마음쉼표 정신건강의학과",
        depositManwon: 3000,
        monthlyRentManwon: 309,
        maintenanceManwon: 23,
        leaseExpiry: "27-01-19",
        status: "occupied",
      },
      {
        id: "scaffold-1f",
        floor: "1F",
        unit: "101호",
        use: "2종근생",
        tenantName: "그랑핸드",
        depositManwon: 3000,
        monthlyRentManwon: 315,
        maintenanceManwon: 23,
        leaseExpiry: "26-08-08",
        status: "occupied",
      },
      {
        id: "scaffold-b1",
        floor: "B1",
        unit: "B101호",
        use: "휴게음식점",
        tenantName: "그랑핸드(B1-B2 통합)",
        depositManwon: 11000,
        monthlyRentManwon: 772,
        maintenanceManwon: 50,
        leaseExpiry: "27-01-19",
        status: "occupied",
      },
      {
        id: "scaffold-b2",
        floor: "B2",
        unit: "B201호",
        use: "1종근생",
        tenantName: "그랑핸드",
        depositManwon: 0,
        monthlyRentManwon: 0,
        maintenanceManwon: 0,
        leaseExpiry: "27-01-19",
        status: "occupied",
      },
    ];

    const before = summarizeRentRollContracts(rows);
    expect(before.isYieldComputable).toBe(false);
    expect(before.missingDepositRowIds).toContain("scaffold-b2");

    const siblingMap = detectLikelyIntegratedSiblingMap(rows, before);
    expect(siblingMap.get("scaffold-b2")).toBe("scaffold-b1");

    const converted = convertIncompleteRowsToMergedContract(rows, before);
    expect(converted.convertedCount).toBe(1);
    expect(converted.convertedIds).toEqual(["scaffold-b2"]);

    const b2 = converted.nextRows.find((r) => r.id === "scaffold-b2")!;
    expect(b2.status).toBe("merged_contract");
    expect(b2.parentContractId).toBe("scaffold-b1");

    const after = summarizeRentRollContracts(converted.nextRows);
    expect(after.isYieldComputable).toBe(true);
    expect(after.totalDepositManwon).toBe(22000);
    expect(after.totalMonthlyRentManwon).toBe(1817);
  });

  it("preserves implicit cover photo marker when reordering photo 0 downward (Slide 14)", () => {
    const photos: ImPhotoEntry[] = [
      { name: "front.jpg", category: "exterior", syncStatus: "saved" },
      { name: "lobby.jpg", category: "interior", syncStatus: "saved" },
      { name: "side.jpg", category: "exterior", syncStatus: "saved" },
    ];
    const reordered = reorderPhotoEntryList(photos, 0, 1);
    expect(reordered).not.toBeNull();
    expect(reordered![0].name).toBe("lobby.jpg");
    expect(reordered![0].isCover).toBeFalsy();
    expect(reordered![1].name).toBe("front.jpg");
    expect(reordered![1].isCover).toBe(true);
  });

  it("computes remaining lease term and expired state accurately (Slide 4)", () => {
    const refNow = new Date(2026, 11, 20); // 2026-12-20
    const expired = formatExpiryRemainingLabel("2026년 12월 01일", "2026.12.01", refNow);
    expect(expired?.isExpired).toBe(true);
    expect(expired?.label).toContain("19일 경과");

    const futureDays = formatExpiryRemainingLabel("2027년 01월 10일", "27-01-10", refNow);
    expect(futureDays?.isExpired).toBe(false);
    expect(futureDays?.label).toBe("잔여 21일");

    const futureMonths = formatExpiryRemainingLabel("2027년 10월 05일", "27-10-05", refNow);
    expect(futureMonths?.isExpired).toBe(false);
    expect(futureMonths?.label).toContain("개월");
  });

  it("defaults UndoToast to 5s with stacked mobile-safe flex layout (Slide 10)", () => {
    render(
      <UndoToastProvider>
        <div>workspace</div>
      </UndoToastProvider>,
    );
    act(() => {
      showUndoToast({
        message: "핵심 장점 2번 카드만 매물정보에 맞춰 다시 작성했어요",
        undoAction: vi.fn(),
        variant: "success",
      });
    });
    const undoBtn = screen.getByTestId("undo-action-btn");
    expect(undoBtn.textContent).toContain("(5초)");
    const toastCard = screen.getByTestId("undo-confirm-toast").firstElementChild as HTMLElement;
    expect(toastCard.className).toContain("flex-col");
    expect(toastCard.className).toContain("sm:flex-row");
  });
});
