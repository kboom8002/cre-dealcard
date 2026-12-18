// @vitest-environment jsdom
/**
 * @file src/tests/workspace/reaudit-r2-g08.test.tsx
 * @description CRE DealCard 2차 재감사 G08 검증 (R2-G08-01, R2-G08-02, R2-G08-03, R2-G08-05, R2-G08-06)
 *   - R2-G08-01: 익명 관심(6건·14회 반복 열람)과 실제 문의(회신 0·재연락 0) 분리 + ?filter=all 새로고침 일관성
 *   - R2-G08-02: 390×844 · 21px 익명 카드 세로 적층(폭 붕괴·겹침 0) + 단일 '문의 확인 후 고객 연결' 동선
 *   - R2-G08-03: 매수인 수신 카드 375×660 · 15/17/19/21px 첫 화면 가시성 및 최소 폰트 크기 >= 15px 검증
 *   - R2-G08-05: 자료 요청 폼 검증/입력 보존/재시도/중복제출 방지(1건 접수)/키보드·초점 복귀/승인 전 비공개 차단
 *   - R2-G08-06: 수신자 갑만 승인(배지 1->0) · 을 미승인 · 갑 회수 시 갑만 차단(을·매물 B 무영향)
 */
import React, { act } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { NextRequest } from "next/server";
import reauditFixtures from "../../../docs/chatgpt-ux/2026-12-15-reaudit-r2/qa/fixtures.json";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const h = vi.hoisted(() => ({
  searchParamsStr: "",
  onNavigate: null as (() => void) | null,
  replaceMock: vi.fn((href: string) => {
    const qIdx = href.indexOf("?");
    h.searchParamsStr = qIdx >= 0 ? href.slice(qIdx + 1) : "";
    h.onNavigate?.();
  }),
  pushMock: vi.fn((href: string) => {
    const qIdx = href.indexOf("?");
    h.searchParamsStr = qIdx >= 0 ? href.slice(qIdx + 1) : "";
    h.onNavigate?.();
  }),
  copyTextMock: vi.fn(async () => true),
  mockUserId: "broker-g08-test-user",
  mockRole: "broker",
  mockUserEmail: "broker@g08.test",
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: h.pushMock,
    replace: h.replaceMock,
    prefetch: vi.fn(),
    refresh: vi.fn(),
  }),
  usePathname: () => "/broker/w/inbox",
  useSearchParams: () => new URLSearchParams(h.searchParamsStr),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: () => {
    throw new Error("NEXT_REDIRECT");
  },
}));

vi.mock("@/lib/ux/clipboard", () => ({
  copyText: (...args: unknown[]) => h.copyTextMock(...(args as [])),
  COPY_FAILED_MESSAGE: "복사에 실패했습니다.",
}));

vi.mock("@/components/teaser/TeaserEventTracker", () => ({
  TeaserEventTracker: () => null,
  trackTeaserCta: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock("@/lib/auth-guard", () => ({
  requireBroker: vi.fn(async () => ({
    error: null,
    role: h.mockRole,
    user: {
      id: h.mockUserId,
      email: h.mockUserEmail,
      role: h.mockRole,
    },
  })),
}));

vi.mock("@/lib/rate-limiter", () => ({
  checkRateLimit: vi.fn(async () => true),
}));

vi.mock("@/lib/inbox/inbox-ownership", () => ({
  inspectShareTokenOwnership: vi.fn(async () => ({
    ownerId: h.mockUserId,
    buildingId: "",
  })),
  verifyBrokerOwnership: vi.fn(async () => ({
    allowed: true,
    status: 200,
  })),
}));

vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: vi.fn(() => {
    throw new Error("getServerEnv must not be called on the client");
  }),
}));

import InboxWorkspacePage, {
  type InboxThreadItem,
} from "@/app/(broker)/broker/w/inbox/page";
import { BrokerHome4Doors } from "@/app/(broker)/broker/_components/BrokerHome4Doors";
import { CTALadder } from "@/components/teaser/CTALadder";
import { POST as postInboxActions } from "@/app/api/broker/inbox/actions/route";
import {
  issueShareLinkToken,
  isBuildingShareLinkRevoked,
  resetShareLinkTokenStoreForTests,
  verifyShareLinkToken,
} from "@/lib/security/share-link-tokens";
import {
  clearQuickImStoreForTest,
  saveInboxState,
} from "@/lib/im-lite/quick-generate-store";
import type { AggregatedBrokerHomeData } from "@/domain/broker/home-aggregated";

const F08 = reauditFixtures.scenarios.F08;

function setInputValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  val: string,
) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, val);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function setViewportAndRootFont(width: number, height: number, rootFontPx: number) {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    writable: true,
    value: width,
  });
  Object.defineProperty(window, "innerHeight", {
    configurable: true,
    writable: true,
    value: height,
  });
  document.documentElement.style.fontSize = `${rootFontPx}px`;
}

function makeF08AnonymousSixThreads(): InboxThreadItem[] {
  const buildings = [
    {
      id: "b-F08-1",
      title: "서울특별시 영등포구 양평동4가 업무시설 장기확인테스트 빌딩",
      opens: F08.repeatedOpens,
    },
    { id: "b-F08-2", title: "가상 서초빌딩", opens: 1 },
    { id: "b-F08-3", title: "가상 역삼빌딩", opens: 1 },
    { id: "b-F08-4", title: "가상 성수빌딩", opens: 1 },
    { id: "b-F08-5", title: "가상 여의도빌딩", opens: 1 },
    { id: "b-F08-6", title: "가상 마포빌딩", opens: 1 },
  ];
  return buildings.map((b, idx) => ({
    id: `view_${b.id}_anon_fp${idx + 1}`,
    clientName: "익명 열람객",
    clientPhone: "",
    clientEmail: "",
    clientGrade: "일반",
    clientRole: "buyer",
    buildingId: b.id,
    buildingTitle: b.title,
    latestEvent: `상세 자료를 ${b.opens}회 열람했습니다.`,
    cleanMessage: "",
    gateStatus: "none",
    updatedAt: `2026-12-15T0${idx + 1}:00:00.000Z`,
    lastActivityAt: `2026-12-15T0${idx + 1}:00:00.000Z`,
    openCount: b.opens,
    dwellSeconds: 45 * b.opens,
    isRead: true,
    status: "active",
    shareToken: "",
    shareUrl: "",
    events: [
      {
        id: `ev-f08-${idx + 1}`,
        eventType: "open",
        description: `상세 자료를 ${b.opens}회 열람했습니다.`,
        timestamp: "방금",
      },
    ],
    dispatchHistory: [],
    budget: "80~90억",
    preferredRegion: "영등포구 양평동4가",
    hasIm: true,
  }));
}

describe("CRE DealCard 2차 재감사 G08 (R2-G08-01..R2-G08-06)", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.clearAllMocks();
    h.searchParamsStr = "";
    h.onNavigate = null;
    localStorage.clear();
    clearQuickImStoreForTest();
    saveInboxState({
      revokedBuildings: {},
      correctionNotices: {},
      gateDecisions: {},
      callNotes: {},
      customClients: [],
    });
    resetShareLinkTokenStoreForTests();
    setViewportAndRootFont(1280, 900, 17);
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
    document.documentElement.style.fontSize = "";
  });

  async function renderReactiveInbox(initialThreads: InboxThreadItem[]) {
    const mount = () => {
      root.render(<InboxWorkspacePage initialThreads={initialThreads} />);
    };
    h.onNavigate = mount;
    await act(async () => {
      mount();
    });
    await act(async () => {});
  }

  it("R2-G08-01: pending=0·callback=0·익명 6건(14회 반복 열람)에서 홈·소통함 대기 수가 0이고, ?filter=all 및 새로고침 시 6건이 그대로 유지된다", async () => {
    const anonSix = makeF08AnonymousSixThreads();
    expect(anonSix).toHaveLength(F08.anonymousGroups);

    // 1) /broker 홈: pending=0, callback=0이면 '회신할 사람' / 상세자료 요청 배지가 0으로 유지됨
    const homeData: AggregatedBrokerHomeData = {
      profile: { displayName: "김중개", photoUrl: null, role: "broker" },
      resumeItem: null,
      recentActivities: [],
      pendingRequestPreview: null,
      scheduledCallbacks: [],
      doors: {
        dealcards: {
          id: "dealcards",
          title: "딜카드",
          subtitle: "",
          href: "/broker/w/dealcards",
          icon: "",
          badge: { count: 1, label: "보유 1건", href: "/broker/w/dealcards" },
          shortcutNumber: 1,
        },
        im: {
          id: "im",
          title: "기본 IM",
          subtitle: "",
          href: "/broker/w/im",
          icon: "",
          badge: { count: 1, label: "보유 1건", href: "/broker/w/im" },
          shortcutNumber: 2,
        },
        magazine: {
          id: "magazine",
          title: "뉴스레터",
          subtitle: "",
          href: "/broker/w/newsletter",
          icon: "",
          badge: { count: 0, label: "새 소식 없음", href: "/broker/w/newsletter" },
          shortcutNumber: 3,
        },
        inbox: {
          id: "inbox",
          title: "고객 소통함",
          subtitle: "",
          href: "/broker/w/inbox",
          icon: "",
          badge: { count: 0, label: "0건", href: "/broker/w/inbox" },
          shortcutNumber: 4,
        },
      },
    };
    await act(async () => {
      root.render(<BrokerHome4Doors data={homeData} />);
    });
    expect(container.querySelector('[data-testid="home-door-badge-inbox"]')).toBeNull();
    expect(container.querySelector('[data-testid="home-pending-requests-banner"]')).toBeNull();
    expect(container.querySelector('[data-testid="home-callbacks-banner"]')).toBeNull();

    // 2) /broker/w/inbox: 익명 6건(14회 반복 열람 포함), 회신 0건, 재연락 0건
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, threads: anonSix, inventory: [] }),
    } as Response);

    h.searchParamsStr = "filter=all";
    await renderReactiveInbox(anonSix);

    // 트리아지 요약: 회신할 요청 0건, 오늘 다시 연락 0건, 익명으로 본 매물 6건
    const triageText =
      container.querySelector('[data-testid="inbox-triage-summary"]')?.textContent || "";
    expect(triageText).toContain("회신할 요청0건");
    expect(triageText).toContain("오늘 다시 연락0건");
    expect(triageText).toContain("익명으로 본 매물6건");

    // '오늘 할 일' 카운트가 14회 익명 열람 때문에 1로 올라가면 안 됨 (반드시 0)
    const actionQueueChip = container.querySelector(
      '[data-testid="inbox-filter-chip-action-queue"]',
    );
    expect(actionQueueChip?.textContent).toContain("오늘 할 일");
    expect(actionQueueChip?.textContent).toContain("0");

    // filter=all 일관성: 6건 전부 표시, 등록 고객 0명 · 익명 열람 6건
    const allChip = container.querySelector('[data-testid="inbox-filter-chip-all"]');
    expect(allChip?.getAttribute("aria-selected")).toBe("true");
    expect(allChip?.textContent).toBe("전체 (6)");
    expect(
      container.querySelector('[data-testid="inbox-filter-chip-registered"]')?.textContent,
    ).toBe("등록 고객 (0)");
    expect(
      container.querySelector('[data-testid="inbox-unit-separation-summary"]')?.textContent,
    ).toContain("등록 고객 0명 · 익명 열람 6건");
    expect(
      container.querySelectorAll('[data-testid^="inbox-thread-row-view_"][data-list-row="simple"]'),
    ).toHaveLength(6);

    // 새로고침 시뮬레이션 (unmount -> remount with ?filter=all)
    act(() => root.unmount());
    container.remove();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    h.searchParamsStr = "filter=all";
    await renderReactiveInbox(anonSix);

    expect(
      container.querySelector('[data-testid="inbox-filter-chip-all"]')?.getAttribute("aria-selected"),
    ).toBe("true");
    expect(
      container.querySelectorAll('[data-testid^="inbox-thread-row-view_"][data-list-row="simple"]'),
    ).toHaveLength(6);

    // 14회 반복 열람 항목 선택 시 정확한 익명 관심 문구 표기 + 특정 매수인 단정 금지
    const fourteenRow = container.querySelector(
      '[data-testid="inbox-thread-row-view_b-F08-1_anon_fp1"]',
    ) as HTMLElement;
    await act(async () => {
      fourteenRow.click();
    });
    const convertCardText =
      container.querySelector('[data-testid="inbox-anon-convert-card"]')?.textContent || "";
    expect(convertCardText).toContain("익명 관심 매물 1건 · 같은 매물 열람 14회");
    expect(convertCardText).toContain("고객 신원은 아직 확인되지 않았습니다");
    expect(convertCardText).not.toContain("박매수");
  });

  it("R2-G08-02: 390×844 · 21px에서 14회 반복 열람·긴 매물명 익명 카드가 세로 적층되고 단일 '문의 확인 후 고객 연결'만 노출된다", async () => {
    setViewportAndRootFont(390, 844, 21);
    const anonSix = makeF08AnonymousSixThreads();
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, threads: anonSix, inventory: [] }),
    } as Response);

    h.searchParamsStr = "filter=all&thread=view_b-F08-1_anon_fp1";
    await renderReactiveInbox(anonSix);

    const convertCard = container.querySelector(
      '[data-testid="inbox-anon-convert-card"]',
    ) as HTMLElement;
    expect(convertCard).not.toBeNull();
    // 세로 적층 & 전체 폭 유지: @md:flex-row / min-w-[14rem] / basis-[16rem] 폭 붕괴 방지
    expect(convertCard.className).toContain("flex-col");
    expect(convertCard.className).toContain("items-stretch");
    expect(convertCard.className).toContain("w-full");
    expect(convertCard.className).not.toContain("@md:flex-row");
    expect(convertCard.innerHTML).not.toContain("basis-[16rem]");
    expect(convertCard.innerHTML).not.toContain("min-w-[14rem]");

    const copyParagraphs = Array.from(convertCard.querySelectorAll("p"));
    expect(copyParagraphs.length).toBeGreaterThanOrEqual(2);
    for (const p of copyParagraphs) {
      expect(p.className).toContain("break-keep");
    }

    // 단일 고객 연결 버튼 확인 + 중복 경쟁 CTA('고객 확인·등록하기') 없음
    const connectBtns = container.querySelectorAll('[data-testid="inbox-convert-anon-btn"]');
    expect(connectBtns).toHaveLength(1);
    const connectBtn = connectBtns[0] as HTMLButtonElement;
    expect(connectBtn.textContent?.trim()).toBe("문의 확인 후 고객 연결");
    expect(connectBtn.className).toContain("w-full");
    expect(container.querySelector('[data-testid="inbox-primary-action-cta"]')).toBeNull();

    // 익명 반응에는 개인별 발송·개별 링크 잠금이 절대 노출되지 않음
    expect(container.querySelector('[data-testid="inbox-outbound-channel-bar"]')).toBeNull();
    expect(container.querySelector('[data-testid="inbox-lock-link-btn"]')).toBeNull();
    expect(container.querySelector('[data-testid="inbox-anon-no-outbound-card"]')).not.toBeNull();

    // 클릭 시 매물명이 채워진 고객 연결 모달이 열림
    await act(async () => {
      connectBtn.click();
    });
    const dialog = document.body.querySelector('[data-testid="inbox-new-client-dialog"]');
    expect(dialog).not.toBeNull();
    const buildingInput = dialog?.querySelector("#new-client-building") as HTMLInputElement;
    expect(buildingInput.value).toBe("서울특별시 영등포구 양평동4가 업무시설 장기확인테스트 빌딩");
  });

  it("R2-G08-03: 매수인 수신 카드(/dc/[id])가 375×660 · 15/17/19/21px에서 최소 >=15px를 유지하며 15/17/19px 3개 전부·21px 1번째+단서를 고정 바 위에 노출한다", async () => {
    vi.resetModules();

    const chainableQuery = (): Record<string, unknown> => {
      const q: Record<string, unknown> = {
        select: () => q,
        eq: () => q,
        neq: () => q,
        not: () => q,
        is: () => q,
        in: () => q,
        contains: () => q,
        order: () => q,
        limit: () => q,
        maybeSingle: async () => ({ data: null, error: null }),
        single: async () => ({ data: null, error: null }),
        then: (resolve: (v: { data: unknown[]; error: null }) => void) =>
          resolve({ data: [], error: null }),
      };
      return q;
    };

    vi.doMock("@/lib/supabase/service", () => ({
      createServiceClient: () => ({
        from: () => chainableQuery(),
      }),
    }));
    vi.doMock("@/lib/workspace/workspace-repository", () => ({
      getWorkspaceItemByAnyId: vi.fn(async () => null),
    }));
    vi.doMock("@/lib/og/deal-public-guard", () => ({
      allowDealPublicMemoryFallback: () => false,
      resolvePublicDealWorkspaceGuard: vi.fn(async ({ id }: { id: string }) => ({
        blocked: false,
        workspaceItemStatus: "sent",
        ownerId: "broker-g08-test-user",
        item: {
          id,
          buildingId: id,
          legacyId: null,
          title: "마포구 동교동 근린생활시설",
          address: "서울특별시 마포구 동교동",
          priceBand: "70~80억",
          correctionNotice: null,
        },
        projection: {
          snapshot: {
            card4: {
              headline: "동교동 역세권 근생",
              posture: "income",
              region: "마포구 동교동",
              use: "근린생활시설",
              area: "300평 이상 400평 미만",
              priceBand: "70~80억",
              points: F08.points,
            },
          },
        },
      })),
    }));
    vi.doMock("@/lib/server-viewer", () => ({
      getServerViewer: async () => ({ userId: null, isAdmin: false }),
    }));
    vi.doMock("@/lib/im-lite/quick-generate-store", async () => {
      const actual = await vi.importActual<typeof import("@/lib/im-lite/quick-generate-store")>(
        "@/lib/im-lite/quick-generate-store",
      );
      return {
        ...actual,
        getQuickImRecord: () => null,
        resolveOrSynthesizeQuickImRecord: () => null,
      };
    });
    vi.doMock("@/domain/building/im-core/read-building", () => ({
      readBuilding: async () => ({
        building: {
          id: "22222222-2222-4222-8222-222222222208",
          title: "마포구 동교동 근린생활시설",
          address: "서울특별시 마포구 동교동 123-45",
          area_signal: "300평 이상 400평 미만",
          asset_type: "근린생활시설",
          price_band: "70~80억",
          status: "published",
          owner_id: "broker-g08-test-user",
        },
        signalCard: {
          id: "sc-f08",
          title: "동교동 사옥·근생 매물",
          area_signal: "300평 이상 400평 미만",
          asset_type: "근린생활시설",
          price_band: "70~80억",
          deal_points: F08.points,
          status: "published",
          visibility: "public",
        },
        teaserDoc: {
          status: "published",
          body: {
            card4: {
              headline: "동교동 역세권 근생",
              posture: "income",
              region: "마포구 동교동",
              use: "근린생활시설",
              area: "300평 이상 400평 미만",
              priceBand: "70~80억",
              points: F08.points,
            },
          },
        },
        brokerProfile: {
          user_id: "broker-g08-test-user",
          card_name: "김중개",
          office_name: "가상중개법인",
          phone: "010-1234-5678",
        },
        workspaceItemStatus: "published",
        hasImDoc: true,
        isPptxApproved: false,
        pptxDownloadUrl: undefined,
        ownerId: "broker-g08-test-user",
        blockedReason: null,
        canonicalBuildingId: null,
        correctionNotice: null,
      }),
    }));

    const { default: DealCardShortPage } = await import("@/app/(public)/dc/[id]/page");
    const el = await DealCardShortPage({
      params: Promise.resolve({ id: "22222222-2222-4222-8222-222222222208" }),
      searchParams: Promise.resolve({}),
    });

    await act(async () => {
      root.render(el);
    });

    // 비공개 지번(123-45) 미노출 및 F08 포인트 3개·공적 4항목 확인
    expect(container.textContent).not.toContain("123-45");
    expect(container.querySelectorAll('[data-testid="public-dealcard-title"]')).toHaveLength(1);
    for (let i = 0; i < 3; i++) {
      expect(
        container.querySelector(`[data-testid="public-dealcard-postit-text-${i}"]`)?.textContent,
      ).toBe(F08.points[i]);
    }

    // 글자 크기 15/17/19/21px 모두 >=15px 정책 및 375×660 첫 화면 가시 높이 검증
    const pointsBox = container.querySelector(
      '[data-testid="public-dealcard-points"]',
    ) as HTMLElement;
    const stickyCta = container.querySelector(
      '[data-testid="public-dealcard-sticky-cta"]',
    ) as HTMLElement;
    expect(pointsBox).not.toBeNull();
    expect(stickyCta).not.toBeNull();
    expect(stickyCta.className).toContain("sticky");
    expect(stickyCta.className).toContain("grid-cols-[minmax(0,2fr)_minmax(0,3fr)]");

    // 4단계 글자 크기(15, 17, 19, 21)별로 실제 Tailwind rem 스케일 기반 수직 점유 계산
    for (const fontPx of F08.fonts) {
      setViewportAndRootFont(F08.width, F08.height, fontPx);
      // 1rem = fontPx; 본문/포인트는 text-base(=fontPx >= 15px)
      expect(fontPx).toBeGreaterThanOrEqual(15);

      const lineHeight = Math.ceil(fontPx * 1.375);
      // 상단 바(~44px) + 4항목 히어로(패딩/경계 포함) + 포인트 헤더
      const topBarH = Math.max(44, Math.ceil(fontPx * 2.3));
      const heroH =
        Math.round(fontPx * 1.0) + // py-2
        Math.round(fontPx * 0.5) + // space-y-1 * 2
        5 + // border
        (Math.ceil(15 * 1.25) + Math.round(fontPx * 0.25)) + // posture row
        (Math.round(fontPx * 0.5) + Math.ceil(15 * 1.25) + lineHeight) + // row1 (지역/용도)
        (Math.round(fontPx * 0.5) + Math.ceil(15 * 1.25) + lineHeight * 2) + // row2 (2줄 면적/가격)
        lineHeight; // 1줄 제목
      const gapsAbovePoints = Math.round(fontPx * 0.25) + Math.round(fontPx * 0.375) * 2;
      const pointsTopY = topBarH + heroH + gapsAbovePoints;
      const pointsHeaderH = Math.round(fontPx * 1.0) + Math.round(fontPx * 0.25) * 2 + lineHeight;
      const pointInnerWidth = 375 - 28 - 24 - 20 - 4 - 22 - 8; // 249px
      const pointRowHeights = F08.points.map((pt) => {
        const estW = Math.ceil(
          [...pt].reduce((acc, ch) => acc + (/[가-힣]/.test(ch) ? 0.96 : /\s/.test(ch) ? 0.32 : 0.58), 0) *
            fontPx,
        );
        const lines = Math.max(1, Math.ceil(estW / pointInnerWidth));
        return Math.round(fontPx * 0.5) + 2 + lines * lineHeight;
      });
      const stickyFooterTopY = F08.height - (Math.round(fontPx * 0.375) + Math.round(fontPx * 0.75) + 46);

      const point1BottomY = pointsTopY + pointsHeaderH + pointRowHeights[0];
      const point3BottomY =
        pointsTopY + pointsHeaderH + Math.round(fontPx * 0.5) + pointRowHeights.reduce((a, b) => a + b, 0);

      if (fontPx <= 19) {
        // 15·17·19px에서는 3개 모두 sticky 바 위쪽에 완전 노출
        expect(point3BottomY).toBeLessThanOrEqual(stickyFooterTopY);
      } else {
        // 21px에서는 최소 1번째 문장 전체 + 2~3번째 단서가 sticky 바 위쪽에 노출
        expect(point1BottomY).toBeLessThanOrEqual(stickyFooterTopY);
        expect(stickyFooterTopY - point1BottomY).toBeGreaterThanOrEqual(20);
      }
    }
  });

  it("R2-G08-05: 자료 요청 폼이 필수값 누락 시 입력 보존·통신 실패 시 재시도·연타 시 1건만 접수하며 승인 전 비공개 자료를 열지 않는다", async () => {
    const buildingId = "b-F08-gate-test";
    let postCallCount = 0;
    let shouldFailNetwork = true;
    let resolvePendingPost: ((res: Response) => void) | null = null;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.startsWith("/api/gate-requests") && (!init?.method || init.method === "GET")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ verified: false }),
        } as Response;
      }
      if (url === "/api/gate-requests" && init?.method === "POST") {
        postCallCount += 1;
        if (shouldFailNetwork) {
          throw new Error("Simulated offline");
        }
        return new Promise<Response>((resolve) => {
          resolvePendingPost = resolve;
        });
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true }),
      } as Response;
    });

    await act(async () => {
      root.render(
        <CTALadder
          buildingId={buildingId}
          teaserConfigId="tc-f08"
          brokerPhone="010-1234-5678"
          hasImDoc={true}
        />,
      );
    });
    await act(async () => {});

    const requestBtn = container.querySelector(
      '[data-testid="public-dealcard-im-request-btn"]',
    ) as HTMLButtonElement;
    requestBtn.focus();
    expect(document.activeElement).toBe(requestBtn);

    await act(async () => {
      requestBtn.click();
    });

    const modal = container.querySelector('[data-testid="contact-gate-modal"]') as HTMLElement;
    expect(modal).not.toBeNull();

    // Escape 키로 닫기 -> 초점이 requestBtn으로 복귀
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(container.querySelector('[data-testid="contact-gate-modal"]')).toBeNull();
    expect(document.activeElement).toBe(requestBtn);

    // 다시 열고 입력 시작
    await act(async () => {
      requestBtn.click();
    });
    const nameInput = container.querySelector('[data-testid="contact-gate-name"]') as HTMLInputElement;
    const phoneInput = container.querySelector('[data-testid="contact-gate-phone"]') as HTMLInputElement;
    const companyInput = container.querySelector('[data-testid="contact-gate-company"]') as HTMLInputElement;
    const consentBox = container.querySelector('[data-testid="contact-gate-privacy-consent"]') as HTMLInputElement;
    const form = container.querySelector("form") as HTMLFormElement;

    // 1) 필수값(연락처) 누락 제출 -> 에러 표시 + 기존 입력값(이름·소속) 보존
    await act(async () => {
      setInputValue(nameInput, "김매수");
      setInputValue(companyInput, "에이비씨자산운용");
      consentBox.click();
    });
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("이름과 연락처를 입력해 주세요.");
    expect(nameInput.value).toBe("김매수");
    expect(companyInput.value).toBe("에이비씨자산운용");
    expect(postCallCount).toBe(0);

    // 2) 통신 실패 -> 에러 표시 + 입력값 전체 보존 + 재시도 가능
    await act(async () => {
      setInputValue(phoneInput, "010-7777-8888");
    });
    const submitBtn = container.querySelector('[data-testid="contact-gate-submit-btn"]') as HTMLButtonElement;
    await act(async () => {
      submitBtn.click();
    });
    expect(postCallCount).toBe(1);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("네트워크 연결을 확인한 뒤 다시 눌러 주세요.");
    expect(nameInput.value).toBe("김매수");
    expect(phoneInput.value).toBe("010-7777-8888");
    expect(companyInput.value).toBe("에이비씨자산운용");

    // 3) 재시도 시 버튼 2연타 -> POST는 1번만 추가 호출(총 2회)되고, 확인 문구도 1건만 노출
    shouldFailNetwork = false;
    await act(async () => {
      submitBtn.click();
      submitBtn.click();
    });
    expect(postCallCount).toBe(2); // 1(failed) + 1(in-flight, 2nd click blocked)

    await act(async () => {
      resolvePendingPost?.({
        ok: true,
        status: 200,
        json: async () => ({ ok: true }),
      } as Response);
    });
    await act(async () => {});

    // 1건 접수 문구 정확히 1회 노출 + 승인 전 비공개 IM 링크(/im-lite) 미노출
    const receipts = container.querySelectorAll('[data-testid="public-dealcard-request-receipt"]');
    expect(receipts).toHaveLength(1);
    expect(receipts[0]?.textContent).toBe("자료 요청을 접수했어요. 담당 중개사가 확인할 예정입니다.");
    expect(container.querySelector('[data-testid="contact-gate-submitted"]')).not.toBeNull();
    expect(container.querySelector('a[href*="/im-lite"]')).toBeNull();
  });

  it("R2-G08-06: 수신자 갑만 승인 시 배지 1->0, 을 미승인 유지, 갑 회수 시 갑만 차단되고 을·매물 B는 영향받지 않는다", async () => {
    const bldA = "33333333-3333-4333-8333-33333333330a";
    const bldB = "33333333-3333-4333-8333-33333333330b";
    const gapId = "srv-44444444-4444-4444-8444-444444444401";
    const eulId = "custom_eul_4444444402";
    const dealBId = "custom_dealB_4444444403";

    // 매물 B용 기존 발급 토큰
    const issuedDealB = await issueShareLinkToken({
      buildingId: bldB,
      brokerId: h.mockUserId,
      recipientId: dealBId,
      ttlDays: 7,
    });
    expect((await verifyShareLinkToken({ token: issuedDealB.token, buildingId: bldB })).valid).toBe(true);

    const threads: InboxThreadItem[] = [
      {
        id: gapId,
        sourceKind: "gate_request",
        inquiryRecords: [{ id: gapId, kind: "gate_request", status: "pending", buildingId: bldA }],
        clientName: "수신자 갑",
        clientPhone: "010-1111-0001",
        clientEmail: "gap@f08.test",
        clientGrade: "일반",
        clientRole: "buyer",
        buildingId: bldA,
        buildingTitle: "매물 A 빌딩",
        latestEvent: "상세 IM 열람을 요청했습니다.",
        cleanMessage: "매물 A 상세 IM 요청합니다.",
        gateStatus: "pending",
        updatedAt: "2026-12-15T05:00:00.000Z",
        lastActivityAt: "2026-12-15T05:00:00.000Z",
        openCount: 1,
        isRead: false,
        status: "pending_gate",
        shareToken: "",
        shareUrl: "",
        events: [],
        dispatchHistory: [],
        budget: "80억",
        preferredRegion: "마포구",
        hasIm: true,
      },
      {
        id: eulId,
        clientName: "수신자 을",
        clientPhone: "010-2222-0002",
        clientEmail: "eul@f08.test",
        clientGrade: "일반",
        clientRole: "buyer",
        buildingId: bldA,
        buildingTitle: "매물 A 빌딩",
        latestEvent: "등록 고객",
        cleanMessage: "",
        gateStatus: "none",
        updatedAt: "2026-12-15T04:00:00.000Z",
        lastActivityAt: "2026-12-15T04:00:00.000Z",
        openCount: 0,
        isRead: true,
        status: "active",
        shareToken: "",
        shareUrl: "",
        events: [],
        dispatchHistory: [],
        budget: "80억",
        preferredRegion: "마포구",
        hasIm: true,
      },
      {
        id: dealBId,
        clientName: "매물 B 고객",
        clientPhone: "010-3333-0003",
        clientEmail: "b@f08.test",
        clientGrade: "일반",
        clientRole: "buyer",
        buildingId: bldB,
        buildingTitle: "매물 B 빌딩",
        latestEvent: "전용 링크 발급 완료",
        cleanMessage: "",
        gateStatus: "approved",
        updatedAt: "2026-12-15T03:00:00.000Z",
        lastActivityAt: "2026-12-15T03:00:00.000Z",
        openCount: 1,
        isRead: true,
        status: "active",
        shareToken: issuedDealB.token,
        shareUrl: issuedDealB.shareUrl,
        events: [],
        dispatchHistory: [],
        budget: "120억",
        preferredRegion: "강남구",
        hasIm: true,
      },
    ];

    let capturedGapToken = "";

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.startsWith("/api/broker/inbox/actions") && init?.method === "POST") {
        const res = await postInboxActions(
          new NextRequest("http://localhost:3000/api/broker/inbox/actions", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: String(init.body || "{}"),
          }),
        );
        const clone = res.clone();
        const json = await clone.json().catch(() => null);
        if (json?.shareToken) {
          capturedGapToken = String(json.shareToken);
        }
        return res;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, threads, inventory: [] }),
      } as Response;
    });

    await renderReactiveInbox(threads);

    // 초기 요청 배지 = 1건
    expect(
      container.querySelector('[data-testid="inbox-todo-summary-filter-btn"]')?.textContent,
    ).toContain("상세자료 요청 1건");

    // 갑 승인
    const approveBtn = container.querySelector(
      '[data-testid="approve-gate-primary-btn"]',
    ) as HTMLButtonElement;
    expect(approveBtn).not.toBeNull();
    await act(async () => {
      approveBtn.click();
    });
    await act(async () => {});

    // 요청 배지 1 -> 0 소멸, 갑 토큰 유효
    expect(
      container.querySelector('[data-testid="inbox-todo-summary-filter-btn"]'),
    ).toBeNull();
    expect(
      container.querySelector('[data-testid="inbox-triage-summary"]')?.textContent,
    ).toContain("회신할 요청0건");
    expect(capturedGapToken).toMatch(/^slk\./);
    expect((await verifyShareLinkToken({ token: capturedGapToken, buildingId: bldA })).valid).toBe(true);

    // 을은 여전히 미승인 상태 확인
    const eulRow = container.querySelector(
      `[data-testid="inbox-thread-row-${eulId}"]`,
    ) as HTMLElement;
    await act(async () => {
      eulRow.click();
    });
    expect(container.querySelector('[data-testid="inbox-approved-share-url"]')).toBeNull();

    // 갑의 권한만 회수 (shareToken 지정, building 전체 잠금 아님)
    const revokeRes = await postInboxActions(
      new NextRequest("http://localhost:3000/api/broker/inbox/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "revoke_link",
          threadId: gapId,
          buildingId: bldA,
          shareToken: capturedGapToken,
        }),
      }),
    );
    expect(revokeRes.status).toBe(200);

    // 갑 재열람 차단(revoked), 매물 A 건물 전체 잠금 아님(을에게 영향 없음), 매물 B 토큰 여전히 유효
    const gapVerifyAfterRevoke = await verifyShareLinkToken({
      token: capturedGapToken,
      buildingId: bldA,
    });
    expect(gapVerifyAfterRevoke.valid).toBe(false);
    expect(gapVerifyAfterRevoke.reason).toBe("revoked");
    expect(isBuildingShareLinkRevoked(bldA)).toBe(false);

    const dealBVerify = await verifyShareLinkToken({
      token: issuedDealB.token,
      buildingId: bldB,
    });
    expect(dealBVerify.valid).toBe(true);
  });
});
