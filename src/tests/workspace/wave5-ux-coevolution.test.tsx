// @vitest-environment jsdom
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { render, cleanup } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/broker/w/inbox",
  useSearchParams: () => new URLSearchParams(),
}));

import { WORKSPACE_IDENTITY } from "@/lib/ux/workspace-identity";
import { getAggregatedBrokerHomeData } from "@/domain/broker/home-aggregated";
import { BrokerHome4Doors } from "@/app/(broker)/broker/_components/BrokerHome4Doors";
import { DealCardListColumn } from "@/app/(broker)/broker/w/dealcards/_components/DealCardListColumn";
import { ImPreviewPane } from "@/app/(broker)/broker/w/im/_components/ImPreviewPane";
import { ImBottomActionBar } from "@/app/(broker)/broker/w/im/_components/ImBottomActionBar";
import { MagazineQuickDraftCard } from "@/components/broker/studio/MagazineQuickDraftCard";
import { NewsletterPreviewCard } from "@/app/(broker)/broker/magazine-editor/_components/NewsletterPreviewCard";
import { NewsletterTitleStepPanel } from "@/app/(broker)/broker/magazine-editor/_components/NewsletterTitleStepPanel";
import { InboxEditorColumn } from "@/app/(broker)/broker/w/inbox/_components/InboxEditorColumn";

describe("Phase 2 Wave 5 UX Co-Evolution Contracts", () => {
  it("[UX-HOME] enforces rainbow pastel workspace palette order (빨→주→초→파) and prioritizes active drafts in resumeItem", async () => {
    expect(WORKSPACE_IDENTITY.magazine.accentHex).toBe("#E11D48");
    expect(WORKSPACE_IDENTITY.dealcards.accentHex).toBe("#EA580C");
    expect(WORKSPACE_IDENTITY.im.accentHex).toBe("#059669");
    expect(WORKSPACE_IDENTITY.inbox.accentHex).toBe("#1D4ED8");

    const draftBldId = "draft-dc-001";
    const pubImId = "pub-im-002";

    const mockClient = {
      from: (table: string) => {
        const rows =
          table === "broker_profiles"
            ? [{ user_id: "u1", slug: "s1", display_name: "김대표", company: "크리딜", registration_no: "111", office_address: "강남", phone: "010-1111-2222" }]
            : table === "workspace_items"
              ? [
                  {
                    id: "ws-pub-im",
                    owner_id: "u1",
                    kind: "im",
                    building_id: pubImId,
                    legacy_id: pubImId,
                    title: "발행된 IM",
                    address: "서초동",
                    status: "published",
                    created_at: "2026-12-10T01:00:00Z",
                    updated_at: "2026-12-10T05:00:00Z",
                    deleted_at: null,
                  },
                  {
                    id: "ws-draft-dc",
                    owner_id: "u1",
                    kind: "dealcard",
                    building_id: draftBldId,
                    legacy_id: draftBldId,
                    title: "작성 중 딜카드",
                    address: "마포구 동교동",
                    status: "draft",
                    created_at: "2026-12-09T01:00:00Z",
                    updated_at: "2026-12-09T02:00:00Z",
                    deleted_at: null,
                  },
                ]
              : table === "magazine_editions"
                ? [
                    { id: "ed-1", status: "published", title: "10월호", edition_label: "2026-10", updated_at: "2026-11-14T00:00:00Z", created_at: "2026-11-14T00:00:00Z" },
                    { id: "ed-2", status: "published", title: "주간 1호", edition_label: "W45-2026", updated_at: "2026-11-14T00:00:00Z", created_at: "2026-11-14T00:00:00Z" },
                  ]
              : [];
        const chain: any = {
          select: () => chain,
          eq: () => chain,
          in: () => chain,
          or: () => chain,
          neq: () => chain,
          is: () => chain,
          order: () => chain,
          limit: () => Promise.resolve({ data: rows, error: null }),
          maybeSingle: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
          single: () => Promise.resolve({ data: rows[0] ?? null, error: null }),
          then: (resolve: (v: unknown) => void) => resolve({ data: rows, error: null }),
        };
        return chain;
      },
    };

    const data = await getAggregatedBrokerHomeData(mockClient as any, "u1");
    expect(data.resumeItem?.id).toBe(draftBldId);
    expect(data.resumeItem?.statusText).toBe("작업 중");
    expect(data.resumeItem?.href).toContain("/broker/w/dealcards");
    expect(data.resumeItem?.href).toContain("tab=editor");
    expect(data.doors.magazine.badge.label).toBe("보유 2건");

    const homeHtml = renderToStaticMarkup(<BrokerHome4Doors data={data} />);
    expect(homeHtml).toContain("딜카드 이어서 쓰기");
  });

  it("[UX-DC-LIST] renders non-duplicated gu·dong region & use metadata on simple rows", () => {
    const sampleItem = {
      id: "dc-1",
      title: "보정역 도보권 카페·병의원 임대 근생",
      region: "용인시 기흥구 보정동",
      use: "근린생활시설",
      status: "sent",
      updatedAt: "2026-12-09T03:00:00Z",
      memoText: "",
      card4: {
        region: "용인시 기흥구 보정동",
        use: "근린생활시설",
        area: "연 320평대",
        priceBand: "50~60억",
        headline: "보정역 도보권 카페·병의원 임대 근생",
        points: ["가시성 확보", "전층 임대 완료", "주차 편리"],
      },
    } as any;
    const dupTitleItem = {
      ...sampleItem,
      id: "dc-2",
      title: "마포구 동교동 근린생활시설",
      region: "마포구 동교동",
      use: "근린생활시설",
      card4: {
        ...sampleItem.card4,
        region: "마포구 동교동",
        use: "근린생활시설",
        headline: "역세권 대로변 임대차 승계 근생",
      },
    } as any;

    const html = renderToStaticMarkup(
      <DealCardListColumn
        totalVisibleCount={1}
        searchQuery=""
        onSearchChange={vi.fn()}
        viewMode="simple"
        onViewModeChange={vi.fn()}
        originGroupFilter="all"
        onOriginGroupFilterChange={vi.fn()}
        postureFilter="all"
        onPostureFilterChange={vi.fn()}
        collapsedGroups={{ ai_memo: false, unconverted_memo: false, manual: false }}
        onToggleGroupCollapse={vi.fn()}
        showOtherMemos={false}
        hiddenNonDealMemoCount={0}
        onToggleShowOtherMemos={vi.fn()}
        aiMemoDealCards={[]}
        manualDealCards={[sampleItem, dupTitleItem]}
        filteredDealCards={[sampleItem, dupTitleItem]}
        filteredUnconvertedMemos={[]}
        syncedServerIds={new Set(["dc-1"])}
        resolvedActiveId="dc-1"
        selectedMemoOnly={null}
        isSingleUntouchedStarter={false}
        onSelectDealCard={vi.fn()}
        onSelectUnconvertedMemo={vi.fn()}
        onDuplicateItem={vi.fn()}
        onDeleteItem={vi.fn()}
        onGenerateFromMemo={vi.fn()}
        onDeleteUnconvertedMemo={vi.fn()}
        onCreateNew={vi.fn()}
      />
    );
    expect(html).toContain("용인시 기흥구 보정동 · 근린생활시설");
    expect(html).not.toContain("마포구 동교동 · 근린생활시설 · 마포구 동교동 근린생활시설");
  });

  it("[UX-IM] uses neutral bg-white on empty highlights notice and guards published_dirty share copy", () => {
    const { container } = render(
      <ImPreviewPane
        currentItem={{
          id: "im-1",
          buildingId: "bld-1",
          title: "샘플 빌딩",
          address: "서울 강남구",
          askingPriceManwon: 770_000,
          grossYieldPct: 3.5,
          status: "published",
          versionLabel: "v1",
          updatedAt: "2026-12-09T00:00:00Z",
        }}
        previewLifecycle="published_clean"
        previewTab="mobile"
        isGenerating={false}
        isProvisioningSheet={false}
        activeUnitId={null}
        onFocusEditorUnit={vi.fn()}
        onQuickGenerate={vi.fn()}
        onOpenFullscreen={vi.fn()}
        cleanCoverTitle="역삼 코너 빌딩"
        address="서울 강남구"
        askingPriceManwon={770_000}
        calculatedYield={3.5}
        postureKoreanLabel="임대수익용"
        photoEntries={[]}
        axiosHighlights={[{ tone: "amber", headline: "", brief: "" }]}
        postitStyles={{
          amber: { bg: "#FEF9C3", border: "#FDE047", badgeBg: "#FEF08A", badgeText: "#854D0E", label: "입지" },
          sky: { bg: "#E0F2FE", border: "#7DD3FC", badgeBg: "#BAE6FD", badgeText: "#075985", label: "수익" },
          mint: { bg: "#DCFCE7", border: "#86EFAC", badgeBg: "#BBF7D0", badgeText: "#166534", label: "가치" },
        }}
        gfaSqm="500"
        completionDate="2020-01-01"
        landAreaSqm="200"
        zoning="일반상업지역"
        rentRoll={[]}
        totalDepositManwon={0}
        totalRentManwon={0}
        brokerageName="크리딜중개법인"
        brokerName="김대표"
        brokerPhone="010-1111-2222"
        handoverNote="협의"
        activeSlideFilter="all"
        onChangeSlideFilter={vi.fn()}
        basicImSlides={[]}
        renderSlideCard={() => null}
      />
    );
    const notice = container.querySelector('[data-testid="im-preview-empty-highlights-notice"]');
    expect(notice?.className).toContain("bg-white");
    expect(notice?.className).not.toContain("bg-amber-50");
    const handoff = container.querySelector('[data-testid="im-cross-door-handoff"]');
    const sec02 = container.querySelector('[data-testid="im-mobile-section-02"]');
    expect(handoff).not.toBeNull();
    expect(sec02).not.toBeNull();
    expect(Boolean(handoff && sec02 && (handoff.compareDocumentPosition(sec02) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
    cleanup();

    const dirtyBarHtml = renderToStaticMarkup(
      <ImBottomActionBar
        isGenerating={false}
        isProvisioningSheet={false}
        isDownloadingPptx={false}
        previewLifecycle="published_dirty"
        generateButtonLabel="변경사항 다시 올리기"
        onQuickGenerate={vi.fn()}
        onCopyShareLink={vi.fn()}
        onDownloadPptx={vi.fn()}
        onOpenStudio={vi.fn()}
      />
    );
    expect(dirtyBarHtml).toContain("이전 공개본 링크 복사");
  });

  it("[UX-NL] keeps AI tone options collapsed without tone label (BRK-UX-07) and formats Korean draft date", () => {
    const cardHtml = renderToStaticMarkup(
      <MagazineQuickDraftCard
        monthLabel="2026년 12월 1주차 주간호"
        cadence="weekly"
        isStaleDraft
        currentDraft={{ headline: "", summary: "", briefingTitle: "", briefingBody: "" }}
        onApplyDraft={vi.fn()}
      />
    );
    expect(cardHtml).toContain("지역·말투 바꾸기");
    expect(cardHtml).toContain("실행 후 바로 되돌릴 수 있어요");
    expect(cardHtml).not.toContain("말투 고르기 (담백·신뢰형)");
    expect(cardHtml).toContain("bg-white");

    const stepHtml = renderToStaticMarkup(
      <NewsletterTitleStepPanel
        issueYear={2026}
        issueMonth={12}
        cadence="weekly"
        issueDateStr="2026-12-10"
        yearMonthLabel="2026년 12월 1주차 주간호"
        brokerName="김대표"
        headline=""
        summary=""
        briefingTitle=""
        briefingBody=""
        marketTemp={null}
        regionFocus=""
        onChangeRegionFocus={vi.fn()}
        preferredRegions={[]}
        preferredChannels={[]}
        selectedDealTitles={[]}
        unitIssueTitles={[]}
        isPrefsOpen={false}
        onTogglePrefsOpen={vi.fn()}
        canUndoRecluster={false}
        onUndoRecluster={vi.fn()}
        savingPrefs={false}
        isAiClustering={false}
        onSavePreferencesAndCluster={vi.fn()}
        onTogglePreferredRegion={vi.fn()}
        onTogglePreferredChannel={vi.fn()}
        onChangeCadence={vi.fn()}
        onChangeIssueDate={vi.fn()}
        onChangeYearMonth={vi.fn()}
        onChangeHeadline={vi.fn()}
        onChangeMarketTemp={vi.fn()}
        onApplyDraft={vi.fn()}
        onNotifyEditorFocus={vi.fn()}
        onNextToContent={vi.fn()}
        isStaleDraft
      />
    );
    expect(stepHtml.indexOf('data-testid="issue-metadata-form"')).toBeLessThan(
      stepHtml.indexOf('data-testid="magazine-quick-draft-card"'),
    );

    const previewHtml = renderToStaticMarkup(
      <NewsletterPreviewCard
        previewLifecycle="live_draft"
        activeUnitId={null}
        onFocusEditorUnit={vi.fn()}
        yearMonthLabel="2026년 12월 1주차 주간호"
        editionLabel="W50-2026"
        issueDate="2026-12-10"
        marketTemp={null}
        headline="테스트 브리핑"
        brokerName="김대표"
        brokerOffice="크리딜중개법인"
        brokerPhone="010-1111-2222"
        cadence="weekly"
        monthlyRegion="gbd"
        monthlyCharts={[]}
        formattedPreviewBriefing=""
        unitIssues={[]}
        selectedDeals={[]}
        dealComments={{}}
        isSectionEnabled={() => false}
      />
    );
    expect(previewHtml).toContain("12월 10일(목) 발행 예정 · 아직 안 보냄");
  });

  it("[UX-INBOX] displays human date in pending gate card and locks approve button when building is missing/'매물'", () => {
    const html = renderToStaticMarkup(
      <InboxEditorColumn
        activeThread={{
          id: "gate_1",
          clientName: "정수빈 원장",
          clientGrade: "VIP",
          isVip: true,
          clientPhone: "010-1234-5678",
          clientEmail: "jsb@example.com",
          buildingId: "",
          buildingTitle: "매물",
          status: "pending_gate",
          gateStatus: "pending",
          openCount: 0,
          latestEvent: "상세자료 요청",
          shareUrl: "",
          budget: "",
          preferredRegion: "",
          newsletterSubscribed: false,
          updatedAt: "2026-11-22T08:10:40Z",
          lastViewedAt: "-",
          lastActivityAt: "2026-11-22T08:10:40Z",
          events: [],
        } as any}
        inlineActionError={null}
        busyAction={null}
        kakaoHeadline=""
        kakaoBrief=""
        onKakaoHeadlineChange={vi.fn()}
        onKakaoBriefChange={vi.fn()}
        onApproveAndSendIm={vi.fn()}
        onRejectRequest={vi.fn()}
        onArchiveThread={vi.fn()}
      />
    );
    expect(html).not.toMatch(/\d{2}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}/);
    expect(html).toContain('data-testid="inbox-pending-missing-building-guard"');
    expect(html).toContain('data-testid="inbox-pending-reject-reassurance"');
    expect(html).toMatch(/data-testid="approve-gate-primary-btn"[^>]*disabled/);
  });
});
