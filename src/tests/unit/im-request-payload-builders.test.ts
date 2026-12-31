import { describe, expect, it } from "vitest";
import { DEFAULT_IM_DISCLOSURE_POLICY } from "@/domain/building/mobile-im/disclosure-policy";
import {
  buildImQuickGenerateRequestPayload,
  resolveProvisionBuildingIds,
  serializeRentRollRowsForRequest,
} from "@/app/(broker)/broker/w/im/_lib/im-request-payload-builders";
import type { RentRollRowItem } from "@/lib/rent-roll/tsv-parser";

describe("im-request-payload-builders (pure extraction)", () => {
  const sampleSeedIds = new Set(["sample-1"]);

  it("separates UUID buildingId from legacyBuildingId and ignores sample seeds", () => {
    const uuid = "12345678-1234-1234-1234-1234567890ab";
    expect(resolveProvisionBuildingIds({ buildingId: uuid }, { sampleSeedIds })).toEqual({
      buildingId: uuid,
      legacyBuildingId: undefined,
    });
    expect(resolveProvisionBuildingIds({ buildingId: "bld-legacy-99" }, { sampleSeedIds })).toEqual({
      buildingId: undefined,
      legacyBuildingId: "bld-legacy-99",
    });
    expect(
      resolveProvisionBuildingIds({ buildingId: "sample-1" }, { buildingIdParam: "param-legacy", sampleSeedIds }),
    ).toEqual({
      buildingId: undefined,
      legacyBuildingId: undefined,
    });
  });

  it("preserves snake_case aliases when serializing rent-roll rows", () => {
    const rows: RentRollRowItem[] = [
      {
        id: "r1",
        floor: "1F",
        unit: "101호",
        use: "카페",
        depositManwon: 5000,
        monthlyRentManwon: 300,
        maintenanceManwon: 20,
        leaseExpiry: "2028-12-31",
        status: "occupied",
        contractGroup: "grp-a",
        parentContractId: "p-1",
        areaSqmIsProxy: true,
        firstContractDate: "2023-01-01",
      },
    ];
    const serialized = serializeRentRollRowsForRequest(rows);
    expect(serialized[0].contract_group).toBe("grp-a");
    expect(serialized[0].parent_contract_id).toBe("p-1");
    expect(serialized[0].area_sqm_is_proxy).toBe(true);
    expect(serialized[0].first_contract_date).toBe("2023-01-01");
  });

  it("omits expectedRentRoll when empty and keeps disclosurePolicy intact", () => {
    const payload = buildImQuickGenerateRequestPayload({
      address: "  서울시 마포구 서교동 395-12  ",
      askingPriceManwon: 950000,
      axiosHighlights: [{ headline: "역세권 코너", brief: "도보 3분", tone: "sky" }],
      rentRoll: [],
      expectedRentRoll: [],
      investmentPosture: "core_income",
      gfaSqm: "1,200.5",
      completionDate: "2018-05-01",
      landAreaSqm: "350",
      zoning: "제2종일반주거지역",
      handoverNote: "",
      closingLine: "",
      disclosurePolicy: DEFAULT_IM_DISCLOSURE_POLICY,
      brokerName: "홍길동",
      brokerageName: "테스트중개법인",
      brokerPhone: "02-555-0100",
    });
    expect(payload.address).toBe("서울시 마포구 서교동 395-12");
    expect(payload.gfaSqm).toBe(1200.5);
    expect(payload.landAreaSqm).toBe(350);
    expect("expectedRentRoll" in payload).toBe(false);
    expect(payload.disclosurePolicy).toEqual(DEFAULT_IM_DISCLOSURE_POLICY);
  });
});
