// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: () => "/broker",
  useSearchParams: () => new URLSearchParams(),
}));

import {
  BrokerHome4Doors,
  resolveHomeContextState,
} from "@/app/(broker)/broker/_components/BrokerHome4Doors";
import { DEFAULT_WORKSPACE_TABS } from "@/components/workspace/WorkspaceBottomNav";
import { WORKSPACE_IDENTITY_ORDER } from "@/lib/ux/workspace-identity";
import { reconcileDealCardHeadlineWithUse } from "@/lib/deal-card/readiness";
import { stripDuplicateListTimestamp } from "@/app/(broker)/broker/w/dealcards/_components/DealCardListColumn";
import { deriveCadenceIssueMeta } from "@/lib/magazine/newsletter-cadence";
import {
  InboxEditorColumn,
  resolveRequestedMaterials,
} from "@/app/(broker)/broker/w/inbox/_components/InboxEditorColumn";
import type { AggregatedBrokerHomeData } from "@/domain/broker/home-aggregated";
import type { InboxThreadItem } from "@/app/(broker)/broker/w/inbox/_components/inbox-types";

function makeHomeData(overrides: {
  pendingCount?: number;
  resumeItem?: AggregatedBrokerHomeData["resumeItem"];
} = {}): AggregatedBrokerHomeData {
  const pending = overrides.pendingCount ?? 0;
  return {
    userId: "u-test",
    profile: { displayName: "서교석", photoUrl: null, role: "broker" },
    resumeItem: overrides.resumeItem ?? null,
    health: {
      dealsOk: true,
      imOk: true,
      magazineOk: true,
      inboxOk: true,
      fetchedAt: "2026-12-24T00:00:00.000Z",
    },
    doors: {
      magazine: {
        id: "magazine",
        title: "부동산뉴스",
        subtitle: "",
        href: "/broker/w/newsletter",
        icon: "📰",
        badge: { count: 8, label: "보유 8건", href: "/broker/w/newsletter" },
        shortcutNumber: 1,
      },
      dealcards: {
        id: "dealcards",
        title: "딜카드",
        subtitle: "",
        href: "/broker/w/dealcards",
        icon: "📄",
        badge: { count: 82, label: "보유 82건", href: "/broker/w/dealcards" },
        shortcutNumber: 2,
      },
      im: {
        id: "im",
        title: "제안서(IM)",
        subtitle: "",
        href: "/broker/w/im",
        icon: "📊",
        badge: { count: 43, label: "보유 43건", href: "/broker/w/im" },
        shortcutNumber: 3,
      },
      inbox: {
        id: "inbox",
        title: "고객 소통",
        subtitle: "",
        href: "/broker/w/inbox",
        icon: "💬",
        badge: { count: pending, label: pending > 0 ? `상세자료 요청 ${pending}건` : "", href: "/broker/w/inbox" },
        shortcutNumber: 4,
      },
    },
  };
}

describe("Wave E0 — 6 Live Defects & P0 Customer Approval Safety", () => {
  it("Defect #1: create buttons use mobile-first cascading classes without max-xl overrides", () => {
    const dcSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/(broker)/broker/w/dealcards/_components/DealCardListColumn.tsx"),
      "utf8",
    );
    const imSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/(broker)/broker/w/im/_components/ImListSidebar.tsx"),
      "utf8",
    );
    expect(dcSrc).not.toContain("max-xl:text-white");
    expect(dcSrc).toContain("xl:text-[#0F172A]");
    expect(imSrc).not.toContain("max-xl:text-white");
    expect(imSrc).toContain("xl:text-[#0F172A]");
  });

  it("Defect #2: reconciles mismatched 근생 headline with explicit 업무시설/오피스/숙박/토지 use", () => {
    expect(reconcileDealCardHeadlineWithUse("역삼동 역세권 근생 빌딩", "업무시설")).toBe(
      "역삼동 역세권 업무시설 빌딩",
    );
    expect(reconcileDealCardHeadlineWithUse("성수동 근린생활시설 매물", "오피스")).toBe(
      "성수동 업무시설 매물",
    );
    expect(reconcileDealCardHeadlineWithUse("서교동 역세권 근생 빌딩", "제2종근린생활시설")).toBe(
      "서교동 역세권 근생 빌딩",
    );
    expect(reconcileDealCardHeadlineWithUse("마포 코너 근생", "숙박")).toBe("마포 코너 숙박시설");
  });

  it("Defect #3: strips redundant parenthesized Korean timestamps from DealCard list titles", () => {
    expect(stripDuplicateListTimestamp("역삼대로변 임대차 승계 근생 (12월 18일(금) 오전 11:49)")).toBe(
      "역삼대로변 임대차 승계 근생",
    );
    expect(stripDuplicateListTimestamp("성수동 사옥형 빌딩")).toBe("성수동 사옥형 빌딩");
  });

  it("Defect #4: weekly issue label follows KS/ISO Thursday rule (2026-12-21~27 -> 4주차)", () => {
    const meta = deriveCadenceIssueMeta("weekly", { dateStr: "2026-12-22" });
    expect(meta.yearMonthLabel).toBe("2026년 12월 4주차 주간호");
    expect(meta.rangeLabel).toBe("12.21~12.27");
  });

  it("Defect #5 & P0: renders 렌트롤 chip, recipient-named approve button, and 10s cancelable grace bar", async () => {
    vi.useFakeTimers();
    try {
      expect(resolveRequestedMaterials("투자 심의용 렌트롤 자료 열람을 신청합니다.")).toEqual([
        "제안서",
        "렌트롤",
      ]);
      expect(resolveRequestedMaterials("상세 제안서 요청합니다.")).toEqual(["제안서"]);

      const onApprove = vi.fn();
      const thread: InboxThreadItem = {
        id: "th-1",
        sourceKind: "gate_request",
        clientName: "이정민 이사 (정민인베스트)",
        clientPhone: "010-1234-5678",
        clientCompany: "정민인베스트",
        clientGrade: "VIP",
        clientRole: "buyer",
        status: "pending_gate",
        gateStatus: "pending",
        buildingId: "b-1",
        buildingTitle: "쌍림동 근생빌딩",
        latestEvent: "투자 심의용 렌트롤 자료 열람을 신청합니다.",
        detail: "투자 심의용 렌트롤 자료 열람을 신청합니다.",
        cleanMessage: "투자 심의용 렌트롤 자료 열람을 신청합니다.",
        updatedAt: "2026-12-24T00:00:00.000Z",
        lastActivityAt: "2026-12-24T00:00:00.000Z",
        openCount: 1,
        isRead: false,
        shareToken: "tok-1",
        events: [],
        budget: "100억",
        preferredRegion: "중구",
        hasIm: true,
      };

      const container = document.createElement("div");
      document.body.appendChild(container);
      const root = createRoot(container);

      await act(async () => {
        root.render(
          <InboxEditorColumn
            activeThread={thread}
            allThreads={[thread]}
            inventory={[
              {
                buildingId: "b-1",
                title: "쌍림동 근생빌딩",
                region: "중구",
                priceBand: "100억대",
                askingPriceManwon: 1000000,
                capRatePct: 4.5,
                hasIm: true,
              },
            ]}
            busyAction={null}
            kakaoHeadline=""
            kakaoBrief=""
            onKakaoHeadlineChange={vi.fn()}
            onKakaoBriefChange={vi.fn()}
            onApproveAndSendIm={onApprove}
            onRejectRequest={vi.fn()}
            onArchiveThread={vi.fn()}
          />,
        );
      });

      expect(container.querySelector('[data-testid="inbox-material-chip-rentroll"]')?.textContent).toBe(
        "렌트롤",
      );
      const approveBtn = container.querySelector(
        '[data-testid="approve-gate-primary-btn"]',
      ) as HTMLButtonElement;
      expect(approveBtn.textContent).toBe("이정민 님 열람 승인");
      expect(container.textContent).not.toContain("승인하고 고객에게 제안서 열어주기");

      // Click starts 10s cancelable grace countdown — does NOT call API immediately
      await act(async () => {
        approveBtn.click();
      });
      expect(onApprove).not.toHaveBeenCalled();
      expect(container.querySelector('[data-testid="approve-grace-bar"]')?.textContent).toContain("10초");

      // Clicking 되돌리기 cancels with zero API mutation
      const undoBtn = container.querySelector('[data-testid="approve-grace-undo-btn"]') as HTMLButtonElement;
      await act(async () => {
        undoBtn.click();
      });
      await act(async () => {
        vi.advanceTimersByTime(11_000);
      });
      expect(onApprove).not.toHaveBeenCalled();

      // Re-click: no instant-bypass button (prevents accidental double-tap); commits after 10s countdown
      const approveBtn2 = container.querySelector(
        '[data-testid="approve-gate-primary-btn"]',
      ) as HTMLButtonElement;
      await act(async () => {
        approveBtn2.click();
      });
      expect(container.querySelector('[data-testid="approve-grace-now-btn"]')).toBeNull();
      for (let tick = 0; tick < 11; tick += 1) {
        await act(async () => {
          vi.advanceTimersByTime(1_000);
        });
      }
      expect(onApprove).toHaveBeenCalledTimes(1);

      await act(async () => root.unmount());
      container.remove();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Wave E1 — Hyper-Essentialism 4-Door Home & Quiet Shell", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("AD-02 / AD-08: WORKSPACE_IDENTITY_ORDER & mobile bottom nav are strictly 4 pure noun items", () => {
    expect(WORKSPACE_IDENTITY_ORDER).toEqual(["magazine", "dealcards", "im", "inbox"]);
    expect(DEFAULT_WORKSPACE_TABS.map((t) => t.id)).toEqual(["magazine", "dealcards", "im", "inbox"]);
    expect(DEFAULT_WORKSPACE_TABS.map((t) => t.label)).toEqual(["뉴스", "딜카드", "제안서", "고객"]);
  });

  it("AD-01: State A/B/C resolver + serene 4-door Home with zero clutter and 1 blue CTA", async () => {
    expect(resolveHomeContextState({ pendingApprovalCount: 2, resumeItem: null })).toBe(
      "pending_approval",
    );
    expect(
      resolveHomeContextState({
        pendingApprovalCount: 0,
        resumeItem: { id: "r1", kind: "magazine", title: "강남 거래", statusText: "작성 중", timeAgo: "어제", href: "/broker/w/newsletter" },
      }),
    ).toBe("resume_draft");
    expect(resolveHomeContextState({ pendingApprovalCount: 0, resumeItem: null })).toBe(
      "empty_first_memo",
    );

    // State B (sketch reference state)
    await act(async () => {
      root.render(
        <BrokerHome4Doors
          data={makeHomeData({
            resumeItem: {
              id: "nl-1",
              kind: "magazine",
              title: "강남 거래가 우위, 세수 부담 병존",
              editionLabel: "주간호",
              statusText: "작성 중",
              timeAgo: "어제",
              href: "/broker/w/newsletter?editionId=nl-1",
            },
          })}
        />,
      );
    });

    expect(container.querySelectorAll('a[data-testid^="home-door-"]')).toHaveLength(4);
    expect(container.querySelectorAll('[data-solid-button="true"]')).toHaveLength(1);
    const text = container.textContent ?? "";
    expect(text).not.toContain("오늘의 중개 업무");
    expect(text).not.toContain("시장동향");
    expect(text).not.toContain("다른 최근 작업");
    expect(text).not.toContain("매도인 전화를");
    expect(text).not.toContain("보유 82건");
    expect(container.querySelector('[data-testid="home-primary-cta"]')?.textContent).toContain(
      "이어서 쓰기",
    );

    // State C (pending customer requests swap bottom bar + rose badge on inbox door)
    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData({ pendingCount: 2 })} />);
    });
    expect(container.querySelector('[data-testid="home-door-badge-inbox"]')?.textContent).toBe("2");
    expect(container.querySelector('[data-testid="home-primary-cta"]')?.textContent).toContain(
      "요청 보기",
    );
    expect(container.querySelectorAll('[data-solid-button="true"]')).toHaveLength(1);

    // State A (0->1 empty state keeps exact 4 doors + 1 action bar)
    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData({ pendingCount: 0, resumeItem: null })} />);
    });
    expect(container.querySelector('[data-testid="home-primary-cta"]')?.textContent).toContain(
      "메모 쓰기",
    );
    expect(container.querySelectorAll('[data-solid-button="true"]')).toHaveLength(1);
  });
});
