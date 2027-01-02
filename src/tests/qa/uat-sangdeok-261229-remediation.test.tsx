import { readFileSync } from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

import { checkSensitivePoint, cleanBlindPoints } from "@/lib/deal-card/blind-guard";
import { sumMemoMonthlyRentManwon, parseMemoIntoCard4 } from "@/lib/deal-card/memo-pairing";
import { repairDealCardLine } from "@/lib/deal-card/copy-limits";
import { applyServerDraftSyncedUpdate } from "@/app/(broker)/broker/magazine-editor/_lib/edition-payload";
import { evaluateDealCardConfidence } from "@/domain/editorial/grounding-confidence";
import { KakaoBubblePreview } from "@/components/broker/deal-card/KakaoBubblePreview";
import { buildAuthoritativeImFactSheet, buildDeterministicImPointsFallback } from "@/domain/building/mobile-im/workspace-ai-enhancer";
import { detectStaleHighlightNumbers } from "@/app/(broker)/broker/w/im/_lib/im-math-and-copy-helpers";
import { summarizeRentRollContracts } from "@/lib/rent-roll/summarize-contracts";
import { buildSummaryFromOverview, buildVacancyCompact } from "@/domain/building/mobile-im/pptx/binder/archetype-builders";
import { bindYieldFormulaSection } from "@/domain/building/mobile-im/pptx/binder/yield-summary-binder";
import { renderSummarySlide } from "@/domain/building/mobile-im/pdf/slides/summary-slide";
import { renderYieldSlide } from "@/domain/building/mobile-im/pdf/slides/yield-slide";
import { verifyArticleTemporalAndMacroIntegrity, extractArticleUrlYmd } from "@/domain/editorial/temporal-macro-gate";
import { findUnitNumberDivergence } from "@/lib/magazine/issue-reconcile";
import { AxiosGlassIssueCard } from "@/components/magazine/AxiosGlassIssueCard";
import { synthesizeQuickRecordFromImItem } from "@/lib/im-lite/quick-generate-store";
import { buildMappedFloorLeasesAndVacancy } from "@/lib/im-lite/quick-generate/floor-area-synthesizer";
import { STRICT_BLIND_IM_DISCLOSURE_POLICY } from "@/domain/building/mobile-im/disclosure-policy";
import { applyImDisclosurePolicyToDeck } from "@/domain/building/mobile-im/pptx/apply-disclosure-policy";
import { buildDisclosureDenyTokens, scanHtmlForLeaks } from "@/domain/building/mobile-im/export-leak-scanner";
import { deepScrubBlindImPayloadForPublic } from "@/lib/im-lite/deep-blind-ssr-scrubber";
import { mergeSubwayLinesFromSpots, selectLocationPois } from "@/domain/building/mobile-im/pptx/location-poi-selector";
import { computeLocationFourGrades } from "@/domain/building/mobile-im/pptx/location-facts-builder";
import { renderBuildingOverviewSlide } from "@/domain/building/mobile-im/pdf/slides/building-overview-slide";
import { renderLocationSlide } from "@/domain/building/mobile-im/pdf/slides/location-slide";
import { renderLandSlide } from "@/domain/building/mobile-im/pdf/slides/land-slide";
import { formatPoiLegendLabel } from "@/domain/building/mobile-im/pptx/archetypes/a06-diagram";
import { CRE_LEXICON_REPLACEMENTS } from "@/domain/building/mobile-im/pptx/binder/lexicon";

// Mock Supabase service & server-viewer for B1/T-04 route tests
const teaserInsertMock = vi.fn();
const activityInsertMock = vi.fn();
const mockGetServerViewer = vi.fn();

vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({
    from: (table: string) => {
      if (table === "teaser_events") {
        return {
          insert: (row: unknown) => teaserInsertMock(row),
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: async () => ({ data: [], error: null }),
              }),
            }),
          }),
        };
      }
      if (table === "activity_events") {
        return {
          insert: (row: unknown) => activityInsertMock(row),
        };
      }
      if (table === "building_ssot_lite") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { owner_id: "owner-broker-1" }, error: null }),
            }),
          }),
        };
      }
      if (table === "workspace_items") {
        return {
          select: () => ({
            eq: (_col: string, val: string) => ({
              or: () => ({
                limit: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                }),
              }),
              eq: (col2: string, val2: string) => ({
                limit: () => ({
                  maybeSingle: async () => ({
                    data:
                      val === "owner-broker-1" && col2 === "legacy_id" && val2 === "bld-1798513578853-x4wr"
                        ? { owner_id: "owner-broker-1" }
                        : null,
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        };
      }
      return {
        insert: async () => ({ error: null }),
      };
    },
  }),
}));

vi.mock("@/lib/server-viewer", () => ({
  getServerViewer: () => mockGetServerViewer(),
}));

vi.mock("@/lib/rate-limiter", () => ({
  checkRateLimit: async () => true,
}));

const SANGDEOK_FLOOR_LEASES = [
  { id: "4F", floor: "4F", unit: "401호", area_sqm: 57.67, deposit_manwon: 3000, monthly_rent_manwon: 190, mgmt_fee_manwon: 17.5, status: "occupied", lease_state: "임대중" },
  { id: "3F", floor: "3F", unit: "301호", area_sqm: 57.67, deposit_manwon: 2000, monthly_rent_manwon: 231, mgmt_fee_manwon: 10, status: "occupied", lease_state: "임대중" },
  { id: "2F", floor: "2F", unit: "201호", area_sqm: 78.96, deposit_manwon: 3000, monthly_rent_manwon: 309, mgmt_fee_manwon: 23, status: "occupied", lease_state: "임대중", rent_free_months: 1 },
  { id: "1F", floor: "1F", unit: "101호", area_sqm: 65.96, deposit_manwon: 3000, monthly_rent_manwon: 315, mgmt_fee_manwon: 23, status: "occupied", lease_state: "임대중" },
  { id: "B1", floor: "B1", unit: "B101호", area_sqm: 77.24, deposit_manwon: 11000, monthly_rent_manwon: 772, mgmt_fee_manwon: 50, status: "occupied", lease_state: "임대중" },
  { id: "B2", floor: "B2", unit: "B201호", area_sqm: 88.61, deposit_manwon: 0, monthly_rent_manwon: 0, mgmt_fee_manwon: 0, status: "merged_contract", lease_state: "통합계약", parent_contract_id: "B1" },
];

describe("이상덕 UAT 2026-12-29 13-Defect + B1 Regression Suite", () => {
  beforeEach(() => {
    teaserInsertMock.mockReset().mockResolvedValue({ error: null });
    activityInsertMock.mockReset().mockResolvedValue({ error: null });
    mockGetServerViewer.mockReset().mockResolvedValue(null);
  });

  it("D1: prevents summary+example rent double-count (1,817 vs 2,126) and masks internal/English tokens", () => {
    const memo = [
      "[검증용 임시 메모 - 발송 금지] UAT-1229 테스트",
      "마포구 동교동 더파크빌딩 (THE.PARK Building)",
      "매매가 77억원, 보증금 2억 2,000만원 / 월 임대료 1,817만원",
      "임대 조건 특이사항 (예: 2층 월세 309만 원 적용 시 렌트프리 1개월 반영)",
    ].join("\n");

    const rentResult = sumMemoMonthlyRentManwon(memo);
    expect(rentResult.totalMonthlyRentManwon).toBe(1817);

    const sensitive = checkSensitivePoint(memo);
    expect(sensitive.some((w) => w.severity === "error")).toBe(true);

    const [cleaned] = cleanBlindPoints([
      "THE.PARK Building [검증용 임시 메모] UAT-1229 홍대입구역 도보 4분",
    ]);
    expect(cleaned).not.toMatch(/THE\.PARK|검증용 임시 메모|UAT-1229/i);

    const parsed = parseMemoIntoCard4(memo);
    const serialized = JSON.stringify(parsed);
    expect(serialized).not.toMatch(/검증용 임시 메모|UAT-1229|2,100만|2,126/i);
  });

  it("D2: shows '가격 입력 필요' only in editor preview when priceBand is blank, preserving explicit '가격 협의' and read-only fallback", () => {
    const baseCard4 = {
      region: "마포구 동교동",
      use: "근린생활시설",
      area: "연면적 100~200평",
      priceBand: "",
      headline: "동교동 역세권 임대수익형 빌딩",
      points: ["홍대입구역 도보 4분", "보증금 2억대 · 월 1,800만 원대"],
    };

    const editorHtml = renderToStaticMarkup(
      <KakaoBubblePreview
        card4={baseCard4}
        brokerName="이상덕"
        onActivateUnit={() => {}}
      />
    );
    expect(editorHtml).toContain("가격 입력 필요");
    expect(editorHtml).toContain('data-price-missing="true"');

    const explicitNegotiableHtml = renderToStaticMarkup(
      <KakaoBubblePreview
        card4={{ ...baseCard4, priceBand: "가격 협의" }}
        brokerName="이상덕"
        onActivateUnit={() => {}}
      />
    );
    expect(explicitNegotiableHtml).toContain("가격 협의");
    expect(explicitNegotiableHtml).not.toContain('data-price-missing="true"');

    const readOnlyPublicHtml = renderToStaticMarkup(
      <KakaoBubblePreview card4={baseCard4} brokerName="이상덕" />
    );
    expect(readOnlyPublicHtml).toContain("가격 협의");

    const conf = evaluateDealCardConfidence({
      headline: baseCard4.headline,
      price: "가격 입력 필요",
      area: baseCard4.area,
      points: baseCard4.points,
    });
    expect(conf.needsAttention).toBe(true);
    expect(conf.attentionLabel).toBe("확인 권장 · 가격 미기재");
  });

  it("I1: preserves exact gfaSqm (426.11㎡ -> 128.9평) and flags/replaces drifted 426.4㎡", () => {
    const imInput = {
      posture: "income",
      address: "서울 마포구 동교동",
      gfaSqm: 426.11,
      landAreaSqm: 137.2,
      askingPriceManwon: 770_000,
      totalDepositManwon: 22_000,
      totalRentManwon: 1_817,
      calculatedYieldPct: 2.91,
      rentFreeAdjustedYieldPct: 2.87,
    };
    const factSheet = buildAuthoritativeImFactSheet(imInput as never);
    const fallback = buildDeterministicImPointsFallback(imInput as never, factSheet);
    const combined = JSON.stringify(fallback);
    expect(combined).toContain("426.11㎡");
    expect(combined).toContain("128.9평");
    expect(combined).not.toContain("426.4㎡");

    const stale = detectStaleHighlightNumbers(
      { headline: "동교동 수익형 빌딩", brief: "연면적 129평(426.4㎡) 규모입니다." },
      {
        askingPriceManwon: 770_000,
        totalDepositManwon: 22_000,
        totalRentManwon: 1_817,
        gfaSqm: 426.11,
        landAreaSqm: 137.2,
      }
    );
    expect(stale.hasStale).toBe(true);
    expect(stale.items.some((it) => it.replacementText.includes("426.11"))).toBe(true);
  });

  it("I2-A/B/C: enforces sticky header z-30 isolation, 6호실·5계약 badge, and quick 전세/미확인 buttons", () => {
    const summary = summarizeRentRollContracts(SANGDEOK_FLOOR_LEASES as never[]);
    expect(summary.totalUnitCount).toBe(6);
    expect(summary.confirmedContractCount).toBe(5);
    expect(summary.mergedContractUnitCount).toBe(1);
    expect(summary.totalDepositManwon).toBe(22_000);
    expect(summary.totalMonthlyRentManwon).toBe(1_817);
    expect(summary.missingRentContractCount).toBe(0);

    const panelsSrc = readFileSync(
      path.join(process.cwd(), "src/app/(broker)/broker/w/im/_components/ImEditorPanels.tsx"),
      "utf8"
    );
    const gridSrc = readFileSync(
      path.join(process.cwd(), "src/components/workspace/RentRollGrid.tsx"),
      "utf8"
    );
    expect(panelsSrc).toContain("z-30");
    expect(panelsSrc).toContain("계약");
    expect(gridSrc).toContain("relative z-10 isolate");
    expect(gridSrc).toContain('data-testid="rent-roll-quick-jeonse-btn"');
    expect(gridSrc).toContain('data-testid="rent-roll-quick-unconfirmed-btn"');
  });

  it("I5-A & I5-B: aligns Slide 2 & Slide 7 (2.83% gross / 2.91% net / 2.87% rent-free / 0 missing), never showing 2.69%", () => {
    const body = {
      preset: "credeal_basic",
      posture: "income",
      heroCard: {
        posture: "income",
        grossYieldPct: 2.91,
        capRateBase: 2.69,
        yieldBasis: "NOI",
        opexPct: 5,
      },
      ssot_summary: {
        asking_price_manwon: 770_000,
        total_deposit_manwon: 22_000,
        monthly_rent_total_manwon: 1_817,
        land_area_sqm: 137.2,
        total_gross_area_sqm: 426.11,
      },
      floor_leases: SANGDEOK_FLOOR_LEASES,
    };

    const summaryData = buildSummaryFromOverview("", [], body);
    const summaryMetrics = summaryData.metrics as Array<{ label: string; value: string; sub?: string }>;
    const summaryYieldMetric = summaryMetrics.find((m) => /수익률/.test(m.label));
    expect(summaryYieldMetric).toBeDefined();
    expect(summaryYieldMetric?.value).toBe("2.91%");
    expect(summaryYieldMetric?.sub).toContain("2.87%");
    expect(JSON.stringify(summaryMetrics)).not.toContain("2.69%");

    const dataMap: Record<string, any> = { summary: summaryData };
    bindYieldFormulaSection({
      input: {
        doc: { body },
        building: { address: "서울 마포구 동교동" },
        preset: "credeal_basic",
      },
      theme: { presetId: "credeal_basic" },
      layoutCtx: { isV25: false },
      enrichment: {},
      dualAddrForDeck: { singleLine: "서울 마포구 동교동" },
      dataMap,
    } as never);

    expect(dataMap.yieldFormula.missingRentCount).toBe(0);
    expect(dataMap.yieldFormula.rentFreeEffectiveYieldPct).toBeCloseTo(2.87, 2);

    const fakeDeck = { editorialEdition: "institutional_standard", totalSlides: 9 } as never;
    const summaryHtml = renderSummarySlide(2, "SUMMARY", "핵심 요약", { ...summaryData, rentFreeEffectiveYieldPct: 2.87 }, "DOC-1", fakeDeck);
    expect(summaryHtml).toContain("2.91%");
    expect(summaryHtml).toContain("2.87%");
    expect(summaryHtml).not.toContain("2.69%");

    const yieldHtml = renderYieldSlide(7, "YIELD", "투자수익률 분석", dataMap.yieldFormula, "DOC-1", fakeDeck);
    expect(yieldHtml).toContain("2.83%");
    expect(yieldHtml).toContain("2.91%");
    expect(yieldHtml).toContain("2.87%");
    expect(yieldHtml).not.toContain("미입력 1건");

    // Even when an actual row is unconfirmed, Slide 2 must NEVER emit NOI-deducted 2.69% as 총수익률
    const incompleteBody = {
      ...body,
      floor_leases: [
        ...SANGDEOK_FLOOR_LEASES,
        { floor: "5F", unit: "501호", area_sqm: 50, deposit_manwon: 1000, monthly_rent_manwon: 0, status: "occupied", lease_state: "임대중" },
      ],
    };
    const incSummary = buildSummaryFromOverview("", [], incompleteBody);
    expect(JSON.stringify(incSummary.metrics)).not.toContain("2.69%");

    // synthesizeQuickRecordFromImItem preserves merged_contract
    const quick = synthesizeQuickRecordFromImItem(
      {
        id: "im-uat-1",
        buildingId: "bldg-uat-1",
        title: "동교동 수익형",
        address: "서울 마포구 동교동",
        askingPriceManwon: 770_000,
        rentRoll: SANGDEOK_FLOOR_LEASES.map((r) => ({
          floor: r.floor,
          tenant: r.unit,
          areaSqm: String(r.area_sqm),
          depositManwon: String(r.deposit_manwon),
          monthlyRentManwon: String(r.monthly_rent_manwon),
          status: r.status,
          leaseState: r.lease_state,
        })),
      } as never,
      "im-uat-1"
    );
    const b2Row = quick?.rentRoll.find((r) => r.floor === "B2");
    expect(b2Row?.status).toBe("merged_contract");
  });

  it("N2-A & N2-B: supports inline subtitle editing, avoids bootstrap false-409, and shows per-issue conflict diffs", () => {
    const html = renderToStaticMarkup(
      <AxiosGlassIssueCard
        index={0}
        tone="amber"
        size="preview"
        title="가로수길 349평 점포 임대"
        subtitle="공실률 전월 대비 0.2%p 하락"
        brief="핵심 본문 문장입니다."
        onInlineEditIssue={() => {}}
      />
    );
    expect(html).toContain('data-testid="nl-inline-card-subtitle-0"');

    const autosaveSrc = readFileSync(
      path.join(process.cwd(), "src/components/magazine-editor/useEditionAutosave.ts"),
      "utf8"
    );
    const editorSrc = readFileSync(
      path.join(process.cwd(), "src/app/(broker)/broker/magazine-editor/page.tsx"),
      "utf8"
    );
    const syncSrc = readFileSync(
      path.join(process.cwd(), "src/app/(broker)/broker/magazine-editor/_hooks/useNewsletterServerDraftSync.ts"),
      "utf8"
    );
    expect(autosaveSrc).toContain("prevEditionIdRef");
    expect(autosaveSrc).toContain("hasAuthoritativeServerStampRef");
    expect(syncSrc).toContain("autosave.lastServerUpdatedAt");
    expect(syncSrc).toContain("markClean(sigBeforePatch)");
    expect(editorSrc).toContain("conflict-issue-diffs");
  });

  it("N3-A & N3-B: rejects post-cutoff article URL dates and ignores mismatched %p comparison bases", () => {
    expect(extractArticleUrlYmd("https://www.hankyung.com/article/2026122414771")).toBe("2026-12-24");
    expect(extractArticleUrlYmd("http://www.wowtv.co.kr/NewsCenter/News/Read?articleId=A202612210100&t=NN")).toBe("2026-12-21");

    const check = verifyArticleTemporalAndMacroIntegrity(
      {
        title: "양재택지 지구단위계획 수정가결",
        url: "https://www.hankyung.com/article/2026122414771",
        published_at: "2026-12-21T03:00:00Z", // backdated RSS timestamp
      },
      {
        floorIso: "2026-12-14T00:00:00+09:00",
        cutoffIso: "2026-12-21T23:59:59.999+09:00",
        latestBokBaseRatePct: 3.0,
      }
    );
    expect(check.ok).toBe(false);
    expect(check.verdict).toBe("REJECT_OUTSIDE_PERIOD");

    const noFalseAlarm = findUnitNumberDivergence(
      "기업 신규대출 금리 전월 대비 +0.06%p 상승",
      "당월 기준금리 3.00% 대비 +1.55%p 격차"
    );
    expect(noFalseAlarm).toEqual([]);

    const noFalseAlarmLiveBokCard = findUnitNumberDivergence(
      "한국은행 10월 전국 기업 신규 대출금리는 연 4.55%로 전월 대비 +0.06%p 변동했습니다. 100억 원 매입 시 월 이자는 약 2,275만 원입니다.",
      "기업 신규 대출금리 연 4.55% (전월 대비 +0.06%p) · 100억 원 매입(대출 60%) 월 이자 2,275만 원 (10월 기준금리 3.00% 차 +1.55%p)"
    );
    expect(noFalseAlarmLiveBokCard).toEqual([]);

    const realMismatch = findUnitNumberDivergence(
      "전월 대비 +0.06%p 상승",
      "전월 대비 +0.18%p 상승"
    );
    expect(realMismatch.length).toBeGreaterThan(0);
  });

  it("T2: wires externalTrendUndoNonce so drawer undo clears both center note and drawer snapshot", () => {
    const pageSrc = readFileSync(
      path.join(process.cwd(), "src/app/(broker)/broker/w/im/page.tsx"),
      "utf8"
    );
    const panelsSrc = readFileSync(
      path.join(process.cwd(), "src/app/(broker)/broker/w/im/_components/ImEditorPanels.tsx"),
      "utf8"
    );
    expect(pageSrc).toContain("externalTrendUndoNonce={trendUndoNonce}");
    expect(pageSrc).toContain('setImDrawerTrendNote("")');
    expect(panelsSrc).toContain("externalTrendUndoNonce");
  });

  it("B1/T-04: normalizes teaser_events.event_type, swallows FK 23503, writes activity_events, and excludes owner visits", async () => {
    const { POST } = await import("@/app/api/public/teaser/event/route");
    const buildingUuid = "11111111-2222-4333-8444-555555555555";

    // External visitor: FK 23503 on teaser_events should still return 200 and record activity_events
    teaserInsertMock.mockResolvedValueOnce({
      error: { code: "23503", message: "violates foreign key constraint teaser_events_teaser_config_id_fkey" },
    });
    const req1 = new NextRequest("https://www.credeal.net/api/public/teaser/event", {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "BuyerBrowser/1.0" },
      body: JSON.stringify({ eventType: "deal_card_view", buildingId: buildingUuid }),
    });
    const res1 = await POST(req1);
    expect(res1.status).toBe(200);
    expect(teaserInsertMock).toHaveBeenCalledWith(
      expect.objectContaining({ event_type: "view" })
    );
    expect(activityInsertMock).toHaveBeenCalledWith(
      expect.objectContaining({ event_type: "deal_card_view", building_id: buildingUuid })
    );

    // Owner session: excluded with OWNER_SESSION_IGNORED
    mockGetServerViewer.mockResolvedValueOnce({ userId: "owner-broker-1" });
    activityInsertMock.mockReset();
    teaserInsertMock.mockReset();
    const req2 = new NextRequest("https://www.credeal.net/api/public/teaser/event", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: "sb-vwbmaulavgjwezffbxgi-auth-token=fake",
      },
      body: JSON.stringify({ eventType: "deal_card_view", buildingId: buildingUuid }),
    });
    const res2 = await POST(req2);
    const json2 = await res2.json();
    expect(json2).toEqual({ ok: true, recorded: false, reason: "OWNER_SESSION_IGNORED" });
    expect(activityInsertMock).not.toHaveBeenCalled();

    // Non-UUID legacy DealCard ID ("bld-..."): owner session must also exclude without Postgres 22P02
    mockGetServerViewer.mockResolvedValueOnce({ userId: "owner-broker-1" });
    const req3 = new NextRequest("https://www.credeal.net/api/public/teaser/event", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: "sb-vwbmaulavgjwezffbxgi-auth-token=fake",
      },
      body: JSON.stringify({ eventType: "deal_card_view", buildingId: "bld-1798513578853-x4wr" }),
    });
    const res3 = await POST(req3);
    const json3 = await res3.json();
    expect(json3).toEqual({ ok: true, recorded: false, reason: "OWNER_SESSION_IGNORED" });
  });

  it("5-Surface Oracle Guards: preserves B2 merged_contract in quick-generate, avoids '렌트프리 1F' false 422, preserves 137.20㎡, and keeps blind IM prose intact", () => {
    // 1) DealCard blind-guard must never mistake '대지면 137.20㎡' for township + lot 137
    const [cleanedArea] = cleanBlindPoints(["대지면 137.20㎡ (약 40평대)"]);
    expect(cleanedArea).toContain("137.20㎡");

    // 2) quick-generate floor_leases mapper preserves status: 'merged_contract' and 0 missing rent
    const mapped = buildMappedFloorLeasesAndVacancy({
      safeRentRollWithAreas: SANGDEOK_FLOOR_LEASES as never[],
      existingFloorLeases: [],
    });
    expect(mapped.unconfirmedUnitsCount).toBe(0);
    expect(mapped.mappedFloorLeases[5]?.status).toBe("merged_contract");
    expect(mapped.mappedFloorLeases[5]?.lease_state).toBe("통합계약");
    const mappedSummary = summarizeRentRollContracts(mapped.mappedFloorLeases as never[]);
    expect(mappedSummary.missingRentContractCount).toBe(0);

    // 3) Dong-only blind export leak scanner must NOT trigger detailLotPattern on '연 1개월 렌트프리 1F 101호'
    const deny = buildDisclosureDenyTokens({
      docBody: {
        address: "서울특별시 마포구 동교동 189-6",
        road_address: "서울특별시 마포구 와우산로37길 9",
        buildingName: "더파크빌딩",
      },
      policy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
    });
    const scanRes = scanHtmlForLeaks(
      "<div>2027.01.19 연 1개월 렌트프리 1F 101호 상호 비공개 2종근생 약 70㎡</div>",
      deny,
      STRICT_BLIND_IM_DISCLOSURE_POLICY
    );
    expect(scanRes.ok).toBe(true);
    expect(scanRes.hits).toEqual([]);

    // 4) Dong-only blind Web IM SSR scrubber keeps '약 100~150평 빌딩으로' intact and masks '와우산로37길'
    const scrubbed = deepScrubBlindImPayloadForPublic(
      {
        disclosurePolicy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
        address: "서울특별시 마포구 동교동 189-6",
        road_address: "서울특별시 마포구 와우산로37길 9",
        buildingName: "더파크빌딩",
        enrichment: { locationFacts: { roadName: "와우산로37길" } },
        axiosHighlights: [
          {
            headline: "홍대입구역 도보 4분",
            brief: "홍대입구역 도보 4분 역세권의 연면적 128.9평(426.11㎡) 빌딩으로 다층 임차 구성으로 운영 중인 빌딩입니다. 2개 노선 환승 · 와우산로37길",
          },
        ],
      },
      "bldg-test",
      STRICT_BLIND_IM_DISCLOSURE_POLICY
    );
    const briefAfter = scrubbed.axiosHighlights[0].brief;
    expect(briefAfter).toContain("약 100~150평 빌딩으로");
    expect(briefAfter).not.toContain("약 100~다층");
    expect(briefAfter).not.toContain("와우산로37길");

    // 5) repairDealCardLine never strips leading integer+decimal ('137.') from '137.20㎡'
    expect(repairDealCardLine("137.20㎡ (41.50평)")).toContain("137.20㎡");

    // 6) Exact UAT guide memo produces clean buyer selling points (no '20㎡', no '일반주거지역 전면 코너', no metadata echoes)
    const guideHtml = readFileSync(
      path.join(process.cwd(), "public/uat/unified-clickthrough-uat-v1.html"),
      "utf8"
    );
    const memoArr = JSON.parse(guideHtml.match(/const\s+MEMO_TEXT\s*=\s*(\[[\s\S]*?\])\.join\("\\n"\);/)![1]) as string[];
    const rfNote = JSON.parse(guideHtml.match(/const\s+RF_NOTE\s*=\s*("[^"]+");/)![1]) as string;
    const guideParsed = parseMemoIntoCard4(`[검증용 임시 메모 - 발송 금지] UAT-1229\n${memoArr.join("\n")}\n[특이사항] ${rfNote}`);
    expect(guideParsed.headline).not.toMatch(/일반주거지역|코너/);
    const joinedPts = guideParsed.points.join(" | ");
    expect(joinedPts).not.toMatch(/(?:^|\s)20㎡|137\.20㎡|426\.11㎡|상업용 빌딩 \(근생 빌딩\)|^서울시 마포구 동교동$/);

    // 7) applyServerDraftSyncedUpdate preserves authoritative Postgres updated_at when isoStr is null
    const preserved = applyServerDraftSyncedUpdate(
      [
        {
          id: "ed-1",
          slug: "2026-12-21",
          title: "원래 제목",
          status: "draft",
          updatedAt: "2026-12-29T06:19:21.858641+00:00",
          publishedAt: null,
          dealCount: 0,
          hasBriefing: true,
        },
      ],
      {
        editionId: "ed-1",
        isoStr: null,
        headline: "수정 제목",
        summary: "",
        briefingTitle: "",
        briefingBody: "브리핑",
        marketTemp: null,
        selectedDealIds: [],
        dealComments: {},
        unitIssues: [],
        sections: [],
        targetSegment: "all",
      }
    );
    expect(preserved[0]?.updatedAt).toBe("2026-12-29T06:19:21.858641+00:00");

    // 8) Gallery Slide 8 (gallery_0.specRows) is scrubbed & bracketized under STRICT_BLIND_IM_DISCLOSURE_POLICY
    const mockDataMap: Record<string, any> = {
      building: {
        left: {
          rows: [
            ["소재지", "서울특별시 마포구 동교동 189-6 (와우산로37길 9)"],
            ["대지면적", "137.2㎡ (41.5평)"],
            ["연면적", "426.11㎡ (128.9평)"],
            ["건물명", "더파크빌딩"],
          ],
        },
      },
      gallery_0: {
        photos: [{ url: "https://example.com/p1.jpg", caption: "건물 외관" }],
        specRows: [
          ["소재지", "서울특별시 마포구 동교동 189-6 (와우산로37길 9)"],
          ["대지면적", "137.2㎡ (41.5평)"],
          ["연면적", "426.11㎡ (128.9평)"],
          ["건물명", "더파크빌딩"],
        ],
      },
    };
    applyImDisclosurePolicyToDeck(
      mockDataMap,
      { ...STRICT_BLIND_IM_DISCLOSURE_POLICY, isBlind: true } as never,
      {
        address: "서울특별시 마포구 동교동 189-6",
        road_address: "서울특별시 마포구 와우산로37길 9",
        building_name: "더파크빌딩",
        ssot_summary: { land_area_sqm: 137.2, total_gross_area_sqm: 426.11 },
      },
      { address: "서울특별시 마포구 동교동 189-6", building_name: "더파크빌딩" }
    );
    const serializedGal = JSON.stringify(mockDataMap.gallery_0.specRows);
    expect(serializedGal).not.toMatch(/189-6|와우산로37길|더파크빌딩|137\.2㎡|426\.11㎡/);

    // 9) Slide 2 point 1 title never slices mid-word ('마포구 동교동' -> '마포구 동교')
    const longStInput = {
      posture: "income",
      address: "서울특별시 마포구 동교동",
      nearbyStationText: "홍대입구역 경의중앙선 도보 4분",
      gfaSqm: 426.11,
      landAreaSqm: 137.2,
      askingPriceManwon: 770_000,
      totalDepositManwon: 22_000,
      totalRentManwon: 1_817,
      calculatedYieldPct: 2.91,
      rentFreeAdjustedYieldPct: 2.87,
    };
    const pts = buildDeterministicImPointsFallback(
      longStInput as never,
      buildAuthoritativeImFactSheet(longStInput as never)
    );
    expect(pts[0]?.title).not.toMatch(/동교$/);

    // 10) detectStaleHighlightNumbers accepts natural Korean rent-free yield phrasing (1.27%) across particles, commas, parens, and sentence anaphora while still catching stale yields
    const seogyoFacts = {
      askingPriceManwon: 950_000,
      totalDepositManwon: 50_000,
      totalRentManwon: 1_000,
      calculatedYield: 1.3333,
      rentFreeAnnualDeductionManwon: 600,
      rentFreeAdjustedYieldPct: 1.2667,
      unitFacts: [
        { floor: "1F", unit: "101호", monthlyRentManwon: 600, depositManwon: 10_000 },
        { floor: "2F", unit: "201호", monthlyRentManwon: 400, depositManwon: 5_000 },
      ],
    };
    for (const validBrief of [
      "실투자 수익률은 1.33%이며, 1층 연 1개월 렌트프리를 반영한 실질 수익률은 1.27%입니다.",
      "1층 연 1개월 무상임대(월세 600만 원 차감)를 반영하면, 연 실수입 1억 1,400만 원 기준 수익률은 1.27%입니다.",
      "보증금 5억 원을 제외한 실투자 수익률은 1.33%입니다. 1층에 연 1개월 렌트프리 조건이 포함되어 있습니다. 이를 반영한 연간 실수입은 1억 1,400만 원으로 수익률은 1.27%입니다.",
      "실투자 수익률 1.33% · 연 1.27%(무상임대 1개월 반영 시)이며 총수익률(연 임대수입 1억 2,000만 원 ÷ 매매가 95억 원)은 1.26%입니다.",
    ]) {
      const okRes = detectStaleHighlightNumbers(
        { headline: "실투자 수익률 1.33% 임대수익 구조", brief: validBrief },
        seogyoFacts
      );
      expect(okRes.unresolvedStale).toBe(false);
      expect(okRes.staleTokens).toEqual([]);
    }

    const staleRfRes = detectStaleHighlightNumbers(
      {
        headline: "실투자 수익률 1.33% 임대수익 구조",
        brief: "1층 연 1개월 렌트프리를 반영하면, 수익률은 1.55%입니다.",
      },
      seogyoFacts
    );
    expect(staleRfRes.unresolvedStale).toBe(true);
    expect(staleRfRes.staleTokens).toContain("1.55%");

    const unlabeledRfRes = detectStaleHighlightNumbers(
      {
        headline: "실투자 수익률 1.27%",
        brief: "보증금 차감 실투자금 기준 실투자 수익률은 1.27%입니다.",
      },
      seogyoFacts
    );
    expect(unlabeledRfRes.unresolvedStale).toBe(true);
    expect(unlabeledRfRes.staleTokens).toContain("1.27%");

    // 11) 5-Surface Whitebox Polish: double-pass blind scrubber idempotency ('약 50평 미만', '약 100~150평 빌딩으로', '2개 노선 환승') & PDF Constitution §3 parity
    const preBandedDoc = {
      disclosurePolicy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
      address: "서울특별시 마포구 동교동 189-6",
      road_address: "서울특별시 마포구 와우산로37길 9",
      buildingName: "더파크빌딩",
      sections: [
        {
          id: "02_summary",
          data: {
            metrics: [
              { label: "대지면적", value: "약 50평 미만" },
              { label: "연면적", value: "약 100~150평" },
            ],
            investmentPoints: [
              "홍대입구역 경의중앙선 도보 4분 — 홍대입구역 경의중앙선 도보 4분 역세권의 연면적 약 100~150평 빌딩으로 층별 다업종 임차로 운영 중입니다.",
            ],
          },
        },
        {
          id: "04_location",
          data: {
            roadAccessDetail: "2개 노선 환승 · 와우산로37길",
          },
        },
      ],
    };
    const scrubbedPreBanded = deepScrubBlindImPayloadForPublic(
      preBandedDoc,
      "bldg-idemp",
      STRICT_BLIND_IM_DISCLOSURE_POLICY
    );
    expect(scrubbedPreBanded.sections[0].data.metrics[0].value).toBe("약 50평 미만");
    expect(scrubbedPreBanded.sections[0].data.investmentPoints[0]).toContain("약 100~150평 빌딩으로");
    expect(scrubbedPreBanded.sections[0].data.investmentPoints[0]).not.toContain("약 100~빌딩");
    expect(scrubbedPreBanded.sections[1].data.roadAccessDetail).toBe("2개 노선 환승");

    const pdfYieldCheck = renderYieldSlide(
      7,
      "YIELD",
      "수익률",
      {
        askingPrice: 7_700_000_000,
        totalDeposit: 220_000_000,
        annualRent: 218_040_000,
        capRateAsIs: 2.91,
        rentFreeEffectiveYieldPct: 2.87,
        landAreaSqm: 137.2,
        grossFloorAreaSqm: 426.11,
        address: "서울특별시 마포구 동교동",
      },
      "IM-TEST",
      ""
    );
    expect(pdfYieldCheck).toContain("74억 8,000만 원");
    expect(pdfYieldCheck).toContain("2억 1,804만 원");
    expect(pdfYieldCheck).toContain("1억 8,554만 원/평");
    expect(pdfYieldCheck).not.toMatch(/74\.8억|2\.18억|1\.86억\/평/);
  });

  it("12) 3-LLM 5-surface consensus regressions: blind net-land mask, denominator parity, statutory ㎡-first, subway split, photo/use scrub & non-tautology points", () => {
    // 1. PDF Slide 7 detailed: unified denominator (41.50평 -> 1억 8,554만 / 1억 8,024만) + '실투자 수익률' label
    const detailedYieldHtml = renderYieldSlide(
      7,
      "YIELD",
      "수익률",
      {
        askingPrice: 7_700_000_000,
        totalDeposit: 220_000_000,
        annualRent: 218_040_000,
        capRateAsIs: 2.91,
        rentFreeEffectiveYieldPct: 2.87,
        landAreaSqm: 137.2,
        grossFloorAreaSqm: 426.11,
        address: "서울특별시 마포구 동교동",
      },
      "IM-DET",
      ""
    );
    expect(detailedYieldHtml).toContain("실투자 수익률");
    expect(detailedYieldHtml).not.toContain("현행 임대수익률");
    expect(detailedYieldHtml).toContain("1억 8,554만 원/평");
    expect(detailedYieldHtml).toContain("1억 8,024만 원/평");

    // 2. PDF Slide 7 blind: omits net-land unit price that enables exact area reverse-engineering
    const blindYieldHtml = renderYieldSlide(
      7,
      "YIELD",
      "수익률",
      {
        isBlind: true,
        askingPrice: 7_700_000_000,
        totalDeposit: 220_000_000,
        annualRent: 218_040_000,
        capRateAsIs: 2.91,
        rentFreeEffectiveYieldPct: 2.87,
        landAreaSqm: 137.2,
        grossFloorAreaSqm: 426.11,
        address: "서울특별시 마포구 동교동",
      },
      "IM-DET-B",
      ""
    );
    expect(blindYieldHtml).not.toContain("보증금 차감 토지 1억 8,024만");
    expect(blindYieldHtml).not.toContain("보증금 차감 토지 1억 8,023만");

    // 3. PDF Slide 2 summary: legal ㎡ primary with 2 decimals + 평 sub
    const summaryHtmlSqm = renderSummarySlide(
      2,
      "SUMMARY",
      "핵심 요약",
      {
        metrics: [
          { label: "대지면적", value: "137.2㎡", sub: "" },
          { label: "연면적", value: "426.11㎡", sub: "" },
        ],
        investmentPoints: [],
      },
      "DOC-SQM",
      ""
    );
    expect(summaryHtmlSqm).toContain("137.20㎡");
    expect(summaryHtmlSqm).toContain("426.11㎡");
    expect(summaryHtmlSqm).not.toContain("426.1㎡");
    expect(summaryHtmlSqm).toContain("41.5평");
    expect(summaryHtmlSqm).toContain("128.9평");

    // 4. mergeSubwayLinesFromSpots: keeps separate stations > 250m apart distinct (Line 2 vs Gyeongui-Jungang Sinchon)
    const stations = mergeSubwayLinesFromSpots(
      { name: "홍대입구역 2호선", distanceM: 327 },
      [
        { name: "신촌역 2호선", distanceM: 450, category: "subway" },
        { name: "신촌역 경의중앙선", distanceM: 820, category: "subway" },
      ]
    );
    const sinchonEntries = stations.filter((s) => s.baseName === "신촌역");
    expect(sinchonEntries).toHaveLength(2);
    expect(sinchonEntries.some((s) => s.formattedName === "신촌역(2호선·경의중앙선)")).toBe(false);

    // 5. deepScrubBlindImPayloadForPublic: strips exterior photos & avoids tenant-name sector bleed into statutory use
    const blindScrubbed = deepScrubBlindImPayloadForPublic(
      {
        disclosurePolicy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
        address: "서울특별시 마포구 동교동 189-6",
        buildingName: "더파크빌딩",
        primaryPhotoUrl: "https://cdn.example.com/facade.jpg",
        photos: [{ url: "https://cdn.example.com/facade.jpg", caption: "건물 외관" }],
        photos_v2: [{ url: "https://cdn.example.com/facade2.jpg", caption: "전면" }],
        rentRoll: [
          { floor: "1F", tenantName: "스튜디오 알파", use: "2종근생", status: "occupied", depositManwon: 5000, monthlyRentManwon: 400 },
          { floor: "2F", tenantName: "마음쉼표 의원", use: "1종근생", status: "occupied", depositManwon: 3000, monthlyRentManwon: 300 },
        ],
      },
      "bldg-blind-strip",
      STRICT_BLIND_IM_DISCLOSURE_POLICY
    );
    expect(blindScrubbed.primaryPhotoUrl).toBeUndefined();
    expect(blindScrubbed.photos).toEqual([]);
    expect(blindScrubbed.photos_v2).toEqual([]);
    expect(blindScrubbed.rentRoll[0].use).toBe("2종근생");
    expect(blindScrubbed.rentRoll[1].use).toBe("1종근생");
    expect(JSON.stringify(blindScrubbed.rentRoll)).not.toMatch(/스튜디오|의원/);

    // 6. buildDeterministicImPointsFallback: zero rent-free tautology + flags expired lease dates
    const ptsInput = {
      address: "서울특별시 마포구 동교동 189-6",
      title: "홍대입구역 경의선 숲길 공원 정면 공원 레벨 진출입 빌딩",
      askingPriceManwon: 770000,
      depositManwon: 22000,
      monthlyRentManwon: 1817,
      gfaSqm: 426.11,
      landAreaSqm: 137.2,
      zoning: "제2종일반주거지역",
      nearestStation: "홍대입구역 도보 4분",
      rentRollSummary: "2F 월 309만(연 1개월 렌트프리, 만기 2025.06) / 3F 월 400만(만기 2028.05)",
    };
    const ptsOut = buildDeterministicImPointsFallback(
      ptsInput as never,
      buildAuthoritativeImFactSheet(ptsInput as never)
    );
    const ptsText = JSON.stringify(ptsOut);
    expect(ptsText).not.toContain("무상임대 조건을 반영하면 렌트프리 반영 시");
    expect(ptsText).toContain("만기");
    expect(ptsText).toContain("갱신");
  });

  it("13) 3-LLM CONDITIONAL_GO closure: blind PPTX Slide 3 photo strip, blind PDF notice parity, FAR bar scaling, 3-line Hongdae & memo selling points", () => {
    // 1. Blind PPTX disclosure strips building.right.photoUrl & building.photos and sets isBlind=true
    const blindDeckData: Record<string, any> = {
      cover: { title: "더파크빌딩", coverImageUrl: "https://cdn.example.com/cover.jpg" },
      building: {
        left: { rows: [["소재지", "서울특별시 마포구 동교동 189-6"], ["건물명", "더파크빌딩"]] },
        photoUrl: "https://cdn.example.com/ext.jpg",
        photos: [{ url: "https://cdn.example.com/ext2.jpg" }],
        right: { photoUrl: "https://cdn.example.com/right-ext.jpg", photoCaption: "외관" },
      },
      rentRoll: {
        tableHead: ["층", "임차인", "용도", "임대면적(㎡)", "보증금", "월임대료", "관리비", "월합계", "만기일", "비고"],
        tableRows: [
          ["B1 B101호", "그랑핸드", "1종근생", "77.24", "11,000", "772", "50", "822", "2027.01.19", "(합산)"],
          ["B2 B201호", "그랑핸드", "1종근생", "88.61", "-", "-", "-", "-", "2027.01.19", "B1에 금액합산"],
          ["1F 101호", "그랑핸드", "2종근생", "65.96", "3,000", "315", "23", "338", "2026.08.08", ""],
          ["2F 201호", "의원", "1종근생", "78.96", "3,000", "309", "23", "332", "2027.01.19", ""],
          ["3F 301호", "미용실", "2종근생", "57.67", "2,000", "231", "10", "241", "2027.10.05", ""],
          ["4F 401호", "스튜디오", "2종근생", "57.67", "3,000", "190", "17.5", "207.5", "2026.12.01", ""],
        ],
      },
      land: { overviewRows: [["면적", "137.20㎡ (41.5평)"]], buildingCoverageRatio: 59.81, floorAreaRatio: 189.69 },
    };
    applyImDisclosurePolicyToDeck(
      blindDeckData,
      STRICT_BLIND_IM_DISCLOSURE_POLICY,
      { is_blind: true, address: "서울특별시 마포구 동교동 189-6" },
      { name: "더파크빌딩", address: "서울특별시 마포구 동교동 189-6" }
    );
    expect(blindDeckData.building.isBlind).toBe(true);
    expect(blindDeckData.building.photoUrl).toBeUndefined();
    expect(blindDeckData.building.photos).toBeUndefined();
    expect(blindDeckData.building.right.photoUrl).toBeUndefined();
    expect(blindDeckData.land.blindDensityLabel).toContain("건축물대장 기재값");
    expect(blindDeckData.rentRoll.summaryUnitCountLabel).toBe("6개 호실 · 5계약");

    // 2. Blind PDF Overview & Location slides drop placeholders & restore dong label
    const blindOverviewHtml = renderBuildingOverviewSlide(
      3,
      "OVERVIEW",
      "물건 개요",
      { isBlind: true, left: { rows: [["소재지", "서울특별시 마포구 동교동"]] } },
      "IM-B",
      ""
    );
    expect(blindOverviewHtml).toContain("외관 사진 · 도면 비공개");
    expect(blindOverviewHtml).not.toContain("현장 외관 이미지");

    const blindLocHtml = renderLocationSlide(
      4,
      "LOCATION",
      "입지 정보",
      { isBlind: true, right: { rows: [["소재지", "서울특별시 마포구 동교동"]], locationGrades: [] } },
      "IM-B",
      ""
    );
    expect(blindLocHtml).toContain("동교동 일대 교통 · 접근성 안내");
    expect(blindLocHtml).not.toContain("위치 개념도");
    expect(blindLocHtml).toContain("역세권 실측 도보 동선");

    // 3. Detailed PDF Land slide scales FAR bar against ordinance cap 200% (~95%), 2 decimals, no '실측'
    const landHtml = renderLandSlide(
      5,
      "LAND",
      "토지 정보",
      {
        ssot: { bcr_pct: 59.81, far_pct: 189.69 },
        ordinanceReference: { referenceLabel: "조례 기준 60% / 200% (서울시 도시계획조례)", bcrMax: 60, farMax: 200 },
        landUseConfirm: { otherLaws: "토지거래계약에관한허가구역" },
      },
      "IM-DET",
      ""
    );
    expect(landHtml).toContain("건축물대장 현황");
    expect(landHtml).not.toContain("건축물대장 실측");
    expect(landHtml).toContain("59.81% / 상한 60%");
    expect(landHtml).toContain("189.69% / 상한 200%");
    expect(landHtml).toContain("width:95%");
    expect(landHtml).toContain("비주택(근린생활시설 등)");

    // 4. computeLocationFourGrades counts 3-line transfer across split Hongdae entries & grades narrow road '양호'
    const splitHongdae = mergeSubwayLinesFromSpots(
      { name: "홍대입구역 경의중앙선", distanceM: 327 },
      [
        { name: "홍대입구역 공항철도", distanceM: 340, category: "subway" },
        { name: "홍대입구역 2호선", distanceM: 587, category: "subway" },
      ],
      [],
      []
    );
    const grades = computeLocationFourGrades({
      mergedStations: splitHongdae,
      roadSummaryShort: "와우산로37길(세로한면(가))",
      foodCount: 644,
      cafeCount: 264,
      convCount: 38,
      aptHouseholds: 39,
    });
    const transitGrade = grades.find((g) => g.key === "transit");
    expect(transitGrade?.grade).toBe("양호");
    expect(transitGrade?.basis).toContain("3개 노선 환승역");
    const commGrade = grades.find((g) => g.key === "commercial");
    expect(commGrade?.basis).not.toContain("39세대");

    // 5. Highlights preserve memoHighlights (경의선 숲길 · 공원 레벨), fix Highlight 02 title, flag expired + near-term
    const ptsWithMemo = {
      address: "서울특별시 마포구 동교동 189-6",
      title: "마포구 동교동 근린생활시설",
      posture: "income",
      askingPriceManwon: 770000,
      totalDepositManwon: 22000,
      totalRentManwon: 1817,
      gfaSqm: 426.11,
      landAreaSqm: 137.2,
      zoning: "제2종일반주거지역",
      nearbyStationText: "홍대입구역 도보 4분",
      rentRollSummary:
        "1F 월세 315만 만기 2026-08-08 / 2F 월세 309만 연 1개월 렌트프리 만기 2027-01-19 / 3F 월세 231만 만기 2027-10-05 / 4F 월세 190만 만기 2026-12-01 / B1 월세 772만 만기 2027-01-19",
      memoHighlights:
        "1. 홍대 경의선 숲길 공원을 정면으로 접한 전층 근린생활시설 빌딩\n2. 공부상 지하1~2층이 공원 레벨에서는 지상 1층·지하 1층으로 직접 진출입",
    };
    const fb = buildDeterministicImPointsFallback(
      ptsWithMemo as never,
      buildAuthoritativeImFactSheet(ptsWithMemo as never)
    );
    expect(fb[0]!.body).toContain("경의선 숲길 공원");
    expect(fb[0]!.body).toContain("지상 1층");
    expect(fb[1]!.title).toContain("보증금 승계");
    expect(fb[1]!.title).not.toContain("무상임대 반영");
    expect(fb[1]!.body).toContain("2.91%");
    expect(fb[1]!.body).toContain("2.87%");
    expect(fb[2]!.title).toContain("만기 경과 2건");
    expect(fb[2]!.title).toContain("단기 만기 2건");
    expect(fb[2]!.body).toContain("87%");

    // 6. Blind highlight prose rounds exact '도보 4분 거리' -> '도보 5분 이내' (Web IM + PPTX)
    const blindWalkScrubbed = deepScrubBlindImPayloadForPublic(
      {
        disclosurePolicy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
        address: "서울특별시 마포구 동교동 189-6",
        heroCard: {
          highlights: [
            { headline: "경의선 숲길 정면", brief: "홍대입구역 경의중앙선 도보 4분 거리에 위치합니다." },
          ],
        },
      },
      "bldg-walk-round",
      STRICT_BLIND_IM_DISCLOSURE_POLICY
    );
    expect(blindWalkScrubbed.heroCard.highlights[0].brief).toContain("도보 5분 이내");
    expect(blindWalkScrubbed.heroCard.highlights[0].brief).not.toContain("도보 4분");

    // 7. Compact split station legend prevents PDF Page 4 ellipsis clipping (POI walk ×1.3 detour SSOT)
    const compactPois = selectLocationPois([
      { name: "홍대입구역 경의중앙선", lat: 37.557, lng: 126.925, distanceM: 327, category: "subway" },
      { name: "홍대입구역 공항철도", lat: 37.5572, lng: 126.9252, distanceM: 340, category: "subway" },
      { name: "홍대입구역 2호선", lat: 37.5578, lng: 126.924, distanceM: 587, category: "subway" },
    ]);
    expect(compactPois[0]?.label).toBe("홍대입구역(경의중앙·공항) 도보 6분 · 2호선 10분");

    // 8. buildVacancyCompact reports both expired & imminent 30-day leases on Slide 2 KPI
    const nowKst = new Date(Date.now() + 9 * 3600_000);
    const fmtYmd = (offsetDays: number) =>
      new Date(nowKst.getTime() + offsetDays * 86400_000).toISOString().slice(0, 10);
    const kpiVacancy = buildVacancyCompact([
      { floor: "1F", status: "occupied", expiry_date: fmtYmd(-100), area_sqm: 60 },
      { floor: "4F", status: "occupied", expiry_date: fmtYmd(-20), area_sqm: 50 },
      { floor: "2F", status: "occupied", expiry_date: fmtYmd(15), area_sqm: 70 },
      { floor: "B1", status: "occupied", expiry_date: fmtYmd(20), area_sqm: 77 },
      { floor: "B2", status: "merged_contract", expiry_date: fmtYmd(20), area_sqm: 88, note: "B1에 금액합산" },
      { floor: "3F", status: "occupied", expiry_date: fmtYmd(280), area_sqm: 57 },
    ]);
    expect(kpiVacancy).toBe("공실 없음 (만기 경과 2건 · 단기 만기 2건)");

    // 9. PPTX Slide 4 formatPoiLegendLabel keeps '2호선 7분' intact without clipping to '· 2'
    const fittedLegend = formatPoiLegendLabel("홍대입구역(경의중앙·공항) 도보 4분 · 2호선 7분", 2.5, 10.5, 9.8);
    expect(fittedLegend.text).toContain("2호선 7분");
    expect(fittedLegend.text).not.toMatch(/·\s*2$/);

    // 10. CRE_LEXICON_REPLACEMENTS keeps single term '렌트프리' without '(무상임대)' duplication
    let lexOut = "2F 연 1개월 렌트프리 반영 시 2.87%";
    for (const [re, rep] of CRE_LEXICON_REPLACEMENTS) {
      lexOut = lexOut.replace(re, rep);
    }
    expect(lexOut).toBe("2F 연 1개월 렌트프리 반영 시 2.87%");
    expect(lexOut).not.toContain("렌트프리(무상임대)");
  });

  it("13) 3-LLM GO sign-off regressions: blind PPTX Slide 4 zero overlap, Slide 3 label parity, metadata, blind landmark scrub & expiry split", () => {
    // 1. Blind landmark generalization vs Detailed preservation
    const ptsWithPark = {
      address: "서울특별시 마포구 동교동 189-6",
      title: "마포구 동교동 근린생활시설",
      posture: "income",
      askingPriceManwon: 770000,
      totalDepositManwon: 22000,
      totalRentManwon: 1817,
      gfaSqm: 426.11,
      landAreaSqm: 137.2,
      zoning: "제2종일반주거지역",
      nearbyStationText: "홍대입구역 경의중앙선 도보 4분",
      rentRollSummary:
        "1F 월세 315만 만기 2026-08-08 / 2F 월세 309만 연 1개월 렌트프리 만기 2027-01-19 / 3F 월세 231만 만기 2027-10-05 / 4F 월세 190만 만기 2026-12-01 / B1 월세 772만 만기 2027-01-19",
      memoHighlights:
        "1. 홍대 경의선 숲길 공원을 정면으로 접한 전층 근린생활시설 빌딩\n2. 공부상 지하1~2층이 공원 레벨에서는 지상 1층·지하 1층으로 직접 진출입",
    };
    const fbDetailed = buildDeterministicImPointsFallback(
      ptsWithPark as never,
      buildAuthoritativeImFactSheet(ptsWithPark as never)
    );
    expect(fbDetailed[0]!.title).not.toContain("경의중앙선");
    expect(fbDetailed[0]!.body).toContain("경의선 숲길 공원");
    expect(fbDetailed[0]!.body).not.toMatch(/홍대입구역\s+경의중앙선/);
    expect(fbDetailed[2]!.body).toMatch(/만기 경과 2건\(약 \d+%\)/);
    expect(fbDetailed[2]!.body).toMatch(/30일 내 만기 도래 2건\(약 \d+%\)/);
    expect(fbDetailed[2]!.body).toContain("합계 월세의 약 87%");

    const blindScrubbedPark = deepScrubBlindImPayloadForPublic(
      {
        disclosurePolicy: STRICT_BLIND_IM_DISCLOSURE_POLICY,
        address: "서울특별시 마포구 동교동 189-6",
        sections: [
          {
            id: "02_summary",
            data: {
              investmentPoints: [
                `${fbDetailed[0]!.title} — ${fbDetailed[0]!.body}`,
              ],
            },
          },
        ],
      },
      "bldg-park-blind",
      STRICT_BLIND_IM_DISCLOSURE_POLICY
    );
    expect(blindScrubbedPark.sections[0].data.investmentPoints[0]).not.toContain("경의선 숲길");
    expect(blindScrubbedPark.sections[0].data.investmentPoints[0]).toContain("공원 인접");

    // 2. Disclosure policy clears building.right.callouts and sets building.isBlind=true
    const mockDeck: any = {
      cover: { title: "마포구 동교동 근생빌딩", address: "서울특별시 마포구 동교동 189-6" },
      building: {
        left: { rows: [["소재지", "서울특별시 마포구 동교동 189-6"]] },
        right: { callouts: [{ kind: "brass", title: "핵심 요약 포인트", body: "• 수익 안정성: ...\n• 투자 매력: 만기 경과 2건" }] },
      },
      summary: {
        leadSentence: "요약",
        metrics: [],
        keyPoints: ["경의선 숲길 공원 정면 빌딩"],
      },
      location: { right: { rows: [["소재지", "서울특별시 마포구 동교동 189-6"]], locationGrades: [] } },
      land: { overviewRows: [] },
    };
    applyImDisclosurePolicyToDeck(mockDeck, STRICT_BLIND_IM_DISCLOSURE_POLICY, undefined, {});
    expect(mockDeck.building.isBlind).toBe(true);
    expect(mockDeck.building.right.callouts).toEqual([]);
    expect(mockDeck.summary.keyPoints[0]).not.toContain("경의선 숲길");

    // 3. Static source guards for a06-diagram !hasDrawnLeftMap and pptx-renderer metadata
    const a06Src = readFileSync(
      path.join(process.cwd(), "src/domain/building/mobile-im/pptx/archetypes/a06-diagram.ts"),
      "utf8"
    );
    expect(a06Src).toContain("} else if (!hasDrawnLeftMap) {");

    const rendererSrc = readFileSync(
      path.join(process.cwd(), "src/domain/building/mobile-im/pptx/pptx-renderer.ts"),
      "utf8"
    );
    expect(rendererSrc).toContain("pres.subject = '상업용 부동산 매각 투자설명서';");
  });
});
