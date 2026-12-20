// @vitest-environment jsdom
/**
 * @file src/tests/workspace/r4-inbox-and-newsletter-flows.test.tsx
 * @description CRE DealCard R4 Track D TDD Verification:
 *   - R4-13 & R4-20: Inbox unit separation, zero-count clutter reduction, true loading vs empty vs error vs search-0,
 *     anonymous Column 2/3 structure, and late-response / account-switch isolation.
 *   - R4-14 & R4-17: Newsletter 0-subscriber 5-state publish/send flow, vertical 21px checklist layout,
 *     fail-closed publish errors, and design token invariants.
 */

import React, { act } from "react";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const nav = vi.hoisted(() => ({
  pathname: "/broker/w/inbox",
  searchParamsStr: "",
  onNavigate: null as (() => void) | null,
  replace: vi.fn((href: string) => {
    const qIdx = href.indexOf("?");
    nav.searchParamsStr = qIdx >= 0 ? href.slice(qIdx + 1) : "";
    nav.onNavigate?.();
  }),
  push: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: nav.push,
    replace: nav.replace,
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.searchParamsStr),
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: {
      getUser: async () => ({
        data: { user: { id: "broker-r4-a", email: "broker-a@simulated.local" } },
      }),
    },
  }),
}));

vi.mock("@/lib/ux/clipboard", () => ({
  copyText: vi.fn(async () => true),
  COPY_FAILED_MESSAGE: "복사에 실패했습니다.",
}));

import InboxWorkspacePage, {
  type InboxThreadItem,
} from "@/app/(broker)/broker/w/inbox/page";
import { InboxPreviewColumn } from "@/app/(broker)/broker/w/inbox/_components/InboxPreviewColumn";
import { NewsletterSendStepPanel } from "@/app/(broker)/broker/magazine-editor/_components/NewsletterSendStepPanel";
import { NewsletterTitleStepPanel } from "@/app/(broker)/broker/magazine-editor/_components/NewsletterTitleStepPanel";
import { MagazinePublishChecklist } from "@/components/magazine-editor/MagazinePublishChecklist";
import MagazineEditorPage from "@/app/(broker)/broker/magazine-editor/page";

function makeAnonThread(overrides: Partial<InboxThreadItem> = {}): InboxThreadItem {
  return {
    id: "view_b-15_anon_fp1",
    clientName: "익명 열람객",
    clientPhone: "",
    clientEmail: "",
    clientGrade: "일반",
    clientRole: "buyer",
    buildingId: "b-15",
    buildingTitle: "서울특별시 영등포구 양평동4가 업무시설 빌딩",
    latestEvent: "상세 자료를 15회 열람했습니다.",
    cleanMessage: "",
    gateStatus: "none",
    updatedAt: "2026-12-17T08:00:00.000Z",
    lastActivityAt: "2026-12-17T08:00:00.000Z",
    openCount: 15,
    dwellSeconds: 240,
    isRead: true,
    status: "active",
    shareToken: "",
    shareUrl: "",
    events: [
      {
        id: "ev-anon-15",
        eventType: "open",
        description: "상세 자료를 15회 열람했습니다.",
        timestamp: "10분 전",
      },
    ],
    dispatchHistory: [],
    budget: "",
    preferredRegion: "영등포구",
    hasIm: true,
    ...overrides,
  };
}

describe("R4 Track D: Inbox Aggregation/Loading & Newsletter 0-Subscriber Flow", () => {
  beforeEach(() => {
    nav.pathname = "/broker/w/inbox";
    nav.searchParamsStr = "";
    nav.onNavigate = null;
    nav.replace.mockClear();
    nav.push.mockClear();
    window.localStorage.clear();
    window.sessionStorage.clear();
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // -------------------------------------------------------------------------
  // 1. Inbox Loading vs Empty vs Error vs Search 0 vs Race/Account Isolation
  // -------------------------------------------------------------------------
  it("R4-20/R4-13: 초기 로딩 중 빈 화면 오안내를 금지하고, 오류 시 '다시 시도'·검색 0건 시 '조건 지우기'·단위 분리를 적용한다", async () => {
    let resolveInitialFetch!: (res: Response) => void;
    let fetchCount = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        fetchCount += 1;
        if (fetchCount === 1) {
          return new Promise<Response>((resolve) => {
            resolveInitialFetch = resolve;
          });
        }
        return Response.json({
          ok: true,
          viewerBrokerId: "broker-r4-a",
          threads: [
            makeAnonThread(),
            makeAnonThread({
              id: "view_b-16_anon_fp2",
              buildingId: "b-16",
              buildingTitle: "마포구 동교동 코너 근생",
              openCount: 2,
              latestEvent: "상세 자료를 2회 열람했습니다.",
            }),
          ],
          inventory: [],
        });
      }),
    );

    render(<InboxWorkspacePage />);

    // 1) Loading state before fetch resolves: skeleton + loading message, ZERO empty-state flash
    const loadingEl = await screen.findByTestId("inbox-loading-state");
    expect(loadingEl.textContent).toContain("고객 목록을 불러오는 중입니다");
    expect(screen.queryByTestId("inbox-empty-state")).toBeNull();

    // Resolve fetch 1 with 500 error -> error state with '다시 시도' button (and no empty state)
    await act(async () => {
      resolveInitialFetch(
        new Response(JSON.stringify({ ok: false }), { status: 500 }),
      );
    });

    const errState = await screen.findByTestId("inbox-load-error-state");
    expect(screen.queryByTestId("inbox-empty-state")).toBeNull();
    const retryBtn = within(errState).getByTestId("inbox-retry-load-btn");
    expect(retryBtn.textContent).toContain("다시 시도");

    // 2) Click '다시 시도' -> loads 2 anonymous threads
    await act(async () => {
      fireEvent.click(retryBtn);
    });

    const row15 = await screen.findByTestId("inbox-thread-row-view_b-15_anon_fp1");
    expect(row15.textContent).toContain("이 매물 열람 15회 · 열람자 미확인");
    expect(row15.textContent).not.toContain("15명");

    // Zero-count clutter check: '연락 수단 확인됨 (0)' is hidden when reachableContactCount === 0
    expect(screen.queryByTestId("inbox-reachable-contact-count")).toBeNull();
    // Neutral styling on 0 action queue chip (not blue attention button)
    const actionChip = screen.getByTestId("inbox-filter-chip-action-queue");
    expect(actionChip.className).not.toContain("bg-blue-50/70");

    // 3) Search 0 results -> shows '조건 지우기', clicking restores rows
    const searchInput = document.querySelector("#inbox-search-input") as HTMLInputElement;
    await act(async () => {
      fireEvent.change(searchInput, { target: { value: "없는매물검색어" } });
    });

    const filteredEmpty = await screen.findByTestId("inbox-filtered-empty-state");
    const clearSearchBtn = within(filteredEmpty).getByTestId("inbox-clear-search-filter-btn");
    expect(clearSearchBtn.textContent).toContain("조건 지우기");

    await act(async () => {
      fireEvent.click(clearSearchBtn);
    });

    expect(searchInput.value).toBe("");
    expect(screen.getByTestId("inbox-thread-row-view_b-15_anon_fp1")).toBeTruthy();

    // 4) Select anonymous thread -> Column 2 order & recent material/time + outbound/lock blocked
    await act(async () => {
      fireEvent.click(screen.getByTestId("inbox-thread-row-view_b-15_anon_fp1"));
    });

    const convertCard = screen.getByTestId("inbox-anon-convert-card");
    expect(convertCard.textContent).toContain("서울특별시 영등포구 양평동4가 업무시설 빌딩");
    expect(convertCard.textContent).toContain("최근 자료");
    expect(screen.getByTestId("inbox-anon-no-outbound-card")).toBeTruthy();
    expect(screen.queryByTestId("inbox-outbound-channel-bar")).toBeNull();
    expect((screen.getByTestId("lock-share-link-trigger-btn") as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId("toggle-newsletter-btn") as HTMLButtonElement).disabled).toBe(true);
  });

  it("R4-20: 늦은 서버 응답 및 계정 전환 시 이전 계정 목록이 현재 목록에 섞이지 않는다", async () => {
    let resolveSlowFirst!: (res: Response) => void;
    let callIdx = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        callIdx += 1;
        if (callIdx === 1) {
          return new Promise<Response>((resolve) => {
            resolveSlowFirst = resolve;
          });
        }
        return Response.json({
          ok: true,
          viewerBrokerId: "broker-r4-b",
          threads: [
            makeAnonThread({
              id: "view_b-new_anon_1",
              buildingId: "b-new",
              buildingTitle: "계정B 신규 빌딩",
              openCount: 1,
              isArchived: true,
            }),
          ],
          inventory: [],
        });
      }),
    );

    render(<InboxWorkspacePage />);

    // First request is still pending
    await act(async () => {});

    // Trigger a newer refresh (e.g., via includeArchived toggle button)
    const archiveToggle = screen.getByTestId("inbox-archived-toggle-btn");
    await act(async () => {
      fireEvent.click(archiveToggle);
    });

    // Newer response (broker-r4-b) arrives
    expect(await screen.findByTestId("inbox-thread-row-view_b-new_anon_1")).toBeTruthy();

    // Now the stale first response (broker-r4-a) resolves late -> MUST be ignored!
    await act(async () => {
      resolveSlowFirst(
        Response.json({
          ok: true,
          viewerBrokerId: "broker-r4-a",
          threads: [
            makeAnonThread({
              id: "view_b-stale_anon_old",
              buildingId: "b-stale",
              buildingTitle: "계정A 오래된 빌딩",
              openCount: 9,
              isArchived: true,
            }),
          ],
          inventory: [],
        }),
      );
    });

    expect(screen.queryByTestId("inbox-thread-row-view_b-stale_anon_old")).toBeNull();
    expect(screen.getByTestId("inbox-thread-row-view_b-new_anon_1")).toBeTruthy();
  });

  it("R4-13/R4-20: 필터·선택 행·목록 스크롤 위치가 복귀 시 보존된다", async () => {
    const anon1 = makeAnonThread({ id: "view_b-15_anon_fp1", buildingTitle: "양평동 빌딩" });
    const anon2 = makeAnonThread({
      id: "view_b-16_anon_fp2",
      buildingId: "b-16",
      buildingTitle: "서초동 빌딩",
      openCount: 4,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          ok: true,
          viewerBrokerId: "broker-r4-a",
          threads: [anon1, anon2],
          inventory: [],
        }),
      ),
    );

    const { unmount } = render(<InboxWorkspacePage />);
    await screen.findByTestId("inbox-thread-row-view_b-16_anon_fp2");

    // Select anon2 & simulate scrolled list
    await act(async () => {
      fireEvent.click(screen.getByTestId("inbox-thread-row-view_b-16_anon_fp2"));
    });
    const listCol = screen.getByTestId("workspace-col-list");
    Object.defineProperty(listCol, "scrollTop", { value: 240, writable: true, configurable: true });
    await act(async () => {
      fireEvent.scroll(listCol);
    });
    expect(nav.searchParamsStr).toContain("thread=view_b-16_anon_fp2");

    // Unmount and remount with preserved URL query -> restores filter, row, and scrollTop
    unmount();
    render(<InboxWorkspacePage />);
    await waitFor(() => {
      const restoredRow = screen.getByTestId("inbox-thread-row-view_b-16_anon_fp2");
      expect(restoredRow.getAttribute("data-selected")).toBe("true");
    });
    await waitFor(() => {
      expect(screen.getByTestId("workspace-col-list").scrollTop).toBe(240);
    });
  });

  it("R4-13: 모바일 3열(InboxPreviewColumn)에서 익명 열람 메모의 중복 매물 제목 반복을 줄인다", () => {
    const anon = makeAnonThread();
    render(
      <InboxPreviewColumn
        activeThread={anon}
        allThreads={[anon]}
        activeInboxUnitId={null}
        busyAction={null}
        callNote=""
        confirmLockOpen={false}
        lockEntireBuilding={false}
        correctionNoticeOpen={false}
        correctionNoticeText=""
        onFocusEditorUnit={vi.fn()}
        onToggleNewsletter={vi.fn()}
        onOpenEditCustomClient={vi.fn()}
        onRequestDeleteCustomClient={vi.fn()}
        onOpenConfirmLock={vi.fn()}
        onCancelConfirmLock={vi.fn()}
        onLockEntireBuildingChange={vi.fn()}
        onConfirmLockLink={vi.fn()}
        onUnlockLink={vi.fn()}
        onOpenCorrectionNotice={vi.fn()}
        onCancelCorrectionNotice={vi.fn()}
        onCorrectionNoticeTextChange={vi.fn()}
        onPublishCorrectionNotice={vi.fn()}
        onClearCorrectionNotice={vi.fn()}
      />,
    );

    const previewSlot = screen.getByTestId("inbox-preview-slot");
    // Private memo input & timeline preserved
    expect(screen.getByTestId("inbox-call-note-input")).toBeTruthy();
    expect(screen.getByTestId("inbox-tab-panel-history")).toBeTruthy();
    // Building title shouldn't be needlessly repeated inside noteSubject when anonymous
    const subjectText = screen.getByTestId("inbox-call-note-subject").textContent || "";
    expect(subjectText).not.toContain(
      "서울특별시 영등포구 양평동4가 업무시설 빌딩 · 익명 열람에 대한 내부 메모",
    );
    expect(previewSlot.textContent).toContain("이 매물의 내부 메모 · 익명 열람 기록");
  });

  // -------------------------------------------------------------------------
  // 2. Newsletter 0-Subscriber 5-State Matrix & 21px Layout
  // -------------------------------------------------------------------------
  it("R4-14 State 1: 구독자 로딩 중이거나 조회 실패일 때 절대 0명으로 취급하지 않고 재조회·발송 차단을 제공한다", () => {
    const onReload = vi.fn();
    const { rerender } = render(
      <NewsletterSendStepPanel
        headline="12월 브리핑"
        briefingBody="본문"
        selectedDealCount={1}
        enabledNewsCount={1}
        briefingEnabled
        dealsEnabled
        newsEnabled
        targetSegment="all"
        onChangeTargetSegment={vi.fn()}
        subscriberCount={0}
        highInterestCount={0}
        subscribersLoading={true}
        subscribersLoadError={null}
        onReloadSubscribers={onReload}
        sending={false}
        onJumpToStep={vi.fn()}
        onNotifyEditorFocus={vi.fn()}
        onBulkSubscribersImported={vi.fn()}
        onKakaoShare={vi.fn()}
        onCopyLink={vi.fn()}
        onPublishWebOnly={vi.fn()}
        onBackToContent={vi.fn()}
        onSendSelected={vi.fn()}
      />,
    );

    // Must NOT treat loading as 0 subscribers
    expect(screen.queryByTestId("step3-empty-subscriber-card")).toBeNull();
    expect(screen.queryByTestId("send-list-summary-bar")).toBeNull();
    expect(screen.getByTestId("send-eligibility-checking-notice")).toBeTruthy();
    expect((screen.getByTestId("newsletter-step3-send-btn") as HTMLButtonElement).disabled).toBe(true);

    // Fetch error state: also NOT treated as 0 subscribers, shows retry button
    rerender(
      <NewsletterSendStepPanel
        headline="12월 브리핑"
        briefingBody="본문"
        selectedDealCount={1}
        enabledNewsCount={1}
        briefingEnabled
        dealsEnabled
        newsEnabled
        targetSegment="all"
        onChangeTargetSegment={vi.fn()}
        subscriberCount={0}
        highInterestCount={0}
        subscribersLoading={false}
        subscribersLoadError="구독자 조회 오류"
        onReloadSubscribers={onReload}
        sending={false}
        onJumpToStep={vi.fn()}
        onNotifyEditorFocus={vi.fn()}
        onBulkSubscribersImported={vi.fn()}
        onKakaoShare={vi.fn()}
        onCopyLink={vi.fn()}
        onPublishWebOnly={vi.fn()}
        onBackToContent={vi.fn()}
        onSendSelected={vi.fn()}
      />,
    );

    expect(screen.queryByTestId("step3-empty-subscriber-card")).toBeNull();
    expect(screen.queryByTestId("send-list-summary-bar")).toBeNull();
    const errNotice = screen.getByTestId("send-eligibility-error-notice");
    const reloadBtn = within(errNotice).getByTestId("reload-subscribers-btn");
    fireEvent.click(reloadBtn);
    expect(onReload).toHaveBeenCalledTimes(1);
    expect((screen.getByTestId("newsletter-step3-send-btn") as HTMLButtonElement).disabled).toBe(true);
  });

  it("R4-14/R4-17 State 2: 구독자 0명 + 제목 없음일 때 세로 적층(flex-col)으로 안내·'제목 입력하기'를 보여주고 제목 입력 후 보내기 복귀 시 자동 발행하지 않는다", async () => {
    let publishCalls = 0;
    let distributeCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url.includes("/api/magazine/editions") && method === "GET") {
          return Response.json({
            ok: true,
            brokerId: "broker-r4-a",
            brokerSlug: "r4-slug",
            subscriberCount: 0,
            highInterestCount: 0,
            segmentCounts: { all: 0, buyer: 0, seller: 0 },
            segmentEligibleCounts: { all: 0, buyer: 0, seller: 0 },
            sendRuntimeStatus: { sendEnabled: true, dryRun: false, hasResendKey: true },
            editions: [],
          });
        }
        if (url.includes("/api/broker/buildings")) {
          return Response.json({ ok: true, buildings: [] });
        }
        if (url.includes("/api/magazine/issues") && method === "POST") {
          publishCalls += 1;
          return Response.json({ ok: true });
        }
        if (url.includes("/api/broker/magazine/distribute") && method === "POST") {
          distributeCalls += 1;
          return Response.json({ ok: true });
        }
        return Response.json({ ok: true });
      }),
    );

    nav.pathname = "/broker/w/newsletter";
    nav.searchParamsStr = "step=send";
    render(<MagazineEditorPage />);

    const checklist = await screen.findByTestId("magazine-publish-checklist");
    // Vertical stack at 21px so text never crushes into a skinny column
    expect(checklist.className).toContain("flex-col");
    expect(checklist.textContent).toContain(
      "등록된 구독자가 없습니다. 웹에 공개한 뒤 카톡으로 공유할 수 있습니다.",
    );
    const titleJumpBtn = within(checklist).getByRole("button", { name: "제목 입력하기" });
    expect(titleJumpBtn.className).toContain("min-h-[48px]");

    await act(async () => {
      fireEvent.click(titleJumpBtn);
    });

    expect(screen.getByTestId("step-tab-title").getAttribute("aria-selected")).toBe("true");
    const headlineInput = document.querySelector("#newsletter-headline-input") as HTMLInputElement;
    expect(headlineInput).toBeTruthy();

    await act(async () => {
      fireEvent.change(headlineInput, { target: { value: "강남 12월 브리핑" } });
    });

    // Returning to send tab must NOT trigger publish or distribute!
    await act(async () => {
      fireEvent.click(screen.getByTestId("step-tab-send"));
    });
    expect(publishCalls).toBe(0);
    expect(distributeCalls).toBe(0);
  });

  it("R4-14 State 3: 구독자 0명 + 제목 있음일 때 대상/정기요일 카드를 숨기고 '웹 공개 내용 확인' -> '웹에만 공개하기'(#1E40AF, 56px)로만 공개하며 실패 시 이전 URL을 성공으로 표시하지 않는다", async () => {
    let publishCalls = 0;
    let distributeCalls = 0;
    let shouldFailPublish = false;
    const EDITION_ID = "11111111-2222-4333-8444-555555555555";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url.includes("/api/magazine/editions") && method === "GET") {
          return Response.json({
            ok: true,
            brokerId: "broker-r4-a",
            brokerSlug: "r4-slug",
            subscriberCount: 0,
            highInterestCount: 0,
            segmentCounts: { all: 0, buyer: 0, seller: 0 },
            segmentEligibleCounts: { all: 0, buyer: 0, seller: 0 },
            sendRuntimeStatus: { sendEnabled: true, dryRun: false, hasResendKey: true },
            editions: [
              {
                id: EDITION_ID,
                edition_type: "weekly",
                edition_label: "2026-W50",
                title: "0명 웹공개 제목",
                status: "draft",
                updated_at: "2026-12-17T01:00:00Z",
                content: {
                  headline: "0명 웹공개 제목",
                  briefing_body_md: "본문 요약",
                  unitIssues: [
                    {
                      id: "iss-1",
                      title: "이슈 1",
                      brief: "요약",
                      channel: "molit",
                      memoTone: "amber",
                    },
                  ],
                },
              },
            ],
          });
        }
        if (url.includes("/api/broker/buildings")) {
          return Response.json({ ok: true, buildings: [] });
        }
        if (url.includes("/api/magazine/issues") && method === "POST") {
          publishCalls += 1;
          if (shouldFailPublish) {
            return new Response(JSON.stringify({ ok: false, error: "PUBLISH_FAILED" }), {
              status: 500,
            });
          }
          return Response.json({
            ok: true,
            id: EDITION_ID,
            editionId: EDITION_ID,
            brokerSlug: "r4-slug",
            publicUrl: `https://simulated.local/magazine/r4-slug/2026-12-17?edition=${EDITION_ID}`,
          });
        }
        if (url.includes("/api/broker/magazine/distribute") && method === "POST") {
          distributeCalls += 1;
          return Response.json({ ok: true });
        }
        return Response.json({ ok: true });
      }),
    );

    nav.pathname = "/broker/w/newsletter";
    nav.searchParamsStr = `editionId=${EDITION_ID}&step=send`;
    const { unmount } = render(<MagazineEditorPage />);

    await waitFor(() => {
      expect(screen.getByTestId("send-mode-web-only").getAttribute("aria-checked")).toBe("true");
    });

    // Hides audience segment cards & schedule-day copy cleanly
    expect(screen.queryByTestId("send-list-summary-bar")).toBeNull();
    expect(screen.queryByTestId("send-target-all")).toBeNull();
    expect(screen.queryByTestId("send-target-buyer")).toBeNull();
    expect(screen.queryByTestId("send-target-seller")).toBeNull();
    expect(document.body.textContent).not.toContain("매주 화요일");

    // Keeps subtle secondary subscriber registration option
    expect(screen.getByTestId("step3-empty-subscriber-bulk-btn")).toBeTruthy();

    // Primary action is unified as '웹에만 공개하기'
    const step3ConfirmTrigger = screen.getByTestId("newsletter-step3-send-btn");
    expect(step3ConfirmTrigger.textContent).toContain("웹에만 공개하기");

    await act(async () => {
      fireEvent.click(step3ConfirmTrigger);
    });

    const modal = await screen.findByTestId("w04-publish-confirm-modal");
    expect(modal.textContent).toContain(
      "링크를 아는 사람이 볼 수 있습니다. 이메일은 발송되지 않습니다.",
    );
    const finalConfirmBtn = within(modal).getByTestId("w04-publish-confirm-submit-btn");
    expect(finalConfirmBtn.textContent).toContain("웹에만 공개하기");
    expect(finalConfirmBtn.className).toContain("bg-[#1E40AF]");
    expect(finalConfirmBtn.className).toContain("min-h-[56px]");

    await act(async () => {
      fireEvent.click(finalConfirmBtn);
    });

    await waitFor(() => {
      expect(publishCalls).toBe(1);
    });
    expect(distributeCalls).toBe(0);
    expect(screen.getByTestId("step3-published-url-text").textContent).toContain(EDITION_ID);

    // Failed publish on a previously unpublished draft must NEVER display a fake URL
    unmount();
    window.localStorage.clear();
    shouldFailPublish = true;
    publishCalls = 0;
    render(<MagazineEditorPage />);

    await waitFor(() => {
      expect(screen.getByTestId("newsletter-step3-send-btn")).toBeTruthy();
    });

    await act(async () => {
      fireEvent.click(screen.getByTestId("newsletter-step3-send-btn"));
    });
    await act(async () => {
      fireEvent.click(await screen.findByTestId("w04-publish-confirm-submit-btn"));
    });

    await waitFor(() => {
      expect(publishCalls).toBe(1);
    });
    expect(distributeCalls).toBe(0);
    expect(screen.queryByTestId("step3-published-url-banner")).toBeNull();
    expect(screen.getByTestId("newsletter-status-banner").textContent).not.toContain("웹에만 올렸어요");
  });

  it("R4-14 State 4: 전체 구독자가 있는데 선택한 대상 조건만 0명이면 '선택한 조건에 맞는 수신자가 없습니다'와 '대상 다시 선택'을 보이고 웹 전용으로 자동 전환하지 않는다", () => {
    const onChangeTargetSegment = vi.fn();
    const onChangeSendMode = vi.fn();

    render(
      <NewsletterSendStepPanel
        headline="매도 세그먼트 0명 테스트"
        briefingBody="본문"
        selectedDealCount={1}
        enabledNewsCount={1}
        briefingEnabled
        dealsEnabled
        newsEnabled
        targetSegment="seller"
        onChangeTargetSegment={onChangeTargetSegment}
        subscriberCount={5}
        highInterestCount={1}
        segmentCounts={{ all: 5, buyer: 5, seller: 0 }}
        segmentEligibleCounts={{ all: 5, buyer: 5, seller: 0 }}
        selectedAudienceCount={0}
        eligibleAudienceCount={0}
        sendMode="now"
        onChangeSendMode={onChangeSendMode}
        sending={false}
        onJumpToStep={vi.fn()}
        onNotifyEditorFocus={vi.fn()}
        onBulkSubscribersImported={vi.fn()}
        onKakaoShare={vi.fn()}
        onCopyLink={vi.fn()}
        onPublishWebOnly={vi.fn()}
        onBackToContent={vi.fn()}
        onSendSelected={vi.fn()}
      />,
    );

    const banner = screen.getByTestId("email-dispatch-blocked-banner");
    expect(banner.textContent).toContain("선택한 조건에 맞는 수신자가 없습니다");
    const reselectBtn = within(banner).getByTestId("step3-reselect-audience-btn");
    expect(reselectBtn.textContent).toContain("대상 다시 선택");
    fireEvent.click(reselectBtn);
    expect(onChangeTargetSegment).toHaveBeenCalledWith("all");
    // Must NOT auto-convert into web_only mode
    expect(onChangeSendMode).not.toHaveBeenCalled();
  });

  it("R4-17: NewsletterTitleStepPanel 21px 레이아웃 및 Track D 전체 파일 디자인 토큰(text-xs 0건, >=44px 타점)을 준수한다", () => {
    render(
      <NewsletterTitleStepPanel
        issueYear={2026}
        issueMonth={12}
        cadence="weekly"
        issueDateStr="2026-12-17"
        yearMonthLabel="2026년 12월호"
        brokerName="김중개"
        headline="긴 표지 제목 21px 줄바꿈 확인용 테스트 제목입니다"
        summary=""
        briefingTitle=""
        briefingBody=""
        marketTemp={null}
        regionFocus="강남구"
        onChangeRegionFocus={vi.fn()}
        preferredRegions={["강남구"]}
        preferredChannels={["real_estate"]}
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
      />,
    );

    const subjectFitBtn = screen.getByTestId("toggle-subject-fit-btn");
    expect(subjectFitBtn.className).toContain("min-h-[44px]");

    // Standalone vertical MagazinePublishChecklist
    render(
      <MagazinePublishChecklist
        headline=""
        emptyHeadlineMessage="등록된 구독자가 없습니다. 웹에 공개한 뒤 카톡으로 공유할 수 있습니다."
        onJumpToStep={vi.fn()}
      />,
    );
    const checklist = screen.getByTestId("magazine-publish-checklist");
    expect(checklist.className).toContain("flex-col");

    const ownedFiles = [
      "src/app/(broker)/broker/w/inbox/page.tsx",
      "src/app/(broker)/broker/w/inbox/_components/InboxListColumn.tsx",
      "src/app/(broker)/broker/w/inbox/_components/InboxEditorColumn.tsx",
      "src/app/(broker)/broker/w/inbox/_components/InboxPreviewColumn.tsx",
      "src/app/(broker)/broker/w/inbox/_components/InboxDispatchTimeline.tsx",
      "src/app/(broker)/broker/magazine-editor/_components/NewsletterSendStepPanel.tsx",
      "src/app/(broker)/broker/magazine-editor/_components/NewsletterTitleStepPanel.tsx",
      "src/components/magazine-editor/MagazinePublishChecklist.tsx",
      "src/app/(broker)/broker/magazine-editor/page.tsx",
    ];
    for (const rel of ownedFiles) {
      const src = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
      expect(src, `${rel} contains text-xs`).not.toMatch(/\btext-xs\b/);
    }
  });
});
