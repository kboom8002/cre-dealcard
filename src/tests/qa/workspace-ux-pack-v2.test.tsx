// @vitest-environment jsdom
import React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import {
  FRONTIER_PROVIDERS,
  WORKSPACE_UX_V2_SURFACE_IDS,
  WORKSPACE_UX_V2_SURFACES_6,
  auditEgressPack,
  buildFixtureWorkspaceUxRawReplies,
  buildSyntheticWorkspaceUxV2GroundingCatalog,
  buildWorkspaceUxEvidenceBundleMarkdown,
  buildWorkspaceUxSpecialistPrompt,
  compileWorkspaceUxCouncilReport,
  computeWorkspaceSurfacePpgtSummary,
} from "@/lib/qa/frontier-council";
import { mergeAddedDealId } from "@/app/(broker)/broker/magazine-editor/_hooks/useNewsletterStudioDraftState";
import { InboxListColumn } from "@/app/(broker)/broker/w/inbox/_components/InboxListColumn";
import type { InboxThreadItem } from "@/app/(broker)/broker/w/inbox/_components/inbox-types";
import { InAppBrowserBanner } from "@/components/public/InAppBrowserBanner";
import { DealSlotAssigner } from "@/components/magazine-editor/DealSlotAssigner";
import { PreSendConfirmationSheet } from "@/components/broker/deal-card/PreSendConfirmationSheet";
import { RentRollGrid } from "@/components/workspace/RentRollGrid";
import { MagazinePublishChecklist } from "@/components/magazine-editor/MagazinePublishChecklist";
import { SendListSummaryBar } from "@/components/broker/studio/SendListSummaryBar";
import { ImBottomActionBar } from "@/app/(broker)/broker/w/im/_components/ImBottomActionBar";
import { ImSlideVisualCard } from "@/app/(broker)/broker/w/im/_components/ImSlideVisualCard";
import { mapBuildingRowsToAssignableDeals } from "@/app/(broker)/broker/magazine-editor/_components/magazine-workspace-types";

describe("Phase 2-B Pack v2 (Edge + Interactive Flow + Buyer Recipient) & Wave 7 Guardrails", () => {
  it("builds 6-surface Pack v2 catalog and 3 specialist prompts passing CC-05 egress and sealed holdout isolation", () => {
    const catalog = buildSyntheticWorkspaceUxV2GroundingCatalog();
    expect(catalog.map((c) => c.surfaceId)).toEqual([...WORKSPACE_UX_V2_SURFACE_IDS]);

    const packId = "packv2-20261210-t100000";
    const buildStamp = "cre-ux-v2-test";
    const bundleMd = buildWorkspaceUxEvidenceBundleMarkdown({
      packId,
      buildStamp,
      generatedAtIso: "2026-12-10T10:00:00.000Z",
      captureMode: "synthetic_fallback",
      catalog,
    });

    expect(bundleMd).not.toContain("BRK-UX-06");
    expect(bundleMd).not.toContain("BRK-UX-10");
    expect(bundleMd).toContain("V2-EDGE-ZERO");
    expect(bundleMd).toContain("V2-EDGE-XLARGE");
    expect(bundleMd).toContain("V2-BUYER-RECIPIENT");
    expect(bundleMd).toContain("375×660 인앱");

    const filesToAudit: Array<{ where: string; text: string }> = [
      { where: "workspace-ux-evidence-bundle.md", text: bundleMd },
    ];
    for (const prov of FRONTIER_PROVIDERS) {
      const prompt = buildWorkspaceUxSpecialistPrompt(prov, { packId, buildStamp, catalog });
      for (const sid of WORKSPACE_UX_V2_SURFACE_IDS) {
        expect(prompt).toContain(sid);
      }
      expect(prompt).not.toContain("BRK-UX-06");
      expect(prompt).not.toContain("BRK-UX-10");
      filesToAudit.push({ where: `prompt-${prov}.md`, text: prompt });
    }

    const egress = auditEgressPack(filesToAudit, { allowDemoSeedUuids: true });
    expect(egress.hits).toEqual([]);
    expect(egress.passed).toBe(true);
  });

  it("wires real R1 telemetry (clippedButtons, lowContrast, httpErrors, loginWall, chromeActionCount) into PPGT R2", () => {
    const catalog = buildSyntheticWorkspaceUxV2GroundingCatalog();
    const xlargeSpec = WORKSPACE_UX_V2_SURFACES_6.find((s) => s.surfaceId === "V2-EDGE-XLARGE")!;
    const cleanEntry = catalog.find((c) => c.surfaceId === "V2-EDGE-XLARGE")!;

    const cleanSummary = computeWorkspaceSurfacePpgtSummary({
      spec: xlargeSpec,
      desktop: cleanEntry.desktop,
      mobile: cleanEntry.mobile,
    });

    const degradedSummary = computeWorkspaceSurfacePpgtSummary({
      spec: xlargeSpec,
      desktop: {
        ...cleanEntry.desktop,
        clippedButtonsCount: 2,
        lowContrastCount: 2,
        httpErrorCount: 1,
      },
      mobile: cleanEntry.mobile,
    });

    expect(degradedSummary.meanR2Overall).toBeLessThan(cleanSummary.meanR2Overall);

    const listHeavyNoSplit = computeWorkspaceSurfacePpgtSummary({
      spec: xlargeSpec,
      desktop: {
        ...cleanEntry.desktop,
        aboveFoldActionCount: 48,
        chromeActionCount: undefined,
      },
      mobile: cleanEntry.mobile,
    });
    const listHeavyWithChromeSplit = computeWorkspaceSurfacePpgtSummary({
      spec: xlargeSpec,
      desktop: {
        ...cleanEntry.desktop,
        aboveFoldActionCount: 48,
        chromeActionCount: 12,
      },
      mobile: cleanEntry.mobile,
    });
    expect(listHeavyWithChromeSplit.meanR2Overall).toBeGreaterThanOrEqual(
      listHeavyNoSplit.meanR2Overall,
    );

    const buyerSpec = WORKSPACE_UX_V2_SURFACES_6.find((s) => s.surfaceId === "V2-BUYER-RECIPIENT")!;
    const buyerEntry = catalog.find((c) => c.surfaceId === "V2-BUYER-RECIPIENT")!;
    const walledBuyer = computeWorkspaceSurfacePpgtSummary({
      spec: buyerSpec,
      desktop: buyerEntry.desktop,
      mobile: {
        ...buyerEntry.mobile,
        blockingModalOrLoginWallDetected: true,
      },
    });
    expect(walledBuyer.meanR2Overall).toBeLessThan(buyerEntry.ppgtSummary.meanR2Overall);
  });

  it("compiles Pack v2 3-specialist consensus report and enforces CC-02 span grounding on V2-* surfaces", () => {
    const catalog = buildSyntheticWorkspaceUxV2GroundingCatalog();
    const rawReplies = buildFixtureWorkspaceUxRawReplies(catalog, "cre-ux-v2-test");
    const claudeObj = JSON.parse(rawReplies.claude);
    claudeObj.redPenPins.push({
      surfaceId: "V2-BUYER-RECIPIENT",
      targetAnchor: "V2-BUYER-RECIPIENT:ghost",
      reasonCode: "jargon_broker_microcopy",
      severity: "major",
      governanceScope: "auto_patchable",
      actionKind: "REWRITE_COPY",
      originalText: "존재하지않는환각수신버튼스팬",
      suggestedText: "상세 요청",
      note: "CC-02 환각 기각 검증",
    });
    rawReplies.claude = JSON.stringify(claudeObj);

    const report = compileWorkspaceUxCouncilReport({
      rawReplies,
      catalog,
      packId: "packv2-test-report",
      buildStamp: "cre-ux-v2-test",
    });

    expect(report.surfaceCards).toHaveLength(6);
    expect(report.rejectedPins).toHaveLength(1);
    expect(report.rejectedPins[0]?.reason).toBe("ungrounded_dom_span_cc02");
    expect(report.autoPatchQueue.length).toBeGreaterThanOrEqual(3);
  });

  it("requests explicit replacement without evicting tail when mergeAddedDealId hits maxFeatured cap and renders Inbox building/edition context banners", async () => {
    const deals = [
      { id: "d1", buildingId: "b1", title: "매물1" },
      { id: "d2", buildingId: "b2", title: "매물2" },
      { id: "d3", buildingId: "b3", title: "매물3" },
      { id: "d4", buildingId: "b4", title: "매물4" },
    ];
    const notFull = mergeAddedDealId(["d1", "d2"], "b3", deals, 3);
    expect(notFull.requiresReplacement).toBe(false);
    expect(notFull.evictedId).toBeNull();
    expect(notFull.nextIds).toEqual(["d1", "d2", "d3"]);

    const full = mergeAddedDealId(["d1", "d2", "d3"], "b4", deals, 3);
    expect(full.requiresReplacement).toBe(true);
    expect(full.candidateDealId).toBe("d4");
    expect(full.addedId).toBeNull();
    expect(full.evictedId).toBeNull();
    expect(full.nextIds).toEqual(["d1", "d2", "d3"]);

    const sampleThread: InboxThreadItem = {
      id: "t-1",
      clientName: "이정민 이사",
      clientPhone: "010-1234-5678",
      clientGrade: "VIP",
      buildingTitle: "쌍림·장충권역 근생빌딩",
      buildingId: "bld-99",
      latestEvent: "IM 요청",
      updatedAt: "2026-12-09T03:00:00.000Z",
      openCount: 1,
      isRead: false,
      status: "pending_gate",
      shareToken: "tok",
      events: [],
      budget: "",
      preferredRegion: "",
    };

    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <InboxListColumn
          threads={[sampleThread]}
          filteredThreads={[sampleThread]}
          pendingCount={1}
          firstPendingThread={sampleThread}
          activeThread={sampleThread}
          activeFilter="newsletter"
          searchQuery=""
          viewMode="simple"
          busyAction={null}
          onFilterChange={vi.fn()}
          onSearchChange={vi.fn()}
          onViewModeChange={vi.fn()}
          onSelectThread={vi.fn()}
          onOpenNewClientModal={vi.fn()}
          onOpenBulkImportModal={vi.fn()}
          buildingContext={{ id: "bld-99", label: "쌍림·장충권역 근생빌딩", count: 2 }}
          onClearBuildingContext={vi.fn()}
          editionContext={{
            id: "ed-49",
            label: "2026년 12월 1주차 주간호",
            fallbackToSubscribers: true,
          }}
          onClearEditionContext={vi.fn()}
        />,
      );
    });

    expect(
      container.querySelector('[data-testid="inbox-building-context-banner"]')?.textContent,
    ).toContain("쌍림·장충권역 근생빌딩 문의 고객 2명");
    expect(
      container.querySelector('[data-testid="inbox-newsletter-edition-banner"]')?.textContent,
    ).toContain("이 호수의 연락처 열람 기록이 아직 없어 전체 구독 고객을 표시합니다");

    await act(async () => {
      root.unmount();
    });
  });

  it("enforces Pack v2 Wave 1 UI guardrails (compact InAppBrowserBanner, 6-deal cap, 4-cell PreSend summary, RentRollGrid status select)", async () => {
    const container = document.createElement("div");
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <div>
          <InAppBrowserBanner forceShowForTest compactCollapsible />
          <DealSlotAssigner
            deals={[
              {
                id: "d1",
                title: "당산동5가 근생 빌딩 (근생, 95억)",
                address: "영등포구 당산동4가",
                price: "100~120억",
                yield: "3.8%",
                photoUrl: null,
              },
              {
                id: "d7",
                title: "역삼동 코너 빌딩 58억",
                address: "강남구 역삼동",
                price: "가격 협의",
                yield: "-",
                photoUrl: null,
              },
            ]}
            selectedDealIds={["d1", "d2", "d3", "d4", "d5", "d6"]}
            onToggleDeal={vi.fn()}
          />
          <PreSendConfirmationSheet
            isOpen={true}
            onClose={vi.fn()}
            dealId="11111111-2222-4333-8444-555555555555"
            isSaved={true}
            onFlushSave={vi.fn(async () => true)}
            card4={{
              card4_version: 1,
              headline: "역세권 대로변 임대차 승계 근생",
              posture: "income",
              region: "마포구 동교동",
              use: "근린생활시설",
              area: "",
              priceBand: "70~80억",
              points: ["역세권 도보 3분 코너", "우량 임차인 장기계약", "안정적 임대수익 구조"],
              provenance: { points: ["broker", "broker", "broker"] },
            }}
          />
          <RentRollGrid
            askingPriceManwon={770000}
            rows={[
              {
                id: "r1",
                floor: "2F",
                unit: "201호",
                use: "사무실",
                depositManwon: 5000,
                monthlyRentManwon: 400,
                maintenanceManwon: 30,
                leaseExpiry: "27.12",
                status: "occupied",
              },
            ]}
            onChange={vi.fn()}
          />
        </div>,
      );
    });

    const compactBanner = container.querySelector('[data-testid="inapp-webview-banner"]');
    expect(compactBanner?.tagName).toBe("DETAILS");
    expect(compactBanner?.textContent).toContain("저장·전화가 안 되면 다른 브라우저로 열기");

    const assigner = container.querySelector('[data-testid="deal-slot-assigner"]');
    expect(assigner?.textContent).toContain("선택됨 6건 (최대 6건)");
    expect(assigner?.textContent).not.toContain("(근생, 95억)");
    expect(assigner?.textContent).not.toContain("58억");
    const seventhCheckbox = container.querySelector('#deal-checkbox-d7') as HTMLInputElement;
    expect(seventhCheckbox?.disabled).toBe(true);

    const sheet = container.querySelector('[data-testid="presend-confirmation-sheet"]');
    expect(sheet?.textContent).toContain("— (미입력)");
    expect(sheet?.textContent).toContain("1. 역세권 도보 3분 코너");
    expect(sheet?.textContent).toContain("돌아가 면적 채우기");

    const statusSelect = container.querySelector(
      '[data-testid="rentroll-status-select-0"]',
    ) as HTMLSelectElement;
    expect(statusSelect?.tagName).toBe("SELECT");
    expect(statusSelect?.value).toBe("occupied");

    await act(async () => {
      root.unmount();
    });
  });

  it("enforces Pack v2 Wave 2 guardrails (semantic aboveFoldActionGroups lifts false FloorRisk, 0-subscriber web-only readiness, collapsed PPTX export drawer)", async () => {
    const catalog = buildSyntheticWorkspaceUxV2GroundingCatalog();
    const imDeckSpec = WORKSPACE_UX_V2_SURFACES_6.find((s) => s.surfaceId === "V2-FLOW-IM-DECK")!;
    const imDeckEntry = catalog.find((c) => c.surfaceId === "V2-FLOW-IM-DECK")!;

    const withoutGroups = computeWorkspaceSurfacePpgtSummary({
      spec: imDeckSpec,
      desktop: {
        ...imDeckEntry.desktop,
        aboveFoldActionCount: 28,
        chromeActionCount: 28,
        aboveFoldActionGroups: undefined,
      },
      mobile: imDeckEntry.mobile,
    });
    expect(withoutGroups.anyFloorRisk).toBe(true);

    const withSemanticGroups = computeWorkspaceSurfacePpgtSummary({
      spec: imDeckSpec,
      desktop: {
        ...imDeckEntry.desktop,
        aboveFoldActionCount: 28,
        chromeActionCount: 28,
        aboveFoldActionGroups: 7,
      },
      mobile: {
        ...imDeckEntry.mobile,
        aboveFoldActionGroups: 5,
      },
    });
    expect(withSemanticGroups.anyFloorRisk).toBe(false);
    expect(withSemanticGroups.meanR2Overall).toBeGreaterThanOrEqual(4.6);

    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <div>
          <MagazinePublishChecklist
            headline=""
            emptyHeadlineMessage="1단계에서 표지 제목을 입력하면 공개 웹 링크만 발행할 수 있어요 (구독자 0명 · 자동 발송 없음)"
          />
          <SendListSummaryBar
            targetSegment="all"
            onChangeTargetSegment={vi.fn()}
            totalSubscriberCount={0}
          />
          <ImBottomActionBar
            activeEditorTab="rentroll"
            previewTab="pptx"
            isGenerating={false}
            isProvisioningSheet={false}
            isDownloadingPptx={false}
            previewLifecycle="published_clean"
            generateButtonLabel="고객 화면 다시 반영"
            onQuickGenerate={vi.fn()}
            onDownloadPptx={vi.fn()}
            onOpenStudio={vi.fn()}
          />
        </div>,
      );
    });

    expect(
      container.querySelector('[data-testid="magazine-publish-checklist"]')?.textContent,
    ).toContain("공개 웹 링크만 발행할 수 있어요 (구독자 0명 · 자동 발송 없음)");
    expect(
      container.querySelector('[data-testid="send-list-summary-bar"]')?.textContent,
    ).toContain("수신 구독자 없음 (웹 링크·카톡 공유)");
    const exportDetails = container.querySelector(
      '[data-testid="im-export-disclosure"]',
    ) as HTMLDetailsElement;
    expect(exportDetails?.open).toBe(false);

    await act(async () => {
      root.unmount();
    });
  });

  it("enforces Pack v2 Wave 3 P0 fixes (deduplicates Split-Brain IM/DealCard pairs & dong mismatches, and renders all 3 Rent-Roll rows + 6/9면 counter on ImSlideVisualCard)", async () => {
    const dedupedDeals = mapBuildingRowsToAssignableDeals([
      {
        id: "im-daeheung",
        title: "대흥동 신축부지",
        address: "마포구 대흥동",
        price_band: "70~80억",
        main_purpose: "근린생활시설",
      },
      {
        id: "dc-daeheung",
        title: "서원역 상업지역 정방형 코너 신축부지",
        address: "서울특별시 마포구 대흥동 인근",
        price_band: "70~80억",
        main_purpose: "근린생활시설",
        cap_rate: 0.6,
      },
      {
        id: "stale-dong-mismatch",
        title: "심곡동 동아빌딩",
        address: "마포구 서교동",
        price_band: "60~70억",
        main_purpose: "근린생활시설",
      },
    ]);
    expect(dedupedDeals).toHaveLength(2);
    expect(dedupedDeals[0]?.title).toBe("서원역 상업지역 정방형 코너 신축부지");
    expect(dedupedDeals[1]?.title).not.toContain("심곡동");
    expect(dedupedDeals[1]?.title).not.toContain("동아빌딩");

    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <ImSlideVisualCard
          slide={{
            id: "06",
            no: "05",
            unitId: "im-unit-rentroll",
            title: "층별 임대차 현황",
            summary: "보증금 합계 1억 3,000만 원",
            metric: "월 임대수익 940만 원",
          }}
          totalSlides={9}
          onFocusUnit={vi.fn()}
          postureKoreanLabel="임대수익"
          axiosHighlights={[]}
          rentRoll={[
            {
              id: "r1",
              floor: "1F",
              unit: "101호",
              use: "브런치카페",
              depositManwon: 5000,
              monthlyRentManwon: 380,
              maintenanceManwon: 35,
              leaseExpiry: "27.05",
              status: "occupied",
            },
            {
              id: "r2",
              floor: "2F",
              unit: "201호",
              use: "소아청소년과의원",
              depositManwon: 4000,
              monthlyRentManwon: 290,
              maintenanceManwon: 30,
              leaseExpiry: "27.05",
              status: "occupied",
            },
            {
              id: "r3",
              floor: "3F",
              unit: "301호",
              use: "치과의원",
              depositManwon: 4000,
              monthlyRentManwon: 270,
              maintenanceManwon: 30,
              leaseExpiry: "27.05",
              status: "occupied",
            },
          ]}
          photoEntries={[]}
          zoning="일반상업지역"
          gfaSqm="1088.6"
          totalRentManwon={940}
          brokerageName="테스트중개법인"
        />,
      );
    });

    const slideCard = container.querySelector('[data-testid="im-slide-preview-06"]');
    expect(slideCard?.textContent).toContain("6 / 9면");
    expect(slideCard?.textContent).not.toContain("05 · 층별 임대차 현황");
    expect(slideCard?.textContent).toContain("층별 임대차 현황");
    expect(slideCard?.textContent).toContain("1F · 브런치카페");
    expect(slideCard?.textContent).toContain("2F · 소아청소년과의원");
    expect(slideCard?.textContent).toContain("3F · 치과의원");
    expect(slideCard?.textContent).toContain("4,000/270만");

    await act(async () => {
      root.unmount();
    });
  });

  it("enforces Pack v2 Wave 4 Graduation Polish (land_dev 평당가 in newsletter picker, selected deals pinned to top, and 억·만 annual rent formatting)", async () => {
    const mappedDeals = mapBuildingRowsToAssignableDeals([
      {
        id: "income-1",
        title: "당산역 환승권 코너 근생",
        address: "영등포구 당산동4가",
        price_band: "100~120억",
        main_purpose: "근린생활시설",
        cap_rate: 3.1,
      },
      {
        id: "land-1",
        title: "서원역 상업지역 정방형 코너 신축부지",
        address: "마포구 대흥동",
        price_band: "70~80억",
        land_area_pyeong: 100,
        main_purpose: "근린생활시설",
        cap_rate: 0.6,
      },
    ]);
    expect(mappedDeals).toHaveLength(2);
    expect(mappedDeals[1]?.isLandDev).toBe(true);
    expect(mappedDeals[1]?.yield).toBe("-");
    expect(mappedDeals[1]?.landPricePerPyeongLabel).toContain("대지 평당 약 7,500만 원");

    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <div>
          <DealSlotAssigner
            deals={mappedDeals}
            selectedDealIds={["land-1"]}
            onToggleDeal={vi.fn()}
          />
          <RentRollGrid
            rows={[
              {
                id: "rr-1",
                floor: "1F",
                unit: "101호",
                use: "카페",
                depositManwon: 13000,
                monthlyRentManwon: 940,
                maintenanceManwon: 95,
                leaseExpiry: "27.05",
                status: "occupied",
              },
            ]}
            onChange={vi.fn()}
            askingPriceManwon={770000}
          />
        </div>,
      );
    });

    const items = container.querySelectorAll('[data-testid^="deal-slot-item-"]');
    expect(items[0]?.getAttribute("data-testid")).toBe("deal-slot-item-land-1");
    expect(container.textContent).toContain("선택됨 1건 (최대 6건)");
    expect(container.textContent).toContain("대지 평당 약 7,500만 원");
    expect(container.textContent).not.toContain("0.6%");
    expect(container.textContent).toContain("연간 총 임대수익 1억 1,280만 원");

    await act(async () => {
      root.unmount();
    });
  });
});
