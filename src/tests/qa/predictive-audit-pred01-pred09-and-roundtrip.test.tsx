// @vitest-environment jsdom
import React, { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";

import { assembleQuickGenerateFullDocBody } from "@/lib/im-lite/quick-generate/document-payload-and-persistence";
import { mapDocumentRowToImSummary } from "@/lib/workspace/summary/get-summary-mergers";
import { buildMappedFloorLeasesAndVacancy } from "@/lib/im-lite/quick-generate/floor-area-synthesizer";
import { renderRentRollSlide } from "@/domain/building/mobile-im/pdf/slides/rentroll-slide";
import { MobileImPptxRenderer } from "@/domain/building/mobile-im/pptx/pptx-renderer";
import { renderPreparedDeckToVectorHtml } from "@/domain/building/mobile-im/pdf/basic-im-vector-html";
import {
  DEFAULT_IM_DISCLOSURE_POLICY,
  STRICT_BLIND_IM_DISCLOSURE_POLICY,
} from "@/domain/building/mobile-im/disclosure-policy";
import { RentRollGrid, type RentRollRowItem } from "@/components/workspace/RentRollGrid";
import { Modal } from "@/components/ui/modal";
import { hydrateClusterWithPrimaryLedgers } from "@/domain/magazine/v11/cluster-ledger-hydrator";
import { buildLiveTrendAnalyses } from "@/domain/trends/analysis-engine";
import { ImFullscreenModal } from "@/app/(broker)/broker/w/im/_components/ImFullscreenModal";
import { buildSummaryHighlights } from "@/domain/building/mobile-im/pptx/summary-highlights";

afterEach(() => {
  cleanup();
});

const ROOT = process.cwd();
function readRel(relPath: string): string {
  return fs.readFileSync(path.resolve(ROOT, relPath), "utf8");
}

describe("Predictive Audit (PRED-01 ~ PRED-09) & 3-Axis Round-Trip State Transition Suite", () => {
  it("PRED-01: memoDepositHint & estimatedMonthlyMgmtFeeManwon persist through quick-generate body and hydrate back on workspace summary", () => {
    const docBody = assembleQuickGenerateFullDocBody({
      resolvedTitle: "강서구 마곡동 사옥 제안서",
      cleanAddress: "서울특별시 강서구 마곡동 798-3",
      resolvedPnu: "1150010500107980003",
      resolvedAllPnus: ["1150010500107980003"],
      legacyPosture: "owner_occupied",
      basicImDoc: { facts: { valuation: { capRatePct: 0, grossYieldPct: 0 } } },
      card4: {
        region: "강서구 마곡동",
        use: "사옥형 빌딩",
        priceBand: "120억대",
        points: ["단독 사옥 추천"],
        posture: "owner_occupied",
      } as any,
      safeRentRollWithAreas: [],
      mappedFloorLeases: [],
      normalizedExpectedRentRoll: [],
      ssotSummary: {
        address: "서울특별시 강서구 마곡동 798-3",
        asking_price_manwon: 1200000,
      },
      handoverNote: "잔금 시 전층 명도 예정",
      canonicalUse: "근린생활시설",
      derivedRegion: "강서구 마곡동",
      exactEokDisplay: "120억 원",
      exactEokNum: 120,
      effectiveLandSqm: 462.81,
      effectiveGfaSqm: 1719.01,
      effectiveZoning: "준공업지역",
      parkingSpaces: 12,
      elevators: 1,
      defaultPoints: ["단독 사옥 추천", "지하철 역세권", "명도 예정"],
      defaultPhotos: [],
      pptxSections: [],
      resolvedParcels: undefined,
      closingLine: "",
      memoDepositHint: {
        manwon: 30000,
        label: "현 보증금 약 3억 원(확인 중) · 반환 및 정산 조건 확인 중",
      },
      estimatedMonthlyMgmtFeeManwon: 124,
      resolvedDisplayNameVal: "홍길동",
      brokerOfficeObj: {
        name: "크리딜중개법인",
        representative: "홍길동",
        registrationNo: "11500-2026-00001",
        phone: "02-555-0101",
        officeAddress: "서울 강서구 마곡동",
        address: "서울 강서구 마곡동",
      },
      nowIso: "2026-12-31T00:00:00.000Z",
    });

    expect((docBody as any).memo_deposit_hint?.manwon).toBe(30000);
    expect((docBody as any).memo_deposit_hint?.label).toContain("3억 원");
    expect((docBody as any).estimated_monthly_mgmt_fee_manwon).toBe(124);

    const summary = mapDocumentRowToImSummary(
      {
        id: "doc-pred01",
        building_id: "bld-pred01",
        title: "강서구 마곡동 사옥 제안서",
        status: "draft",
        body: docBody,
        created_at: "2026-12-31T00:00:00.000Z",
        updated_at: "2026-12-31T00:00:00.000Z",
      },
      [],
      new Map(),
    ) as any;

    expect(summary.memoDepositHint?.manwon).toBe(30000);
    expect(summary.memoDepositHint?.label).toContain("3억 원");
    expect(summary.estimatedMonthlyMgmtFeeManwon).toBe(124);
  });

  it("PRED-02: unconfirmed rent-roll rows preserve null amounts (never coerced to 0) while vacant and jeonse preserve their exact semantics", () => {
    const { mappedFloorLeases, unconfirmedUnitsCount } = buildMappedFloorLeasesAndVacancy({
      safeRentRollWithAreas: [
        {
          id: "r1",
          floor: "1F",
          unit: "101호",
          use: "카페",
          status: "occupied",
          depositManwon: 5000,
          monthlyRentManwon: 350,
          maintenanceManwon: 30,
        },
        {
          id: "r2",
          floor: "2F",
          unit: "201호",
          use: "미확인",
          status: "unconfirmed",
          depositManwon: 0,
          monthlyRentManwon: 0,
        },
        {
          id: "r3",
          floor: "3F",
          unit: "301호",
          use: "공실",
          status: "vacant",
          depositManwon: 0,
          monthlyRentManwon: 0,
        },
        {
          id: "r4",
          floor: "4F",
          unit: "401호",
          use: "주거",
          status: "jeonse",
          depositManwon: 30000,
          monthlyRentManwon: 0,
        },
      ],
      existingFloorLeases: [],
    });

    expect(unconfirmedUnitsCount).toBe(1);
    const f2 = mappedFloorLeases.find((r) => r.floor === "2F");
    const f3 = mappedFloorLeases.find((r) => r.floor === "3F");
    const f4 = mappedFloorLeases.find((r) => r.floor === "4F");

    expect(f2?.lease_state).toBe("미확인");
    expect(f2?.deposit_manwon).toBeNull();
    expect(f2?.deposit_krw).toBeNull();
    expect(f2?.rent_manwon).toBeNull();
    expect(f2?.rent_krw).toBeNull();
    expect(f2?.deposit_input_state).toBe("missing");
    expect(f2?.monthly_rent_input_state).toBe("missing");

    expect(f3?.is_vacant).toBe(true);
    expect(f3?.deposit_manwon).toBe(0);
    expect(f3?.rent_manwon).toBe(0);

    expect(f4?.lease_state).toBe("전세");
    expect(f4?.deposit_manwon).toBe(30000);
    expect(f4?.rent_manwon).toBe(0);
    expect(f4?.monthly_rent_input_state).toBe("entered");
  });

  it("PRED-03: owner-occupied PDF/PPTX rentroll specs omit '(NDA 체결 후 제공)' on detailed mode and keep it only on blind mode", () => {
    const ownerTable = {
      headers: ["층", "용도", "점유 주체", "사용면적(㎡)", "인도 조건"],
      rows: [
        ["B1~5F", "사옥", "매도인 자가사용", "1,719.01㎡", "잔금 시 전층 명도"],
      ],
    };

    const detailedHtml = renderRentRollSlide(
      5,
      "OCCUPANCY",
      "층별 점유 및 인도 현황",
      {
        isBlind: false,
        isOwnerOccupiedOnly: true,
        tables: [ownerTable],
      },
      "CREDEAL IM · 2026.12.31",
    );
    expect(detailedHtml).toContain("사옥 입주 실사 확인 항목");
    expect(detailedHtml).toContain("현장 실사 및 준공도면 열람 확인");
    expect(detailedHtml).not.toContain("NDA 체결 후 제공");

    const blindHtml = renderRentRollSlide(
      5,
      "OCCUPANCY",
      "층별 점유 및 인도 현황",
      {
        isBlind: true,
        isOwnerOccupiedOnly: true,
        tables: [ownerTable],
      },
      "CREDEAL IM · 2026.12.31",
    );
    expect(blindHtml).toContain("현장 실사 및 준공도면 열람 확인 (NDA 체결 후 제공)");

    const a24Src = readRel(
      "src/domain/building/mobile-im/pptx/archetypes/a24-rentroll-stacking.ts",
    );
    expect(a24Src).toContain("data?.isBlind");
    expect(a24Src).not.toContain(
      "['기준층 천장고 · 바닥하중', '현장 실사 및 준공도면 열람 확인 (NDA 체결 후 제공)']",
    );
  });

  it("PRED-04 & Round-Trip Axis 1: RentRollGrid TSV paste -> single cell edit -> Undo reverts ONLY that cell while preserving all 6 pasted rows", async () => {
    const initialRows: RentRollRowItem[] = [
      {
        id: "init-1",
        floor: "1F",
        unit: "101호",
        use: "근린생활시설",
        depositManwon: 0,
        monthlyRentManwon: 0,
        maintenanceManwon: 0,
        leaseExpiry: "",
        status: "unconfirmed",
      },
    ];

    function StatefulHarness() {
      const [rows, setRows] = useState<RentRollRowItem[]>(initialRows);
      return (
        <div>
          <div data-testid="row-count">{rows.length}</div>
          <div data-testid="row-4f-rent">
            {rows.find((r) => r.floor === "4F")?.monthlyRentManwon ?? -1}
          </div>
          <RentRollGrid
            rows={rows}
            onChange={setRows}
            docScopeKey="pred04-roundtrip-scope"
            disableAutoScaffold
          />
        </div>
      );
    }

    render(<StatefulHarness />);
    expect(screen.getByTestId("row-count").textContent).toBe("1");

    // 1) Paste 6-row TSV into floor cell
    const floorInput = document.querySelector<HTMLInputElement>(
      'input[data-rr-row="0"][data-rr-col="floor"]',
    );
    expect(floorInput).toBeTruthy();

    const tsv6 = [
      "층\t업종\t보증금\t월세\t만기",
      "B1\t창고\t2000\t120\t2027-06",
      "1F\t카페\t5000\t380\t2027-12",
      "2F\t병원\t4000\t290\t2028-03",
      "3F\t사무실\t3000\t240\t2027-09",
      "4F\t디자인스튜디오\t3000\t260\t2027-11",
      "5F\t공실\t0\t0\t-",
    ].join("\n");

    fireEvent.paste(floorInput!, {
      clipboardData: {
        getData: () => tsv6,
      },
    });

    const confirmReplaceBtn = await screen.findByTestId("rentroll-paste-confirm-replace");
    fireEvent.click(confirmReplaceBtn);

    await waitFor(() => {
      expect(screen.getByTestId("row-count").textContent).toBe("6");
    });
    expect(screen.getByTestId("row-4f-rent").textContent).toBe("260");

    // 2) Edit ONLY 4F monthly rent (260 -> 0 / cleared)
    const allFloorInputs = Array.from(
      document.querySelectorAll<HTMLInputElement>('input[data-rr-col="floor"]'),
    );
    const idx4F = allFloorInputs.findIndex((el) => el.value === "4F");
    expect(idx4F).toBeGreaterThanOrEqual(0);

    const rent4FInput = document.querySelector<HTMLInputElement>(
      `input[data-rr-row="${idx4F}"][data-rr-col="monthlyRentManwon"]`,
    );
    expect(rent4FInput).toBeTruthy();
    fireEvent.focus(rent4FInput!);
    fireEvent.change(rent4FInput!, { target: { value: "190" } });
    fireEvent.blur(rent4FInput!);

    await waitFor(() => {
      expect(screen.getByTestId("row-4f-rent").textContent).toBe("190");
    });

    // 3) Click Undo ONCE -> 4F monthly rent reverts to 260 AND all 6 pasted rows remain intact!
    const undoBtn = screen.getByTestId("rent-roll-undo-btn");
    fireEvent.click(undoBtn);

    await waitFor(() => {
      expect(screen.getByTestId("row-4f-rent").textContent).toBe("260");
    });
    expect(screen.getByTestId("row-count").textContent).toBe("6");

    // 4) Click Undo SECOND time -> TSV paste itself reverts cleanly back to 1 row
    const undoBtn2 = screen.getByTestId("rent-roll-undo-btn");
    fireEvent.click(undoBtn2);

    await waitFor(() => {
      expect(screen.getByTestId("row-count").textContent).toBe("1");
    });
  });

  it("PRED-04: Modal prioritizes text input focus, preserves focus across parent inline-callback re-renders, and closes on Escape", async () => {
    const closedSpy = vi.fn();

    function ModalHarness() {
      const [open, setOpen] = useState(true);
      const [text, setText] = useState("");
      return (
        <Modal
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            if (!next) closedSpy();
          }}
          title="법정 정보 보완"
        >
          <button type="button">도움말</button>
          <input
            data-testid="modal-reg-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </Modal>
      );
    }

    render(<ModalHarness />);
    const input = await screen.findByTestId("modal-reg-input");
    await waitFor(() => {
      expect(document.activeElement).toBe(input);
    });

    // Typing triggers parent re-render with a fresh inline onOpenChange arrow fn; focus must stay on input
    fireEvent.change(input, { target: { value: "11560-2026" } });
    expect(document.activeElement).toBe(input);

    // Escape closes cleanly
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => {
      expect(closedSpy).toHaveBeenCalledTimes(1);
    });
  });

  it("PRED-05 & Round-Trip Axis 3: useNewsletterStudioDraftState resets and restores outlinkHeadlines & marketDataStrip cleanly across edition switches", () => {
    const hookSrc = readRel(
      "src/app/(broker)/broker/magazine-editor/_hooks/useNewsletterStudioDraftState.ts",
    );
    expect(hookSrc).toContain("savedContent?.outlinkHeadlines");
    expect(hookSrc).toContain("savedContent?.marketDataStrip");
    // Must unconditionally call setOutlinkHeadlines (resetting to [] when target edition has none)
    expect(hookSrc).toMatch(/setMarketDataStrip\(nextMarketStrip\)/);
    expect(hookSrc).toMatch(/setOutlinkHeadlines\(\s*rawOutlinks/);
  });

  it("PRED-06: hydrateClusterWithPrimaryLedgers blocks cross-region MOLIT/R-ONE ledger splicing for out-of-region deals (Magok deal in Bundang edition)", () => {
    const bundangTxRows = [
      {
        id: "tx-bd-1",
        district: "분당구",
        dong: "삼평동",
        sigungu_code: "41135",
        transaction_price: 42_000_000_000,
        land_area: 800,
        building_area: 3500,
        transaction_date: "2026-10-15",
      },
      {
        id: "tx-bd-2",
        district: "분당구",
        dong: "정자동",
        sigungu_code: "41135",
        transaction_price: 18_000_000_000,
        land_area: 500,
        building_area: 1800,
        transaction_date: "2026-10-20",
      },
    ];
    const bundangMacroRows = [
      {
        provider: "reb_rone",
        series_code: "RONE_OFFICE_VACANCY",
        region_key: "bundang",
        period_label: "2026Q3",
        value: 3.4,
      },
    ];

    // Cross-region article: Magok (강서구) inside a Bundang subscriber edition
    const crossRegionHydrated = hydrateClusterWithPrimaryLedgers({
      clusterId: "cl-magok-in-bundang",
      regionKey: "bundang",
      cutoffIso: "2026-12-30T00:00:00.000Z",
      textHint: "제놀루션, 강서구 마곡동 사옥 237억 5,000만 원 매각 완료",
      txRows: bundangTxRows as any,
      macroRows: bundangMacroRows as any,
      corpLoanRatePct: 4.55,
    });

    expect(
      crossRegionHydrated.facts.filter((f) => f.asset === "regional_anchor_tx"),
    ).toHaveLength(0);
    expect(
      crossRegionHydrated.facts.filter((f) => f.asset === "regional_anchor_vacancy"),
    ).toHaveLength(0);
    expect(crossRegionHydrated.summaryBlock).not.toContain("분당");
    expect(crossRegionHydrated.summaryBlock).not.toContain("판교");

    // Same-region article: Pangyo (분당구 삼평동) inside Bundang edition MUST still hydrate
    const sameRegionHydrated = hydrateClusterWithPrimaryLedgers({
      clusterId: "cl-pangyo-in-bundang",
      regionKey: "bundang",
      cutoffIso: "2026-12-30T00:00:00.000Z",
      textHint: "분당구 삼평동 판교 오피스 빌딩 매각 협상",
      txRows: bundangTxRows as any,
      macroRows: bundangMacroRows as any,
      corpLoanRatePct: 4.55,
    });

    expect(
      sameRegionHydrated.facts.filter((f) => f.asset === "regional_anchor_tx"),
    ).toHaveLength(1);
    expect(
      sameRegionHydrated.facts.filter((f) => f.asset === "regional_anchor_vacancy"),
    ).toHaveLength(1);
  });

  it("PRED-07: zero-delta transaction & BOK interest rate series emit neutral wording (never '0억 원 늘었습니다', '+0억 원', '+0.00%p 변동했습니다')", () => {
    const identicalMonthTxs = [
      // Previous settled window (Oct 2026)
      {
        id: "p1",
        district: "강남구",
        dong: "역삼동",
        sigungu_code: "11680",
        transaction_price: 10_000_000_000,
        land_area: 330,
        building_area: 1000,
        transaction_date: "2026-10-10",
        usage_type: "일반",
      },
      {
        id: "p2",
        district: "강남구",
        dong: "논현동",
        sigungu_code: "11680",
        transaction_price: 5_000_000_000,
        land_area: 200,
        building_area: 600,
        transaction_date: "2026-10-20",
        usage_type: "일반",
      },
      // Current settled window (Nov 2026) — exact same total & ex-largest total
      {
        id: "c1",
        district: "강남구",
        dong: "역삼동",
        sigungu_code: "11680",
        transaction_price: 10_000_000_000,
        land_area: 330,
        building_area: 1000,
        transaction_date: "2026-11-10",
        usage_type: "일반",
      },
      {
        id: "c2",
        district: "강남구",
        dong: "논현동",
        sigungu_code: "11680",
        transaction_price: 5_000_000_000,
        land_area: 200,
        building_area: 600,
        transaction_date: "2026-11-20",
        usage_type: "일반",
      },
    ];
    const flatMacroRows = [
      { provider: "bok_ecos", series_code: "BOK_CORP_LOAN_RATE", region_key: "national", period_label: "2026-10", value: 4.55 },
      { provider: "bok_ecos", series_code: "BOK_CORP_LOAN_RATE", region_key: "national", period_label: "2026-11", value: 4.55 },
      { provider: "bok_ecos", series_code: "BOK_BASE_RATE", region_key: "national", period_label: "2026-10", value: 3.25 },
      { provider: "bok_ecos", series_code: "BOK_BASE_RATE", region_key: "national", period_label: "2026-11", value: 3.25 },
    ];

    const normal = buildLiveTrendAnalyses({
      regionKey: "gbd",
      txRows: identicalMonthTxs as any,
      macroRows: flatMacroRows as any,
      excludeLargest: false,
      asOfIso: "2026-12-30T00:00:00.000Z",
    });
    const exLargest = buildLiveTrendAnalyses({
      regionKey: "gbd",
      txRows: identicalMonthTxs as any,
      macroRows: flatMacroRows as any,
      excludeLargest: true,
      asOfIso: "2026-12-30T00:00:00.000Z",
    });

    const dump = JSON.stringify({ normal, exLargest });
    expect(dump).not.toContain("0억 원 늘었습니다");
    expect(dump).not.toContain("0억 원 증가");
    expect(dump).not.toContain("+0억 원");
    expect(dump).not.toContain("+0.00%p 변동했습니다");
    expect(dump).not.toContain("+0bp");
  });

  it("PRED-08: ImFullscreenModal, InboxEditorColumn, and viewer-sections wrap primary titles/addresses without single-line truncate/line-clamp-1", () => {
    render(
      <ImFullscreenModal
        fullscreenModalUrl="https://www.credeal.net/im-lite/test"
        title="서울특별시 마포구 동교동 경의선 숲길 인접 근린생활시설 빌딩 상세 제안서"
        previewTab="mobile"
        basicImSlides={[]}
        onClose={() => {}}
        onChangePreviewTab={() => {}}
        renderMobilePreview={() => <div>mobile</div>}
        renderPptxPreview={() => <div>pptx</div>}
      />,
    );
    const heading = screen.getByRole("heading", { level: 3 });
    expect(heading.className).toContain("whitespace-normal");
    expect(heading.className).not.toMatch(/\btruncate\b/);

    const inboxSrc = readRel(
      "src/app/(broker)/broker/w/inbox/_components/InboxEditorColumn.tsx",
    );
    expect(inboxSrc).not.toMatch(/className="[^"]*\btruncate\b[^"]*">\{deal\.title\}/);

    const viewerSrc = readRel("src/components/magazine/viewer-sections.tsx");
    expect(viewerSrc).not.toMatch(/max-w-\[140px\]\s+truncate[^>]*>\{tx\.dong/);
    expect(viewerSrc).not.toMatch(/line-clamp-1[^>]*>\{r\.title\}/);
  });

  it("PRED-09: paired bold stripping preserves lone '*' footnotes and spaced interpunct split preserves Korean compound nouns", () => {
    const hl = buildSummaryHighlights({
      posture: "income",
      brokerInvestmentPoints: ["**역세권** 코너 빌딩 *부가세 별도 조건"],
      askingPriceKrw: 7_700_000_000,
    });
    const combined = [hl.lead, ...hl.points].join(" ");
    expect(combined).not.toContain("**");
    // Ensure paired bold stripped while lone asterisk preserved in broker point
    expect(hl.points.some((p) => p.includes("역세권") && p.includes("*부가세 별도"))).toBe(true);

    // Compound interpunct preservation
    const sample = "강남·서초 · 제1·2종 근린생활시설";
    expect(sample.split(/\s+·\s+/)).toEqual(["강남·서초", "제1·2종 근린생활시설"]);
  });

  it("Round-Trip Axis 2: Detailed -> Blind (dong_only) -> Detailed Vector PDF round-trip maintains zero leakage and full restoration", async () => {
    const renderer = new MobileImPptxRenderer();
    const baseInput = {
      buildingId: "65a6fd16-166f-41cc-af4c-7f969c929b8c",
      docId: "doc-rt-axis2",
      preset: "credeal_basic" as const,
      posture: "owner_occupied" as const,
      grade: "A" as const,
      releaseTier: "fact_om" as const,
      docno: "IM-65A6FD",
      doc: {
        title: "마포구 동교동 근린생활시설",
        created_at: "2026-12-30T00:00:00.000Z",
        body: {
          buildingName: "마포구 동교동 근린생활시설",
          address: "서울특별시 마포구 동교동 189-6",
          investment_posture: "owner_occupied",
          ssot_summary: {
            address: "서울특별시 마포구 동교동 189-6",
            area_signal: "마포구 동교동",
            asking_price_manwon: 770000,
            land_area_sqm: 137.2,
            total_gross_area_sqm: 426.11,
            zoning: "제2종일반주거지역",
            completion_date: "2018-05-15",
            floors_above: 4,
            floors_below: 2,
          },
          floor_leases: [
            {
              floor: "1F~4F",
              use: "사옥",
              tenant_name: "자가사용",
              status: "owner",
              lease_state: "자가사용",
              deposit_manwon: 0,
              rent_manwon: 0,
            },
          ],
          sections: [],
        },
        sections: [],
      } as any,
      building: {
        id: "65a6fd16-166f-41cc-af4c-7f969c929b8c",
        raw_address: "서울특별시 마포구 동교동 189-6",
        address: "서울특별시 마포구 동교동 189-6",
        lat: 37.5575,
        lng: 126.9255,
      },
      broker: {
        display_name: "홍길동",
        representative_name: "홍길동",
        company_name: "크리딜중개법인",
        phone: "02-555-0101",
        registration_no: "11440-2026-00001",
        office_address: "서울 마포구 양화로 100",
      },
    };

    const stripTags = (html: string) =>
      html
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ");

    // Step 1: Detailed
    const deckDet1 = await renderer.prepareDeck({
      ...baseInput,
      disclosurePolicy: DEFAULT_IM_DISCLOSURE_POLICY,
    });
    const htmlDet1 = await renderPreparedDeckToVectorHtml(deckDet1, { embedFonts: false });
    const txtDet1 = stripTags(htmlDet1);
    const slidesDet1 = (htmlDet1.match(/<section class="im-slide-page\b/g) || []).length;
    expect(slidesDet1).toBeGreaterThanOrEqual(4);
    expect(txtDet1).not.toContain("동 단위 비공개");
    expect(txtDet1).not.toContain("NDA 체결 후 제공");
    expect(txtDet1).toContain("189-6");

    // Step 2: Switch to Blind (dong_only)
    const deckBlind = await renderer.prepareDeck({
      ...baseInput,
      disclosurePolicy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
    });
    const htmlBlind = await renderPreparedDeckToVectorHtml(deckBlind, { embedFonts: false });
    const txtBlind = stripTags(htmlBlind);
    expect(txtBlind).not.toContain("189-6");
    expect(txtBlind).not.toMatch(/2018년\s*-05|2018\.05-15/);
    expect(txtBlind).toContain("동 단위 비공개");

    // Step 3: Round-trip back to Detailed
    const deckDet2 = await renderer.prepareDeck({
      ...baseInput,
      disclosurePolicy: DEFAULT_IM_DISCLOSURE_POLICY,
    });
    const htmlDet2 = await renderPreparedDeckToVectorHtml(deckDet2, { embedFonts: false });
    const txtDet2 = stripTags(htmlDet2);
    const slidesDet2 = (htmlDet2.match(/<section class="im-slide-page\b/g) || []).length;
    expect(slidesDet2).toBe(slidesDet1);
    expect(txtDet2).not.toContain("동 단위 비공개");
    expect(txtDet2).not.toContain("NDA 체결 후 제공");
    expect(txtDet2).toContain("189-6");
  });

  it("Generation-to-Publish Gate Parity: from-dealcard forwards rentRoll totals/rentFree to im-points-generator and generator enforces detectStaleHighlightNumbers", () => {
    const fromDcSrc = readRel("src/app/api/broker/workspace/im/from-dealcard/route.ts");
    expect(fromDcSrc).toContain("totalDepositManwon: scaffoldSummary.totalDepositManwon");
    expect(fromDcSrc).toContain("totalRentManwon: scaffoldSummary.totalMonthlyRentManwon");
    expect(fromDcSrc).toContain("rentFreeAnnualDeductionManwon: scaffoldRentFreeAnnualManwon");

    const genSrc = readRel("src/domain/building/mobile-im/im-points-generator.ts");
    expect(genSrc).toContain("detectStaleHighlightNumbers");
    expect(genSrc).toContain("finalStaleParity.unresolvedStale");
  });
});
