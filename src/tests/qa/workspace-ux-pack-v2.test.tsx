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

  it("reports evictedId when mergeAddedDealId hits maxFeatured cap and renders Inbox building/edition context banners", async () => {
    const deals = [
      { id: "d1", buildingId: "b1", title: "매물1" },
      { id: "d2", buildingId: "b2", title: "매물2" },
      { id: "d3", buildingId: "b3", title: "매물3" },
      { id: "d4", buildingId: "b4", title: "매물4" },
    ];
    const notFull = mergeAddedDealId(["d1", "d2"], "b3", deals, 3);
    expect(notFull.evictedId).toBeNull();
    expect(notFull.nextIds).toEqual(["d1", "d2", "d3"]);

    const full = mergeAddedDealId(["d1", "d2", "d3"], "b4", deals, 3);
    expect(full.evictedId).toBe("d3");
    expect(full.nextIds).toEqual(["d4", "d1", "d2"]);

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
});
