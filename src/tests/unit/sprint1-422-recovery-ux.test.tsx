// @vitest-environment jsdom
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { convertIncompleteRowsToUnconfirmed } from "@/lib/rent-roll/convert-incomplete-to-unconfirmed";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}));
import type { RentRollRowItem } from "@/lib/rent-roll/tsv-parser";
import { formatAreaBandFromPyung } from "@/lib/deal-card/format-area-band";
import { isPyungInBand, parseDealCardAreaSpec } from "@/lib/deal-card/area-band-reconcile";
import { ImActionAlertRecoveryBar } from "@/app/(broker)/broker/w/im/_components/ImActionAlertRecoveryBar";
import { StatutoryDisclosureRecoveryModal } from "@/components/broker/StatutoryDisclosureRecoveryModal";

describe("Sprint 1 — 3대 422 원클릭 자동 복구 UX", () => {
  it("convertIncompleteRowsToUnconfirmed transitions only incomplete occupied rows to unconfirmed without zero-fabrication", () => {
    const rows: RentRollRowItem[] = [
      {
        id: "r1",
        floor: "1F",
        unit: "101",
        use: "근린생활시설",
        depositManwon: 5000,
        monthlyRentManwon: 350,
        maintenanceManwon: 30,
        depositInputState: "entered",
        monthlyRentInputState: "entered",
        leaseExpiry: "2028-12",
        status: "occupied",
      },
      {
        id: "r2",
        floor: "2F",
        unit: "201",
        use: "사무실",
        depositManwon: 0,
        monthlyRentManwon: 0,
        maintenanceManwon: 0,
        depositInputState: "missing",
        monthlyRentInputState: "missing",
        leaseExpiry: "",
        status: "occupied",
      },
      {
        id: "r3",
        floor: "3F",
        unit: "301",
        use: "사무실",
        depositManwon: 0,
        monthlyRentManwon: 0,
        maintenanceManwon: 0,
        leaseExpiry: "",
        status: "vacant",
      },
      {
        id: "r4",
        floor: "4F",
        unit: "401",
        use: "사옥",
        depositManwon: 0,
        monthlyRentManwon: 0,
        maintenanceManwon: 0,
        leaseExpiry: "",
        status: "owner",
      },
    ];

    const res = convertIncompleteRowsToUnconfirmed(rows);
    expect(res.convertedCount).toBe(1);
    expect(res.convertedFloorLabels).toEqual(["2F 201"]);
    expect(res.nextRows[0].status).toBe("occupied");
    expect(res.nextRows[0].depositManwon).toBe(5000);
    expect(res.nextRows[0].monthlyRentManwon).toBe(350);
    expect(res.nextRows[1].status).toBe("unconfirmed");
    expect(res.nextRows[1].depositInputState).toBe("missing");
    expect(res.nextRows[1].monthlyRentInputState).toBe("missing");
    expect(res.nextRows[2].status).toBe("vacant");
    expect(res.nextRows[3].status).toBe("owner");
    expect(res.nextSummary.isFullOccupancyEligible).toBe(false);
    expect(res.nextSummary.isYieldComputable).toBe(true);
    expect(res.nextSummary.unconfirmedUnitCount).toBe(1);
  });

  it("formatAreaBandFromPyung always produces a band accepted by isPyungInBand", () => {
    for (const py of [32.4, 50, 88.9, 100, 312.5, 412, 999.9, 1250]) {
      const bandLabel = formatAreaBandFromPyung(py);
      const parsed = parseDealCardAreaSpec(bandLabel);
      expect(parsed.kind, `${py} -> ${bandLabel}`).toBe("band");
      if (parsed.kind === "band") {
        expect(isPyungInBand(py, parsed), `${py} must be in ${bandLabel}`).toBe(true);
      }
    }
  });

  it("ImActionAlertRecoveryBar exposes actionable 1-click controls for all 4 alert codes while preserving legacy testids", () => {
    const onStatutory = vi.fn();
    const onConvert = vi.fn();
    const onJump = vi.fn();
    const onSyncArea = vi.fn();
    const onDetach = vi.fn();
    const onRefresh = vi.fn();

    const { rerender } = render(
      <ImActionAlertRecoveryBar
        actionAlert="공인중개사법 표시 정보가 누락되었습니다."
        actionAlertCode="STATUTORY_DISCLOSURE_INCOMPLETE"
        onOpenStatutoryModal={onStatutory}
      />,
    );
    expect(screen.getByTestId("im-statutory-profile-cta")).toBeTruthy();
    fireEvent.click(screen.getByTestId("im-422-open-statutory-modal-btn"));
    expect(onStatutory).toHaveBeenCalledTimes(1);

    rerender(
      <ImActionAlertRecoveryBar
        actionAlert="임대료 미입력 호실이 있습니다."
        actionAlertCode="IM_RENTROLL_AMOUNTS_INCOMPLETE"
        missingRentRollCount={4}
        onConvertIncompleteToUnconfirmed={onConvert}
        onJumpFirstMissingRentRoll={onJump}
      />,
    );
    expect(screen.getByTestId("im-422-convert-unconfirmed-btn").textContent).toContain("4개");
    fireEvent.click(screen.getByTestId("im-422-convert-unconfirmed-btn"));
    fireEvent.click(screen.getByTestId("im-422-jump-first-missing-btn"));
    expect(onConvert).toHaveBeenCalledTimes(1);
    expect(onJump).toHaveBeenCalledTimes(1);

    rerender(
      <ImActionAlertRecoveryBar
        actionAlert="연면적 구간이 다릅니다."
        actionAlertCode="AREA_BAND_MISMATCH"
        imGfaPyung={412.3}
        targetAreaBand="400~500평"
        onSyncDealCardArea={onSyncArea}
        onDetachAsNewIm={onDetach}
      />,
    );
    expect(screen.getByTestId("im-422-sync-dealcard-area-btn").textContent).toContain("412평 · 400~500평");
    fireEvent.click(screen.getByTestId("im-422-sync-dealcard-area-btn"));
    fireEvent.click(screen.getByTestId("im-422-detach-new-im-btn"));
    expect(onSyncArea).toHaveBeenCalledTimes(1);
    expect(onDetach).toHaveBeenCalledTimes(1);

    rerender(
      <ImActionAlertRecoveryBar
        actionAlert="핵심 장점 수치가 최신 정보와 다릅니다."
        actionAlertCode="IM_STALE_HIGHLIGHT_NUMBERS"
        onRefreshStaleHighlights={onRefresh}
      />,
    );
    fireEvent.click(screen.getByTestId("im-422-refresh-highlights-btn"));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("StatutoryDisclosureRecoveryModal prefills profile fields, shows missing badges, and closes on Escape", async () => {
    const origFetch = global.fetch;
    const onClose = vi.fn();
    const onCompleted = vi.fn();
    global.fetch = vi.fn(async () =>
      Response.json({
        profile: {
          display_name: "김대표",
          company: "",
          representative_name: "김대표",
          office_reg_number: "",
          office_address: "",
          phone: "010-1111-2222",
        },
      }),
    ) as typeof global.fetch;

    try {
      render(
        <StatutoryDisclosureRecoveryModal
          isOpen
          missingLabels={["중개사무소 명칭", "중개사무소 등록번호"]}
          onClose={onClose}
          onCompleted={onCompleted}
        />,
      );
      await waitFor(() => {
        expect(screen.getByTestId("statutory-recovery-modal")).toBeTruthy();
      });
      expect(screen.getByTestId("statutory-recovery-missing-badges").textContent).toContain(
        "중개사무소 명칭",
      );
      fireEvent.keyDown(window, { key: "Escape" });
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      global.fetch = origFetch;
    }
  });
});
