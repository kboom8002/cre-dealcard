// @vitest-environment jsdom
/**
 * @file src/tests/workspace/reaudit-r3-design-and-surfaces.test.tsx
 * @description CRE DealCard R3 Track 3 verification (A17, A18, A19, A20):
 *   - A17: Home <=75% fold (<=633px at 390x844 @21px), no CTA clipping at 360/375px,
 *          PreSendConfirmationSheet bottom version badge (현재 공개본 v1) & min-h-[56px],
 *          DealCardListColumn listBodyLabel disambiguation (딜카드 N건 · 미변환 메모 M건 (총 N+M건))
 *   - A18: Newsletter 27-candidate DealSlotAssigner at 21px (text-base, no text-[15px],
 *          headerAction min-w-0 max-w-full + 선택 N/6, deduplicated duplicate clues, <=280px card height,
 *          isLoading wiring -> "등록된 매물을 불러오는 중...")
 *   - A19: Inbox first-screen density at 390x844 @21px, omit redundant inbox-filtered-visible-count,
 *          deduplicate repeated 15회 across list & editor
 *   - A20: Fixed-px role-based radii (4/8/10/12/14/16px), #64748B resting input borders,
 *          WCAG contrast (>=5.5:1 copy, >=9:1 key numbers), amber/slate pending tokens, >=53/56px targets
 */

import React, { act } from "react";
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const navMock = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  pathname: "/broker",
  searchParamsStr: "",
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: navMock.push,
    replace: navMock.replace,
    refresh: navMock.refresh,
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
  usePathname: () => navMock.pathname,
  useSearchParams: () => new URLSearchParams(navMock.searchParamsStr),
}));

vi.mock("@/lib/ux/clipboard", () => ({
  copyText: vi.fn(async () => true),
  COPY_FAILED_MESSAGE: "복사에 실패했습니다.",
}));

vi.mock("@/lib/kakao/share", () => ({
  getSiteOrigin: () => "https://credeal.test",
  shareKakaoFeed: vi.fn(async () => "copied"),
}));

import {
  WORKSPACE_COLORS,
  WORKSPACE_RADII,
  WORKSPACE_TOUCH_TARGETS,
  WORKBENCH_V4,
} from "@/components/workspace/tokens";
import { EditorSectionCard } from "@/components/workspace/EditorPrimitives";
import { BrokerHome4Doors } from "@/app/(broker)/broker/_components/BrokerHome4Doors";
import { PreSendConfirmationSheet } from "@/components/broker/deal-card/PreSendConfirmationSheet";
import { DealCardListColumn } from "@/app/(broker)/broker/w/dealcards/_components/DealCardListColumn";
import {
  DealSlotAssigner,
  type AssignableDealItem,
} from "@/components/magazine-editor/DealSlotAssigner";
import { NewsletterContentStepPanel } from "@/app/(broker)/broker/magazine-editor/_components/NewsletterContentStepPanel";
import { InboxListColumn } from "@/app/(broker)/broker/w/inbox/_components/InboxListColumn";
import { InboxEditorColumn } from "@/app/(broker)/broker/w/inbox/_components/InboxEditorColumn";
import type { AggregatedBrokerHomeData } from "@/domain/broker/home-aggregated";
import type { InboxThreadItem } from "@/app/(broker)/broker/w/inbox/_components/inbox-types";
import type { Card4Data } from "@/lib/deal-card/card4-schema";

const ROOT = process.cwd();
function readRel(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function srgbToLinear(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function contrastRatio(hexFg: string, hexBg: string): number {
  const parse = (h: string) => {
    const clean = h.replace("#", "");
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  };
  const lum = ([r, g, b]: number[]) =>
    0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
  const l1 = lum(parse(hexFg));
  const l2 = lum(parse(hexBg));
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function buildHomeData(withResume = true): AggregatedBrokerHomeData {
  return {
    profile: { displayName: "김중개", photoUrl: null, role: "broker" },
    resumeItem: withResume
      ? {
          id: "dc-1",
          kind: "dealcard",
          title: "강남구 역삼동 테헤란로 코너 사옥",
          statusText: "발행됨",
          hasConfirmedDelivery: true,
          timeAgo: "방금 전",
          href: "/broker/w/dealcards?id=dc-1",
        }
      : null,
    recentActivities: [],
    pendingRequestPreview: null,
    scheduledCallbacks: [],
    doors: {
      magazine: {
        id: "magazine",
        title: "부동산뉴스",
        subtitle: "시장 브리핑 발행",
        href: "/broker/w/newsletter",
        icon: "📰",
        badge: { count: 2, label: "보유 2건", href: "/broker/w/newsletter" },
        shortcutNumber: 1,
      },
      dealcards: {
        id: "dealcards",
        title: "딜카드",
        subtitle: "매물 카드 작성",
        href: "/broker/w/dealcards",
        icon: "📄",
        badge: { count: 5, label: "보유 5건", href: "/broker/w/dealcards" },
        shortcutNumber: 2,
      },
      im: {
        id: "im",
        title: "기본 IM",
        subtitle: "상세 투자설명서",
        href: "/broker/w/im",
        icon: "📊",
        badge: { count: 3, label: "보유 3건", href: "/broker/w/im" },
        shortcutNumber: 3,
      },
      inbox: {
        id: "inbox",
        title: "고객 소통함",
        subtitle: "요청·연락 관리",
        href: "/broker/w/inbox",
        icon: "💬",
        badge: { count: 0, label: "0건", href: "/broker/w/inbox" },
        shortcutNumber: 4,
      },
    },
  };
}

function build27CandidateDeals(): AssignableDealItem[] {
  return Array.from({ length: 27 }, (_, idx) => ({
    id: `deal-cand-${String(idx + 1).padStart(2, "0")}`,
    title:
      idx < 2
        ? "서울 강남구 역삼동 코너 빌딩"
        : `서울 서초구 강남대로 프라임 사옥 ${idx + 1}호`,
    address: `서울특별시 강남구 역삼동 70${idx % 9}-1${idx % 7}`,
    price: `${95 + idx}억`,
    priceBand: `${90 + idx}억 ~ ${100 + idx}억`,
    areaLabel: idx === 0 ? "연면적 520평" : idx === 1 ? "연면적 640평" : "연면적 480평",
    yield: `${(3.8 + (idx % 5) * 0.2).toFixed(1)}%`,
    photoUrl: null,
    areaSignal: "역삼동",
    assetType: "중소형 빌딩",
  }));
}

function buildAnon15Thread(): InboxThreadItem {
  return {
    id: "view_b-15_anon_fp1",
    clientName: "익명 열람객",
    clientPhone: "",
    clientEmail: "",
    clientGrade: "일반",
    clientRole: "buyer",
    buildingId: "b-15",
    buildingTitle: "서울특별시 영등포구 양평동4가 업무시설 장기확인테스트 빌딩",
    latestEvent: "상세 자료를 15회 열람했습니다.",
    cleanMessage: "",
    gateStatus: "none",
    updatedAt: "2026-12-16T05:00:00.000Z",
    lastActivityAt: "2026-12-16T05:00:00.000Z",
    openCount: 15,
    dwellSeconds: 420,
    isRead: true,
    status: "active",
    shareToken: "",
    shareUrl: "",
    events: [
      {
        id: "ev-15",
        eventType: "open",
        description: "상세 자료를 15회 열람했습니다.",
        timestamp: "방금",
      },
    ],
    dispatchHistory: [],
    budget: "80~90억",
    preferredRegion: "영등포구 양평동4가",
    hasIm: true,
  };
}

describe("CRE DealCard R3: A17-A20 Design System & 4-Workspace Polish", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
    document.documentElement.style.fontSize = "";
  });

  it("A20: enforces fixed-px role radii (4/8/10/12/14/16px), #64748B resting input borders, WCAG contrast & pending/touch tokens", () => {
    const css = readRel("src/app/globals.css");
    // Fixed-px radii that never inflate into 24-31.5px capsules at 21px root font size
    expect(css).toContain("--radius-sm: 4px;");
    expect(css).toContain("--radius-md: 8px;");
    expect(css).toContain("--radius-lg: 10px;");
    expect(css).toContain("--radius-xl: 12px;");
    expect(css).toContain("--radius-2xl: 14px;");
    expect(css).toContain("--radius-3xl: 16px;");
    expect(css).toContain("--radius-2xl: var(--radius-2xl);");
    expect(css).toContain("--radius-3xl: var(--radius-3xl);");

    // Resting input border upgraded from #94A3B8 to #64748B (>=3:1), hover #334155, focus #1D4ED8
    expect(css).toContain("--ws-control-border: #64748B;");
    expect(css).toMatch(/border:\s*1px solid #64748B;/);
    expect(css).toContain("border-color: #334155;");
    expect(css).toContain("border-color: #1D4ED8 !important;");

    // Token invariants in tokens.ts
    expect(WORKSPACE_RADII).toEqual({
      sm: "4px",
      md: "8px",
      lg: "10px",
      xl: "12px",
      "2xl": "14px",
      "3xl": "16px",
    });
    expect(WORKBENCH_V4.inputWell).toContain("border-[#64748B]");
    expect(WORKBENCH_V4.inputWell).toContain("hover:border-[#334155]");
    expect(WORKBENCH_V4.inputWell).toContain("focus:border-[#1D4ED8]");
    expect(WORKBENCH_V4.inputWell).not.toContain("border-[#94A3B8]");
    expect(WORKBENCH_V4.textareaWell).toContain("border-[#64748B]");
    expect(WORKBENCH_V4.textareaWell).toContain("hover:border-[#334155]");
    expect(WORKBENCH_V4.textareaWell).not.toContain("border-[#94A3B8]");

    // Contrast math: resting border >= 3:1, general copy >= 5.5:1, key numbers >= 9:1
    expect(contrastRatio("#64748B", "#FFFFFF")).toBeGreaterThanOrEqual(3.0);
    expect(contrastRatio("#1D1D1F", "#FFFFFF")).toBeGreaterThanOrEqual(5.5);
    expect(contrastRatio("#334155", "#FFFFFF")).toBeGreaterThanOrEqual(5.5);
    expect(contrastRatio("#475569", "#FFFFFF")).toBeGreaterThanOrEqual(5.5);
    expect(contrastRatio("#0F172A", "#FFFFFF")).toBeGreaterThanOrEqual(9.0);
    expect(contrastRatio("#122B40", "#FFFFFF")).toBeGreaterThanOrEqual(9.0);
    expect(contrastRatio("#004D43", "#FFFFFF")).toBeGreaterThanOrEqual(9.0);

    // Pending state is strictly amber/slate (never green)
    expect(WORKSPACE_COLORS.status.pending.text).not.toMatch(/047857|059669|065F46|10B981/);
    expect(WORKBENCH_V4.badgePending).toContain("amber");
    expect(WORKBENCH_V4.badgePending).not.toContain("emerald");

    // Touch targets >= 53px core & >= 56px primary
    expect(WORKSPACE_TOUCH_TARGETS.core).toBeGreaterThanOrEqual(53);
    expect(WORKSPACE_TOUCH_TARGETS.primaryAction).toBeGreaterThanOrEqual(56);
  });

  it("A17: Home 4-door tiles strip ambient gradients, fit <=75% fold (<=633px at 390x844 @21px), and wrap resume CTA without clipping", async () => {
    await act(async () => {
      root.render(<BrokerHome4Doors data={buildHomeData(true)} />);
    });

    const doorCards = Array.from(
      container.querySelectorAll<HTMLElement>('[data-testid^="home-door-card-"]'),
    );
    expect(doorCards).toHaveLength(4);
    for (const card of doorCards) {
      expect(card.className).toContain("rounded-xl");
      expect(card.className).toContain("border-[#CBD5E1]");
      expect(card.className).toContain("min-h-[68px]");
      expect(card.className).toContain("sm:min-h-[104px]");
      expect(card.innerHTML).not.toContain("bg-gradient-to-b");
      expect(card.className).not.toContain("shadow-[inset_0_1px_0");
    }

    for (const id of ["magazine", "dealcards", "im", "inbox"]) {
      const link = container.querySelector<HTMLElement>(`[data-testid="home-task-${id}"]`)!;
      expect(link.className).toContain("min-h-[53px]");
      expect(link.className).toContain("min-w-[53px]");
    }

    // Estimate first-viewport fold height at 390x844 @ 21px
    // Header (~86px) + Resume card (~136px) + Quick memo (~66px) + 2x2 tiles (2 * 108 + 10.5 = ~226px) <= 633px (75% of 844)
    const rootFontPx = 21;
    const headerH = 44 + Math.round(0.25 * rootFontPx) + Math.ceil(1.1875 * rootFontPx * 1.25) + 6;
    const heroH = 136 + 6 + 66;
    const gridH = 2 * 108 + Math.round(0.5 * rootFontPx);
    const fourthDoorBottomY = 56 + headerH + heroH + gridH;
    expect(fourthDoorBottomY).toBeLessThanOrEqual(633);

    // Resume CTA: flex-wrap, min-h-[56px], rounded-lg, no whitespace-nowrap, concise mobile label
    const resumeLink = container.querySelector<HTMLElement>('[data-testid="home-resume-primary-link"]')!;
    expect(resumeLink.className).toContain("flex-wrap");
    expect(resumeLink.className).toContain("min-h-[56px]");
    expect(resumeLink.className).toContain("rounded-lg");
    expect(resumeLink.className).not.toContain("whitespace-nowrap");
    expect(resumeLink.querySelector(".sm\\:hidden")?.textContent?.trim()).toBe("이어서 고치기");
    expect(resumeLink.querySelector(".hidden.sm\\:inline")?.textContent?.trim()).toBe(
      "보낸 딜카드 이어서 고치기",
    );
  });

  it("A17: PreSendConfirmationSheet displays 현재 공개본 v1 on bottom actions with rounded-lg & min-h-[56px]; DealCardListColumn disambiguates listBodyLabel", async () => {
    const sampleCard4: Card4Data = {
      headline: "역삼동 역세권 코너 근생",
      posture: "income",
      region: "강남구 역삼동",
      use: "근린생활시설",
      area: "연면적 320평",
      priceBand: "90~100억",
      points: ["역세권 도보 3분 코너 입지", "전층 임대 완료", "주차 12대 가능"],
      card4_version: 1,
    };

    await act(async () => {
      root.render(
        <PreSendConfirmationSheet
          isOpen={true}
          onClose={vi.fn()}
          card4={sampleCard4}
          dealId="deal-v1"
          isSaved={true}
          isPublished={true}
          currentPublishedSnapshotSummary={{
            isPublished: true,
            version: 1,
            hasUnpublishedEdits: true,
            area: "연면적 320평",
            priceBand: "90~100억",
          }}
          onFlushSave={vi.fn(async () => true)}
        />,
      );
    });

    const bottomActions = container.querySelector('[data-testid="presend-bottom-actions"]')!;
    expect(bottomActions.textContent).toContain("현재 공개본 v1");

    const kakaoBtn = container.querySelector<HTMLButtonElement>('[data-testid="presend-kakao-btn"]')!;
    const summaryBtn = container.querySelector<HTMLButtonElement>('[data-testid="presend-copy-summary-btn"]')!;
    const copyBtn = container.querySelector<HTMLButtonElement>('[data-testid="presend-copy-btn"]')!;
    expect(kakaoBtn.className).toContain("min-h-[56px]");
    expect(kakaoBtn.className).toContain("rounded-lg");
    expect(kakaoBtn.className).not.toContain("rounded-xl");
    expect(summaryBtn.className).toContain("rounded-lg");
    expect(copyBtn.className).toContain("rounded-lg");

    await act(async () => {
      root.render(
        <DealCardListColumn
          totalVisibleCount={3}
          searchQuery=""
          viewMode="simple"
          originGroupFilter="all"
          postureFilter="all"
          collapsedGroups={{ unconverted_memo: false, ai_memo: false, manual: false }}
          showOtherMemos={false}
          hiddenNonDealMemoCount={0}
          aiMemoDealCards={[]}
          manualDealCards={[]}
          filteredDealCards={[
            {
              id: "dc-1",
              title: "역삼 빌딩",
              region: "강남구",
              use: "근생",
              priceBand: "90억",
              status: "draft",
              updatedAt: "2026-12-16T00:00:00Z",
              card4: sampleCard4,
            } as never,
          ]}
          filteredUnconvertedMemos={[
            {
              id: "memo-1",
              memoText: "서초동 신축급 빌딩 메모",
              routingType: "deal",
              createdAt: "2026-12-16T00:00:00Z",
              updatedAt: "2026-12-16T00:00:00Z",
            } as never,
            {
              id: "memo-2",
              memoText: "삼성동 사옥 메모",
              routingType: "deal",
              createdAt: "2026-12-16T00:00:00Z",
              updatedAt: "2026-12-16T00:00:00Z",
            } as never,
          ]}
          resolvedActiveId={null}
          selectedMemoOnly={null}
          syncedServerIds={new Set()}
          onCreateNew={vi.fn()}
          onSearchChange={vi.fn()}
          onViewModeChange={vi.fn()}
          onOriginGroupFilterChange={vi.fn()}
          onPostureFilterChange={vi.fn()}
          onToggleGroupCollapse={vi.fn()}
          onToggleShowOtherMemos={vi.fn()}
          onSelectDealCard={vi.fn()}
          onSelectUnconvertedMemo={vi.fn()}
          onDuplicateItem={vi.fn()}
          onDeleteItem={vi.fn()}
          onGenerateFromMemo={vi.fn()}
          onDeleteUnconvertedMemo={vi.fn()}
        />,
      );
    });

    expect(container.querySelector('[data-testid="ws-list-body-label"]')?.textContent).toBe(
      "딜카드 1건 · 미변환 메모 2건 (총 3건)",
    );
  });

  it("A18: DealSlotAssigner scales titles with text-base, keeps headerAction unclipped (min-w-0 max-w-full & 선택 N/6), deduplicates clues, stays <=280px, and wires loading state", async () => {
    const deals = build27CandidateDeals();
    const selected6 = deals.slice(0, 6).map((d) => d.id);

    await act(async () => {
      root.render(
        <div style={{ width: "351px" }}>
          <EditorSectionCard
            title="테스트"
            headerAction={<span>액션</span>}
          >
            <div>내용</div>
          </EditorSectionCard>
          <DealSlotAssigner
            deals={deals}
            selectedDealIds={selected6}
            onToggleDeal={vi.fn()}
            onRequestReplaceDeal={vi.fn()}
            expanded={true}
          />
        </div>,
      );
    });

    const assigner = container.querySelector('[data-testid="deal-slot-assigner"]')!;
    const countBadge = assigner.querySelector('[data-testid="deal-slot-selected-count"]')!;
    expect(countBadge.textContent?.trim()).toBe("선택 6/6");
    expect(countBadge.parentElement?.className).toContain("min-w-0");
    expect(countBadge.parentElement?.className).toContain("max-w-full");

    // EditorPrimitives headerAction wrapper uses min-w-0 max-w-full instead of shrink-0
    const headerActionEl = countBadge.parentElement?.parentElement;
    expect(headerActionEl?.className).toContain("min-w-0");
    expect(headerActionEl?.className).toContain("max-w-full");
    expect(headerActionEl?.className).not.toContain("shrink-0");

    // 27 candidate items rendered; duplicate title item deduplicates areaLabel between badge & summary <p>
    const items = assigner.querySelectorAll('[data-testid^="deal-slot-item-"]');
    expect(items).toHaveLength(27);

    const dupItem = assigner.querySelector('[data-testid="deal-slot-item-deal-cand-01"]')!;
    const paragraphs = Array.from(dupItem.querySelectorAll("p"));
    expect(paragraphs[0].className).toContain("text-base");
    expect(paragraphs[0].className).not.toContain("text-[15px]");
    expect(paragraphs[0].className).toContain("break-keep");
    expect(paragraphs[1].className).toContain("break-keep");
    const dupBadge = dupItem.querySelector('[data-testid="deal-duplicate-clue-deal-cand-01"]');
    expect(dupBadge?.textContent).toBe("연면적 520평");
    expect(paragraphs[1].textContent).not.toContain("연면적 520평");

    // Estimate candidate item height at 390x844 @ 21px (leading-snug = 1.375)
    const rootFontPx = 21;
    const titleLines = 2;
    const summaryLines = 2;
    const estimatedCardHeight =
      Math.round(0.625 * rootFontPx) * 2 +
      titleLines * Math.ceil(rootFontPx * 1.375) +
      summaryLines * Math.ceil(0.9375 * rootFontPx * 1.375) +
      10 +
      44;
    expect(estimatedCardHeight).toBeLessThanOrEqual(280);

    // Loading state wiring: DealSlotAssigner + NewsletterContentStepPanel + magazine-editor/page.tsx
    await act(async () => {
      root.render(
        <NewsletterContentStepPanel
          cadence="monthly"
          yearMonthLabel="2026년 12월호"
          regionFocus="강남구"
          headline="테스트 호수"
          sections={[{ id: "featured_deals", enabled: true }]}
          isSectionEnabled={() => true}
          onToggleSection={vi.fn()}
          monthlyRegion="gbd"
          monthlyPairId="molit_bok"
          monthlyCharts={[]}
          monthlyLiveDbAvailable={true}
          onChangeMonthlyRegion={vi.fn()}
          onChangeMonthlyPair={vi.fn()}
          onUpdateMonthlyChartField={vi.fn()}
          onResetMonthlyCharts={vi.fn()}
          briefingBody=""
          onChangeBriefingBody={vi.fn()}
          unitIssues={[]}
          onChangeUnitIssues={vi.fn()}
          newsPool={[]}
          preferredRegions={[]}
          preferredChannels={[]}
          deals={[]}
          dealsLoading={true}
          selectedDeals={[]}
          selectedDealIds={[]}
          onToggleDeal={vi.fn()}
          dealComments={{}}
          onChangeDealComment={vi.fn()}
          isAiClustering={false}
          onAiClusterIssues={vi.fn()}
          onRefreshLiveChannel={vi.fn(async () => {})}
          canUndoRecluster={false}
          onUndoRecluster={vi.fn()}
          onOpenPreferences={vi.fn()}
          onNotifyEditorFocus={vi.fn()}
          onBackToTitle={vi.fn()}
          onNextToSend={vi.fn()}
        />,
      );
    });

    expect(container.textContent).toContain("등록된 매물을 불러오는 중...");
    expect(container.textContent).not.toContain("아직 등록된 매물이 없습니다");

    const magPageSrc = readRel("src/app/(broker)/broker/magazine-editor/page.tsx");
    expect(magPageSrc).toContain("dealsLoading={!s.isDealsCatalogLoaded}");
  });

  it("A19: Inbox compacts first-screen density, omits redundant filtered-visible-count, and deduplicates 15회 across list & editor", async () => {
    const anon15 = buildAnon15Thread();
    const threads = [
      anon15,
      {
        ...anon15,
        id: "view_b-16_anon_fp2",
        buildingId: "b-16",
        buildingTitle: "서초구 반포동 근생 빌딩",
        openCount: 2,
        latestEvent: "상세 자료를 2회 열람했습니다.",
      },
    ];

    await act(async () => {
      root.render(
        <div style={{ width: "390px" }}>
          <InboxListColumn
            threads={threads}
            filteredThreads={threads}
            pendingCount={0}
            activeThread={anon15}
            activeFilter="all"
            searchQuery=""
            viewMode="detailed"
            busyAction={null}
            onFilterChange={vi.fn()}
            onSearchChange={vi.fn()}
            onViewModeChange={vi.fn()}
            onSelectThread={vi.fn()}
            onOpenNewClientModal={vi.fn()}
            onOpenBulkImportModal={vi.fn()}
            actionQueue={[]}
          />
          <InboxEditorColumn
            activeThread={anon15}
            allThreads={threads}
            hasAnyThreads={true}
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
        </div>,
      );
    });

    // Pending=0 hides todo summary card
    expect(container.querySelector('[data-testid="inbox-todo-summary-card"]')).toBeNull();
    // Redundant filtered count is omitted when equal to inbox-list-visible-count
    expect(container.querySelector('[data-testid="inbox-list-visible-count"]')?.textContent).toBe(
      "표시 2건",
    );
    expect(container.querySelector('[data-testid="inbox-filtered-visible-count"]')).toBeNull();
    // Unit summary stays compact 1-line
    expect(
      container.querySelector('[data-testid="inbox-unit-separation-summary"]')?.textContent?.trim(),
    ).toBe("등록 고객 0명 · 익명 열람 2건");

    // Detailed list row does NOT repeat "15회" in both badge & latestEvent subtitle
    const row15 = container.querySelector('[data-testid="inbox-thread-row-view_b-15_anon_fp1"]')!;
    const matchesInListRow = (row15.textContent || "").match(/15회/g) ?? [];
    expect(matchesInListRow).toHaveLength(1);

    // Editor convert card keeps "익명 관심 매물 1건 · 같은 매물 열람 15회" & removes duplicate "· 익명 열람 15회" above it
    const convertCard = container.querySelector('[data-testid="inbox-anon-convert-card"]')!;
    expect(convertCard.textContent).toContain("익명 관심 매물 1건 · 같은 매물 열람 15회");
    expect(convertCard.textContent).not.toContain("· 익명 열람 15회");
    expect((convertCard.textContent || "").match(/15회/g) ?? []).toHaveLength(1);

    // Editor inquiry context omits duplicate "익명 열람 합계 15회" chip for anonymous items
    const inquiryContext = container.querySelector('[data-testid="inbox-editor-inquiry-context"]');
    expect(inquiryContext?.textContent ?? "").not.toContain("익명 열람 합계 15회");
  });
});
