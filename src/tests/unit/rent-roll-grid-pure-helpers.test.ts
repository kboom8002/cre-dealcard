import { describe, expect, it } from "vitest";
import {
  buildDeleteContractSignature,
  buildPasteListSignature,
  formatKoreanRowDeleteLabel,
  generateFloorScaffolding,
  hasExistingRentRollData,
  rankFloorTopDown,
  toUnitPrefixAndBase,
  withKoreanObjectParticle,
} from "@/components/workspace/rent-roll/rent-roll-grid-pure-helpers";
import type { RentRollRowItem } from "@/lib/rent-roll/tsv-parser";

describe("rent-roll-grid-pure-helpers (pure extraction)", () => {
  it("ranks floors strictly top-down (RF > 5F > 1F > B1 > B2)", () => {
    expect(rankFloorTopDown("RF")).toBeGreaterThan(rankFloorTopDown("5F"));
    expect(rankFloorTopDown("5F")).toBeGreaterThan(rankFloorTopDown("1F"));
    expect(rankFloorTopDown("1F")).toBeGreaterThan(rankFloorTopDown("B1"));
    expect(rankFloorTopDown("B1")).toBeGreaterThan(rankFloorTopDown("B2"));
  });

  it("formats Korean delete labels and object particles", () => {
    expect(formatKoreanRowDeleteLabel({ floor: "3F", unit: "301호" })).toBe("3층 301호");
    expect(formatKoreanRowDeleteLabel({ floor: "B1", unit: "" })).toBe("B1층 호실");
    expect(withKoreanObjectParticle("3층 301호")).toBe("3층 301호를");
    expect(withKoreanObjectParticle("B1층 호실")).toBe("B1층 호실을");
  });

  it("builds deterministic paste and delete-contract signatures", () => {
    const r: RentRollRowItem = {
      id: "r1",
      floor: "1F",
      unit: "101호",
      use: "카페",
      depositManwon: 5000,
      monthlyRentManwon: 300,
      maintenanceManwon: 10,
      leaseExpiry: "",
      status: "occupied",
      contractGroup: "G1",
    };
    expect(buildPasteListSignature([r])).toContain("r1|1F|101호|5000|300|10|occupied");
    expect(buildDeleteContractSignature(r, [{ row: { id: "b" } }, { row: { id: "a" } }])).toBe("G1|::a,b");
  });

  it("scaffolds top-down rows and detects existing data", () => {
    const scaffold = generateFloorScaffolding(2, 1);
    expect(scaffold.map((r) => r.floor)).toEqual(["2F", "1F", "B1"]);
    expect(hasExistingRentRollData(scaffold)).toBe(false);
    expect(toUnitPrefixAndBase("B2")).toEqual({ prefix: "B2", unitNo: "B201호" });
  });
});
