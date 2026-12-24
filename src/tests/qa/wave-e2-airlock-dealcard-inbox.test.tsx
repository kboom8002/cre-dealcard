// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/broker/w/inbox",
  useSearchParams: () => new URLSearchParams(),
}));

import { extractMemoRedactionChips } from "@/lib/deal-card/memo-redaction-chips";
import { PairedMemoTopCard } from "@/components/broker/deal-card/PairedMemoTopCard";
import { PreSendConfirmationSheet } from "@/components/broker/deal-card/PreSendConfirmationSheet";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";
import { InboxListColumn } from "@/app/(broker)/broker/w/inbox/_components/InboxListColumn";
import { InboxEditorColumn } from "@/app/(broker)/broker/w/inbox/_components/InboxEditorColumn";
import type { Card4Data } from "@/lib/deal-card/card4-schema";
import type { InboxThreadItem } from "@/app/(broker)/broker/w/inbox/_components/inbox-types";

const SAMPLE_CARD4: Card4Data = {
  region: "강남구 역삼동",
  use: "근린생활시설",
  area: "연면적 280평",
  priceBand: "80~90억",
  headline: "역삼동 코너 수익형 근생",
  points: ["역 도보 3분 입지", "전층 만실 안정 운용", "대지 120평 코너"],
  posture: "yield",
};

function makeThread(overrides: Partial<InboxThreadItem> = {}): InboxThreadItem {
  return {
    id: "th-e2-1",
    sourceKind: "gate_request",
    clientName: "이정민 이사",
    clientPhone: "010-1234-5678",
    clientCompany: "정민인베스트",
    clientGrade: "VIP",
    clientRole: "buyer",
    status: "active",
    gateStatus: "approved",
    buildingId: "b-e2",
    buildingTitle: "역삼동 근생빌딩",
    latestEvent: "상세 제안서 열람",
    updatedAt: "2026-12-24T01:00:00.000Z",
    lastActivityAt: "2026-12-24T01:00:00.000Z",
    openCount: 2,
    isRead: true,
    shareToken: "tok-e2",
    events: [
      {
        id: "ev-1",
        timestamp: "2026-12-24T01:00:00.000Z",
        eventType: "im_open",
        label: "제안서 열람",
        description: "수익률 페이지 확인",
      } as never,
    ],
    budget: "100억",
    preferredRegion: "강남구",
    ...overrides,
  };
}

describe("Wave E2 — Dark Airlock · Memo Redaction Vault · Inbox 2-Zone Master-Detail", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("AD-05: extractMemoRedactionChips detects jibun, phone, building, tenant and respects whitelist", () => {
    const memo =
      "역삼동 823-24 청송빌딩 테헤란로 152, 스타벅스 1층 입점, 소유주 010-9876-5432, 도보 3분, 연면적 280평, 근생빌딩";
    const chips = extractMemoRedactionChips(memo);
    const byKind = (kind: string) => chips.filter((c) => c.kind === kind).map((c) => c.token);

    expect(byKind("phone")).toContain("010-9876-5432");
    expect(byKind("jibun").some((t) => t.includes("823-24"))).toBe(true);
    expect(byKind("jibun").some((t) => t.includes("테헤란로 152"))).toBe(true);
    expect(byKind("building").some((t) => t.includes("청송빌딩"))).toBe(true);
    expect(byKind("tenant").some((t) => t.includes("스타벅스"))).toBe(true);

    // Negative whitelist checks
    const allTokens = chips.map((c) => c.token).join(" ");
    expect(allTokens).not.toContain("도보 3분");
    expect(allTokens).not.toContain("280평");
    expect(allTokens).not.toContain("근생빌딩");

    // Release toggle marks only selected key inactive
    const phoneKey = chips.find((c) => c.kind === "phone")!.key;
    const afterRelease = extractMemoRedactionChips(memo, new Set([phoneKey]));
    expect(afterRelease.find((c) => c.key === phoneKey)?.active).toBe(false);
    expect(afterRelease.find((c) => c.key !== phoneKey)?.active).toBe(true);
  });

  it("AD-05: PairedMemoTopCard renders #F8FAFC vault and interactive redaction chips without verbose prose", async () => {
    await act(async () => {
      root.render(
        <PairedMemoTopCard
          mode="capture"
          memoText="역삼동 823-24 청송빌딩 010-2222-3333 스타벅스 입점"
          onMemoTextChange={vi.fn()}
          onGenerateFromMemo={vi.fn()}
          onOpenMemoImportModal={vi.fn()}
          isGenerating={false}
        />,
      );
    });

    const vault = container.querySelector('[data-testid="dealcard-memo-vault"]');
    expect(vault).not.toBeNull();
    expect(vault?.className).toContain("bg-[#F8FAFC]");
    expect(vault?.className).toContain("border-l-[3px]");

    const chipButtons = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[data-testid^="memo-redaction-chip-"]'),
    );
    expect(chipButtons.length).toBeGreaterThanOrEqual(3);
    expect(chipButtons[0].getAttribute("aria-pressed")).toBe("true");
    expect(container.textContent).not.toContain("번지·소유주 연락처·임차인 상호·비공개 메모는 고객에게 자동으로 가려져요");

    await act(async () => {
      chipButtons[0].click();
    });
    expect(chipButtons[0].getAttribute("aria-pressed")).toBe("false");
  });

  it("AD-04 / AD-06: PreSendConfirmationSheet renders #0F172A dark airlock, redacted chips, and honest Kakao label", async () => {
    await act(async () => {
      root.render(
        <PreSendConfirmationSheet
          isOpen={true}
          onClose={vi.fn()}
          card4={SAMPLE_CARD4}
          dealId="deal-e2"
          isSaved={true}
          isPublished={false}
          redactedMemoTokens={["823-24", "010-2222-3333"]}
          statutoryMissingLabels={["대표자 성명"]}
          onFlushSave={vi.fn(async () => true)}
        />,
      );
    });

    const airlock = container.querySelector('[data-airlock-stage="dark"]');
    expect(airlock).not.toBeNull();
    expect(airlock?.getAttribute("data-theme-lock")).toBe("dark");
    expect(airlock?.className).toContain("bg-[#0F172A]");

    const tokenBox = container.querySelector('[data-testid="presend-redacted-token-chips"]');
    expect(tokenBox?.textContent).toContain("823-24");
    expect(tokenBox?.textContent).toContain("010-2222-3333");

    const kakaoBtn = container.querySelector('[data-testid="presend-kakao-btn"]');
    expect(kakaoBtn?.textContent).toContain("카톡에서 대상 선택해 전달");
    expect(kakaoBtn?.textContent).not.toContain("카톡 열기");
  });

  it("AD-03: WorkspaceShell hidePreviewColumn omits Column 3 and mobile preview switcher", async () => {
    await act(async () => {
      root.render(
        <WorkspaceShell
          workspace="inbox"
          hidePreviewColumn={true}
          listSlot={<div>LIST</div>}
          editorSlot={<div>EDITOR</div>}
          previewSlot={<div>SHOULD_NOT_RENDER</div>}
        />,
      );
    });

    expect(container.querySelector('[data-testid="workspace-col-list"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="workspace-col-editor"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="workspace-col-preview"]')).toBeNull();
    expect(container.querySelector('[data-testid="mobile-tab-preview"]')).toBeNull();
    expect(container.querySelector('[data-testid="workspace-editor-preview-drawer-btn"]')).toBeNull();
    expect(container.textContent).not.toContain("SHOULD_NOT_RENDER");
  });

  it("AD-03: InboxListColumn folds anonymous views into single '이름 없음 N ›' row and InboxEditorColumn embeds unified timeline", async () => {
    const onFilterChange = vi.fn();
    const anonThread = makeThread({
      id: "view_1",
      clientName: "익명 열람객",
      clientPhone: "",
      clientEmail: "",
      openCount: 3,
      sourceKind: undefined,
      gateStatus: "none",
    });
    const regThread = makeThread();

    await act(async () => {
      root.render(
        <InboxListColumn
          threads={[regThread, anonThread]}
          filteredThreads={[regThread]}
          pendingCount={0}
          activeThread={regThread}
          activeFilter="registered"
          searchQuery=""
          viewMode="simple"
          busyAction={null}
          onFilterChange={onFilterChange}
          onSearchChange={vi.fn()}
          onViewModeChange={vi.fn()}
          onSelectThread={vi.fn()}
          onApproveAndSendIm={vi.fn()}
          onOpenNewClientModal={vi.fn()}
          onOpenBulkImportModal={vi.fn()}
        />,
      );
    });

    const foldRow = container.querySelector('[data-testid="inbox-anonymous-fold-row"]') as HTMLButtonElement;
    expect(foldRow).not.toBeNull();
    expect(foldRow.textContent).toContain("이름 없음 1");
    await act(async () => {
      foldRow.click();
    });
    expect(onFilterChange).toHaveBeenCalledWith("anonymous");

    // Embedded timeline inside InboxEditorColumn
    await act(async () => {
      root.render(
        <InboxEditorColumn
          activeThread={regThread}
          allThreads={[regThread]}
          embedTimeline={true}
          busyAction={null}
          kakaoHeadline="안내"
          kakaoBrief="안녕하세요"
          onKakaoHeadlineChange={vi.fn()}
          onKakaoBriefChange={vi.fn()}
          onSaveCallNote={vi.fn()}
          onApproveAndSendIm={vi.fn()}
          onRejectRequest={vi.fn()}
          onArchiveThread={vi.fn()}
          onToggleNewsletter={vi.fn()}
        />,
      );
    });

    expect(container.querySelector('[data-testid="inbox-unified-timeline-section"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="inbox-inline-client-details"]')).not.toBeNull();
  });
});
