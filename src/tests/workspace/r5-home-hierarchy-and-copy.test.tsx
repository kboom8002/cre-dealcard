// @vitest-environment jsdom
/**
 * @file src/tests/workspace/r5-home-hierarchy-and-copy.test.tsx
 * @description R5-HOME Unit & Contract Suite (H01~H18, H25, H26)
 */

import React, { act } from "react";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import type { SupabaseClient } from "@supabase/supabase-js";
import * as HomeMod from "@/app/(broker)/broker/_components/BrokerHome4Doors";
import {
  getAggregatedBrokerHomeData,
  type AggregatedBrokerHomeData,
  type BrokerHomeResumeItem,
} from "@/domain/broker/home-aggregated";
import { WORKSPACE_IDENTITY } from "@/lib/ux/workspace-identity";

const { BrokerHome4Doors } = HomeMod;

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockPush = vi.fn();
const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    replace: vi.fn(),
    prefetch: vi.fn(),
    refresh: mockRefresh,
  }),
  usePathname: () => "/broker",
  useSearchParams: () => new URLSearchParams(),
}));

const RESUME_ITEM_MAIN: BrokerHomeResumeItem = {
  id: "im-main-1",
  kind: "im",
  title: "역삼동 코너 근생 수익형 빌딩",
  disambiguator: "서울특별시 강남구 역삼로 100 (역삼동)",
  statusText: "작성 중",
  timeAgo: "2분 전",
  href: "/broker/w/im?id=im-main-1",
};

const SIX_RECENT_ACTIVITIES: BrokerHomeResumeItem[] = [
  RESUME_ITEM_MAIN,
  {
    id: "dc-1",
    kind: "dealcard",
    title: "가상 강변빌딩",
    disambiguator: "서울 송파구",
    statusText: "발행됨",
    hasConfirmedDelivery: false,
    timeAgo: "1시간 전",
    href: "/broker/w/dealcards?id=dc-1",
  },
  {
    id: "mag-1",
    kind: "magazine",
    title: "12월 2주차 주간호",
    statusText: "작성 중",
    timeAgo: "어제",
    href: "/broker/w/newsletter?editionId=mag-1",
  },
  {
    id: "im-2",
    kind: "im",
    title: "가상 테헤란 오피스",
    disambiguator: "서울 강남구",
    statusText: "발행됨",
    timeAgo: "어제",
    href: "/broker/w/im?id=im-2",
  },
  {
    id: "dc-2",
    kind: "dealcard",
    title: "가상 성수 근생",
    disambiguator: "서울 성동구",
    statusText: "작성 중",
    timeAgo: "3일 전",
    href: "/broker/w/dealcards?id=dc-2",
  },
  {
    id: "mag-2",
    kind: "magazine",
    title: "월간 11월호",
    statusText: "발행됨",
    timeAgo: "2주 전",
    href: "/broker/w/newsletter?editionId=mag-2",
  },
];

function makeHomeData(
  mode: "resume" | "quick_memo" | "pending_gate" | "callback_today" | "empty" | "error",
  overrides?: Partial<AggregatedBrokerHomeData>,
): AggregatedBrokerHomeData {
  const baseDoors: AggregatedBrokerHomeData["doors"] = {
    magazine: {
      id: "magazine",
      title: "부동산뉴스",
      subtitle: "매일·매주·매달 고객에게 보낼 뉴스를 써요",
      href: "/broker/w/newsletter",
      icon: "📰",
      badge: { count: 3, label: "보유 3건", href: "/broker/w/newsletter?tab=list", highlight: true },
      shortcutNumber: 1,
    },
    dealcards: {
      id: "dealcards",
      title: "딜카드",
      subtitle: "매물을 적고, 주소를 가린 카드로 보내요",
      href: "/broker/w/dealcards",
      icon: "📄",
      badge: { count: 31, label: "보유 31건", href: "/broker/w/dealcards", highlight: true },
      shortcutNumber: 2,
    },
    im: {
      id: "im",
      title: "제안서(IM)",
      subtitle: "임대료와 수익률을 담은 제안서를 만들어요",
      href: "/broker/w/im",
      icon: "📊",
      badge: { count: 22, label: "보유 22건", href: "/broker/w/im", highlight: true },
      shortcutNumber: 3,
    },
    inbox: {
      id: "inbox",
      title: "고객 소통",
      subtitle: "누가 자료를 봤는지, 요청이 왔는지 확인해요",
      href: "/broker/w/inbox",
      icon: "💬",
      badge:
        mode === "pending_gate"
          ? { count: 2, label: "상세자료 요청 2건", href: "/broker/w/inbox?filter=todo", highlight: true }
          : { count: 4, label: "열람 4회", href: "/broker/w/inbox", highlight: true },
      shortcutNumber: 4,
    },
  };

  if (mode === "empty" || mode === "quick_memo" || mode === "error") {
    baseDoors.magazine.badge = {
      count: 0,
      label: mode === "error" ? "확인 불가" : "0건",
      href: "/broker/w/newsletter?tab=list",
      highlight: false,
      isError: mode === "error",
    };
    baseDoors.dealcards.badge = {
      count: 0,
      label: mode === "error" ? "확인 불가" : "0건",
      href: "/broker/w/dealcards",
      highlight: false,
      isError: mode === "error",
    };
    baseDoors.im.badge = {
      count: 0,
      label: mode === "error" ? "확인 불가" : "0건",
      href: "/broker/w/im",
      highlight: false,
      isError: mode === "error",
    };
    baseDoors.inbox.badge = {
      count: 0,
      label: mode === "error" ? "확인 불가" : "새 소식 없음",
      href: "/broker/w/inbox",
      highlight: false,
      isError: mode === "error",
    };
  }

const STATUTORY_INITIAL = {
  displayName: "김중개",
  company: "가상중개",
  representativeName: "김중개",
  officeRegNumber: "11560-2024-00088",
  officeAddress: "서울 강남구",
  phone: "010-0000-0000",
};

  const base: AggregatedBrokerHomeData = {
    userId: "r5-test-broker",
    profile: { displayName: "김중개", photoUrl: null, role: "broker" },
    statutory: {
      isComplete: true,
      filledCount: 5,
      totalCount: 5,
      missingLabels: [],
      initialValues: STATUTORY_INITIAL,
    },
    resumeItem:
      mode === "empty" || mode === "quick_memo" || mode === "error" ? null : RESUME_ITEM_MAIN,
    recentActivities:
      mode === "empty" || mode === "quick_memo" || mode === "error" ? [] : SIX_RECENT_ACTIVITIES,
    pendingRequestPreview:
      mode === "pending_gate"
        ? { count: 2, clientName: "박매수", buildingTitle: "역삼동 빌딩", timeAgo: "방금 전" }
        : null,
    scheduledCallbacks:
      mode === "callback_today"
        ? [
            {
              id: "cb-1",
              threadId: "thr-1",
              clientName: "이가상",
              buildingTitle: "서교동 근생",
              callbackAt: "2026-12-18T15:00:00Z",
              callbackLabel: "오늘 15:00",
              actionLabel: "전화 상담",
              note: "매수 조건 재안내",
            },
          ]
        : [],
    health: {
      dealsOk: mode !== "error",
      imOk: mode !== "error",
      magazineOk: mode !== "error",
      inboxOk: mode !== "error",
      fetchedAt: "2026-12-18T00:00:00Z",
    },
    trendHighlight: {
      headline: "강남·서초 10월 거래액과 최고가 제외 흐름을 바로 확인하세요",
      periodLabel: "2026년 10월 · 강남·서초",
      regionLabel: "강남·서초",
      href: "/broker/w/trends",
      synthetic: true,
    },
    doors: baseDoors,
  };

  return { ...base, ...overrides };
}

describe("CRE DealCard R5-HOME Unit & Contract Tests (H01~H18, H25, H26)", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    mockPush.mockClear();
    mockRefresh.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("H01: preserves Wave E1 Hyper-Essentialism testids and 4-door order (magazine → dealcards → im → inbox)", async () => {
    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("resume")} />);
    });

    const requiredIds = [
      "broker-home-4doors",
      "home-minimal-topbar",
      "home-brand-logo",
      "home-profile-btn",
      "home-doors-grid",
      "home-door-magazine",
      "home-door-dealcards",
      "home-door-im",
      "home-door-inbox",
      "home-primary-context-bar",
      "home-context-bar-title",
      "home-primary-cta",
    ];
    for (const id of requiredIds) {
      expect(container.querySelector(`[data-testid="${id}"]`), `Missing testid ${id}`).not.toBeNull();
    }

    const doorOrder = Array.from(
      container.querySelectorAll('[data-testid^="home-door-"]:not([data-testid^="home-door-badge-"])'),
    ).map((el) => el.getAttribute("data-testid"));
    expect(doorOrder).toEqual([
      "home-door-magazine",
      "home-door-dealcards",
      "home-door-im",
      "home-door-inbox",
    ]);

    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("error")} fetchError="네트워크 오류" onRetry={vi.fn()} />);
    });
    expect(container.querySelector('[data-testid="home-retry-btn"]')).not.toBeNull();

    const loadingDiv = document.createElement("div");
    document.body.appendChild(loadingDiv);
    const loadingRoot = createRoot(loadingDiv);
    await act(async () => {
      loadingRoot.render(<BrokerHome4Doors data={makeHomeData("empty")} isLoading />);
    });
    expect(loadingDiv.querySelector('[data-testid="home-context-bar-loading"]')).not.toBeNull();
    act(() => loadingRoot.unmount());
    loadingDiv.remove();
  });

  it("H02: enforces Hyper-Essentialism typography (door labels >=19px bold, context title bold)", async () => {
    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("resume")} />);
    });

    const doorLinks = Array.from(
      container.querySelectorAll('[data-testid^="home-door-"]:not([data-testid^="home-door-badge-"])'),
    );
    expect(doorLinks).toHaveLength(4);
    for (const door of doorLinks) {
      expect(door.textContent?.trim()).not.toBe("");
      expect(door.innerHTML).toContain("text-[19px] sm:text-[22px]");
    }
    const barTitle = container.querySelector('[data-testid="home-context-bar-title"]');
    expect(barTitle?.className).toContain("font-extrabold");
  });

  it("H03: enforces strictly 1 solid primary blue button (bg-[#1D4ED8], min-h-[56px]) across all 3 states", async () => {
    const modes: Array<"resume" | "quick_memo" | "pending_gate" | "empty"> = [
      "resume",
      "quick_memo",
      "pending_gate",
      "empty",
    ];
    for (const mode of modes) {
      await act(async () => {
        root.render(<BrokerHome4Doors data={makeHomeData(mode)} />);
      });
      const solidButtons = container.querySelectorAll('[data-solid-button="true"]');
      expect(solidButtons.length, `Expected 1 solid CTA for ${mode}`).toBe(1);
      expect(solidButtons[0].className).toContain("bg-[#1D4ED8]");
      expect(solidButtons[0].className).toContain("min-h-[56px]");
    }
  });

  it("H04: switches context bar strictly between pending_approval, resume_draft, and empty_first_memo", async () => {
    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("pending_gate")} />);
    });
    expect(container.querySelector('[data-testid="broker-home-4doors"]')?.getAttribute("data-home-state")).toBe("pending_approval");
    expect(container.querySelector('[data-testid="home-primary-cta"]')?.textContent).toContain("요청 보기");

    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("resume")} />);
    });
    expect(container.querySelector('[data-testid="broker-home-4doors"]')?.getAttribute("data-home-state")).toBe("resume_draft");
    expect(container.querySelector('[data-testid="home-primary-cta"]')?.textContent).toContain("이어서 쓰기");

    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("empty")} />);
    });
    expect(container.querySelector('[data-testid="broker-home-4doors"]')?.getAttribute("data-home-state")).toBe("empty_first_memo");
    expect(container.querySelector('[data-testid="home-primary-cta"]')?.textContent).toContain("메모 쓰기");
  });

  it("H05: freezes CTA target on pointerDown/focus (Click-Jump protection)", async () => {
    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("resume")} />);
    });
    const cta = container.querySelector('[data-testid="home-primary-cta"]') as HTMLAnchorElement;
    expect(cta.getAttribute("href")).toBe(RESUME_ITEM_MAIN.href);

    await act(async () => {
      cta.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    });
    // Underlying data flips to pending_gate while pointer/focus holds CTA
    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("pending_gate")} />);
    });
    const lockedCta = container.querySelector('[data-testid="home-primary-cta"]') as HTMLAnchorElement;
    expect(lockedCta.getAttribute("href")).toBe(RESUME_ITEM_MAIN.href);

    // Releasing focusout unlocks back to live pending_approval target
    await act(async () => {
      lockedCta.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    const unlockedCta = container.querySelector('[data-testid="home-primary-cta"]') as HTMLAnchorElement;
    expect(unlockedCta.getAttribute("href")).toBe("/broker/w/inbox?filter=todo");
  });

  it("H06: maps resume icon chip to document workspace identity and removes Sparkles", async () => {
    const fn = (HomeMod as Record<string, unknown>).resolveResumeIdentityId as
      | ((k: "dealcard" | "im" | "magazine") => string)
      | undefined;
    expect(typeof fn).toBe("function");
    expect(fn!("dealcard")).toBe("dealcards");
    expect(fn!("im")).toBe("im");
    expect(fn!("magazine")).toBe("magazine");
    expect(WORKSPACE_IDENTITY.im.softHex).toBeTruthy();

    const src = fs.readFileSync(
      path.resolve("src/app/(broker)/broker/_components/BrokerHome4Doors.tsx"),
      "utf-8",
    );
    expect(src).not.toContain("Sparkles");
  });

  it("H07: quick memo CTA uses #1D4ED8 only in empty_first_memo state, zero orange fill", async () => {
    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("quick_memo")} />);
    });
    const memoHeroBtn = container.querySelector('[data-testid="home-primary-cta"]');
    expect(memoHeroBtn?.className).toContain("bg-[#1D4ED8]");
    expect(memoHeroBtn?.className).toContain("min-h-[56px]");
    expect(memoHeroBtn?.className).not.toMatch(/FFF7ED|EA580C/);
    expect(memoHeroBtn?.textContent).toContain("메모 쓰기");
  });

  it("H08: door subtitles match copy.csv across getAggregatedBrokerHomeData and page.tsx fallback", async () => {
    const csvLines = fs
      .readFileSync(path.resolve("docs/CREDeal_UX_R5_HOME/knowledge/copy.csv"), "utf-8")
      .replace(/^\uFEFF/, "")
      .trim()
      .split(/\r?\n/)
      .map((line) => line.slice(1, -1).split('","'));

    const expectedSubtitles = {
      magazine: csvLines.find((r) => r[1] === "문 설명 · 부동산뉴스 (640px 이상)")?.[3],
      dealcards: csvLines.find((r) => r[1] === "문 설명 · 딜카드 (640px 이상)")?.[3],
      im: csvLines.find((r) => r[1] === "문 설명 · 제안서(IM) (640px 이상)")?.[3],
      inbox: csvLines.find((r) => r[1] === "문 설명 · 고객 소통 (640px 이상)")?.[3],
    };

    const ownerId = "r5-h08-user";
    const mockDb = {
      from: () => {
        const chain: Record<string, unknown> = {
          select: () => chain,
          eq: () => chain,
          neq: () => chain,
          in: () => chain,
          is: () => chain,
          or: () => chain,
          order: () => chain,
          limit: () => chain,
          maybeSingle: () => Promise.resolve({ data: null, error: null }),
          then: (resolve: (v: unknown) => void) => resolve({ data: [], count: 0, error: null }),
        };
        return chain;
      },
    } as unknown as SupabaseClient;

    const aggregated = await getAggregatedBrokerHomeData(mockDb, ownerId);
    expect(aggregated.doors.magazine.subtitle).toBe(expectedSubtitles.magazine);
    expect(aggregated.doors.dealcards.subtitle).toBe(expectedSubtitles.dealcards);
    expect(aggregated.doors.im.subtitle).toBe(expectedSubtitles.im);
    expect(aggregated.doors.inbox.subtitle).toBe(expectedSubtitles.inbox);

    const pageSrc = fs.readFileSync(path.resolve("src/app/(broker)/broker/page.tsx"), "utf-8");
    expect(pageSrc).toContain(`subtitle: "${expectedSubtitles.magazine}"`);
    expect(pageSrc).toContain(`subtitle: "${expectedSubtitles.dealcards}"`);
    expect(pageSrc).toContain(`subtitle: "${expectedSubtitles.im}"`);
    expect(pageSrc).toContain(`subtitle: "${expectedSubtitles.inbox}"`);
  });

  it("H09: HOME_DOOR_MINI_SUBTITLE stays concise (<=9 chars) and Home doors omit noisy subtitles", async () => {
    const miniMap = (HomeMod as Record<string, unknown>).HOME_DOOR_MINI_SUBTITLE as
      | Record<"magazine" | "dealcards" | "im" | "inbox", string>
      | undefined;
    expect(miniMap).toBeDefined();

    for (const id of ["magazine", "dealcards", "im", "inbox"] as const) {
      expect(miniMap![id].length).toBeLessThanOrEqual(9);
      expect(miniMap![id].replace(/\s+/g, "").length).toBeLessThanOrEqual(8);
    }

    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("resume")} />);
    });
    const text = container.textContent || "";
    expect(text).not.toContain("오늘의 중개 업무");
    expect(text).not.toContain("다른 최근 작업");
    expect(text).not.toContain("보유 31건");
    expect(text).not.toContain("시장동향");
  });

  it("H10: hides home-first-run-guide and legacy clutter across all Home states", async () => {
    for (const mode of ["empty", "resume", "pending_gate", "error"] as const) {
      await act(async () => {
        root.render(
          <BrokerHome4Doors
            data={makeHomeData(mode)}
            fetchError={mode === "error" ? "오류" : null}
          />,
        );
      });
      expect(container.querySelector('[data-testid="home-first-run-guide"]')).toBeNull();
      expect(container.textContent).not.toContain("다섯 가지 업무");
    }
  });

  it("H12: exposes accessible numeric badge solely on inbox door when pending count > 0", async () => {
    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("pending_gate")} />);
    });
    const inboxBadge = container.querySelector('[data-testid="home-door-badge-inbox"]');
    expect(inboxBadge?.getAttribute("aria-label")).toBe("승인 대기 2건");
    expect(inboxBadge?.textContent).toBe("2");
    expect(container.querySelector('[data-testid="home-door-badge-magazine"]')).toBeNull();
    expect(container.querySelector('[data-testid="home-door-badge-dealcards"]')).toBeNull();
    expect(container.querySelector('[data-testid="home-door-badge-im"]')).toBeNull();
  });

  it("H14: resolveHomeTrendSummary hides synthetic period/headline while keeping pure helper contract", () => {
    const resolver = (HomeMod as Record<string, unknown>).resolveHomeTrendSummary as
      | ((t: AggregatedBrokerHomeData["trendHighlight"]) => { headline: string; periodLabel: string } | null)
      | undefined;
    expect(typeof resolver).toBe("function");
    expect(resolver!(null)).toBeNull();
    expect(resolver!(undefined)).toBeNull();
    expect(
      resolver!({
        headline: "가상 요약",
        periodLabel: "2026년 10월 · 강남·서초",
        regionLabel: "강남·서초",
        href: "/broker/w/trends",
        synthetic: true,
      }),
    ).toBeNull();
    expect(
      resolver!({ headline: "A", periodLabel: "", regionLabel: "강남", href: "/broker/w/trends" }),
    ).toBeNull();
    expect(
      resolver!({
        headline: "A",
        periodLabel: "2026년 10월 · 강남·서초",
        regionLabel: "강남·서초",
        href: "/broker/w/trends",
      }),
    ).toEqual({ headline: "A", periodLabel: "2026년 10월 · 강남·서초" });
  });

  it("H16: removes raw 🔔 📞 📈 emojis across all Home states", async () => {
    for (const mode of ["pending_gate", "callback_today", "resume", "empty"] as const) {
      await act(async () => {
        root.render(<BrokerHome4Doors data={makeHomeData(mode)} />);
      });
      const text = container.textContent || "";
      expect(text).not.toContain("🔔");
      expect(text).not.toContain("📞");
      expect(text).not.toContain("📈");
    }
  });

  it("H17: home source uses no <14px text classes (text-xs, text-[10..13px])", () => {
    const src = fs.readFileSync(
      path.resolve("src/app/(broker)/broker/_components/BrokerHome4Doors.tsx"),
      "utf-8",
    );
    expect(src).not.toMatch(/\btext-xs\b|\btext-\[(?:10|11|12|13)px\]/);
  });

  it("H18: error state shows retry button and keeps 4 door links without clutter", async () => {
    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("error")} fetchError="불러오기 실패" onRetry={vi.fn()} />);
    });
    expect(container.querySelector('[data-testid="home-retry-btn"]')?.textContent).toContain(
      "다시 불러오기",
    );
    expect(
      container.querySelectorAll('[data-testid^="home-door-"]:not([data-testid^="home-door-badge-"])'),
    ).toHaveLength(4);
    expect(container.textContent).not.toContain("0건");
  });

  it("H26: selectOtherRecentActivities excludes resumeItem and caps at 6 (helper contract)", () => {
    const selector = (HomeMod as Record<string, unknown>).selectOtherRecentActivities as
      | ((
          acts: readonly BrokerHomeResumeItem[],
          resume: Pick<BrokerHomeResumeItem, "href"> | null,
          limit?: number,
        ) => BrokerHomeResumeItem[])
      | undefined;
    expect(typeof selector).toBe("function");

    expect(selector!(SIX_RECENT_ACTIVITIES, RESUME_ITEM_MAIN)).toHaveLength(5);
    const eightItems = [
      ...SIX_RECENT_ACTIVITIES,
      { id: "x7", title: "7", statusText: "작성 중", timeAgo: "1주 전", href: "/a7" },
      { id: "x8", title: "8", statusText: "작성 중", timeAgo: "1주 전", href: "/a8" },
    ];
    expect(selector!(eightItems, null)).toHaveLength(6);
    expect(selector!([RESUME_ITEM_MAIN], RESUME_ITEM_MAIN)).toEqual([]);
    expect(selector!([], RESUME_ITEM_MAIN)).toEqual([]);
  });
});
