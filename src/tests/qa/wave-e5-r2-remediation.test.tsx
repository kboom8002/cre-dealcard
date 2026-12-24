// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
    refresh: vi.fn(),
  }),
}));
import { validateBlindPoints } from "@/lib/deal-card/blind-guard";
import { formatImPublicTitle } from "@/domain/building/mobile-im/disclosure-policy";
import { deepScrubBlindImPayloadForPublic } from "@/lib/im-lite/deep-blind-ssr-scrubber";
import { buildLiveTrendAnalyses } from "@/domain/trends/analysis-engine";
import { ContextualMarketTrendsDrawer } from "@/components/workspace/ContextualMarketTrendsDrawer";
import { InboxEditorColumn } from "@/app/(broker)/broker/w/inbox/_components/InboxEditorColumn";
import type { InboxThreadItem } from "@/app/(broker)/broker/w/inbox/_components/inbox-types";

describe("Wave E5 — Round 2 3-Frontier-LLM Consensus Remediation Suite", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("1. Blind Guard unlocks generic '일부 공실 빌딩' while strictly blocking proper building names ('청림빌딩')", () => {
    const genericRes = validateBlindPoints([
      "마포구 서교동 일부 공실 빌딩",
      "전세 3억5천 · 렌트프리 1개월",
      "연 수익률 1.33% (보증금 제외)",
    ]);
    expect(genericRes.isValid).toBe(true);
    expect(genericRes.violations).toHaveLength(0);

    const properNameRes = validateBlindPoints(["마포구 서교동 청림빌딩 급매"]);
    expect(properNameRes.isValid).toBe(false);
    expect(JSON.stringify(properNameRes.violations)).toContain("청림빌딩");
  });

  it("2. formatImPublicTitle preserves building names/lots by default (Option A-2) and masks them under opt-in hideAddressDetail/hideBuildingName", () => {
    expect(formatImPublicTitle("서울특별시 마포구 서교동 395-12 청림빌딩")).toBe(
      "서울특별시 마포구 서교동 395-12 청림빌딩",
    );
    expect(
      formatImPublicTitle("서울특별시 마포구 서교동 395-12 청림빌딩", {
        hideAddressDetail: true,
        hideBuildingName: true,
      }),
    ).toBe("서울특별시 마포구 서교동 빌딩");
    expect(
      formatImPublicTitle("마포구 서교동 청림빌딩", {
        hideAddressDetail: true,
        hideBuildingName: true,
      }),
    ).toBe("마포구 서교동 빌딩");
    expect(
      formatImPublicTitle("마포구 서교동 일부 공실 빌딩", {
        hideAddressDetail: true,
        hideBuildingName: true,
      }),
    ).toBe("마포구 서교동 일부 공실 빌딩");
    expect(
      formatImPublicTitle("마포구 서교동 청림빌딩", {
        hideAddressDetail: false,
        hideBuildingName: false,
      }),
    ).toContain("청림빌딩");
  });

  it("3. deepScrubBlindImPayloadForPublic scrubs proper building name ('청림빌딩') and cadastral parcel maps under dong-only disclosure", () => {
    const rawPayload = {
      id: "bld-test-1",
      title: "마포구 서교동 청림빌딩",
      fullName: "청림빌딩",
      blindName: "서교동 청림빌딩",
      buildingName: "청림빌딩",
      address: "서울특별시 마포구 서교동 395-12",
      pnu: "1144012000103950012",
      landAreaSqm: 435,
      gfaSqm: 1714.8,
      cadastralMapImage: "/api/public/map/cadastral?pnu=1144012000103950012",
      cadastralImageUrl: "https://example.com/cadastral-395-12.png",
      disclosurePolicy: {
        hideAddressDetail: true,
        hideTenantNames: true,
      },
      photos: [
        { url: "https://example.com/exterior.jpg", caption: "청림빌딩 외관", category: "exterior" },
        {
          url: "/api/public/map/cadastral?pnu=1144012000103950012",
          caption: "지적도",
          category: "cadastral",
        },
      ],
    };

    const scrubbed = deepScrubBlindImPayloadForPublic(rawPayload, "bld-test-1", {
      hideAddressDetail: true,
      hideTenantNames: true,
      hideBuildingName: true,
    });
    const serialized = JSON.stringify(scrubbed);

    expect(serialized).not.toContain("청림빌딩");
    expect(serialized).not.toContain("395-12");
    expect(serialized).not.toContain("1144012000103950012");
    expect(serialized).not.toContain("/api/public/map/cadastral");
    expect(serialized).not.toContain("cadastral-395-12.png");
    // Exact numeric areas remain intact for buyer investment underwriting (Policy A2)
    expect(scrubbed.landAreaSqm).toBe(435);
    expect(scrubbed.gfaSqm).toBe(1714.8);
  });

  it("4. Market Trends withholds 30-day statutory lag 0-count window ('신고 집계 중') instead of '-100.0% / 0원', and hides [넣기] on withheld cards", async () => {
    const analyses = buildLiveTrendAnalyses({
      regionKey: "mapo",
      windowMode: "rolling_30d",
      asOfIso: "2026-12-24T00:00:00.000Z",
      syntheticFallbackAllowed: false,
      transactionsOverride: [
        {
          id: "tx-prev-1",
          sigungu_code: "11440",
          transaction_date: "2026-11-10",
          transaction_price: 9_500_000_000,
          building_area: 1200,
          land_area: 360,
          building_type: "일반",
        },
        {
          id: "tx-prev-2",
          sigungu_code: "11440",
          transaction_date: "2026-11-15",
          transaction_price: 5_250_000_000,
          building_area: 820,
          land_area: 240,
          building_type: "일반",
        },
      ],
    });
    const txItem = analyses.find((a) => a.topicKey === "tx_concentration")!;
    expect(txItem.kpis[0].value).toBe("신고 집계 중");
    expect(txItem.kpis[0].deltaText).not.toContain("-100");
    expect(txItem.availabilityState).toBe("withheld");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          ok: true,
          compactFactSheet: {
            regionKey: "mapo",
            regionLabel: "마포·홍대",
            asOf: "2026-12-24",
            synthetic: false,
            items: [
              {
                topicKey: "tx_concentration",
                label: "최근 30일 실거래",
                headline: "마포·홍대 최근 30일 신고 집계 중 (확인 0건)",
                primaryMetric: "신고 집계 중",
                deltaText: "직전 30일 14건 · 1,475억 원",
                periodLabel: "최근 30일",
                asOf: "2026-12-24",
                factLine: "신고 기한 내 집계 중",
                availabilityState: "withheld",
              },
              {
                topicKey: "bok_rates",
                label: "기준·대출금리",
                headline: "기업대출 4.55%",
                primaryMetric: "4.55%",
                deltaText: "전월 대비 +0.06%p",
                periodLabel: "2026.10",
                asOf: "2026-10",
                factLine:
                  "마포·홍대 권역 적용 한국은행 기준금리 연 2.50%, 기업대출 연 4.55%(전월 대비 +0.06%p)입니다.",
                availabilityState: "ready",
              },
            ],
          },
        }),
      })),
    );

    render(
      <ContextualMarketTrendsDrawer
        open={true}
        onClose={vi.fn()}
        contextHintText="마포구 서교동"
        workspace="im"
        onInsertFact={vi.fn()}
      />,
    );

    const withheldBtn = await screen.findByTestId("trends-drawer-insert-tx_concentration");
    expect((withheldBtn as HTMLButtonElement).disabled).toBe(true);
    expect(withheldBtn.className).toContain("sr-only");

    const readyBtn = await screen.findByTestId("trends-drawer-insert-bok_rates");
    expect((readyBtn as HTMLButtonElement).disabled).toBe(false);
    expect(readyBtn.className).toContain("bg-[#EFF6FF]");
    expect(screen.getByText(/2026\.10 기준/)).toBeTruthy();
  });

  it("5. InboxEditorColumn renders pending gate primary CTA above client header and defers server approval during 10s grace window", () => {
    const onApproveAndSendIm = vi.fn();
    const pendingThread: InboxThreadItem = {
      id: "gate_test_1",
      gateRequestId: "test_1",
      status: "pending_gate",
      gateStatus: "pending",
      clientName: "김민준",
      clientCompany: "법인",
      clientPhone: "010-2222-3333",
      clientEmail: "",
      buildingId: "bld-1",
      buildingTitle: "마포구 서교동 근린생활시설",
      requestedDocLabel: "제안서(IM)",
      cleanMessage: "전세 포함 층별 렌트롤 요청드립니다.",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      lastActivityAt: new Date().toISOString(),
      lastViewedAt: "-",
      timeAgo: "방금",
      openCount: 0,
      totalReadSeconds: 0,
      newsletterSubscribed: false,
      events: [],
    } as unknown as InboxThreadItem;

    const { container } = render(
      <InboxEditorColumn
        activeThread={pendingThread}
        inlineActionError={null}
        busyAction={null}
        kakaoHeadline=""
        kakaoBrief=""
        onKakaoHeadlineChange={vi.fn()}
        onKakaoBriefChange={vi.fn()}
        onApproveAndSendIm={onApproveAndSendIm}
        onRejectRequest={vi.fn()}
        onArchiveThread={vi.fn()}
      />,
    );

    const gateCard = screen.getByTestId("inbox-pending-gate-card");
    const clientHeader = screen.getByTestId("inbox-editor-client-header");
    expect(
      Boolean(gateCard.compareDocumentPosition(clientHeader) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
    expect(container.querySelector('[data-testid="inbox-primary-action-banner"]')).toBeNull();

    const approveBtn = screen.getByTestId("approve-gate-primary-btn");
    expect(approveBtn.textContent).toContain("김민준 님 열람 승인");
    fireEvent.click(approveBtn);

    // Server approval is NOT fired during 10-second grace window; undo cancels cleanly
    expect(onApproveAndSendIm).not.toHaveBeenCalled();
    const graceBar = screen.getByTestId("approve-grace-bar");
    expect(graceBar).toBeTruthy();

    fireEvent.click(screen.getByTestId("approve-grace-undo-btn"));
    expect(onApproveAndSendIm).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="approve-grace-bar"]')).toBeNull();
  });
});
