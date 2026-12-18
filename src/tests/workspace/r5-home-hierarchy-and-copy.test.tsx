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

  it("H01: preserves all plan-home-r5 §2-3 testids and 4-door order (magazine → dealcards → im → inbox)", async () => {
    // 1. resume with incomplete statutory (renders statutory collapsed bar + profile missing badge)
    await act(async () => {
      root.render(
        <BrokerHome4Doors
          data={makeHomeData("resume", {
            statutory: {
              isComplete: false,
              filledCount: 2,
              totalCount: 5,
              missingLabels: ["상호명"],
              initialValues: {
                displayName: "김중개",
                company: "",
                representativeName: "김중개",
                officeRegNumber: "",
                officeAddress: "",
                phone: "010-0000-0000",
              },
            },
          })}
        />,
      );
    });

    const requiredInResume = [
      "home-studio-header",
      "home-header-toolbar",
      "home-mobile-tools-toggle-btn",
      "home-secondary-tools-tray",
      "home-shortcuts-toggle-btn",
      "home-profile-settings-btn",
      "home-profile-missing-badge",
      "home-primary-hero",
      "home-resume-bar",
      "home-resume-factual-status",
      "home-resume-kind-prefix",
      "home-resume-primary-link",
      "home-recent-activities-toggle",
      "home-quick-memo-card",
      "home-quick-new-memo-btn",
      "home-four-doors-grid",
      "home-door-card-magazine",
      "home-door-card-dealcards",
      "home-door-card-im",
      "home-door-card-inbox",
      "home-door-badge-magazine",
      "home-door-badge-dealcards",
      "home-door-badge-im",
      "home-door-badge-inbox",
      "home-task-magazine",
      "home-task-dealcards",
      "home-task-im",
      "home-task-inbox",
      "home-task-trends",
      "home-statutory-collapsed-bar",
      "home-statutory-reopen-btn",
      "quick-setup-dismiss-btn",
    ];
    for (const id of requiredInResume) {
      expect(container.querySelector(`[data-testid="${id}"]`), `Missing testid ${id}`).not.toBeNull();
    }

    const doorOrder = Array.from(
      container.querySelectorAll('[data-testid^="home-door-card-"]'),
    ).map((el) => el.getAttribute("data-testid"));
    expect(doorOrder).toEqual([
      "home-door-card-magazine",
      "home-door-card-dealcards",
      "home-door-card-im",
      "home-door-card-inbox",
    ]);

    // Check recent toggle opens home-recent-activities-list & child testids
    const toggleBtn = container.querySelector('[data-testid="home-recent-activities-toggle"]') as HTMLButtonElement;
    await act(async () => {
      toggleBtn.click();
    });
    expect(container.querySelector('[data-testid="home-recent-activities-list"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="home-recent-activity-dealcard-dc-1"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="recent-activity-kind-title"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="recent-activity-status"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="recent-activity-time"]')).not.toBeNull();

    // Check pending_gate, callback_today, filtered_empty, error, loading testids
    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("pending_gate")} />);
    });
    expect(container.querySelector('[data-testid="home-pending-requests-banner"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="home-secondary-actions-bar"]')).not.toBeNull();

    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("callback_today")} />);
    });
    expect(container.querySelector('[data-testid="home-today-callbacks-section"]')).not.toBeNull();

    await act(async () => {
      root.render(
        <BrokerHome4Doors
          data={makeHomeData("empty")}
          hasActiveFilter
          activeFilterLabel="역삼동"
          onClearFilters={vi.fn()}
        />,
      );
    });
    expect(container.querySelector('[data-testid="home-filtered-empty-state"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="home-clear-filters-btn"]')).not.toBeNull();

    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("error")} fetchError="네트워크 오류" />);
    });
    expect(container.querySelector('[data-testid="home-health-error-banner"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="home-health-retry-btn"]')).not.toBeNull();

    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("empty")} isLoading />);
    });
    expect(container.querySelector('[data-testid="home-loading-skeleton"]')).not.toBeNull();
  });

  it("H02: fixes typographic hierarchy classes (resume h2 sm:text-2xl > door h3 sm:text-xl)", async () => {
    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("resume")} />);
    });

    const resumeH2 = container.querySelector('[data-testid="home-resume-bar"] h2');
    expect(resumeH2?.className).toContain("text-sm");
    expect(resumeH2?.className).toContain("sm:text-2xl");

    const doorTitles = Array.from(container.querySelectorAll('[data-testid^="home-door-card-"] h3'));
    expect(doorTitles).toHaveLength(4);
    for (const h3 of doorTitles) {
      expect(h3.className).toContain("text-base");
      expect(h3.className).toContain("sm:text-xl");
      expect(h3.className).not.toContain("sm:text-2xl");
    }
  });

  it("H03: enforces at most 1 filled primary blue button (bg-[#1E40AF]) per hero state", async () => {
    const expected: Array<["resume" | "quick_memo" | "pending_gate" | "callback_today", number]> = [
      ["resume", 1],
      ["quick_memo", 1],
      ["pending_gate", 0],
      ["callback_today", 0],
    ];
    for (const [mode, count] of expected) {
      await act(async () => {
        root.render(<BrokerHome4Doors data={makeHomeData(mode)} />);
      });
      const filled = Array.from(container.querySelectorAll("a, button")).filter((el) =>
        el.className.includes("bg-[#1E40AF]"),
      );
      expect(filled.length, `Unexpected filled blue button count for ${mode}`).toBe(count);
    }
  });

  it("H04: groups now-actions in home-now-group ONLY when primaryHeroKind === resume", async () => {
    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("resume")} />);
    });
    const resumeGroup = container.querySelector('[data-testid="home-now-group"]');
    expect(resumeGroup?.getAttribute("data-grouped")).toBe("true");
    expect(resumeGroup?.className).toContain("sm:divide-y");

    for (const mode of ["quick_memo", "pending_gate", "callback_today"] as const) {
      await act(async () => {
        root.render(<BrokerHome4Doors data={makeHomeData(mode)} />);
      });
      const grp = container.querySelector('[data-testid="home-now-group"]');
      expect(grp).not.toBeNull();
      expect(grp?.getAttribute("data-grouped")).toBeNull();
      expect(grp?.className).toContain("space-y-1 sm:space-y-2");
    }
  });

  it("H05: splits resume disambiguator onto a second line while keeping '제목 · 주소' textContent", async () => {
    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("resume")} />);
    });
    const disambig = container.querySelector('[data-testid="home-resume-disambiguator"]');
    expect(disambig).not.toBeNull();
    const resumeBar = container.querySelector('[data-testid="home-resume-bar"]');
    expect(resumeBar?.textContent).toContain(
      "역삼동 코너 근생 수익형 빌딩 · 서울특별시 강남구 역삼로 100 (역삼동)",
    );

    await act(async () => {
      root.render(
        <BrokerHome4Doors
          data={makeHomeData("resume", {
            resumeItem: { ...RESUME_ITEM_MAIN, disambiguator: undefined },
          })}
        />,
      );
    });
    expect(container.querySelector('[data-testid="home-resume-disambiguator"]')).toBeNull();
  });

  it("H06: maps resume icon chip to document workspace identity and removes Sparkles", async () => {
    const fn = (HomeMod as Record<string, unknown>).resolveResumeIdentityId as
      | ((k: "dealcard" | "im" | "magazine") => string)
      | undefined;
    expect(typeof fn).toBe("function");
    expect(fn!("dealcard")).toBe("dealcards");
    expect(fn!("im")).toBe("im");
    expect(fn!("magazine")).toBe("magazine");

    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("resume")} />);
    });
    const chip = container.querySelector('[data-testid="home-resume-identity-chip"]');
    expect(chip).not.toBeNull();
    expect(chip?.className).toContain(WORKSPACE_IDENTITY.im.softBgClass);

    const src = fs.readFileSync(
      path.resolve("src/app/(broker)/broker/_components/BrokerHome4Doors.tsx"),
      "utf-8",
    );
    expect(src).not.toContain("Sparkles");
  });

  it("H07: quick memo button uses filled blue only in quick_memo hero, neutral outline otherwise, zero orange fill", async () => {
    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("quick_memo")} />);
    });
    const memoHeroBtn = container.querySelector('[data-testid="home-quick-new-memo-btn"]');
    expect(memoHeroBtn?.className).toContain("bg-[#1E40AF]");
    expect(memoHeroBtn?.className).toContain("min-h-[53px]");
    expect(memoHeroBtn?.className).not.toMatch(/FFF7ED|EA580C/);
    expect(memoHeroBtn?.textContent).toContain("매물 메모 쓰기");

    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("resume")} />);
    });
    const memoSubBtn = container.querySelector('[data-testid="home-quick-new-memo-btn"]');
    expect(memoSubBtn?.className).toContain("border-[#64748B]");
    expect(memoSubBtn?.className).toContain("min-h-[53px]");
    expect(memoSubBtn?.className).not.toMatch(/FFF7ED|EA580C/);
    expect(memoSubBtn?.textContent).toContain("매물 메모 쓰기");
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

  it("H09: renders 4 mobile 1-line door descriptions matching HOME_DOOR_MINI_SUBTITLE (<=9 chars)", async () => {
    const miniMap = (HomeMod as Record<string, unknown>).HOME_DOOR_MINI_SUBTITLE as
      | Record<"magazine" | "dealcards" | "im" | "inbox", string>
      | undefined;
    expect(miniMap).toBeDefined();

    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("resume")} />);
    });

    for (const id of ["magazine", "dealcards", "im", "inbox"] as const) {
      const el = container.querySelector(`[data-testid="home-door-mini-${id}"]`);
      expect(el, `Missing mini subtitle for ${id}`).not.toBeNull();
      expect(el?.className).toContain("sm:hidden");
      expect(el?.className).toContain("truncate");
      expect(el?.textContent?.trim()).toBe(miniMap![id]);
      expect(miniMap![id].length).toBeLessThanOrEqual(9);
      expect(miniMap![id].replace(/\s+/g, "").length).toBeLessThanOrEqual(8);
    }
  });

  it("H10: shows home-first-run-guide ONLY in empty state and hides in ready/error/filtered_empty/loading", async () => {
    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("empty")} />);
    });
    const guides = container.querySelectorAll('[data-testid="home-first-run-guide"]');
    expect(guides).toHaveLength(1);
    expect(guides[0].textContent).toContain("다섯 가지 업무");
    const link = container.querySelector('[data-testid="home-first-run-guide-link"]') as HTMLAnchorElement;
    expect(link?.getAttribute("href")).toBe("/broker/tutorial#module-01");

    // Non-empty states
    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("resume")} />);
    });
    expect(container.querySelectorAll('[data-testid="home-first-run-guide"]')).toHaveLength(0);

    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("error")} fetchError="오류" />);
    });
    expect(container.querySelectorAll('[data-testid="home-first-run-guide"]')).toHaveLength(0);

    await act(async () => {
      root.render(
        <BrokerHome4Doors data={makeHomeData("empty")} hasActiveFilter activeFilterLabel="강남" />,
      );
    });
    expect(container.querySelectorAll('[data-testid="home-first-run-guide"]')).toHaveLength(0);

    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("empty")} isLoading />);
    });
    expect(container.querySelectorAll('[data-testid="home-first-run-guide"]')).toHaveLength(0);
  });

  it("H11: renders home-doors-heading ('무엇을 할까요?') visibly on sm+ empty and sr-only otherwise", async () => {
    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("empty")} />);
    });
    const hEmpty = container.querySelector('[data-testid="home-doors-heading"]');
    expect(hEmpty).not.toBeNull();
    expect(hEmpty?.textContent?.trim()).toBe("무엇을 할까요?");
    expect(hEmpty?.className).toContain("sm:not-sr-only");

    for (const mode of ["resume", "error"] as const) {
      await act(async () => {
        root.render(
          <BrokerHome4Doors
            data={makeHomeData(mode)}
            fetchError={mode === "error" ? "오류" : null}
          />,
        );
      });
      const hOther = container.querySelector('[data-testid="home-doors-heading"]');
      expect(hOther).not.toBeNull();
      expect(hOther?.textContent?.trim()).toBe("무엇을 할까요?");
      expect(hOther?.className).toBe("sr-only");
    }
  });

  it("H12: provides accessible aria-labels for all 4 count badge links while preserving error labels", async () => {
    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("resume")} />);
    });

    expect(
      container.querySelector('[data-testid="home-door-badge-magazine"]')?.getAttribute("aria-label"),
    ).toBe("부동산뉴스 3건 목록 보기");
    expect(
      container.querySelector('[data-testid="home-door-badge-dealcards"]')?.getAttribute("aria-label"),
    ).toBe("딜카드 31건 보기");
    expect(
      container.querySelector('[data-testid="home-door-badge-im"]')?.getAttribute("aria-label"),
    ).toBe("제안서(IM) 22건 보기");
    expect(
      container.querySelector('[data-testid="home-door-badge-inbox"]')?.getAttribute("aria-label"),
    ).toBe("고객 소통 · 열람 4회 확인하기");

    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("error")} fetchError="오류" />);
    });
    expect(
      container.querySelector('[data-testid="home-door-badge-inbox"]')?.getAttribute("aria-label"),
    ).toBe("확인 불가 · 요청 수를 확인하지 못했습니다");
    expect(
      container.querySelector('[data-testid="home-door-badge-im"]')?.getAttribute("aria-label"),
    ).toBe("제안서(IM) 확인 불가");
  });

  it("H13: adds desktop chevron '›' (hidden sm:inline) to every visible door count badge link", async () => {
    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("resume")} />);
    });

    const badges = Array.from(container.querySelectorAll('[data-testid^="home-door-badge-"]'));
    expect(badges).toHaveLength(4);
    for (const badge of badges) {
      const chevrons = Array.from(badge.querySelectorAll('span[aria-hidden="true"]')).filter(
        (s) => s.textContent?.trim() === "›",
      );
      expect(chevrons).toHaveLength(1);
      expect(chevrons[0].className).toContain("hidden sm:inline");
    }
  });

  it("H14: resolveHomeTrendSummary & trends row hide synthetic period/headline while keeping link href", async () => {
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

    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("resume")} />);
    });
    const trendsLink = container.querySelector('[data-testid="home-task-trends"]') as HTMLAnchorElement;
    expect(trendsLink?.getAttribute("href")).toBe("/broker/w/trends");
    expect(container.querySelector('[data-testid="home-trends-period"]')).toBeNull();
    expect(trendsLink.textContent).not.toContain("2026년 10월");
    expect(trendsLink.textContent).not.toContain("최고가 제외 흐름");
    expect(trendsLink.textContent).toContain("관심 지역 동향 찾기");
  });

  it("H15: shows home-trends-period and real headline when trendHighlight is NOT synthetic", async () => {
    await act(async () => {
      root.render(
        <BrokerHome4Doors
          data={makeHomeData("resume", {
            trendHighlight: {
              headline: "마포구 거래가 전월 대비 보합세입니다",
              periodLabel: "2026년 12월 · 마포구",
              regionLabel: "마포구",
              href: "/broker/w/trends?region=mapo",
              synthetic: false,
            },
          })}
        />,
      );
    });
    const periodEl = container.querySelector('[data-testid="home-trends-period"]');
    expect(periodEl?.textContent).toBe("2026년 12월 · 마포구");
    const trendsLink = container.querySelector('[data-testid="home-task-trends"]');
    expect(trendsLink?.textContent).toContain("마포구 거래가 전월 대비 보합세입니다");
  });

  it("H16: removes raw 🔔 📞 📈 emojis across all hero states while preserving banner wording", async () => {
    for (const mode of ["pending_gate", "callback_today", "resume", "empty"] as const) {
      await act(async () => {
        root.render(<BrokerHome4Doors data={makeHomeData(mode)} />);
      });
      const text = container.textContent || "";
      expect(text).not.toContain("🔔");
      expect(text).not.toContain("📞");
      expect(text).not.toContain("📈");
    }

    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("pending_gate")} />);
    });
    expect(
      container.querySelector('[data-testid="home-pending-requests-banner"]')?.textContent,
    ).toContain("상세자료 요청 2건");

    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("callback_today")} />);
    });
    expect(
      container.querySelector('[data-testid="home-today-callbacks-section"]')?.textContent,
    ).toContain("오늘 다시 연락 (1건)");
  });

  it("H17: home source uses no <14px text classes (text-xs, text-[10..13px])", () => {
    const src = fs.readFileSync(
      path.resolve("src/app/(broker)/broker/_components/BrokerHome4Doors.tsx"),
      "utf-8",
    );
    expect(src).not.toMatch(/\btext-xs\b|\btext-\[(?:10|11|12|13)px\]/);
  });

  it("H18: error state shows retry banner and 4 door links without home-first-run-guide", async () => {
    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("error")} fetchError="불러오기 실패" />);
    });
    expect(container.querySelector('[data-testid="home-health-error-banner"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="home-health-retry-btn"]')?.textContent).toContain(
      "다시 불러오기",
    );
    expect(container.querySelectorAll('[data-testid^="home-task-"]')).toHaveLength(5);
    expect(container.querySelectorAll('[data-testid="home-first-run-guide"]')).toHaveLength(0);

    await act(async () => {
      root.render(
        <BrokerHome4Doors
          data={makeHomeData("empty", {
            health: { dealsOk: true, imOk: true, magazineOk: true, inboxOk: false, fetchedAt: "" },
          })}
        />,
      );
    });
    expect(container.querySelector('[data-testid="home-health-error-banner"]')).not.toBeNull();
    expect(container.querySelectorAll('[data-testid="home-first-run-guide"]')).toHaveLength(0);
  });

  it("H25: keeps trends section immediately after home-four-doors-grid, and first-run guide after trends", async () => {
    for (const mode of ["empty", "resume", "pending_gate", "error"] as const) {
      await act(async () => {
        root.render(
          <BrokerHome4Doors
            data={makeHomeData(mode)}
            fetchError={mode === "error" ? "오류" : null}
          />,
        );
      });
      const grid = container.querySelector('[data-testid="home-four-doors-grid"]');
      const next = grid?.nextElementSibling;
      expect(next?.querySelector('[data-testid="home-task-trends"]')).not.toBeNull();

      if (mode === "empty") {
        const guide = container.querySelector('[data-testid="home-first-run-guide"]');
        expect(guide).not.toBeNull();
        expect(next?.nextElementSibling).toBe(guide);
      }
    }
  });

  it("H26: selectOtherRecentActivities & lg+ home-recent-panel exclude resumeItem, cap at 6, and preserve toggle", async () => {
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

    await act(async () => {
      root.render(<BrokerHome4Doors data={makeHomeData("resume")} />);
    });

    const panel = container.querySelector('[data-testid="home-recent-panel"]');
    expect(panel).not.toBeNull();
    expect(panel?.className).toContain("hidden lg:block");
    expect(panel?.textContent).toContain("다른 최근 작업 5건");

    const panelItems = Array.from(
      panel!.querySelectorAll('[data-testid^="home-recent-panel-item-"]'),
    );
    expect(panelItems).toHaveLength(5);
    for (const item of panelItems) {
      expect(item.getAttribute("href")).not.toBe(RESUME_ITEM_MAIN.href);
    }
    expect(panel!.querySelectorAll('[data-testid^="home-recent-activity-"]')).toHaveLength(0);

    const toggle = container.querySelector('[data-testid="home-recent-activities-toggle"]') as HTMLButtonElement;
    expect(toggle?.className).toContain("lg:hidden");

    await act(async () => {
      toggle.click();
    });
    const legacyList = container.querySelector('[data-testid="home-recent-activities-list"]');
    expect(legacyList).not.toBeNull();
    expect(legacyList?.className).toContain("lg:hidden");

    // When only resumeItem exists in recentActivities, panel must not render
    await act(async () => {
      root.render(
        <BrokerHome4Doors
          data={makeHomeData("resume", { recentActivities: [RESUME_ITEM_MAIN] })}
        />,
      );
    });
    expect(container.querySelector('[data-testid="home-recent-panel"]')).toBeNull();
  });
});
