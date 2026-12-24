// @vitest-environment jsdom
import React, { act } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { ImPreviewPane } from "@/app/(broker)/broker/w/im/_components/ImPreviewPane";
import { ImSlideVisualCard } from "@/app/(broker)/broker/w/im/_components/ImSlideVisualCard";
import { InboxListColumn } from "@/app/(broker)/broker/w/inbox/_components/InboxListColumn";
import { InboxEditorColumn } from "@/app/(broker)/broker/w/inbox/_components/InboxEditorColumn";
import { mergeBuildingTitleEntry } from "@/lib/inbox/inbox-query";
import { NewsletterPreviewCard } from "@/app/(broker)/broker/magazine-editor/_components/NewsletterPreviewCard";
import { NewsletterHistoryStepPanel } from "@/app/(broker)/broker/magazine-editor/_components/NewsletterHistoryStepPanel";
import { BrokerHome4Doors } from "@/app/(broker)/broker/_components/BrokerHome4Doors";
import { Card4ConfirmCard } from "@/components/broker/deal-card/Card4ConfirmCard";
import { UndoToastProvider } from "@/components/workspace/UndoConfirmToast";
import type { ImListItem } from "@/app/(broker)/broker/w/im/_components/im-workspace-types";
import type { InboxThreadItem } from "@/app/(broker)/broker/w/inbox/_components/inbox-types";
import type { Card4Data } from "@/lib/deal-card/card4-schema";
import type { AggregatedBrokerHomeData } from "@/domain/broker/home-aggregated";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => "/broker",
  useSearchParams: () => new URLSearchParams(),
}));

describe("Phase 2 Wave 4 UI/UX Co-Evolution Regressions", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it("[UX-IM] never leaks '설명을 입력해 주세요' into published preview or slides when highlights are empty", async () => {
    const item: ImListItem = {
      id: "im-wave4-1",
      buildingId: "11111111-2222-4333-8444-555555555555",
      title: "동교동 근생 빌딩",
      address: "서울 마포구 동교동 189-6",
      askingPriceManwon: 770000,
      grossYieldPct: 1.49,
      status: "published",
      versionLabel: "발행됨",
      updatedAt: "2026-12-09T12:17:00.000Z",
    };
    const onFocus = vi.fn();

    await act(async () => {
      root.render(
        <ImPreviewPane
          currentItem={item}
          previewLifecycle="published_clean"
          previewTab="mobile"
          isGenerating={false}
          isProvisioningSheet={false}
          onFocusEditorUnit={onFocus}
          onQuickGenerate={vi.fn()}
          onOpenFullscreen={vi.fn()}
          cleanCoverTitle="동교동 근생 빌딩"
          address="서울 마포구 동교동 189-6"
          askingPriceManwon={770000}
          calculatedYield={1.49}
          postureKoreanLabel="임대수익용"
          photoEntries={[]}
          axiosHighlights={[
            { tone: "amber", headline: "", brief: "" },
            { tone: "sky", headline: "핵심 장점 2", brief: "" },
            { tone: "mint", headline: "", brief: "" },
          ]}
          postitStyles={{
            amber: { bg: "#FFFBEB", border: "#FDE68A", badgeBg: "#FEF3C7", badgeText: "#92400E", label: "핵심" },
            sky: { bg: "#F0F9FF", border: "#BAE6FD", badgeBg: "#E0F2FE", badgeText: "#075985", label: "수익" },
            mint: { bg: "#ECFDF5", border: "#A7F3D0", badgeBg: "#D1FAE5", badgeText: "#065F46", label: "가치" },
          }}
          gfaSqm="426"
          completionDate="2015-05-01"
          landAreaSqm="230"
          zoning="일반상업지역"
          rentRoll={[]}
          totalDepositManwon={22000}
          totalRentManwon={1817}
          brokerageName="크리딜중개"
          brokerName="홍길동"
          brokerPhone="010-1234-5678"
          handoverNote=""
          activeSlideFilter="all"
          onChangeSlideFilter={vi.fn()}
          basicImSlides={[]}
          renderSlideCard={() => null}
        />,
      );
    });

    expect(container.textContent).not.toContain("설명을 입력해 주세요");
    expect(container.querySelector('[data-testid="im-preview-axios-item-0"]')).toBeNull();
    expect(container.querySelector('[data-testid="im-preview-axios-item-1"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="im-preview-axios-item-2"]')).toBeNull();

    // All empty -> broker prompt shown instead of poison text
    await act(async () => {
      root.render(
        <ImPreviewPane
          currentItem={item}
          previewLifecycle="published_clean"
          previewTab="mobile"
          isGenerating={false}
          isProvisioningSheet={false}
          onFocusEditorUnit={onFocus}
          onQuickGenerate={vi.fn()}
          onOpenFullscreen={vi.fn()}
          cleanCoverTitle="동교동 근생 빌딩"
          address="서울 마포구 동교동 189-6"
          askingPriceManwon={770000}
          calculatedYield={1.49}
          postureKoreanLabel="임대수익용"
          photoEntries={[]}
          axiosHighlights={[
            { tone: "amber", headline: "", brief: "" },
            { tone: "sky", headline: "", brief: "" },
            { tone: "mint", headline: "", brief: "" },
          ]}
          postitStyles={{
            amber: { bg: "#FFFBEB", border: "#FDE68A", badgeBg: "#FEF3C7", badgeText: "#92400E", label: "핵심" },
            sky: { bg: "#F0F9FF", border: "#BAE6FD", badgeBg: "#E0F2FE", badgeText: "#075985", label: "수익" },
            mint: { bg: "#ECFDF5", border: "#A7F3D0", badgeBg: "#D1FAE5", badgeText: "#065F46", label: "가치" },
          }}
          gfaSqm="426"
          completionDate="2015-05-01"
          landAreaSqm="230"
          zoning="일반상업지역"
          rentRoll={[]}
          totalDepositManwon={22000}
          totalRentManwon={1817}
          brokerageName="크리딜중개"
          brokerName="홍길동"
          brokerPhone="010-1234-5678"
          handoverNote=""
          activeSlideFilter="all"
          onChangeSlideFilter={vi.fn()}
          basicImSlides={[]}
          renderSlideCard={() => null}
        />,
      );
    });

    expect(container.textContent).not.toContain("설명을 입력해 주세요");
    expect(container.textContent).not.toContain("핵심 장점이 비어 있어");
    const emptyNotice = container.querySelector('[data-testid="im-preview-empty-highlights-notice"]');
    expect(emptyNotice).toBeNull();

    await act(async () => {
      root.render(
        <ImSlideVisualCard
          slide={{
            id: "02",
            no: "02",
            title: "핵심 장점",
            summary: "핵심 장점",
            metric: "임대수익률 연 1.49%",
            unitId: "im-unit-highlights",
          }}
          totalSlides={9}
          onFocusUnit={onFocus}
          postureKoreanLabel="임대수익용"
          axiosHighlights={[
            { tone: "amber", headline: "", brief: "" },
            { tone: "sky", headline: "", brief: "" },
            { tone: "mint", headline: "", brief: "" },
          ]}
          rentRoll={[]}
          photoEntries={[]}
          zoning="일반상업지역"
          gfaSqm="426"
          totalRentManwon={1817}
          brokerageName="크리딜중개"
        />,
      );
    });
    expect(container.textContent).not.toContain("핵심 장점 미입력");
    expect(container.textContent).toContain("연면적 426㎡");
  });

  it("[UX-INBOX] hides zero-count hot chip, preserves real building title over '매물', and shows explicit target + edition banner", async () => {
    // 1. mergeBuildingTitleEntry never overwrites real workspace title with generic '매물'
    const titleMap = new Map<string, string>();
    mergeBuildingTitleEntry(titleMap, ["bld-uuid-1"], "서교동 합정 코너 근생");
    mergeBuildingTitleEntry(titleMap, ["bld-uuid-1"], "매물");
    expect(titleMap.get("bld-uuid-1")).toBe("서교동 합정 코너 근생");

    const baseThread: InboxThreadItem = {
      id: "gate-subin-1",
      clientName: "정수빈 원장",
      clientPhone: "010-2222-3333",
      clientEmail: "subin@example.com",
      clientGrade: "일반",
      buildingTitle: "서교동 합정 코너 근생",
      buildingId: "bld-uuid-1",
      latestEvent: "상세 IM 요청",
      gateStatus: "pending",
      updatedAt: "2026-12-09T09:00:00.000Z",
      openCount: 0,
      isRead: false,
      status: "pending_gate",
      shareToken: "",
      events: [],
      budget: "",
      preferredRegion: "",
    };

    await act(async () => {
      root.render(
        <InboxListColumn
          threads={[baseThread]}
          filteredThreads={[baseThread]}
          pendingCount={1}
          firstPendingThread={baseThread}
          activeThread={baseThread}
          activeFilter="registered"
          searchQuery=""
          viewMode="simple"
          busyAction={null}
          hotOnly={false}
          onToggleHotOnly={vi.fn()}
          onFilterChange={vi.fn()}
          onSearchChange={vi.fn()}
          onViewModeChange={vi.fn()}
          onSelectThread={vi.fn()}
          onOpenNewClientModal={vi.fn()}
          onOpenBulkImportModal={vi.fn()}
          editionContext={{ id: "ed-12", label: "2026년 12월 1주차 주간호" }}
          onClearEditionContext={vi.fn()}
        />,
      );
    });

    expect(container.querySelector('[data-testid="inbox-hot-only-chip"]')).toBeNull();
    const edBanner = container.querySelector('[data-testid="inbox-newsletter-edition-banner"]');
    expect(edBanner?.textContent).toContain("2026년 12월 1주차 주간호 열람 고객");

    await act(async () => {
      root.render(
        <InboxEditorColumn
          hasAnyThreads={true}
          activeThread={baseThread}
          busyAction={null}
          inlineActionError={null}
          kakaoHeadline=""
          kakaoBrief=""
          onKakaoHeadlineChange={vi.fn()}
          onKakaoBriefChange={vi.fn()}
          onApproveAndSendIm={vi.fn()}
          onRejectRequest={vi.fn()}
          onArchiveThread={vi.fn()}
        />,
      );
    });

    const targetBox = container.querySelector('[data-testid="inbox-pending-gate-target"]');
    expect(targetBox?.textContent).toContain("정수빈 원장");
    expect(targetBox?.textContent).toContain("서교동 합정 코너 근생");
    expect(container.querySelector('[data-testid="approve-gate-primary-btn"]')?.textContent).toContain(
      "승인하고 고객에게 제안서 열어주기",
    );
  });

  it("[UX-NL] labels draft previews with reference date and no-schedule notice (never '발행') and wires Step 4 edition handoff to Inbox", async () => {
    await act(async () => {
      root.render(
        <NewsletterPreviewCard
          previewLifecycle="live_draft"
          activeUnitId={null}
          onFocusEditorUnit={vi.fn()}
          yearMonthLabel="2026년 12월 1주차 주간호"
          issueDate="2026-12-10"
          publishedAt={null}
          marketTemp={null}
          headline="이번 주 빌딩 시장 동향"
          brokerName="홍길동 대표"
          brokerOffice="크리딜"
          brokerPhone="010-0000-0000"
          cadence="weekly"
          monthlyRegion="gbd"
          monthlyCharts={[]}
          formattedPreviewBriefing=""
          unitIssues={[]}
          selectedDeals={[]}
          dealComments={{}}
          isSectionEnabled={() => true}
        />,
      );
    });

    expect(container.textContent).toContain("기준일");
    expect(container.textContent).toContain("예약 없음");
    expect(container.textContent).not.toContain("발행 ·");
    expect(container.textContent).toContain("부동산뉴스");

    await act(async () => {
      root.render(
        <NewsletterHistoryStepPanel
          historyReceipts={[]}
          historyDistributions={[]}
          historyLoading={false}
          historyError={null}
          cancellingSchedule={false}
          onRefreshHistory={vi.fn()}
          onCancelSchedule={vi.fn()}
          insightsTab="subscribers"
          onChangeInsightsTab={vi.fn()}
          brokerSlug="hong"
          brokerName="홍길동"
          sendDisabled={false}
          issueDateStr="2026-12-10"
          editionId="ed-weekly-49"
          editionLabel="2026년 12월 1주차 주간호"
          headline="이번 주 빌딩 시장 동향"
          deals={[{ id: "bld-1", title: "동교동 근생" }]}
        />,
      );
    });

    const handoffHref =
      container.querySelector('[data-testid="newsletter-handoff-inbox-link"]')?.getAttribute("href") || "";
    expect(handoffHref).toContain("/broker/w/inbox?filter=newsletter");
    expect(handoffHref).toContain("editionId=ed-weekly-49");
    expect(handoffHref).toContain("editionLabel=");
  });

  it("[UX-HOME & UX-DC] shows unclipped home approval banner, removes pill badge, and uses bg-white + honest blind copy in Card4ConfirmCard", async () => {
    const homeData: AggregatedBrokerHomeData = {
      profile: {
        displayName: "홍길동",
        photoUrl: null,
        role: "broker",
      },
      resumeItem: {
        id: "bld-1",
        title: "동교동 근생 빌딩",
        timeAgo: "어제",
        href: "/broker/w/im?buildingId=bld-1",
        statusText: "발행됨",
      },
      doors: {
        magazine: {
          id: "magazine",
          title: "부동산뉴스",
          subtitle: "일간·주간·월간 고객 소식지",
          href: "/broker/w/newsletter",
          icon: "📰",
          badge: { count: 8, label: "보유 8건", href: "/broker/w/newsletter", highlight: true },
          shortcutNumber: 1,
        },
        dealcards: {
          id: "dealcards",
          title: "딜카드",
          subtitle: "30초 만들기 · 카톡으로 보내기",
          href: "/broker/w/dealcards",
          icon: "📄",
          badge: { count: 23, label: "보유 23건", href: "/broker/w/dealcards", highlight: true },
          shortcutNumber: 2,
        },
        im: {
          id: "im",
          title: "제안서(IM)",
          subtitle: "3분 완성 · PDF·PPT로 받기",
          href: "/broker/w/im",
          icon: "📊",
          badge: { count: 21, label: "보유 21건", href: "/broker/w/im", highlight: true },
          shortcutNumber: 3,
        },
        inbox: {
          id: "inbox",
          title: "고객 소통",
          subtitle: "내 자료 본 고객 · 자료 요청",
          href: "/broker/w/inbox",
          icon: "💬",
          badge: { count: 6, label: "상세자료 요청 6건", href: "/broker/w/inbox?filter=todo", highlight: true },
          shortcutNumber: 4,
        },
      },
    };

    await act(async () => {
      root.render(<BrokerHome4Doors data={homeData} />);
    });

    const pendingBanner = container.querySelector('[data-testid="home-pending-requests-banner"]');
    expect(pendingBanner?.textContent).toContain("자료 요청 6건 · 승인 대기");
    const resumeBar = container.querySelector('[data-testid="home-resume-bar"]');
    expect(resumeBar?.textContent).toContain("고객 공개 중");
    expect(resumeBar?.textContent).not.toContain("최근 공개본");
    expect(resumeBar?.textContent).toContain("다시 올리기");

    const card4: Card4Data = {
      headline: "역세권 코너 근생",
      posture: "income",
      region: "마포구 동교동",
      use: "근린생활시설",
      area: "연면적 약 120평대",
      priceBand: "70~80억",
      points: ["코너 입지", "만실 수익", "보행 유동 우수"],
      pointTones: ["amber", "sky", "mint"],
      provenance: { points: ["broker", "broker", "broker"] },
      card4_version: 1,
    };

    await act(async () => {
      root.render(
        <UndoToastProvider>
          <Card4ConfirmCard card4={card4} memoText="" onChange={vi.fn()} />
        </UndoToastProvider>,
      );
    });

    const postitCard = container.querySelector('[data-testid="card4-postit-card-0"]');
    expect(postitCard?.className).toContain("bg-white");
    expect(container.textContent).not.toContain("절대 안 나가요");
  });
});
