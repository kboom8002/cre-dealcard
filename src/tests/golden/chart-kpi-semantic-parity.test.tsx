import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import PptxGenJS from "pptxgenjs";
import AdmZip from "adm-zip";
import { describe, expect, it } from "vitest";

import {
  computeDisplayedLandPriceMetrics,
  fmtSignedPct,
} from "@/domain/building/mobile-im/land-price-metrics";
import { buildA23YieldFormula } from "@/domain/building/mobile-im/pptx/archetypes/a23-yield-formula";
import { renderYieldSlide } from "@/domain/building/mobile-im/pdf/slides/yield-slide";
import { buildSlidesHtmlExport } from "@/lib/im-lite/slides-html-builder";
import {
  buildFarUpsideProps,
  buildOwnerOccupiedVsLeaseProps,
} from "@/domain/building/mobile-im/pptx/binder/posture-builders";
import { parseTsvRentRoll } from "@/lib/rent-roll/tsv-parser";
import {
  resolveCanonicalRentRollAmountState,
  resolveEffectiveRentRollStatus,
  summarizeRentRollContracts,
} from "@/lib/rent-roll/summarize-contracts";
import {
  convertDepositOnlyRowsToJeonse,
  detectLikelyJeonseRowIds,
  simulateJeonseToMonthlyConversion,
} from "@/lib/rent-roll/convert-incomplete-to-unconfirmed";
import {
  isJeonseLeaseRow,
  resolveLeaseOccupancy,
  sumLeasedRentRoll,
  summarizeLeaseOccupancy,
} from "@/domain/building/mobile-im/lease-vacancy";
import { bindRentRollTable } from "@/domain/building/mobile-im/pptx/binder/rent-roll-table-builder";
import { buildMappedFloorLeasesAndVacancy } from "@/lib/im-lite/quick-generate/floor-area-synthesizer";
import { resolveCanonicalRentRoll } from "@/lib/im-lite/canonical-im-fields";
import { WORKBENCH_V4 } from "@/components/workspace/tokens";
import { GenerativeActionButton } from "@/components/workspace/EditorPrimitives";
import { AiCommentRecommendButton } from "@/components/broker/studio/AiCommentRecommendButton";
import { PreviewCausalityBar } from "@/components/workspace/preview-sync/PreviewCausalityBar";

const ROOT = process.cwd();
function readRel(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

/**
 * 서교석 대표님 실매물(용인시 기흥구 보정동 웰빙프라자) 원형 시계열:
 * - 10개년(2017~2026) 기준: 3,800,000 -> 4,270,000 (+1.3%/년 상승)
 * - 최근 5개년(2022~2026) 기준: 4,520,000(고점) -> 4,270,000 (-1.4%/년 하락)
 */
const WELLBEING_ARCHETYPE_LPH = {
  source: "vworld_official" as const,
  latestYear: "2026",
  latestPricePerSqm: 4_270_000,
  cagrPct: 1.3,
  history: [
    { year: "2017", pricePerSqm: 3_800_000 },
    { year: "2018", pricePerSqm: 3_950_000 },
    { year: "2019", pricePerSqm: 4_120_000 },
    { year: "2020", pricePerSqm: 4_280_000 },
    { year: "2021", pricePerSqm: 4_410_000 },
    { year: "2022", pricePerSqm: 4_520_000 },
    { year: "2023", pricePerSqm: 4_210_000 },
    { year: "2024", pricePerSqm: 4_230_000 },
    { year: "2025", pricePerSqm: 4_250_000 },
    { year: "2026", pricePerSqm: 4_270_000 },
  ],
};

async function renderA23SlideXml(data: Record<string, any>): Promise<string> {
  const pres = new PptxGenJS();
  pres.layout = "LAYOUT_WIDE";
  buildA23YieldFormula({
    pres,
    slideNum: 7,
    docno: "IM-TEST01",
    data,
    grade: "A",
    provenance: {},
  });
  const buf = (await pres.write({ outputType: "nodebuffer" })) as Buffer;
  const zip = new AdmZip(buf);
  return zip.getEntry("ppt/slides/slide1.xml")!.getData().toString("utf8");
}

describe("Gyoseok 4-Wave Reformation — Chart-KPI Semantic Parity, Sign Honesty, Jeonse & 4-Space UX", () => {
  describe("Invariant 1: Land Price Chart ↔ CAGR Span Parity & Sign Formatting", () => {
    it("fmtSignedPct never produces '+-' or '-0.0%'", () => {
      expect(fmtSignedPct(1.34, 1)).toBe("+1.3%");
      expect(fmtSignedPct(-1.42, 1)).toBe("-1.4%");
      expect(fmtSignedPct(0, 1)).toBe("0.0%");
      expect(fmtSignedPct(-0.01, 1)).toBe("0.0%");
      expect(fmtSignedPct(null, 1)).toBe("-");
    });

    it("renders all 10 years (2017~2026) AND pairs 10yr + recent 5yr CAGR when recent 5yr dipped", async () => {
      const m = computeDisplayedLandPriceMetrics(WELLBEING_ARCHETYPE_LPH, { maxYears: 10 });
      expect(m.displayedPoints).toHaveLength(10);
      expect(m.firstYear).toBe("2017");
      expect(m.lastYear).toBe("2026");
      expect(m.fullSpanCagrPct).toBe(1.3);
      expect(m.recent5CagrPct).toBe(-1.4);
      expect(m.kpiValue).toBe("+1.3% (최근 5년 -1.4%)");
      expect(m.kpiValue).not.toContain("+-");

      // 1) PPTX A23 XML parity (non-Seoul Yongin PNU -> uses individual official land price history)
      const pptxXml = await renderA23SlideXml({
        pnu: "4146311800113230002",
        address: "경기도 용인시 기흥구 보정동 1323-2",
        askingPrice: 6_500_000_000,
        totalDeposit: 300_000_000,
        annualRent: 240_000_000,
        capRateAsIs: 3.87,
        landAreaSqm: 520,
        landPriceHistory: WELLBEING_ARCHETYPE_LPH,
      });
      expect(pptxXml).toContain("2017");
      expect(pptxXml).toContain("2026");
      expect(pptxXml).toContain("+1.3% (최근 5년 -1.4%)");
      expect(pptxXml).not.toContain("+-");

      // 2) PDF/Vector Yield Slide SVG parity
      const pdfSlideHtml = renderYieldSlide(
        7,
        "YIELD",
        "투자수익률 분석",
        {
          pnu: "4146311800113230002",
          address: "경기도 용인시 기흥구 보정동 1323-2",
          askingPrice: 6_500_000_000,
          totalDeposit: 300_000_000,
          annualRent: 240_000_000,
          capRateAsIs: 3.87,
          landAreaSqm: 520,
          landPriceHistory: WELLBEING_ARCHETYPE_LPH,
        },
        "IM-TEST01",
      );
      expect(pdfSlideHtml).toContain("2017");
      expect(pdfSlideHtml).toContain("2026");
      expect(pdfSlideHtml).toContain("+1.3% (최근 5년 -1.4%)");
      expect(pdfSlideHtml).not.toContain("+-");

      // 3) Web/Print Slides HTML Builder parity
      const htmlDeck = buildSlidesHtmlExport({
        buildingId: "bld-wellbeing",
        title: "보정동 근생빌딩",
        content: {
          address: "경기도 용인시 기흥구 보정동 1323-2",
          asking_price_manwon: 650000,
          total_deposit_manwon: 30000,
          ssot_summary: {
            asking_price_manwon: 650000,
            total_deposit_manwon: 30000,
            monthly_rent_total_krw: 20_000_000,
            land_area_sqm: 520,
            total_gross_area_sqm: 1450,
          },
          enrichment: {
            landPriceHistory: WELLBEING_ARCHETYPE_LPH,
          },
        },
        building: {
          address: "경기도 용인시 기흥구 보정동 1323-2",
        },
        brokerInfo: {
          displayName: "서교석",
          company: "JS부동산중개법인",
        },
      });
      expect(htmlDeck).toContain("17년");
      expect(htmlDeck).toContain("26년");
      expect(htmlDeck).toContain("+1.3% (최근 5년 -1.4%)");
      expect(htmlDeck).not.toContain("+-");
    });

    it("computes negative CAGR honestly without '+-' when only 5 downward years exist", async () => {
      const fiveYrDown = {
        source: "vworld_official" as const,
        cagrPct: -1.4,
        history: WELLBEING_ARCHETYPE_LPH.history.slice(-5),
      };
      const m = computeDisplayedLandPriceMetrics(fiveYrDown, { maxYears: 10 });
      expect(m.displayedPoints).toHaveLength(5);
      expect(m.kpiValue).toBe("-1.4%");
      expect(m.kpiValue).not.toContain("+-");

      const xml = await renderA23SlideXml({
        pnu: "4146311800113230002",
        askingPrice: 6_500_000_000,
        totalDeposit: 300_000_000,
        annualRent: 240_000_000,
        capRateAsIs: 3.87,
        landAreaSqm: 520,
        landPriceHistory: fiveYrDown,
      });
      expect(xml).toContain("-1.4%");
      expect(xml).not.toContain("+-");
    });
  });

  describe("Invariant 2: Cross-Posture Sign-Honesty ('+-' Zero Gate & Grandfathered FAR)", () => {
    it("buildOwnerOccupiedVsLeaseProps never emits '+-' or false '절감' when loan interest exceeds rent", () => {
      const res = buildOwnerOccupiedVsLeaseProps(
        {
          asking_price_manwon: 1000000, // 100억
          occupancySpec: {
            ltvPercent: 80, // 대출 80억
            interestRatePercent: 6.0, // 연 이자 4.80억
            currentRentMonthlyManwon: 2000, // 연 임차료 2.40억 (< 4.80억!)
            subleaseRentManwon: 0,
          },
        },
        { area_signal: "역삼권역" },
      );
      const serialized = JSON.stringify(res);
      expect(serialized).not.toContain("+-");
      expect(serialized).toContain("이자 추가부담");
      expect(serialized).toContain("순금융부담");
    });

    it("buildFarUpsideProps honestly reports grandfathered excess FAR when currentFar > farMax", () => {
      const res = buildFarUpsideProps(
        "",
        [],
        {
          ssot_summary: {
            zoning: "제2종일반주거지역",
            far_pct: 325.6,
            bcr_pct: 58.2,
            land_area_sqm: 330.58,
          },
          enrichment: {
            landUsePlan: {
              limitsSource: "official",
              zoningName: "제2종일반주거지역",
              farMax: 250,
              bcrMax: 60,
            },
          },
        },
        {},
      );
      const serialized = JSON.stringify(res);
      expect(serialized).not.toContain("+-");
      expect(serialized).toContain("기득권 용적률 초과분");
      expect(serialized).toContain("+75.6%p 기득권 확보");
      expect(serialized).toContain("대수선·리모델링");
      expect(serialized).not.toContain("약 0.0평");
    });
  });

  describe("Invariant 3: First-Class 'jeonse' (전세) Rent-Roll Architecture & 5.5% Simulator", () => {
    it("parses TSV Jeonse rows, aggregates net-investment deposit without 422 false alarms, and round-trips through floor_leases", () => {
      const tsv = [
        "층\t호실\t임차인\t업종\t전용면적\t보증금\t월세\t관리비\t만기\t상태",
        "1F\t101호\t메가커피\t카페\t25평\t5000\t320\t30\t2027.08\t임대중",
        "2F\t201호\t김원장\t치과의원\t50평\t35000\t0\t50\t2028.02\t전세",
      ].join("\n");

      const parsed = parseTsvRentRoll(tsv);
      expect(parsed.rows).toHaveLength(2);
      expect(parsed.rows[1].status).toBe("jeonse");
      expect(parsed.rows[1].depositManwon).toBe(35000);
      expect(parsed.rows[1].monthlyRentManwon).toBe(0);
      expect(resolveCanonicalRentRollAmountState(parsed.rows[1], "monthlyRent")).toBe("inactive");
      expect(resolveCanonicalRentRollAmountState(parsed.rows[1], "deposit")).toBe("value");

      const summary = summarizeRentRollContracts(parsed.rows);
      expect(summary.jeonseUnitCount).toBe(1);
      expect(summary.jeonseDepositManwon).toBe(35000);
      expect(summary.totalDepositManwon).toBe(40000); // 5,000 + 35,000 -> 실투자금에서 정확히 차감!
      expect(summary.totalMonthlyRentManwon).toBe(320);
      expect(summary.missingDepositContractCount).toBe(0);
      expect(summary.missingRentContractCount).toBe(0);
      expect(summary.isYieldComputable).toBe(true);
      expect(summary.isFullOccupancyEligible).toBe(true);

      // Backend floor_leases mapping & canonical hydration round-trip
      const mapped = buildMappedFloorLeasesAndVacancy({
        safeRentRollWithAreas: parsed.rows,
        existingFloorLeases: [],
      });
      expect(mapped.vacancyPct).toBe(0);
      expect(mapped.mappedFloorLeases[1].lease_state).toBe("전세");
      expect(mapped.mappedFloorLeases[1].is_vacant).toBe(false);
      expect(isJeonseLeaseRow(mapped.mappedFloorLeases[1])).toBe(true);
      expect(resolveLeaseOccupancy(mapped.mappedFloorLeases[1])).toBe("임대중");
      expect(summarizeLeaseOccupancy(mapped.mappedFloorLeases).vacant).toBe(0);
      expect(sumLeasedRentRoll(mapped.mappedFloorLeases).depositManwon).toBe(40000);

      // PPTX A24 rentRoll table binding
      const sectionResult: Record<string, any> = { rentRoll: {} };
      bindRentRollTable(
        { body: { preset: "credeal_basic", floor_leases: mapped.mappedFloorLeases } },
        "",
        sectionResult,
      );
      const row2 = sectionResult.rentRoll.tableRows[1];
      expect(row2.join(" | ")).not.toContain("공실");
      expect(row2[row2.length - 1]).toContain("전세");

      // Canonical IM fields round-trip
      const hydrated = resolveCanonicalRentRoll([{ floor_leases: mapped.mappedFloorLeases }]);
      expect(hydrated?.[1].status).toBe("jeonse");
      expect(resolveEffectiveRentRollStatus(hydrated?.[1])).toBe("jeonse");
    });

    it("supports 1-click 422 deposit-only -> jeonse recovery AND 5.5% commercial monthly conversion simulation", () => {
      const incompleteRows = [
        {
          id: "r1",
          floor: "3F",
          unit: "301호",
          use: "세무사사무소",
          depositManwon: 35000,
          monthlyRentManwon: 0,
          maintenanceManwon: 35,
          depositInputState: "entered" as const,
          monthlyRentInputState: "missing" as const,
          leaseExpiry: "2027.11",
          status: "occupied" as const,
        },
      ];
      expect(detectLikelyJeonseRowIds(incompleteRows)).toEqual(["r1"]);

      const recovered = convertDepositOnlyRowsToJeonse(incompleteRows);
      expect(recovered.convertedCount).toBe(1);
      expect(recovered.nextRows[0].status).toBe("jeonse");
      expect(recovered.nextSummary.isYieldComputable).toBe(true);
      expect(recovered.nextSummary.totalDepositManwon).toBe(35000);

      // 5.5%/yr simulation (10-month deposit convention: M = round((35000 * 0.055) / 12.55) = 153만, D = 1530만)
      const sim = simulateJeonseToMonthlyConversion(recovered.nextRows, 5.5);
      expect(sim.convertedCount).toBe(1);
      expect(sim.nextRows[0].status).toBe("occupied");
      expect(sim.nextRows[0].monthlyRentManwon).toBe(153);
      expect(sim.nextRows[0].depositManwon).toBe(1530);
      expect(sim.nextRows[0].note).toContain("전세 35,000만→연 5.5% 월세전환 가정");
    });
  });

  describe("Invariant 4: Spatial Constancy, Non-Invasive Bottom Preview & High-Visibility AI Signature", () => {
    it("keeps PairedMemoTopCard permanently at top (order-1) in DealCardEditorColumn without order-2 teleportation", () => {
      const editorSrc = readRel(
        "src/app/(broker)/broker/w/dealcards/_components/DealCardEditorColumn.tsx",
      );
      expect(editorSrc).not.toContain('isAwaitingMemoGeneration ? "order-1" : "order-2"');
      const memoIdx = editorSrc.indexOf("{pairedMemoNode}");
      const card4Idx = editorSrc.indexOf('data-testid="dealcard-card4-stage"');
      expect(memoIdx).toBeGreaterThan(-1);
      expect(card4Idx).toBeGreaterThan(memoIdx);
    });

    it("places customer preview BEFORE PreviewCausalityBar across DealCard, IM, and Newsletter", () => {
      const dcPreview = readRel(
        "src/app/(broker)/broker/w/dealcards/_components/DealCardPreviewColumn.tsx",
      );
      expect(dcPreview.indexOf("<KakaoBubblePreview")).toBeLessThan(
        dcPreview.indexOf("<PreviewCausalityBar"),
      );

      const imPreview = readRel(
        "src/app/(broker)/broker/w/im/_components/ImPreviewPane.tsx",
      );
      expect(imPreview.indexOf('data-testid="im-mobile-preview-frame"')).toBeLessThan(
        imPreview.indexOf("<PreviewCausalityBar"),
      );

      const nlPage = readRel("src/app/(broker)/broker/magazine-editor/page.tsx");
      expect(nlPage.indexOf("<NewsletterPreviewBody")).toBeLessThan(
        nlPage.indexOf("<PreviewCausalityBar"),
      );

      const dirtyBarHtml = renderToStaticMarkup(
        <PreviewCausalityBar
          lifecycle="published_dirty"
          publishedTitle="기존 제목"
          draftTitle="새 제목"
          onResyncPublished={() => {}}
        />,
      );
      expect(dirtyBarHtml).toContain('data-testid="preview-causality-details"');
      expect(dirtyBarHtml).toContain("고친 내용이 아직 고객 화면에는 반영 전입니다");
    });

    it("renders unmistakable high-visibility Indigo AI signature on GenerativeActionButton and AiCommentRecommendButton", () => {
      expect(WORKBENCH_V4.aiAction).toContain("bg-[#EEF2FF]");
      expect(WORKBENCH_V4.aiAction).toContain("border-[#6366F1]");
      expect(WORKBENCH_V4.aiAction).toContain("text-[#312E81]");

      const genHtml = renderToStaticMarkup(
        <GenerativeActionButton variant="secondary" testId="test-ai-btn">
          AI로 다시 쓰기
        </GenerativeActionButton>,
      );
      expect(genHtml).toContain('data-ai-action="true"');
      expect(genHtml).toContain("bg-[#EEF2FF]");
      expect(genHtml).toContain("border-[#6366F1]");
      expect(genHtml).toContain("<svg");

      const commentHtml = renderToStaticMarkup(
        <AiCommentRecommendButton
          currentValue="초안"
          onChangeValue={() => {}}
          label="3줄 요약으로 다듬기"
        />,
      );
      expect(commentHtml).toContain('data-ai-action="true"');
      expect(commentHtml).toContain("bg-[#EEF2FF]");
    });
  });
});
