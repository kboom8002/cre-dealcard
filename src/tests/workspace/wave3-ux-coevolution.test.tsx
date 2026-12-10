// @vitest-environment jsdom
import React, { act } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";
import { PairedMemoTopCard } from "@/components/broker/deal-card/PairedMemoTopCard";
import { Card4ConfirmCard } from "@/components/broker/deal-card/Card4ConfirmCard";
import { ImListSidebar } from "@/app/(broker)/broker/w/im/_components/ImListSidebar";
import { EditionListSidebar } from "@/app/(broker)/broker/magazine-editor/_components/EditionListSidebar";
import { InboxEditorColumn } from "@/app/(broker)/broker/w/inbox/_components/InboxEditorColumn";
import {
  matchesInboxThreadFilter,
  pickDefaultInboxThreadId,
  type InboxThreadItem,
} from "@/app/(broker)/broker/w/inbox/_components/inbox-types";
import type { Card4Data } from "@/lib/deal-card/card4-schema";
import { UndoToastProvider } from "@/components/workspace/UndoConfirmToast";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => "/broker/w/dealcards",
  useSearchParams: () => new URLSearchParams("buildingId=bld-1"),
}));

describe("Phase 2 Wave 3 UI/UX Co-Evolution Regressions", () => {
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

  it("enforces Inbox disjoint partition (registered + anonymous === all), contact-first default selection, and topbar todo link", async () => {
    const base: Omit<InboxThreadItem, "id" | "clientName" | "clientPhone" | "status" | "openCount"> = {
      clientGrade: "일반",
      buildingTitle: "동교동 근생",
      buildingId: "bld-1",
      latestEvent: "열람",
      updatedAt: new Date().toISOString(),
      isRead: true,
      shareToken: "tok",
      events: [],
      budget: "",
      preferredRegion: "",
    };
    const items: InboxThreadItem[] = [
      {
        ...base,
        id: "view_hot",
        clientName: "익명 열람객",
        clientPhone: "",
        status: "high_interest",
        openCount: 5,
      },
      {
        ...base,
        id: "view_cold",
        clientName: "익명 열람객",
        clientPhone: "",
        status: "active",
        openCount: 1,
      },
      {
        ...base,
        id: "cli_contact",
        clientName: "김대표",
        clientPhone: "010-1234-5678",
        status: "active",
        openCount: 0,
      },
    ];

    const regCount = items.filter((t) => matchesInboxThreadFilter(t, "registered", "")).length;
    const anonCount = items.filter((t) => matchesInboxThreadFilter(t, "anonymous", "")).length;
    expect(regCount).toBe(1);
    expect(anonCount).toBe(2);
    expect(regCount + anonCount).toBe(items.length);
    expect(pickDefaultInboxThreadId(items)).toBe("cli_contact");

    await act(async () => {
      root.render(
        <WorkspaceShell
          workspace="dealcards"
          navBadges={{ inbox: 6 }}
          listSlot={<div>목록</div>}
          editorSlot={<div>편집</div>}
          previewSlot={<div>미리보기</div>}
        />,
      );
    });
    const inboxNav = container.querySelector('[data-testid="workspace-nav-inbox"]');
    expect(inboxNav?.getAttribute("href")).toBe("/broker/w/inbox?filter=todo");

    const pendingThread: InboxThreadItem = {
      ...items[2],
      id: "gate_1",
      status: "pending_gate",
      gateStatus: "pending",
    };
    await act(async () => {
      root.render(
        <InboxEditorColumn
          hasAnyThreads={true}
          activeThread={pendingThread}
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
    const approveBtn = container.querySelector('[data-testid="approve-gate-primary-btn"]');
    expect(approveBtn?.textContent).toContain("승인하고 고객에게 제안서 열어주기");
  });

  it("strips [합성시험-*] prefix and renders human timestamps in ImListSidebar", async () => {
    await act(async () => {
      root.render(
        <ImListSidebar
          filteredItems={[
            {
              id: "im-1",
              buildingId: "bld-1",
              title: "[합성시험-NL1] 역삼 코너 오피스빌딩",
              address: "서울 강남구 역삼동",
              askingPriceManwon: 770000,
              grossYieldPct: 4.1,
              status: "published",
              versionLabel: "발행됨",
              updatedAt: "26-12-09 12:17:56",
              updatedAtIso: new Date(2026, 11, 9, 12, 17, 56).toISOString(),
            },
          ]}
          selectedItemId="im-1"
          searchQuery=""
          onSearchChange={vi.fn()}
          viewMode="simple"
          onViewModeChange={vi.fn()}
          postureFilter="all"
          onPostureFilterChange={vi.fn()}
          onCreateNew={vi.fn()}
          onSelectItem={vi.fn()}
          onDuplicateItem={vi.fn()}
          onDeleteItem={vi.fn()}
        />,
      );
    });

    const row = container.querySelector('[data-testid="im-item-im-1"]');
    expect(row?.textContent).toContain("역삼 코너 오피스빌딩");
    expect(row?.textContent).not.toContain("[합성시험-NL1]");
    expect(row?.textContent).not.toContain("12:17:56");
  });

  it("renders non-button collapsed summary in PairedMemoTopCard and replacement poka-yoke + fold in Card4ConfirmCard", async () => {
    let currentCard: Card4Data = {
      headline: "역세권 코너 근생",
      posture: "income",
      region: "마포구 동교동",
      use: "근린생활시설",
      area: "연면적 약 120평대",
      priceBand: "70~80억",
      points: ["기존 장점 1", "기존 장점 2", "기존 장점 3"],
      pointTones: ["amber", "sky", "mint"],
      provenance: { points: ["broker", "broker", "broker"] },
      card4_version: 1,
    };

    await act(async () => {
      root.render(
        <PairedMemoTopCard
          mode="paired"
          memoText="마포구 동교동 코너 근생"
          onMemoTextChange={vi.fn()}
          onGenerateFromMemo={vi.fn()}
          onOpenMemoImportModal={vi.fn()}
          isGenerating={false}
        />,
      );
    });
    const collapseBtn = container.querySelector('[data-testid="dealcard-memo-collapse-btn"]') as HTMLButtonElement;
    await act(async () => {
      collapseBtn.click();
    });
    const collapsed = container.querySelector('[data-testid="paired-memo-collapsed-summary"]');
    expect(collapsed?.querySelectorAll("button").length).toBe(1);

    await act(async () => {
      root.render(
        <UndoToastProvider>
          <Card4ConfirmCard
            card4={currentCard}
            memoText="서울 마포구 동교동 123-4"
            onChange={(next) => {
              currentCard = next;
            }}
          />
        </UndoToastProvider>,
      );
    });
    expect(container.querySelector('[data-testid="dealcard-strength-tag-caption"]')?.textContent).toContain(
      "누르면 장점 3이 바뀝니다",
    );
    expect(container.querySelector('[data-testid="dealcard-strength-tags-more-btn"]')).not.toBeNull();
    const cornerChip = container.querySelector('[data-testid="dealcard-strength-chip-loc_corner"]');
    expect(cornerChip?.textContent).toContain("↻");
  });

  it("shows loading copy instead of false-empty copy in EditionListSidebar while hydrating", async () => {
    await act(async () => {
      root.render(
        <EditionListSidebar
          editions={[]}
          isLoadingEditions={true}
          editionId={null}
          cadence="monthly"
          yearMonthLabel="2026년 12월호"
          editionCadenceFilter="all"
          onChangeEditionCadenceFilter={vi.fn()}
          editionStatusFilter="all"
          onChangeEditionStatusFilter={vi.fn()}
          editionSearchQuery=""
          onChangeEditionSearchQuery={vi.fn()}
          listViewMode="simple"
          onChangeListViewMode={vi.fn()}
          onStartNewThisMonth={vi.fn()}
          onChangeCadence={vi.fn()}
          onSelectExistingEdition={vi.fn()}
          onDuplicateEdition={vi.fn()}
          onRequestDeleteEdition={vi.fn()}
        />,
      );
    });
    const listSlot = container.querySelector('[data-testid="magazine-list-slot"]');
    expect(listSlot?.textContent).toContain("이전 부동산뉴스를 불러오는 중입니다");
    expect(listSlot?.textContent).not.toContain("아직 발행한 이전 호가 없습니다");
  });
});
