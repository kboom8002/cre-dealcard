/**
 * @vitest-environment jsdom
 *
 * Regression suite for ChatGPT Live Click-Through Audit P03 (24 Findings: F-01 ~ F-24 + F-28)
 */

import fs from "node:fs";
import path from "node:path";
import React from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { deriveSecondaryParcelPnu } from "@/lib/external/vworld-pnu-centroid";
import { parseFloorLeasesFromMemo } from "@/lib/rent-roll/memo-rent-roll-parser";
import { normalizeTextParsedRentRoll } from "@/lib/rentroll/text-parse-normalize";
import { mapTextParsedFloorLeasesToRentRollRows } from "@/lib/rent-roll/floor-lease-mapper";
import { computeRentFreeEffectiveYieldSummary } from "@/lib/rent-roll/summarize-contracts";
import { computeRentFreeEffectiveYield } from "@/domain/building/mobile-im/yield-set";
import { ensureMemoLeaseConstraintsInPoints } from "@/lib/deal-card/memo-pairing";
import { rewriteDealCardBlindPlaceholders } from "@/ai/prompts/broker-deal-card";
import { STRICT_BLIND_IM_DISCLOSURE_POLICY } from "@/domain/building/mobile-im/disclosure-policy";
import { deepScrubBlindImPayloadForPublic } from "@/lib/im-lite/deep-blind-ssr-scrubber";
import { mapPlotsToMonthlyCharts } from "@/domain/magazine/v11/v11-ensemble-runner";
import { MonthlyGlassStatCard } from "@/components/magazine/MonthlyGlassStatCard";
import { WorkspaceBottomNav } from "@/components/workspace/WorkspaceBottomNav";
import { KakaoBubblePreview } from "@/components/broker/deal-card/KakaoBubblePreview";
import { NewsletterPreviewCard } from "@/app/(broker)/broker/magazine-editor/_components/NewsletterPreviewCard";
import { ContextualMarketTrendsDrawer } from "@/components/workspace/ContextualMarketTrendsDrawer";

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
}

describe("ChatGPT P03 Live Click-Through Audit — 24 Findings Regression Gate", () => {
  it("F-01: tokenless IM OG image returns static neutral asset and API route guards token with no-store", () => {
    const imPageSrc = readRepoFile("src/app/(public)/im-lite/[buildingId]/page.tsx");
    expect(imPageSrc).toContain("/og-default.png?v=3");

    const ogApiSrc = readRepoFile("src/app/api/og/deal/[id]/route.tsx");
    expect(ogApiSrc).toContain('if (type === "im")');
    expect(ogApiSrc).toContain("await verifyShareLinkToken({ token: shareToken, buildingId: id })");
    expect(ogApiSrc).toContain("no-store");
  });

  it("F-02 & F-07: derives secondary parcel PNU, fixes multi-parcel jibun regex, and preserves proper building name", () => {
    expect(deriveSecondaryParcelPnu("1144012200103720015", "합정동 372-16")).toBe(
      "1144012200103720016",
    );

    const a27Src = readRepoFile(
      "src/domain/building/mobile-im/pptx/archetypes/a27-land-use-plan.ts",
    );
    expect(a27Src).not.toContain("replace(/^.*?(\\d+(?:-\\d+)?(?:번지)?)$/, '$1')");

    const fromDcSrc = readRepoFile(
      "src/app/api/broker/workspace/im/from-dealcard/route.ts",
    );
    expect(fromDcSrc).toContain("properBuildingName");
    expect(fromDcSrc).toContain("deriveSecondaryParcelPnu");
  });

  it("F-03, F-04, F-05, F-06, F-08: restores Memo A leases (tenant/jeonse/rent-free/vacancy) with exact 1.60% / 1.53% / 1억 9,200만 원 math", () => {
    const memoA = [
      "마포구 합정동 372-15 외 1필지 한강코너빌딩",
      "매매가 128억 / 대지 122평 / 연면적 340평",
      "1층 투썸플레이스 보증금 2억 월세 750만",
      "2~3층 연세바른정형외과 보증금 1.5억 월세 850만(연 1개월 렌트프리)",
      "4층 디자인스튜디오 전세 4.5억",
      "5층 공실(입점 협의 중)",
    ].join("\n");

    const parsedMemo = parseFloorLeasesFromMemo(memoA);
    expect(parsedMemo.rows.length).toBeGreaterThanOrEqual(4);

    const row1 = parsedMemo.rows.find((r) => /1층|1F/.test(r.floor));
    const row23 = parsedMemo.rows.find((r) => /2F?\s*~\s*3F?/.test(r.floor));
    const row4 = parsedMemo.rows.find((r) => /4층|4F/.test(r.floor));
    const row5 = parsedMemo.rows.find((r) => /5층|5F/.test(r.floor));

    expect(row1?.depositManwon).toBe(20000);
    expect(row1?.monthlyRentManwon).toBe(750);
    expect(row23?.depositManwon).toBe(15000);
    expect(row23?.monthlyRentManwon).toBe(850);
    expect((row23 as any)?.rentFreeMonths).toBe(1);
    expect(row4?.status).toBe("jeonse");
    expect(row4?.depositManwon).toBe(45000);
    expect(row4?.monthlyRentManwon).toBe(0);
    expect(row5?.status).toBe("vacant");
    expect(String(row5?.note || "")).toContain("입점 협의 중");

    // Text parse normalization keeps 1st-class '전세'
    const normalized = normalizeTextParsedRentRoll({
      floorLeases: [
        {
          floor: "4F",
          tenant_name: "디자인스튜디오",
          deposit_manwon: 45000,
          rent_manwon: 0,
          lease_state: "전세",
          is_vacant: false,
        },
        {
          floor: "2~3F",
          tenant_name: "연세바른정형외과",
          deposit_manwon: 15000,
          rent_manwon: 850,
          lease_state: "임대중",
          is_vacant: false,
          note: "연 1개월 렌트프리",
        },
      ],
      monthlyRent: 850,
      totalDeposit: 60000,
      mgmtFeeTotal: 0,
      vacancyPct: 0,
    });
    expect(normalized.floorLeases[0]?.lease_state).toBe("전세");

    const mappedRows = mapTextParsedFloorLeasesToRentRollRows(normalized.floorLeases, "paste");
    const mapped4f = mappedRows.find((r) => r.floor === "4F");
    const mapped23f = mappedRows.find((r) => /2\s*~\s*3/.test(r.floor));
    expect(mapped4f?.status).toBe("jeonse");
    expect(mapped4f?.monthlyRentInputState).toBe("entered");
    expect(mapped23f?.rentFreeMonthsPerYear).toBe(1);

    // Yield summary: asking 128억 (1,280,000만), deposit 8억 (80,000만), net equity 120억 (1,200,000만)
    // nominal annual = (750 + 850) * 12 = 19,200만 (1억 9,200만 원) -> 1.60%
    // effective annual = 19,200 - 850 = 18,350만 -> 1.53%
    const summary = computeRentFreeEffectiveYieldSummary(
      [
        { floor: "1F", status: "occupied", depositManwon: 20000, monthlyRentManwon: 750 },
        {
          floor: "2~3F",
          status: "occupied",
          depositManwon: 15000,
          monthlyRentManwon: 850,
          rentFreeMonthsPerYear: 1,
        },
        { floor: "4F", status: "jeonse", depositManwon: 45000, monthlyRentManwon: 0 },
        { floor: "5F", status: "vacant", depositManwon: 0, monthlyRentManwon: 0 },
      ],
      1_280_000,
      80_000,
    );
    expect(summary.hasRentFree).toBe(true);
    expect(summary.nominalAnnualRentManwon).toBe(19_200);
    expect(summary.effectiveAnnualRentManwon).toBe(18_350);
    expect(summary.nominalYieldPct).toBe(1.6);
    expect(summary.effectiveYieldPct).toBe(1.53);

    const viewerYield = computeRentFreeEffectiveYield({
      floorLeases: [
        { floor: "1F", rent_manwon: 750, deposit_manwon: 20000, lease_state: "임대중" },
        {
          floor: "2~3F",
          rent_manwon: 850,
          deposit_manwon: 15000,
          lease_state: "임대중",
          rentFreeMonthsPerYear: 1,
        },
        { floor: "4F", rent_manwon: 0, deposit_manwon: 45000, lease_state: "전세" },
      ],
      askingPriceKrw: 12_800_000_000,
      depositKrw: 800_000_000,
      nominalAnnualRentKrw: 192_000_000,
    });
    expect(viewerYield.nominalYieldNetOfDeposit).toBe(1.6);
    expect(viewerYield.effectiveYieldNetOfDeposit).toBe(1.53);

    // F-06 & F-24: Constitution §2 labels, exact manwon formatting, zero '(X축=연도)', zero guarantee hype
    const a23Src = readRepoFile(
      "src/domain/building/mobile-im/pptx/archetypes/a23-yield-formula.ts",
    );
    expect(a23Src).not.toContain("매매가 대비 단순 수익률");
    expect(a23Src).not.toContain("(X축=연도)");
    expect(a23Src).not.toContain("하방 경직성을 동시에 확보");

    const ledgerSrc = readRepoFile(
      "src/domain/building/mobile-im/pptx/builders/summary-ledger-builder.ts",
    );
    expect(ledgerSrc).not.toContain("(manwon / 10_000).toFixed(1)");

    const rrBuilderSrc = readRepoFile(
      "src/domain/building/mobile-im/pptx/binder/rent-roll-table-builder.ts",
    );
    expect(rrBuilderSrc).toContain("(?:\\s*[~,\\-–]\\s*\\d{1,2})?");

    const qgStoreSrc = readRepoFile("src/lib/im-lite/quick-generate-store.ts");
    expect(qgStoreSrc).not.toContain("${idx + 1}01호");
    expect(qgStoreSrc).not.toContain("structure: '철근콘크리트구조'");
  });

  it("F-09 & F-21: guards memo vs register conflicts, suppresses dev-site swap warning, and cleans dealcard points", () => {
    const fromDcSrc = readRepoFile(
      "src/app/api/broker/workspace/im/from-dealcard/route.ts",
    );
    expect(fromDcSrc).toContain("hasZoningConflict");
    expect(fromDcSrc).toContain("hasUsageConflict");
    expect(fromDcSrc).toContain("ledgerConflictCandidate");

    const editorPanelsSrc = readRepoFile(
      "src/app/(broker)/broker/w/im/_components/ImEditorPanels.tsx",
    );
    expect(editorPanelsSrc).toContain("im-ledger-conflict-banner");
    expect(editorPanelsSrc).toContain('normalizedPosture !== "development"');

    const card4Src = readRepoFile(
      "src/lib/im-lite/quick-generate/card4-and-markdown-builder.ts",
    );
    expect(card4Src).not.toContain("structure: '철근콘크리트구조'");

    const leasePts = ensureMemoLeaseConstraintsInPoints(
      "1층 보증금 2억 월 750 / 2~3층 연 1개월 렌트프리 / 4층 전세 4.5억",
      ["5층 신규 임대 시 수익 개선", "임대차 구성 안정적", "코너 입지 우수"],
    );
    const joinedPts = leasePts.join(" ");
    expect(joinedPts).toContain("전세");
    expect(joinedPts).toMatch(/무상임대|렌트프리/);

    const stripped = rewriteDealCardBlindPlaceholders("매매 80억대 / 코너 / 관계자");
    expect(stripped).not.toContain("관계자");
  });

  it("F-10: BOK rate comparison chart never leaks bar-width percentage (71.43%) as base rate", () => {
    const charts = mapPlotsToMonthlyCharts(
      [
        {
          id: "bok-rate-spread",
          title: { text: "기업 대출금리와 한국은행 기준금리", claims: [] },
          caption: { text: "조달 금리 수준 비교", claims: [] },
          series: [
            {
              label: "금리 비교",
              unit: "%",
              points: ["기업 신규대출", "동월 기준금리", "최신 기준금리"],
              values: [4.55, 3.0, 3.25],
              displayValues: ["4.55%", "3.00%", "3.25%"],
              isProvisional: [false, false, false],
              axisCeiling: 6,
            },
          ],
          isProvisional: false,
          authorityLabel: "한국은행 ECOS",
          asOfLabel: "2026-11",
        } as any,
      ],
      "gbd",
    );
    expect(charts[0]?.series[2]?.secondaryValue).toBeUndefined();

    const html = renderToStaticMarkup(
      <MonthlyGlassStatCard
        index={1}
        chart={{
          ...charts[0]!,
          // Simulate legacy DB row polluted with width ratio 71.43 in secondaryValue
          series: [
            { label: "기업 신규대출", primaryValue: 4.55, displayPrimary: "4.55%", secondaryValue: 100 },
            { label: "동월 기준금리", primaryValue: 3.0, displayPrimary: "3.00%", secondaryValue: 65.93 },
            { label: "최신 기준금리", primaryValue: 3.25, displayPrimary: "3.25%", secondaryValue: 71.43 },
          ],
        }}
      />,
    );
    expect(html).toContain("4.55%");
    expect(html).toContain("3.25%");
    expect(html).not.toContain("71.43%");
  });

  it("F-11, F-22, F-23: enforces contiguous settled_30d window, n<5 range-only rule, comma %, and 거래 없음", () => {
    const engineSrc = readRepoFile("src/domain/trends/analysis-engine.ts");
    expect(engineSrc).toContain("addDaysYmd(anchorYmd, -59)");
    expect(engineSrc).toContain("addDaysYmd(anchorYmd, -29)");
    expect(engineSrc).toContain("toLocaleString(\"ko-KR\", { minimumFractionDigits: 1, maximumFractionDigits: 1 })");

    const snapSrc = readRepoFile("src/domain/trends/unified-market-snapshot.ts");
    expect(snapSrc).toContain("-59");
    expect(snapSrc).toContain("-29");

    const drawerSrc = readRepoFile("src/components/workspace/ContextualMarketTrendsDrawer.tsx");
    expect(drawerSrc).not.toContain("확정 거래 0건");
    expect(drawerSrc).toContain("거래 없음");
  });

  it("F-12, F-13, F-14, F-15, F-16, F-17, F-18, F-20, F-28: drawer expansion, single mobile CTA, 21px full labels, parity, and outlinks", () => {
    // F-12 & F-28: in-drawer expand toggle, no route-leaving link, inbox drawer wired
    const drawerSrc = readRepoFile("src/components/workspace/ContextualMarketTrendsDrawer.tsx");
    expect(drawerSrc).toContain("trends-drawer-expand-btn");
    expect(drawerSrc).not.toContain('href={fullTrendsHref}');

    const inboxSrc = readRepoFile("src/app/(broker)/broker/w/inbox/page.tsx");
    expect(inboxSrc).toContain("ContextualMarketTrendsDrawer");
    expect(inboxSrc).toContain("inbox-open-trends-drawer-btn");

    // F-13: unified step label & hidden duplicate mobile inline primary CTA
    const nlPanelSrc = readRepoFile(
      "src/app/(broker)/broker/magazine-editor/_components/NewsletterContentStepPanel.tsx",
    );
    expect(nlPanelSrc).toContain("hidden lg:inline-flex");
    expect(nlPanelSrc).toContain("다음: 공유 준비");

    // F-14: full canonical labels in WorkspaceBottomNav without truncate
    const navHtml = renderToStaticMarkup(<WorkspaceBottomNav activeTabId="magazine" />);
    expect(navHtml).toContain("부동산뉴스");
    expect(navHtml).toContain("딜카드");
    expect(navHtml).toContain("제안서(IM)");
    expect(navHtml).toContain("고객 소통");
    expect(navHtml).not.toContain("truncate");

    // F-15: dong-only blind policy bands exact areas and writes natural tenant phrase
    const scrubbed = deepScrubBlindImPayloadForPublic(
      {
        blindName: "한강코너빌딩",
        areaSignal: "마포구 합정동",
        summary: "대지면적 403.31㎡(122평), 4층 디자인스튜디오 입점",
        rentRoll: [{ floor: "4F", tenant: "디자인스튜디오", businessType: "업무" }],
      },
      "dba515af-ef65-4165-ba05-0eebab162c22",
      STRICT_BLIND_IM_DISCLOSURE_POLICY,
    );
    expect(JSON.stringify(scrubbed)).not.toContain("403.31");
    expect(JSON.stringify(scrubbed)).not.toContain("디자인스튜디오");
    expect(JSON.stringify(scrubbed)).toContain("임차인(상호 비공개)");

    // F-16: DealCard preview matches /dc heading and primary phone CTA
    const dcHtml = renderToStaticMarkup(
      <KakaoBubblePreview
        card4={{
          headline: "합정역 도보 4분 임대형 빌딩",
          region: "마포구 합정동",
          priceBand: "120억대",
          assetType: "근린생활시설",
          points: ["전세 포함", "일부 무상임대", "코너 입지"],
          brokerPhone: "02-555-0101",
          brokerName: "윤서연",
          brokerOffice: "서연기업부동산중개",
        }}
      />,
    );
    expect(dcHtml).toContain("핵심 투자 포인트");
    expect(dcHtml).toContain("전화로 물어보기");

    // F-17: IM preview matches mobile-im-viewer assumption row & empty-photo slide 08 title
    const imPrevSrc = readRepoFile("src/app/(broker)/broker/w/im/_components/ImPreviewPane.tsx");
    expect(imPrevSrc).toContain("대출 60% 가정 시 필요 자금");
    expect(imPrevSrc).toContain("렌트프리 반영 시");
    const imTypesSrc = readRepoFile(
      "src/app/(broker)/broker/w/im/_components/im-workspace-types.ts",
    );
    expect(imTypesSrc).toContain('"현장 실사 안내"');

    // F-18: NewsletterPreviewCard renders outlinkHeadlines & matching CTA footer
    const nlHtml = renderToStaticMarkup(
      <NewsletterPreviewCard
        previewLifecycle="live_draft"
        activeUnitId={null}
        onFocusEditorUnit={() => {}}
        yearMonthLabel="2026년 12월 28일"
        marketTemp={null}
        headline="가로수길 편집숍 자리, 임차인 찾는다"
        brokerName="윤서연"
        brokerOffice="서연기업부동산중개"
        brokerPhone="02-555-0101"
        cadence="daily"
        monthlyRegion="gbd"
        monthlyCharts={[]}
        formattedPreviewBriefing="• 강남권 핵심 상권 동향"
        unitIssues={[]}
        selectedDeals={[]}
        dealComments={{}}
        isSectionEnabled={() => true}
        outlinkHeadlines={[
          {
            title: "가로수길 공실 추이 점검",
            publisher: "한국경제",
            url: "https://www.hankyung.com/article/202612280001",
            publishedAtYmd: "2026-12-28",
          },
        ]}
      />,
    );
    expect(nlHtml).toContain("함께 볼 주요 언론 보도");
    expect(nlHtml).toContain("한국경제");
    expect(nlHtml).toContain("부동산뉴스 받아보기");
    expect(nlHtml).toContain("전화 문의");

    // F-20: zero unconditional VAT suffix
    const bldgBinderSrc = readRepoFile(
      "src/domain/building/mobile-im/pptx/binder/building-standard-specs-binder.ts",
    );
    expect(bldgBinderSrc).not.toContain("value: `${askStr} (VAT 별도)`");

    // Smoke-check Drawer renders cleanly without Link
    const drawerClosed = renderToStaticMarkup(
      <ContextualMarketTrendsDrawer
        open={false}
        onClose={() => {}}
        workspace="inbox"
      />,
    );
    expect(drawerClosed).toBe("");
  });
});
