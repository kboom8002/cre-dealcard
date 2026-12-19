// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act, waitFor } from "@testing-library/react";
import { NextRequest } from "next/server";
import {
  makeSlotStorageKey,
  resolveNewsletterScopeUid,
} from "@/app/(broker)/broker/magazine-editor/_components/magazine-workspace-types";
import { writeScopedWorkspaceJson } from "@/lib/workspace/storage-namespace";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/broker/magazine-editor",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: {
      getUser: async () => ({
        data: { user: { id: "broker-1", email: "broker@credeal.net" } },
      }),
    },
  }),
}));

describe("Live Followup Regression Suite (W03 / W04 / W09 / W12 / C28)", () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn(async () => {}) },
    });
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("W03: 기기에 남은 dirty 수정본이 있어도 서버 정본을 먼저 로드하고 비교 모달을 제공하며, 마운트 백그라운드 새로고침은 후보 트레이에만 반영(저장 0건)한다", async () => {
    const editionId = "11111111-1111-4111-8111-111111111111";
    const brokerId = "broker-1";
    const brokerSlug = "gangnam-kim";
    const scopeUid = resolveNewsletterScopeUid(brokerId, brokerSlug, brokerId);
    const slotKey = makeSlotStorageKey(editionId, "monthly", "2026-12");

    // 기기에 남은 미저장 dirty 수정본 시드
    writeScopedWorkspaceJson(slotKey, scopeUid, {
      editionId,
      cadence: "monthly",
      slotSlug: "2026-12",
      headline: "기기 로컬 임시 수정 제목",
      briefingBody: "기기 로컬에만 있던 본문",
      serverSavedDraft: false,
      savedAt: "2026-12-13T12:00:00Z",
    });

    let patchCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (method === "PATCH" && url.includes("/api/magazine/editions")) {
          patchCalls += 1;
          return new Response(JSON.stringify({ edition: { updated_at: "T-new" } }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url.includes("/api/magazine/editions") && method === "GET") {
          return new Response(
            JSON.stringify({
              ok: true,
              brokerId,
              brokerSlug,
              brokerName: "김중개",
              brokerOffice: "강남공인",
              brokerPhone: "02-555-0000",
              subscriberCount: 0,
              highInterestCount: 0,
              segmentCounts: { all: 0, buyer: 0, seller: 0 },
              segmentEligibleCounts: { all: 0, buyer: 0, seller: 0 },
              editions: [
                {
                  id: editionId,
                  edition_type: "monthly",
                  edition_label: "2026-12",
                  cadence: "monthly",
                  slotSlug: "2026-12",
                  title: "서버 정본 제목",
                  summary: "서버 요약",
                  briefingBody: "서버 정본 브리핑",
                  status: "draft",
                  updated_at: "2026-12-13T09:00:00Z",
                  updatedAt: "2026-12-13T09:00:00Z",
                  content: {
                    headline: "서버 정본 제목",
                    summary: "서버 요약",
                    briefing_body_md: "서버 정본 브리핑",
                    unitIssues: [
                      {
                        id: "srv-iss-1",
                        title: "기존 서버 이슈 1",
                        brief: "서버에 저장된 이슈 본문",
                        channel: "molit",
                        memoTone: "amber",
                      },
                    ],
                  },
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/api/magazine/news")) {
          return new Response(
            JSON.stringify({
              ok: true,
              items: [
                {
                  id: "bg-cand-1",
                  title: "백그라운드 신규 후보 기사",
                  summary: "후보 트레이 전용 기사",
                  channel: "molit",
                  region: "강남구",
                  publishedAt: "2026-12-13T08:00:00Z",
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/api/broker/magazine/monthly-stats")) {
          return new Response(
            JSON.stringify({
              ok: true,
              liveDbAvailable: true,
              txCompletenessStatus: "complete",
              charts: [],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/api/deals")) {
          return new Response(JSON.stringify({ deals: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );

    const { default: MagazineEditorPage } = await import(
      "@/app/(broker)/broker/magazine-editor/page"
    );

    render(<MagazineEditorPage />);

    // 1. 서버 정본을 먼저 로드하고 기기 수정본 비교 버튼 노출
    const titleInput = (await screen.findByLabelText(/표지 제목/i)) as HTMLInputElement;
    await waitFor(() => {
      expect(titleInput.value).toBe("서버 정본 제목");
    });
    const compareLocalBtn = await screen.findByTestId("compare-local-draft-btn");
    expect(compareLocalBtn.textContent).toContain("이 기기에 저장된 수정본 비교");
    expect(patchCalls).toBe(0);

    // 2. 내용 탭 진입 시 기존 이슈는 유지되고 백그라운드 뉴스는 후보 트레이에만 표시
    await act(async () => {
      fireEvent.click(screen.getByTestId("step-tab-content"));
    });
    const issueTitle0 = document.querySelector<HTMLInputElement>("#axios-issue-title-0");
    expect(issueTitle0?.value).toBe("기존 서버 이슈 1");
    await waitFor(() => {
      const tray = screen.queryByTestId("candidate-issues-tray");
      if (tray) {
        expect(tray.textContent).toContain("백그라운드 신규 후보 기사");
      }
    });
    expect(patchCalls).toBe(0);

    // 3. 기기 수정본 비교 모달 열기 -> 서버 기준 유지 vs 불러오기 검증
    await act(async () => {
      fireEvent.click(screen.getByTestId("compare-local-draft-btn"));
    });
    expect(screen.getByTestId("local-draft-compare-modal")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByTestId("local-draft-apply-btn"));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("step-tab-title"));
    });
    await waitFor(() => {
      expect((screen.getByLabelText(/표지 제목/i) as HTMLInputElement).value).toBe(
        "기기 로컬 임시 수정 제목",
      );
    });
  });

  it("W03 & W09: 409 충돌 비교 모달(닫기 보존·병합 저장 시 expected_updated_at 전달 및 재충돌 재오픈)과 W09 점프바·접힘·isDone=false를 검증한다", async () => {
    const editionId = "22222222-2222-4222-8222-222222222222";
    let patchAttempt = 0;
    const patchExpectedList: Array<unknown> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url.includes("/api/magazine/editions") && method === "GET") {
          return new Response(
            JSON.stringify({
              ok: true,
              brokerId: "broker-1",
              brokerSlug: "gangnam-kim",
              brokerName: "김중개",
              brokerOffice: "강남공인",
              brokerPhone: "02-555-0000",
              subscriberCount: 0,
              highInterestCount: 0,
              segmentCounts: { all: 0, buyer: 0, seller: 0 },
              segmentEligibleCounts: { all: 0, buyer: 0, seller: 0 },
              editions: [
                {
                  id: editionId,
                  edition_type: "weekly",
                  edition_label: "weekly-2026-12-13",
                  cadence: "weekly",
                  slotSlug: "weekly-2026-12-13",
                  title: "초기 주간 제목",
                  summary: "",
                  briefingBody: "초기 브리핑",
                  status: "draft",
                  updated_at: "T0",
                  updatedAt: "T0",
                  content: {
                    headline: "초기 주간 제목",
                    summary: "",
                    briefing_body_md: "초기 브리핑",
                    unitIssues: [
                      {
                        id: "iss-1",
                        title: "이슈 1 제목",
                        brief: "이슈 1 요약",
                        channel: "molit",
                        memoTone: "amber",
                      },
                      {
                        id: "iss-2",
                        title: "이슈 2 제목",
                        brief: "이슈 2 요약",
                        channel: "policy",
                        memoTone: "sky",
                      },
                    ],
                  },
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/api/magazine/editions") && method === "PATCH") {
          patchAttempt += 1;
          const parsed = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
          patchExpectedList.push(parsed.expected_updated_at);
          if (patchAttempt === 1) {
            return new Response(
              JSON.stringify({
                error: { code: "EDIT_CONFLICT", message: "충돌 1" },
                currentUpdatedAt: "T1",
                currentEdition: {
                  id: editionId,
                  title: "서버 T1 제목",
                  status: "draft",
                  updated_at: "T1",
                  content: { briefing_body_md: "서버 T1 브리핑" },
                  field_note: null,
                },
              }),
              { status: 409, headers: { "Content-Type": "application/json" } },
            );
          }
          if (patchAttempt === 2) {
            return new Response(
              JSON.stringify({
                error: { code: "EDIT_CONFLICT", message: "3자 재충돌" },
                currentUpdatedAt: "T2",
                currentEdition: {
                  id: editionId,
                  title: "서버 T2 제목",
                  status: "draft",
                  updated_at: "T2",
                  content: { briefing_body_md: "서버 T2 브리핑" },
                  field_note: null,
                },
              }),
              { status: 409, headers: { "Content-Type": "application/json" } },
            );
          }
          return new Response(
            JSON.stringify({ edition: { id: editionId, updated_at: "T3" } }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/api/magazine/news")) {
          return new Response(JSON.stringify({ ok: true, items: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url.includes("/api/deals")) {
          return new Response(JSON.stringify({ deals: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );

    const { default: MagazineEditorPage } = await import(
      "@/app/(broker)/broker/magazine-editor/page"
    );

    render(<MagazineEditorPage />);
    await waitFor(() => {
      expect((screen.getByLabelText(/표지 제목/i) as HTMLInputElement).value).toBe(
        "초기 주간 제목",
      );
    });

    // W09: 내용 탭으로 이동 — featured_deals 활성인데 선택 매물 0개이므로 step-tab-content isDone=false
    await act(async () => {
      fireEvent.click(screen.getByTestId("step-tab-content"));
    });
    expect(screen.getByTestId("step-tab-content").getAttribute("data-done")).not.toBe("true");
    expect(screen.getByTestId("newsletter-draft-save-btn")).toBeTruthy();

    // W09: BlockSelectionGrid / Axios 보조툴 기본 접힘 확인
    expect(
      screen.getByTestId("toggle-block-selection-grid-btn").getAttribute("aria-expanded"),
    ).toBe("false");
    expect(screen.getByTestId("block-switch-field_note").closest(".hidden")).not.toBeNull();
    expect(
      screen.getByTestId("toggle-axios-tools-btn").getAttribute("aria-expanded"),
    ).toBe("false");
    expect(screen.getByTestId("recluster-five-issues-btn").closest(".hidden")).not.toBeNull();

    // W09: 이슈 2번(#axios-issue-title-1) 편집 후 점프바("이슈 2건 편집 ↓")로 마지막 편집 이슈 포커스
    const jumpBtn = screen.getByTestId("manuscript-jump-issues-btn");
    expect(jumpBtn.textContent).toContain("이슈 2건 편집 ↓");
    const issue1Input = document.querySelector<HTMLInputElement>("#axios-issue-title-1")!;
    await act(async () => {
      fireEvent.change(issue1Input, { target: { value: "내가 수정한 이슈 2" } });
    });
    (document.activeElement as HTMLElement | null)?.blur?.();
    await act(async () => {
      fireEvent.click(jumpBtn);
    });
    expect(document.activeElement).toBe(issue1Input);

    // W03: 자동저장 디바운스로 PATCH 실행 → 409 T1 충돌 발생 → 비교 모달 열기
    await waitFor(
      () => {
        expect(patchAttempt).toBeGreaterThanOrEqual(1);
      },
      { timeout: 5000 },
    );
    const compareBtn = await screen.findByTestId("workspace-conflict-compare-btn");
    await act(async () => {
      fireEvent.click(compareBtn);
    });
    expect(screen.getByTestId("conflict-compare-modal")).toBeTruthy();

    // 닫기 눌러도 내 수정본(이슈 2 제목) 보존
    await act(async () => {
      fireEvent.click(screen.getByTestId("conflict-compare-close-btn"));
    });
    expect(document.querySelector<HTMLInputElement>("#axios-issue-title-1")?.value).toBe(
      "내가 수정한 이슈 2",
    );

    // 다시 비교 모달 열고 병합 저장: 1차 T1로 보냈는데 3자 T2 충돌 나면 모달 유지 + 안내 표시, 2차 T2로 성공
    await act(async () => {
      fireEvent.click(screen.getByTestId("workspace-conflict-compare-btn"));
    });
    await act(async () => {
      fireEvent.change(screen.getByTestId("conflict-merge-headline-input"), {
        target: { value: "병합 최종 제목" },
      });
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("conflict-merge-save-btn"));
    });
    await waitFor(() => {
      expect(screen.getByTestId("conflict-compare-notice")).toBeTruthy();
    });
    expect(patchExpectedList[1]).toBe("T1");

    await act(async () => {
      fireEvent.click(screen.getByTestId("conflict-merge-save-btn"));
    });
    await waitFor(() => {
      expect(screen.queryByTestId("conflict-compare-modal")).toBeNull();
    });
    expect(patchExpectedList[2]).toBe("T2");
  });

  it("W04: MagazineEditorPage에서 공개 확인 모달 취소=0호출·확정=1호출 및 발송 직전 3->2 변동 시 중단·재확인을 검증한다", async () => {
    const editionId = "33333333-3333-4333-8333-333333333333";
    let publishCalls = 0;
    let distributeCalls = 0;
    let liveEligible = 3;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url.includes("/api/magazine/editions") && method === "GET") {
          return new Response(
            JSON.stringify({
              ok: true,
              brokerId: "broker-1",
              brokerSlug: "gangnam-kim",
              brokerName: "김중개",
              brokerOffice: "강남공인",
              brokerPhone: "02-555-0000",
              subscriberCount: liveEligible,
              highInterestCount: 1,
              segmentCounts: { all: liveEligible, buyer: liveEligible, seller: 0 },
              segmentEligibleCounts: { all: liveEligible, buyer: liveEligible, seller: 0 },
              sendRuntimeStatus: { sendEnabled: true, dryRun: false, hasResendKey: true },
              editions: [
                {
                  id: editionId,
                  edition_type: "monthly",
                  edition_label: "2026-12",
                  cadence: "monthly",
                  slotSlug: "2026-12",
                  title: "발송 테스트 월간호",
                  summary: "",
                  briefingBody: "핵심 시황 본문",
                  status: "draft",
                  updated_at: "T0",
                  updatedAt: "T0",
                  target_segments: ["buyer"],
                  content: {
                    headline: "발송 테스트 월간호",
                    summary: "",
                    briefing_body_md: "핵심 시황 본문",
                    target_segment: "buyer",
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
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/api/magazine/issues") && method === "POST") {
          publishCalls += 1;
          return new Response(
            JSON.stringify({
              ok: true,
              editionId,
              publicUrl: "https://example.com/n/gangnam-kim/weekly-2026-12-13",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/api/broker/magazine/distribute") && method === "POST") {
          distributeCalls += 1;
          return new Response(
            JSON.stringify({
              ok: true,
              editionId,
              publicUrl: "https://example.com/n/gangnam-kim/weekly-2026-12-13",
              stats: { deliveredCount: liveEligible, failedCount: 0, skippedCount: 0, queuedCount: 0 },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/api/magazine/news")) {
          return new Response(JSON.stringify({ ok: true, items: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url.includes("/api/deals")) {
          return new Response(JSON.stringify({ deals: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );

    const { default: MagazineEditorPage } = await import(
      "@/app/(broker)/broker/magazine-editor/page"
    );

    render(<MagazineEditorPage />);
    await waitFor(
      () => {
        expect((screen.getByLabelText(/표지 제목/i) as HTMLInputElement).value).toBe(
          "발송 테스트 월간호",
        );
      },
      { timeout: 5000 },
    );

    await act(async () => {
      fireEvent.click(screen.getByTestId("step-tab-send"));
    });

    // 1. 인사말만 복사 = 발행 0회
    await act(async () => {
      fireEvent.click(screen.getByTestId("copy-greeting-only-btn"));
    });
    expect(publishCalls).toBe(0);

    // 2. 웹에 공개하기 → 확인 모달 열림 → 취소 시 0회 → 확정 시 1회
    await act(async () => {
      fireEvent.click(screen.getByTestId("copy-link-btn"));
    });
    expect(screen.getByTestId("w04-publish-confirm-modal").textContent).toContain(
      "링크가 있는 사람은 이 호를 볼 수 있습니다. 이메일은 발송되지 않습니다.",
    );
    expect(publishCalls).toBe(0);

    await act(async () => {
      fireEvent.click(screen.getByTestId("w04-publish-confirm-cancel-btn"));
    });
    expect(publishCalls).toBe(0);

    // 3. 지금 바로 발송 → 3명 확인 모달 열림 → 직후 liveEligible 2명 감소 → 실행 시 0회 발송 & 2명 재확인 모달
    await act(async () => {
      fireEvent.click(screen.getByTestId("send-mode-now"));
    });
    await act(async () => {
      fireEvent.click(screen.getAllByTestId("newsletter-primary-send-btn")[0]!);
    });
    await waitFor(() => {
      expect(screen.getByTestId("w04-send-confirm-modal").textContent).toContain(
        "매수 관심 고객 3명에게 이메일 보내기",
      );
    });

    liveEligible = 2;
    await act(async () => {
      fireEvent.click(screen.getByTestId("w04-send-confirm-submit-btn"));
    });
    await waitFor(() => {
      expect(screen.getByTestId("w04-send-count-changed-alert")).toBeTruthy();
    });
    expect(distributeCalls).toBe(0);
    expect(screen.getByTestId("w04-send-confirm-modal").textContent).toContain(
      "매수 관심 고객 2명에게 이메일 보내기",
    );

    // 변경된 2명 그대로 확정 시 1회 발송
    await act(async () => {
      fireEvent.click(screen.getByTestId("w04-send-confirm-submit-btn"));
    });
    await waitFor(() => {
      expect(distributeCalls).toBe(1);
    });
  });

  it("W03·W12·C28 API 라우트 계약: 409 currentEdition, analytics dry_run·editionId 매칭·clientRequestId dedupe·receiptsStatus, monthly-stats missing 상태를 검증한다", async () => {
    vi.resetModules();

    const insertedMetadata: Array<Record<string, unknown>> = [];
    const editionRow = {
      id: "ed-api-1",
      broker_id: "broker-api",
      title: "서버 최신 T1 제목",
      status: "draft",
      content: { briefing_body_md: "서버 T1 본문" },
      field_note: null,
      updated_at: "2026-12-13T10:00:00Z",
    };

    const makeChain = (table: string) => {
      const state = {
        filters: [] as Array<[string, unknown]>,
        isInsert: false,
        isUpdate: false,
        isSingle: false,
      };
      const resolveData = () => {
        if (table === "magazine_editions") {
          if (state.isUpdate) {
            const expectedUpd = state.filters.find(([k]) => k === "updated_at")?.[1];
            if (expectedUpd !== editionRow.updated_at) {
              return { data: null, error: null };
            }
            return { data: editionRow, error: null };
          }
          return { data: state.isSingle ? editionRow : [editionRow], error: null };
        }
        if (table === "magazine_distributions") {
          return {
            data: [
              {
                id: "dist-real",
                edition_id: "ed-api-1",
                status: "completed",
                total_recipients: 2,
                delivered_count: 2,
                failed_count: 0,
                created_at: "2026-12-13T09:00:00Z",
                scheduled_for: null,
                target_segments: ["buyer"],
                dry_run: false,
              },
              {
                id: "dist-dry",
                edition_id: "ed-api-1",
                status: "completed",
                total_recipients: 10,
                delivered_count: 10,
                failed_count: 0,
                created_at: "2026-12-13T09:05:00Z",
                scheduled_for: null,
                target_segments: ["all"],
                dry_run: true,
              },
            ],
            error: null,
          };
        }
        if (
          table === "magazine_delivery_receipts" ||
          table === "magazine_dispatch_logs"
        ) {
          return { data: null, error: { message: "receipts DB timeout" } };
        }
        if (table === "magazine_subscribers") {
          return { data: [], error: null };
        }
        if (table === "activity_events") {
          if (state.isInsert) {
            return { data: { id: "off-new-1" }, error: null };
          }
          const evType = state.filters.find(([k]) => k === "event_type")?.[1];
          if (evType === "magazine_offline_reply") {
            return {
              data: [
                {
                  id: "off-existing-1",
                  entity_id: "ed-api-1",
                  created_at: "2026-12-13T09:30:00Z",
                  event_type: "magazine_offline_reply",
                  metadata: {
                    edition_id: "ed-api-1",
                    client_key: "박고객",
                    client_name: "박고객",
                    channel: "phone",
                    note: "매수 문의",
                    logged_at: "2026-12-13T09:30:00Z",
                    client_request_id: "req-off-dedupe",
                  },
                },
              ],
              error: null,
            };
          }
          if (evType === "magazine_view") {
            return { data: [], error: null };
          }
          return {
            data: [
              {
                id: "dist-real",
                created_at: "2026-12-13T09:00:00Z",
                event_type: "magazine_distribute",
                metadata: {
                  edition_id: "ed-api-1",
                  sent_count: 2,
                  total_count: 2,
                  dry_run: false,
                },
              },
              {
                id: "dist-dry",
                created_at: "2026-12-13T09:05:00Z",
                event_type: "magazine_distribute",
                metadata: {
                  edition_id: "ed-api-1",
                  sent_count: 10,
                  total_count: 10,
                  dry_run: true,
                },
              },
            ],
            error: null,
          };
        }
        if (
          table === "external_transactions" ||
          table === "molit_trade_transactions" ||
          table === "commercial_transactions"
        ) {
          return Promise.reject(new Error("MOLIT DB connection refused"));
        }
        return { data: [], error: null };
      };

      const chain: any = new Proxy(
        {},
        {
          get(_t, prop) {
            if (prop === "then") {
              return (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) => {
                try {
                  return Promise.resolve(resolveData()).then(onFulfilled, onRejected);
                } catch (err) {
                  return Promise.reject(err).then(onFulfilled, onRejected);
                }
              };
            }
            if (prop === "single" || prop === "maybeSingle") {
              return () => {
                state.isSingle = true;
                return chain;
              };
            }
            if (prop === "insert") {
              return (payload: { metadata?: Record<string, unknown> }) => {
                state.isInsert = true;
                if (payload?.metadata) insertedMetadata.push(payload.metadata);
                return chain;
              };
            }
            if (prop === "update") {
              return () => {
                state.isUpdate = true;
                return chain;
              };
            }
            if (prop === "eq") {
              return (k: string, v: unknown) => {
                state.filters.push([k, v]);
                return chain;
              };
            }
            return () => chain;
          },
        },
      );
      return chain;
    };

    vi.doMock("@/lib/auth-guard", () => ({
      requireBrokerContext: vi.fn(async () => ({
        ctx: { userId: "broker-api", brokerKeys: ["broker-api"], role: "broker" },
        error: null,
      })),
    }));
    vi.doMock("@/lib/magazine/authz", async (importOriginal) => {
      const actual = (await importOriginal()) as Record<string, unknown>;
      return {
        ...actual,
        requireBrokerContext: vi.fn(async () => ({
          ctx: { userId: "broker-api", brokerKeys: ["broker-api"], role: "broker" },
          error: null,
        })),
      };
    });
    vi.doMock("@/lib/external/bok-ecos-api", () => ({
      fetchBokMonthlyLoanRates: vi.fn(async () => []),
    }));
    vi.doMock("@/lib/external/real-transaction-api", () => ({
      fetchMonthlyWholeBuildingTransactions: vi.fn(async () => {
        throw new Error("MOLIT network disabled in test");
      }),
    }));
    vi.doMock("@/lib/supabase/service", () => ({
      createServiceClient: () => ({
        from: (table: string) => makeChain(table),
      }),
    }));

    // 1. W03 PATCH 409 currentEdition
    const { PATCH: patchEdition } = await import("@/app/api/magazine/editions/route");
    const patchRes = await patchEdition(
      new NextRequest("http://localhost:3000/api/magazine/editions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: "ed-api-1",
          expected_updated_at: "2026-12-13T08:00:00Z",
          title: "내 오래된 수정본",
        }),
      }),
    );
    expect(patchRes.status).toBe(409);
    const patchJson = await patchRes.json();
    expect(patchJson.currentUpdatedAt).toBe("2026-12-13T10:00:00Z");
    expect(patchJson.currentEdition?.title).toBe("서버 최신 T1 제목");

    // 2. W12 analytics GET (dry_run 필터 + receiptsStatus unavailable + meaningful counts) & POST clientRequestId dedupe
    const { GET: getAnalytics, POST: postAnalytics } = await import(
      "@/app/api/broker/magazine/analytics/route"
    );
    const analyticsRes = await getAnalytics(
      new NextRequest("http://localhost:3000/api/broker/magazine/analytics?editionId=ed-api-1"),
    );
    expect(analyticsRes.status).toBe(200);
    const analyticsJson = await analyticsRes.json();
    expect(analyticsJson.receiptsStatus).toBe("unavailable");
    const realDists = (analyticsJson.recentDistributions as Array<{ editionId: string; sentCount: number; dryRun: boolean }>).filter(
      (d) => !d.dryRun,
    );
    const dryDists = (analyticsJson.recentDistributions as Array<{ editionId: string; sentCount: number; dryRun: boolean }>).filter(
      (d) => d.dryRun,
    );
    expect(realDists).toHaveLength(1);
    expect(realDists[0]?.editionId).toBe("ed-api-1");
    expect(realDists[0]?.sentCount).toBe(2);
    expect(dryDists.every((d) => d.sentCount === 0)).toBe(true);
    expect(typeof analyticsJson.meaningfulUniqueReplierCount).toBe("number");
    expect(typeof analyticsJson.meaningfulReplyEventCount).toBe("number");

    const postDupRes = await postAnalytics(
      new NextRequest("http://localhost:3000/api/broker/magazine/analytics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          editionId: "ed-api-1",
          clientName: "박고객",
          channel: "phone",
          note: "매수 문의",
          clientRequestId: "req-off-dedupe",
        }),
      }),
    );
    expect(postDupRes.status).toBe(200);
    const postDupJson = await postDupRes.json();
    expect(postDupJson.deduped).toBe(true);
    expect(insertedMetadata).toHaveLength(0);

    // 3. C28 monthly-stats DB 오류 시 가짜 기준치 폴백 금지 & txCompletenessStatus: "missing"
    const { GET: getMonthlyStats } = await import(
      "@/app/api/broker/magazine/monthly-stats/route"
    );
    const statsRes = await getMonthlyStats(
      new NextRequest("http://localhost:3000/api/broker/magazine/monthly-stats?region=gangnam"),
    );
    const statsJson = await statsRes.json();
    expect(statsJson.txCompletenessStatus).toBe("missing");
    expect(JSON.stringify(statsJson)).toContain("자료를 불러오지 못했습니다");

    vi.resetModules();
  });
});
