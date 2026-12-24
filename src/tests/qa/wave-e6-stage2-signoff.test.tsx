import { describe, expect, it } from "vitest";
import { deepScrubBlindImPayloadForPublic } from "@/lib/im-lite/deep-blind-ssr-scrubber";
import { buildBasicImSlideDefaults } from "@/domain/building/pptx-studio/studio-service";
import {
  hasMismatchedYeouidoLabels,
  resolveSafeMacroTransitDistrict,
} from "@/domain/building/mobile-im/pptx/utils/safe-macro-transit-district";
import { applyImDisclosurePolicyToDeck } from "@/domain/building/mobile-im/pptx/apply-disclosure-policy";
import { computeRentFreeEffectiveYield } from "@/domain/building/mobile-im/yield-set";
import { parseMemoIntoCard4 } from "@/lib/deal-card/memo-pairing";
import { runNewsletterContentSuitabilityGate } from "@/domain/magazine/quality-gate";
import { formatAxiosCardTitle } from "@/domain/magazine/issue-clustering";
import { buildBrokerActionQueue } from "@/domain/inbox/action-queue";

describe("Wave E6 Stage 2 3-Agent Live Click-Through Signoff Immunity", () => {
  it("1. deepScrubBlindImPayloadForPublic preserves broker statutory registration/address/phone while scrubbing property lot/name/owner phone/cadastral", () => {
    const rawDoc = {
      title: "양평동4가 117-3, 117-4 스타벅스 입점 문의 청림빌딩",
      address: "서울특별시 영등포구 양평동4가 117-3",
      building_name: "청림빌딩",
      floor_leases: [{ floor: "1F", tenant_name: "스타벅스" }],
      ownerPhone: "010-0000-0102",
      cadastralMapUrl: "/api/public/map/cadastral?pnu=1156012800101170003",
      enrichment: {
        cadastralMapImage: "data:image/png;base64,AAAA",
      },
      brokerOffice: {
        name: "태영서남권빌딩중개",
        representativeName: "정태영",
        registrationNo: "11560-2026-90102",
        officeAddress: "서울특별시 영등포구 당산로 41길 11",
        phone: "02-555-9102",
      },
      broker_contact: {
        company: "동현강남빌딩중개법인",
        registration_no: "11680-2026-90108",
        office_address: "서울특별시 강남구 도산대로 145",
        phone: "02-555-9108",
      },
      closingLine:
        "법정 표시: 등록번호 11680-2026-90101 · 서울특별시 강남구 테헤란로 152 · 대표전화 02-555-9101 (소유주 010-0000-0102)",
    };

    const scrubbed = deepScrubBlindImPayloadForPublic(rawDoc, "bld-p02", {
      hideAddressDetail: true,
      hideBuildingName: true,
      hideTenantNames: true,
    });

    const json = JSON.stringify(scrubbed);
    // Broker statutory fields MUST survive intact
    expect(json).toContain("11560-2026-90102");
    expect(json).toContain("서울특별시 영등포구 당산로 41길 11");
    expect(json).toContain("02-555-9102");
    expect(json).toContain("11680-2026-90108");
    expect(json).toContain("서울특별시 강남구 도산대로 145");
    expect(json).toContain("11680-2026-90101");
    expect(json).toContain("서울특별시 강남구 테헤란로 152");

    // Property identifiers MUST be 0
    expect(json).not.toContain("117-3");
    expect(json).not.toContain("117-4");
    expect(json).not.toContain("010-0000-0102");
    expect(json).not.toContain("스타벅스");
    expect(json).not.toContain("청림빌딩");
    expect(json).not.toContain("1156012800101170003");
    expect(json).not.toContain("data:image/png;base64,AAAA");
  });

  it("2. buildBasicImSlideDefaults enforces blind address/building masking, clears cadastral map, and uses grossYieldNetOfDeposit (3.45%)", () => {
    const defaults = buildBasicImSlideDefaults(
      "역삼동 823-24 남도빌딩",
      {
        disclosure_policy: {
          hideAddressDetail: true,
          hideBuildingName: true,
          hideTenantNames: true,
        },
        ssot_summary: {
          asking_price_manwon: 780_000,
          total_deposit_manwon: 35_000,
          monthly_rent_total_krw: 21_400_000,
          road_address: "서울특별시 강남구 테헤란로14길 6 (역삼동)",
          jibun_address: "서울특별시 강남구 역삼동 823-24",
          pnu: "1168010100108230024",
        },
        heroCard: {
          capRateBase: 3.14, // NOI cap rate — must NOT override grossYieldNetOfDeposit!
        },
        enrichment: {
          cadastralMapImage: "data:image/png;base64,BBBB",
          cadastralMapUrl: "/api/public/map/cadastral?pnu=1168010100108230024",
        },
      },
      {
        company_name: "성덕강남중개사무소",
        registration_no: "11680-2026-90101",
        office_address: "서울특별시 강남구 테헤란로 152",
        phone: "02-555-9101",
      },
    );

    const serialized = JSON.stringify(defaults);
    expect(serialized).not.toContain("테헤란로14길 6");
    expect(serialized).not.toContain("823-24");
    expect(serialized).not.toContain("남도빌딩");
    expect(serialized).not.toContain("1168010100108230024");
    expect(serialized).not.toContain("철근콘크리트구조");
    expect(defaults.land.cadastralMapUrl).toBe("");
    expect(defaults.land.cadastralMapImage).toBe("");
    expect(defaults.yield.capRateBase).toBe("3.45%");
    expect(defaults.closing.brokerRegNo).toBe("11680-2026-90101");
  });

  it("3. resolveSafeMacroTransitDistrict prevents false Yeouido ('샛강역 도보 3분') mapping on Yangpyeong/Seonyudo/Dangsan/Mapo", () => {
    expect(resolveSafeMacroTransitDistrict("서울특별시 영등포구 양평동4가", "선유도역")).toBe("generic");
    expect(resolveSafeMacroTransitDistrict("서울특별시 영등포구 당산동4가", "당산역")).toBe("generic");
    expect(resolveSafeMacroTransitDistrict("서울특별시 마포구 서교동", "홍대입구역")).toBe("generic");
    expect(resolveSafeMacroTransitDistrict("서울특별시 영등포구 여의도동", "여의도역")).toBe("YBD");
    expect(resolveSafeMacroTransitDistrict("서울특별시 강남구 역삼동", "역삼역")).toBe("GBD");
    expect(resolveSafeMacroTransitDistrict("서울특별시 종로구 세종로", "광화문역")).toBe("CBD");

    expect(
      hasMismatchedYeouidoLabels(
        [{ text: "샛강역" }, { text: "여의도역 (5·9호선) 도보 7분" }],
        "generic",
      ),
    ).toBe(true);
    expect(
      hasMismatchedYeouidoLabels([{ text: "샛강역" }], "YBD"),
    ).toBe(false);
  });

  it("4. applyImDisclosurePolicyToDeckData scrubs decimal/comma ㎡ leaks, masks per-parcel breakdown, and purges '블라인드' copy", () => {
    const dataMap: Record<string, any> = {
      cover: {
        title: "양평동4가 청림빌딩",
        askingPrice: "113.5억 원",
      },
      building: {
        left: {
          sub: "",
          rows: [
            ["대지면적", "522.31㎡ (158.0평)"],
            ["연면적", "1,355.37㎡ (410.0평)"],
          ],
        },
      },
      summary: {
        leadSentence: "영등포구 양평동4가 대지 522.31㎡, 연면적 1,355.37㎡ 규모의 빌딩입니다.",
        keyPoints: [
          "대지 522.31㎡ (158.0평) 다필지 코너",
          "연면적 1,355.37㎡ 지상 5층",
        ],
        metrics: [],
      },
      land: {
        cadastralImage: "data:image/png;base64,CCCC",
        coordinates: { lat: 37.534, lng: 126.893 },
        overviewRows: [["면적", "522.31㎡ (158.0평)"]],
        parcelRows: [
          { jibun: "117-3", jimok: "대", areaText: "297.5㎡", priceText: "8,500,000원" },
          { jibun: "117-4", jimok: "대", areaText: "224.8㎡", priceText: "8,200,000원" },
        ],
      },
      rentRoll: {
        tableHead: ["층", "임차인", "용도", "면적(㎡)"],
        tableRows: [
          ["1F", "공실", "상가", "250.4"],
          ["2F", "스타벅스", "카페", "260.2"],
          ["3F", "세무법인", "사무실", "260.2"],
        ],
      },
    };

    applyImDisclosurePolicyToDeck(
      dataMap,
      {
        hideAddressDetail: true,
        hideBuildingName: true,
        hideTenantNames: true,
      },
      {
        ssot_summary: {
          land_area_sqm: 522.31,
          total_gross_area_sqm: 1355.37,
        },
      },
    );

    const outJson = JSON.stringify(dataMap);
    expect(outJson).not.toContain("522.31");
    expect(outJson).not.toContain("1,355.37");
    expect(outJson).not.toContain("297.5㎡");
    expect(outJson).not.toContain("224.8㎡");
    expect(outJson).not.toContain("블라인드");
    expect(dataMap.land.cadastralImage).toBeNull();
    expect(dataMap.land.coordinates).toBeNull();
    expect(dataMap.land.parcelRows[0].areaText).toBe("합산 범위 참조");
  });

  it("5. computeRentFreeEffectiveYield & parseMemoIntoCard4 reflect jeonse + rent-free without unverified completion claims", () => {
    const rf = computeRentFreeEffectiveYield({
      floorLeases: [
        { floor: "1F", status: "vacant", depositManwon: 0, monthlyRentManwon: 0 },
        {
          floor: "2~3F",
          status: "occupied",
          depositManwon: 15_000,
          monthlyRentManwon: 880,
          note: "연 1개월 렌트프리",
        },
        { floor: "4~5F", status: "jeonse", depositManwon: 90_000, monthlyRentManwon: 0 },
      ],
      askingPriceKrw: 11_350_000_000,
      depositKrw: 1_050_000_000,
    });

    expect(rf.hasRentFree).toBe(true);
    expect(rf.maxRentFreeMonths).toBe(1);
    expect(rf.nominalYieldNetOfDeposit).toBe(1.03);
    expect(rf.effectiveYieldNetOfDeposit).toBe(0.94);

    const card4 = parseMemoIntoCard4(
      "영등포구 양평동4가 117-3, 117-4 합계 대지 158평 연면적 410평 지상5층 리모델링·수익개선. 희망가 113.5억. 1층 공실, 2~3층 보 1.5억/월 880만(연 1개월 렌트프리), 4~5층 전세 9억. 소유주 010-0000-0102",
    );
    const joinedPts = card4.points.join(" / ");
    expect(joinedPts).toMatch(/전세|무상임대|렌트프리/);
    expect(joinedPts).not.toContain("확인 완료");
    expect(joinedPts).not.toContain("협의 완료");
  });

  it("6. Newsletter v11.5 5-card simple edition passes quality-gate without V-NL-COUNT 422, and comparison titles preserve both figures", () => {
    const mkIssue = (idx: number) => ({
      id: `issue-${idx}`,
      title: `강남권 상업용 시장 점검 이슈 ${idx}`,
      brief: `서울 상업용 빌딩 거래 및 공실 확인 수치 ${idx}건입니다.`,
      channel: "real_estate",
      sources: [{ publisher: "한국경제", url: "https://www.hankyung.com/article/1", title: "기사" }],
    });
    const gate = runNewsletterContentSuitabilityGate(
      {
        title: "강남권 상업용 시장 점검 이슈 1",
        content: {
          engineVersion: "v11.5",
          format: "simple",
          headline: "강남권 상업용 시장 점검 이슈 1",
          briefing: "서울 상업용 빌딩 거래 및 공실 확인 수치 1건입니다.",
          unitIssues: [mkIssue(1), mkIssue(2), mkIssue(3), mkIssue(4), mkIssue(5)],
        },
      },
      { cadence: "weekly" },
    );
    expect(gate.hardViolations.filter((v) => v.includes("V-NL-COUNT"))).toHaveLength(0);

    const compressed = formatAxiosCardTitle(
      "영등포역 중대형 상가 공실률 17.45% · 당산역 중대형 상가 공실률 7.92%",
      36,
    );
    expect(compressed).toContain("17.45%");
    expect(compressed).toContain("7.92%");
    expect(compressed).not.toMatch(/당산역\s*중대형$/);
  });

  it("7. buildBrokerActionQueue distinguishes link-issued-awaiting-delivery from delivered-unopened", () => {
    const queue = buildBrokerActionQueue({
      threads: [
        {
          id: "th-1",
          clientName: "김민준",
          clientPhone: "010-1111-2222",
          buildingId: "bld-1",
          buildingTitle: "역삼동 빌딩",
          status: "active",
          gateStatus: "approved",
          openCount: 0,
          isRead: true,
          events: [],
          dispatchHistory: [
            {
              id: "d-1",
              eventType: "gate_request_approved",
              channel: "link",
              title: "IM 승인 · 전용 링크 발급",
              status: "approved_issued",
              createdAt: "2026-12-24T00:00:00.000Z",
            },
          ],
        } as any,
      ],
    });

    expect(queue).toHaveLength(1);
    expect(queue[0].reasonBadge).toBe("링크 발급 · 전달 전");
    expect(queue[0].reasonDetail).not.toContain("자료 전달 후 열람 전");
  });
});
