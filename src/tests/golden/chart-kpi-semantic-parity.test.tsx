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
  buildLoanFromIncome,
  buildOwnerOccupiedVsLeaseProps,
} from "@/domain/building/mobile-im/pptx/binder/posture-builders";
import { cleanBlindPoints, validateBlindPoints } from "@/lib/deal-card/blind-guard";
import { formatImPublicTitle } from "@/domain/building/mobile-im/disclosure-policy";
import { sanitizeHomeVisibleLabel } from "@/app/(broker)/broker/_components/BrokerHome4Doors";
import { formatHumanImVersionLabel } from "@/app/(broker)/broker/w/im/_components/ImListSidebar";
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
import { formatShortIssueSource } from "@/domain/magazine/issue-clustering";
import { scrubTelemetryString } from "@/lib/qa/telemetry-scrubber";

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
      expect(m.kpiValue).toBe("+1.3% (최근 5년 '22~'26 -1.4%)");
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
      expect(pptxXml.replace(/&apos;/g, "'")).toContain("+1.3% (최근 5년 '22~'26 -1.4%)");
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
      expect(pdfSlideHtml.replace(/&#0?39;/g, "'")).toContain("+1.3% (최근 5년 '22~'26 -1.4%)");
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
      expect(htmlDeck.replace(/&#0?39;/g, "'")).toContain("+1.3% (최근 5년 '22~'26 -1.4%)");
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
      expect(serialized).toContain("현행 확인 상한 대비 초과");
      expect(serialized).toContain("+75.6%p 초과");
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
      expect(dirtyBarHtml).toContain("고객은 아직 고치기 전 카드를 보고 있어요");
      expect(dirtyBarHtml).toContain("고친 내용으로 바꿔 주기");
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

  describe("Invariant 5: Gen 3 Round 1→2 Regressions (Vacancy Preservation, Unverified FAR, Negative Leverage, Web IM Parity, Blind Person Name)", () => {
    it("simulateJeonseToMonthlyConversion preserves vacant rows without turning them into occupied", () => {
      const mixedRows = [
        {
          id: "j1",
          floor: "2F",
          unit: "201호",
          use: "사무실",
          depositManwon: 35000,
          monthlyRentManwon: 0,
          maintenanceManwon: 30,
          depositInputState: "entered" as const,
          monthlyRentInputState: "entered" as const,
          status: "jeonse" as const,
        },
        {
          id: "v1",
          floor: "3F",
          unit: "301호",
          use: "사무실",
          depositManwon: 0,
          monthlyRentManwon: 0,
          maintenanceManwon: 0,
          status: "vacant" as const,
        },
      ];
      const sim = simulateJeonseToMonthlyConversion(mixedRows, 5.5);
      expect(sim.convertedCount).toBe(1);
      expect(sim.nextRows[0].status).toBe("occupied");
      expect(sim.nextRows[1].status).toBe("vacant");
      const summary = summarizeRentRollContracts(sim.nextRows);
      expect(summary.vacantUnitCount).toBe(1);
      expect(summary.occupiedUnitCount).toBe(1);
    });

    it("buildFarUpsideProps hides broken '(-%)' / '-%p' / '수직 증축' when official farMax is unavailable", () => {
      const res = buildFarUpsideProps(
        "",
        [],
        {
          ssot_summary: {
            far_pct: 312.4,
            bcr_pct: 54.2,
          },
        },
        { far: 312.4, bcr: 54.2 },
      );
      const serialized = JSON.stringify(res);
      expect(serialized).not.toContain("(-%)");
      expect(serialized).not.toContain("-%p");
      expect(serialized).not.toContain("수직 증축 가능");
      expect(serialized).toContain("공식 확인 필요");
    });

    it("buildLoanFromIncome reports honest negative equity yield under negative leverage and VsLease uses '명목 누적'", () => {
      const loanRes = buildLoanFromIncome("", [], {
        asking_price_manwon: 1_000_000,
        deposit_total_manwon: 40_000,
        monthly_rent_manwon: 2240,
        loan_scenario: { ltv_pct: 60, interest_pct: 5.5, term_years: 5 },
      });
      const serializedLoan = JSON.stringify(loanRes);
      expect(serializedLoan).toContain('"-1.53%"');
      expect(serializedLoan).not.toContain('"0.00%"');

      const vsLease = buildOwnerOccupiedVsLeaseProps(
        {
          asking_price_manwon: 1_200_000,
          occupancySpec: {
            ltvPercent: 70,
            interestRatePercent: 5.6,
            currentRentMonthlyManwon: 2667,
            subleaseRentManwon: 0,
          },
        },
        {},
      );
      expect(vsLease.table2.sub).toContain("명목 누적");
      expect(vsLease.table2.sub).not.toContain("순현재가치");
    });

    it("buildSlidesHtmlExport preserves snake_case monthly_rent_manwon, 전세, and rent_free_months", () => {
      const html = buildSlidesHtmlExport({
        buildingId: "bld-gen3-parity",
        title: "샘플구 근생빌딩",
        content: {
          preset: "credeal_basic",
          tier: "basic",
          asking_price_manwon: 95000,
          ssot_summary: {
            address: "서울특별시 샘플구 샘플동",
            asking_price_manwon: 95000,
            cap_rate_pct: 1.67,
          },
          floor_leases: [
            {
              floor: "1F",
              tenant_name: "가상약국",
              deposit_manwon: 10000,
              monthly_rent_manwon: 850,
              maintenance_fee_manwon: 45,
              lease_state: "임대중",
            },
            {
              floor: "2F",
              tenant_name: "청송세무회계",
              deposit_manwon: 35000,
              monthly_rent_manwon: 0,
              lease_state: "전세",
              status: "jeonse",
            },
            {
              floor: "3F",
              tenant_name: "미르스튜디오",
              deposit_manwon: 5000,
              monthly_rent_manwon: 400,
              rent_free_months: 1,
              lease_state: "임대중",
            },
          ],
        },
        building: { address: "서울특별시 샘플구 샘플동" },
        brokerInfo: { displayName: "김가상", company: "가상중개" },
      });
      expect(html).toContain("850만");
      expect(html).toContain("400만");
      expect(html).toContain("0원 (전세)");
      expect(html).toContain("렌트프리 1개월");
      expect(html).toContain("월임대료 합계 1,250만원");
    });

    it("cleanBlindPoints and validateBlindPoints strip and block person names after role keywords", () => {
      const cleaned = cleanBlindPoints(["1층 입점 · 소유주 김가상 010-0000-0000 직거래"]);
      expect(cleaned[0]).not.toContain("김가상");
      expect(cleaned[0]).toContain("관계자");

      const leaked = validateBlindPoints(["1층 입점 · 관계자 김가상 직거래"]);
      expect(leaked.isValid).toBe(false);
      expect(leaked.violations.some((v) => v.reason.includes("성명"))).toBe(true);

      const safe = validateBlindPoints(["소유주 협의 가능 · 관계자 직접 문의"]);
      expect(safe.violations.some((v) => v.reason.includes("성명"))).toBe(false);
    });

    it("enforces Wave A/B contracts: 1-A building name masking, Home QA slug scrubbing, human IM labels, and honest negative owner-occupied callout", () => {
      // Option A-2: default preserves building name; explicit hideBuildingName: true masks it
      expect(formatImPublicTitle("용인시 보정동 근생빌딩 매각(웰빙프라자)")).toBe(
        "용인시 보정동 근생빌딩 매각(웰빙프라자)",
      );
      expect(
        formatImPublicTitle("용인시 보정동 근생빌딩 매각(웰빙프라자)", {
          hideBuildingName: true,
        }),
      ).toBe("용인시 보정동 근생빌딩 매각");
      expect(
        formatImPublicTitle("심곡동 동아빌딩 (근생, 58억)", {
          hideBuildingName: true,
        }),
      ).toBe("심곡동 빌딩 (근생, 58억)");

      // Home QA slug scrubbing
      expect(
        sanitizeHomeVisibleLabel("10월 강남·서초 빌딩 실거래·금리 · qa-nl-m1-2026-10-01 (R3 검증)"),
      ).toBe("10월 강남·서초 빌딩 실거래·금리");

      // Human-friendly IM version labels
      expect(formatHumanImVersionLabel("v4 공개 중 ★")).toBe("고객 공개 중 · 4차 수정본");

      // Owner-occupied interest > rent callout must NOT claim principal repayment
      const rev = buildOwnerOccupiedVsLeaseProps(
        {
          asking_price_manwon: 1_200_000,
          occupancySpec: {
            ltvPercent: 70,
            interestRatePercent: 5.6,
            currentRentMonthlyManwon: 2667,
            subleaseRentManwon: 0,
          },
        },
        {},
      );
      expect(JSON.stringify(rev.callouts)).not.toContain("원금 상환으로 전환");
      expect(JSON.stringify(rev.callouts)).toContain("추가 금융부담");
      expect(JSON.stringify(rev.table2.rows)).toContain("가정 매각가 기준 가격차");
      expect(JSON.stringify(rev.table2.rows)).not.toContain("매각 시 세전 차익");
      expect(JSON.stringify(rev.callouts)).toContain("세무사 별도 검토");
    });

    it("enforces Round 3 closure contracts: PPTX snake_case/jeonse/unconfirmed parity, ICR label, grandfathered FAR subtitle, and business_type masking", () => {
      const rrResult: Record<string, any> = {
        rentRoll: { id: "rentRoll", title: "층별 임대차 현황", rawMarkdown: "", tables: [], metrics: [], bullets: [] },
      };
      bindRentRollTable(
        {
          body: {
            preset: "credeal_basic",
            tier: "basic",
            floor_leases: [
              { floor: "1F", tenant_name: "가상약국", business_type: "약국", deposit_manwon: 10000, monthly_rent_manwon: 850, maintenance_fee_manwon: 45, lease_state: "임대중" },
              { floor: "2F", tenant_name: "청송세무", business_type: "사무실", deposit_manwon: 35000, monthly_rent_manwon: 0, maintenance_fee_manwon: 50, lease_state: "전세", status: "jeonse" },
              { floor: "3F", tenant_name: "확인중", deposit_manwon: 0, depositInputState: "missing", monthly_rent_manwon: 0, monthlyRentInputState: "missing", lease_state: "미확인", status: "unconfirmed" },
            ],
          },
        },
        "",
        rrResult,
      );
      const rrStr = JSON.stringify(rrResult.rentRoll.tableRows);
      expect(rrStr).toContain('"850"');
      expect(rrStr).toContain('"45"');
      expect(rrStr).toContain('"0 (전세)"');
      expect(rrStr).toContain('"미확인"');
      expect(rrResult.rentRoll.amountUnit).toBe("만원");

      const loanRes = buildLoanFromIncome("", [], {
        asking_price_manwon: 1_000_000,
        monthly_rent_manwon: 2240,
        loan_scenario: { ltv_pct: 60, interest_pct: 5.5, term_years: 5 },
      });
      const loanStr = JSON.stringify(loanRes.table1.rows);
      expect(loanStr).toContain("연 임대수익 (입력 기준)");
      expect(loanStr).toContain("이자 커버리지 (연 임대수익/연 이자)");
      expect(loanStr).not.toContain("DSCR (임대수익/연이자)");

      const gfFar = buildFarUpsideProps(
        "",
        [],
        { ssot_summary: { far_pct: 312.4, max_far_pct: 250, max_bcr_pct: 60, legal_limits_source: "official" } },
        { far: 312.4 },
      );
      expect(gfFar.left.sub).toBe("현행 확인 상한 대비 기존 용적률 초과 현황");
      expect(gfFar.kicker).toBe("FAR ABOVE CURRENT LIMIT");
      expect(gfFar.right.sub).toBe("기존 연면적 유지 가능성 및 리모델링 검토");

      const webImHtml = buildSlidesHtmlExport({
        building: { id: "bld-expiry-test", name: "샘플 빌딩", address: "서울시 강남구 역삼동" },
        brokerInfo: { displayName: "김가상", company: "가상중개" },
        content: {
          title: "역삼동 근생빌딩",
          investment_posture: "income",
          ssot_summary: {
            asking_price_manwon: 1_000_000,
            land_area_sqm: 330,
            total_gross_area_sqm: 990,
          },
          floor_leases: [
            {
              floor: "1F",
              tenant_name: "가상약국",
              deposit_manwon: 10000,
              monthly_rent_manwon: 850,
              lease_end: "2027-06",
              lease_state: "임대중",
            },
          ],
        },
        enrichment: {},
      });
      expect(webImHtml).toContain("<th>만기일</th>");
      expect(webImHtml).toContain("2027.06");
    });

    it("enforces Wave E contracts: dot-prefix building masking, FAR unverified kicker, honest owner-occupied diff label, NOI-gated Cap Rate, and rent-free notice", () => {
      // 1) Dot-prefix building names masked when hideBuildingName is opted in (Option A-2 default preserves name)
      expect(formatImPublicTitle("THE.PARK빌딩")).toBe("THE.PARK빌딩");
      expect(formatImPublicTitle("THE.PARK빌딩", { hideBuildingName: true })).toBe("빌딩");
      expect(
        formatImPublicTitle("서울특별시 마포구 동교동 THE.PARK빌딩", { hideBuildingName: true }),
      ).toBe("서울특별시 마포구 동교동 빌딩");

      // 2) FAR unverified branch never advertises 'FAR UPSIDE'
      const unvFar = buildFarUpsideProps(
        "",
        [],
        { ssot_summary: { far_pct: 210, max_far_pct: null, legal_limits_source: "none" } },
        { far: 210 },
      );
      expect(unvFar.kicker).toBe("FAR LIMIT UNVERIFIED");

      // 3) Owner-occupied 10-year comparison row honestly excludes taxes/fees/holding/opportunity cost
      const rev = buildOwnerOccupiedVsLeaseProps(
        {
          asking_price_manwon: 1_200_000,
          occupancySpec: {
            ltvPercent: 70,
            interestRatePercent: 5.6,
            currentRentMonthlyManwon: 2667,
            subleaseRentManwon: 0,
          },
        },
        {},
      );
      expect(JSON.stringify(rev.table2.rows)).toContain("10년 가정 매각 가격차 − 추가 이자 부담(명목)");
      expect(JSON.stringify(rev.table2.rows)).toContain("세금·거래비용·보유유지비·자본기회비용 제외");
      expect(JSON.stringify(rev.callouts)).not.toContain("세후 부담이 추가 현금부담을 상쇄");

      // 4) Web IM without verified NOI defers Cap Rate and marks rent-free unreflected
      const htmlNoNoi = buildSlidesHtmlExport({
        building: { id: "bld-wave-e", name: "샘플 빌딩", address: "서울시 샘플구 샘플동" },
        brokerInfo: { displayName: "김가상", company: "가상중개" },
        content: {
          title: "샘플 빌딩",
          investment_posture: "income",
          ssot_summary: {
            asking_price_manwon: 1_000_000,
            cap_rate_pct: 2.5,
          },
          floor_leases: [
            {
              floor: "1F",
              tenant_name: "가상상가",
              deposit_manwon: 10000,
              monthly_rent_manwon: 800,
              rent_free_months: 1,
              lease_state: "임대중",
            },
          ],
        },
        enrichment: {},
      });
      expect(htmlNoNoi).toContain("렌트프리 미반영");
      expect(htmlNoNoi).toContain("계약 월세 연환산 수익률 (보증금 차감 실투자금 기준)");
      expect(htmlNoNoi).toContain("산정 보류 (공실·운영경비 실사 후 확정)");
      expect(htmlNoNoi).toContain("표시된 계약 기준 공실 없음");
    });

    it("enforces Wave F contracts: excess FAR wording, Web IM summary yield parity, source label truncation fix, telemetry scrubber precision, and Jeonse net-investment deduction", () => {
      // 1) Excess FAR wording replaces '기득권 용적률'
      const excessFar = buildFarUpsideProps(
        "",
        [],
        {
          ssot_summary: {
            zoning: "제2종일반주거지역",
            far_pct: 320,
            bcr_pct: 55,
            land_area_sqm: 300,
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
      expect(JSON.stringify(excessFar)).toContain("현행 상한 초과 용적률 및 리모델링 검토");
      expect(JSON.stringify(excessFar)).not.toContain("기득권 용적률");

      // 2) Web IM summary highlight uses '계약 월세 연환산 수익률' + rent-free unreflected notice
      const htmlF = buildSlidesHtmlExport({
        building: { id: "bld-wave-f", name: "샘플 빌딩", address: "서울시 샘플구 샘플동" },
        brokerInfo: { displayName: "김가상", company: "가상중개" },
        content: {
          title: "샘플 빌딩",
          investment_posture: "income",
          ssot_summary: {
            asking_price_manwon: 1_000_000,
            total_deposit_manwon: 45000,
            monthly_rent_total_krw: 20_000_000,
          },
          floor_leases: [
            {
              floor: "1F",
              tenant_name: "가상상가",
              deposit_manwon: 10000,
              monthly_rent_manwon: 2000,
              rent_free_months: 1,
              lease_state: "임대중",
            },
            {
              floor: "2F",
              tenant_name: "가상전세",
              deposit_manwon: 35000,
              monthly_rent_manwon: 0,
              lease_state: "전세",
            },
          ],
        },
        enrichment: {},
      });
      expect(htmlF).toContain("계약 월세 연환산 수익률");
      expect(htmlF).toContain("렌트프리 미반영");

      // 3) Jeonse + monthly deposit deduction (10,000 + 35,000 = 45,000만원)
      const rrSummary = summarizeRentRollContracts([
        {
          id: "r1",
          floor: "1F",
          unit: "101",
          tenant: "가상상가",
          businessType: "카페",
          areaPyeong: 25,
          depositManwon: 10000,
          monthlyRentManwon: 2000,
          managementFeeManwon: 0,
          leaseEnd: "2027.08",
          status: "occupied",
        },
        {
          id: "r2",
          floor: "2F",
          unit: "201",
          tenant: "가상전세",
          businessType: "의원",
          areaPyeong: 50,
          depositManwon: 35000,
          monthlyRentManwon: 0,
          managementFeeManwon: 0,
          leaseEnd: "2028.02",
          status: "jeonse",
        },
      ]);
      expect(rrSummary.totalDepositManwon).toBe(45000);
      expect(rrSummary.jeonseDepositManwon).toBe(35000);

      // 4) Press source label strips dangling parenthetical date/fragments
      expect(formatShortIssueSource({ sourceLabel: "뉴스센터코리아 (2026.12.18)" })).toBe("뉴스센터코리아");
      expect(formatShortIssueSource({ sourceLabel: "뉴스센터코리아 (202 외 1곳" })).toBe("뉴스센터코리아");

      // 5) Telemetry scrubber masks broker registration numbers as [등록번호비공개] and keeps '끝자리' intact
      const scrubbed = scrubTelemetryString("등록번호 11680-2023-00123 · 끝자리 1234");
      expect(scrubbed).toContain("[등록번호비공개]");
      expect(scrubbed).not.toContain("[번지비공개]");
      expect(scrubbed).not.toContain("[지번비공개]");
      expect(scrubbed).toContain("끝자리 1234");
    });
  });
});
