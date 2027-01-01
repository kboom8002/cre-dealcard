import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { extractPureBuildingFacts } from "@/domain/building/im-core/facts";
import { subjectLandPricePerPyeongManwon } from "@/domain/building/mobile-im/pptx/broker-extras-slides";
import { renderRentRollSlide } from "@/domain/building/mobile-im/pdf/slides/rentroll-slide";
import { buildSsotSummaryAndPptxSections } from "@/lib/im-lite/quick-generate/card4-and-markdown-builder";

const ROOT = process.cwd();

describe("Cycle 1 T2 5-surface parity & blind hygiene closure (IMP-016)", () => {
  it("aligns subjectLandPricePerPyeongManwon with im-core/facts 2-decimal pyeong SSOT (1억 8,554만 원/평)", () => {
    const pptxSlide3Unit = subjectLandPricePerPyeongManwon({
      asking_price_manwon: 770_000,
      land_area_sqm: 137.2,
    });
    const pureFactsUnit = Math.round(
      extractPureBuildingFacts({
        asking_price_manwon: 770_000,
        land_area_sqm: 137.2,
      }).transaction.pricePerPyeongLandWon / 10_000,
    );

    expect(pureFactsUnit).toBe(18_554);
    expect(pptxSlide3Unit).toBe(18_554);
    expect(pptxSlide3Unit).toBe(pureFactsUnit);
  });

  it("removes parenthetical '(렌트롤)' from lease_status section title and PDF rentroll chrome defensively", () => {
    const built = buildSsotSummaryAndPptxSections({
      body: {},
      cleanAddress: "서울특별시 마포구 동교동 189-6",
      resolvedRoadAddress: "서울특별시 마포구 와우산로37길 9",
      resolvedJibunAddress: "서울특별시 마포구 동교동 189-6",
      resolvedPnu: "1144012100101890006",
      resolvedAllPnus: ["1144012100101890006"],
      resolvedCoords: null,
      resolvedTitle: "테스트빌딩",
      canonicalUse: "근린생활시설",
      derivedRegion: "마포구 동교동",
      priceNum: 770_000,
      exactEokDisplay: "77억 원",
      effectiveMonthlyRentManwon: 1_817,
      effectiveDepositManwon: 22_000,
      totalMaintManwon: 123.5,
      effectiveLandSqm: 137.2,
      effectiveGfaSqm: 426.11,
      resolvedSizeSignal: "연면적 약 128.9평",
      effectiveZoning: "제2종일반주거지역",
      resolvedLandCategory: "대",
      effectiveCompletionDate: "2019-05-30",
      effectiveFloorsAbove: 4,
      effectiveFloorsBelow: 2,
      rawBcrPct: 59.81,
      bcrPct: 59.81,
      rawFarPct: 189.69,
      farPct: 189.69,
      parkingSpaces: 3,
      elevators: 0,
      rawMainPurposeInput: "근린생활시설",
      effectiveOfficialLandPriceWonSqm: 12_450_000,
      resolvedParcels: undefined,
      vacancyPct: 0,
      capRatePct: 2.91,
      grossYieldPct: 2.83,
      handoverNote: "",
      closingLine: "",
      legacyPosture: "income",
      facts: {
        land: { landAreaPyeong: 41.5 },
        building: { totalGrossAreaPyeong: 128.9 },
        valuation: { grossYieldOnPricePct: 2.83, grossYieldPct: 2.91, capRatePct: 2.91 },
        transaction: {
          pricePerPyeongLandWon: 185_542_169,
          pricePerPyeongGfaWon: 59_736_230,
        },
      },
      mappedFloorLeases: [
        {
          floor: "1F",
          unit: "101호",
          tenant_name: "카페",
          area_sqm: 65.96,
          area_pyeong: 19.95,
          deposit_manwon: 3_000,
          monthly_rent_manwon: 315,
          status: "occupied",
          note: "",
        },
      ],
      defaultPoints: ["포인트1", "포인트2", "포인트3"],
      liveLocationPoi: null,
      defaultComps: [],
      liveDbComps: [],
    });

    const leaseSection = built.pptxSections.find((s) => s.section_type === "lease_status");
    expect(leaseSection?.title).toBe("층별 임대차 현황");
    expect(leaseSection?.title).not.toContain("(렌트롤)");

    const pdfHtml = renderRentRollSlide(
      6,
      "RENT ROLL",
      "층별 임대차 현황 (렌트롤)",
      {
        tableHead: ["층", "임차인", "보증금", "월임대료"],
        tableRows: [["1F", "카페", "3,000", "200"]],
      },
      "DOC-IMP016",
    );
    expect(pdfHtml).toContain("층별 임대차 현황");
    expect(pdfHtml).not.toContain("(렌트롤)");
  });

  it("keeps blind Web IM POI floor-rounding, park-level footnote guard, and detailed cadastral fallback", () => {
    const viewerPath = path.join(ROOT, "src/app/(public)/im-lite/[buildingId]/mobile-im-viewer.tsx");
    const src = fs.readFileSync(viewerPath, "utf8");

    const blindProseStart = src.indexOf("const cleanedLocProse = disclosurePolicy.hideAddressDetail");
    const blindProseEnd = src.indexOf("if (!cleanedLocProse) return null;", blindProseStart);
    expect(blindProseStart).toBeGreaterThan(-1);
    expect(blindProseEnd).toBeGreaterThan(blindProseStart);
    const blindProseBlock = src.slice(blindProseStart, blindProseEnd);
    expect(blindProseBlock).toContain("Math.floor(n / 10) * 10");
    expect(blindProseBlock).not.toContain("Math.round(n / 10) * 10");

    const cadStart = src.indexOf('data-testid="mobile-im-cadastral-map"');
    expect(cadStart).toBeGreaterThan(-1);
    const cadContext = src.slice(Math.max(0, cadStart - 250), cadStart + 1200);
    expect(cadContext).toContain("!cadastralImageUrl || cadastralImgFailed");
    expect(cadContext).toContain('data-testid="mobile-im-cadastral-fallback"');
    expect(cadContext).toContain("공적장부 확인 안내");

    const parkIdx = src.indexOf("※ 공원기준:");
    expect(parkIdx).toBeGreaterThan(-1);
    const parkBlock = src.slice(Math.max(0, parkIdx - 420), parkIdx + 80);
    expect(parkBlock).toContain("!disclosurePolicy.hideAddressDetail");
    expect(parkBlock).toContain('className="text-sm text-[#64748B]"');
    expect(parkBlock).not.toContain("text-xs");
  });
});
