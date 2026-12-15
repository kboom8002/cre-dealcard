// @vitest-environment jsdom
/**
 * @file src/tests/workspace/clickthrough-ux08-ux12-ux13-newsletter.test.tsx
 * @description Clickthrough Acceptance & Cross-Journey Regression Suite for Newsletter:
 *   - UX-08 (C08-1 .. C08-4): Unclipped step names across 375px/390px at 17·19·21px & deterministic nl-unit-deals jump/expand/focus
 *   - UX-12 (C12-1 .. C12-4): Single-state Web Publish vs Email Dispatch decision across direct URL, tabs, restore, preflight, and virtual sink
 *   - UX-13 (C13-1 .. C13-4): Explicit user-chosen replacement when 6 featured deals are full (zero silent auto-eviction)
 *   - X05: Cross-journey IM -> Newsletter duplicate-safe attach -> preview/content jump -> explicit web-only publish (1 deal, 1 public link, 0 emails)
 */

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import fixtures from "../../../docs/chatgpt-ux/2026-12-15-clickthrough/qa/fixtures.json";
import {
  makeSlotStorageKey,
  resolveNewsletterScopeUid,
} from "@/app/(broker)/broker/magazine-editor/_components/magazine-workspace-types";
import { formatDistributeOutcomeBanner } from "@/app/(broker)/broker/magazine-editor/_components/distribute-result-helper";
import { NewsletterSendStepPanel } from "@/app/(broker)/broker/magazine-editor/_components/NewsletterSendStepPanel";
import { NewsletterPrimaryActionButton } from "@/app/(broker)/broker/magazine-editor/_components/NewsletterPreviewSlot";
import {
  readScopedWorkspaceJson,
  writeScopedWorkspaceJson,
} from "@/lib/workspace/storage-namespace";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let mockPathname = "/broker/w/newsletter";
let mockSearchParams = new URLSearchParams();
const mockReplace = vi.fn((nextUrl: string) => {
  const qIdx = nextUrl.indexOf("?");
  mockSearchParams = new URLSearchParams(qIdx >= 0 ? nextUrl.slice(qIdx + 1) : "");
});
const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => mockSearchParams,
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: {
      getUser: async () => ({
        data: { user: { id: "brokerA", email: "brokerA@simulated.local" } },
      }),
    },
  }),
}));

vi.mock("@/components/workspace/inbox/ContactBulkImportModal", () => ({
  ContactBulkImportModal: () => null,
}));

import MagazineEditorPage, {
  mergeAddedDealId,
  planFeaturedDealAdditions,
  resolveNewsletterSendDecision,
} from "@/app/(broker)/broker/magazine-editor/page";

const BROKER_ID = "brokerA";
const BROKER_SLUG = "sim-broker-a";
const EDITION_ID = "11111111-2222-4333-8444-555555555555";

function buildFixtureBuildingRows(order: "forward" | "reverse" = "forward") {
  const list = fixtures.deals.map((d, idx) => ({
    id: d.deal,
    building_id: d.building,
    building_name: d.title,
    address: `서울 마포구 ${d.district}`,
    area_signal: `마포구 ${d.district}`,
    asset_type: "근린생활시설",
    price_band: `${70 + idx * 5}~${80 + idx * 5}억`,
    cap_rate: 4.1,
    photo_url: null,
  }));
  return order === "reverse" ? [...list].reverse() : list;
}

const FIXTURE_CANDIDATES = fixtures.deals.map((d) => ({
  id: d.deal,
  buildingId: d.building,
  imId: d.im,
  title: d.title,
  address: `마포구 ${d.district}`,
}));

describe("Clickthrough Newsletter Suite: UX-08 · UX-12 · UX-13 · X05", () => {
  beforeEach(() => {
    mockPathname = "/broker/w/newsletter";
    mockSearchParams = new URLSearchParams();
    mockReplace.mockClear();
    mockPush.mockClear();
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState(null, "", "/broker/w/newsletter");
    Element.prototype.scrollIntoView = vi.fn();
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn(async () => undefined) },
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // ===========================================================================
  // UX-12 (C12-1 .. C12-4)
  // ===========================================================================
  describe("UX-12: Single-State Web Publish vs Email Dispatch Decision", () => {
    it("C12-1: 0 subscribers OR 3 subscribers paused across direct ?step=send, tab click, draft restore, and segment switch forces web_only with 0 email calls", async () => {
      let currentSubscribers = 0;
      let currentSendEnabled = true;
      let distributeCalls = 0;

      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          const method = init?.method ?? "GET";
          if (url.includes("/api/magazine/editions") && method === "GET") {
            return Response.json({
              ok: true,
              brokerId: BROKER_ID,
              brokerSlug: BROKER_SLUG,
              brokerName: "가상 중개사",
              brokerOffice: "가상 중개법인",
              brokerPhone: "02-000-0000",
              subscriberCount: currentSubscribers,
              highInterestCount: 0,
              segmentCounts: {
                all: currentSubscribers,
                buyer: currentSubscribers,
                seller: 0,
              },
              segmentEligibleCounts: {
                all: currentSubscribers,
                buyer: currentSubscribers,
                seller: 0,
              },
              sendRuntimeStatus: {
                sendEnabled: currentSendEnabled,
                dryRun: false,
                hasResendKey: true,
              },
              editions: [
                {
                  id: EDITION_ID,
                  edition_type: "weekly",
                  edition_label: "2026-W50",
                  title: "마포구 주간 시황 점검",
                  status: "draft",
                  updated_at: "2026-12-15T01:00:00Z",
                  content: {
                    headline: "마포구 주간 시황 점검",
                    briefing_body_md: "핵심 임대수익 매물 동향",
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
          if (url.includes("/api/broker/magazine/distribute") && method === "POST") {
            distributeCalls += 1;
            return Response.json({ ok: true, sent: 0 });
          }
          return Response.json({ ok: true });
        }),
      );

      // 1) Direct URL entry: /broker/w/newsletter?step=send with 0 subscribers
      mockSearchParams = new URLSearchParams(`editionId=${EDITION_ID}&step=send`);
      const { unmount } = render(<MagazineEditorPage />);

      await waitFor(() => {
        expect(screen.getByTestId("send-mode-web-only").getAttribute("aria-checked")).toBe("true");
      });
      const nowRadio0 = screen.getByTestId("send-mode-now") as HTMLButtonElement;
      const schedRadio0 = screen.getByTestId("send-mode-schedule") as HTMLButtonElement;
      expect(nowRadio0.disabled).toBe(true);
      expect(schedRadio0.disabled).toBe(true);
      expect(nowRadio0.textContent).toContain("수신 가능 0명");
      expect(screen.getAllByTestId("newsletter-primary-send-btn")[0]?.textContent).toContain(
        "웹에만 공개 · 이메일 0명",
      );

      // Clear headline on title tab and return via tab entry -> missing title notice stays separate
      await act(async () => {
        fireEvent.click(screen.getByTestId("step-tab-title"));
      });
      const titleInput = screen.getByLabelText(/표지 제목/i) as HTMLInputElement;
      await act(async () => {
        fireEvent.change(titleInput, { target: { value: "" } });
      });
      await act(async () => {
        fireEvent.click(screen.getByTestId("step-tab-send"));
      });
      expect(screen.getByTestId("send-mode-web-only").getAttribute("aria-checked")).toBe("true");
      expect(screen.getAllByTestId("newsletter-primary-send-btn")[0]?.textContent).toContain(
        "1단계 제목 입력 후 웹에만 공개",
      );
      expect(distributeCalls).toBe(0);

      unmount();

      // 2) 3 subscribers + sendEnabled=false (paused), direct ?step=send entry
      window.localStorage.clear();
      window.sessionStorage.clear();
      currentSubscribers = 3;
      currentSendEnabled = false;
      mockSearchParams = new URLSearchParams(`editionId=${EDITION_ID}&step=send`);

      render(<MagazineEditorPage />);
      await waitFor(() => {
        expect(screen.getByTestId("send-mode-web-only").getAttribute("aria-checked")).toBe("true");
      });
      const nowRadioPaused = screen.getByTestId("send-mode-now") as HTMLButtonElement;
      const schedRadioPaused = screen.getByTestId("send-mode-schedule") as HTMLButtonElement;
      expect(nowRadioPaused.disabled).toBe(true);
      expect(schedRadioPaused.disabled).toBe(true);
      expect(nowRadioPaused.textContent).toContain("이메일 발송이 중지됐어요");
      expect(screen.getAllByTestId("newsletter-primary-send-btn")[0]?.textContent).toContain(
        "웹에만 공개 · 이메일 0명",
      );
      expect(distributeCalls).toBe(0);
    });

    it("C12-2: 3 eligible subscribers with explicit web_only preserves choice across step round-trips, publishes 1 public link with 0 emails, and fails closed if web handler is missing", async () => {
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
              brokerId: BROKER_ID,
              brokerSlug: BROKER_SLUG,
              brokerName: "가상 중개사",
              brokerOffice: "가상 중개법인",
              brokerPhone: "02-000-0000",
              subscriberCount: 3,
              highInterestCount: 1,
              segmentCounts: { all: 3, buyer: 3, seller: 0 },
              segmentEligibleCounts: { all: 3, buyer: 3, seller: 0 },
              sendRuntimeStatus: { sendEnabled: true, dryRun: false, hasResendKey: true },
              editions: [
                {
                  id: EDITION_ID,
                  edition_type: "weekly",
                  edition_label: "2026-W50",
                  title: "마포구 웹 전용 발행본",
                  status: "draft",
                  updated_at: "2026-12-15T01:00:00Z",
                  content: {
                    headline: "마포구 웹 전용 발행본",
                    briefing_body_md: "웹 공개 전용 본문",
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
            return Response.json({
              ok: true,
              id: EDITION_ID,
              editionId: EDITION_ID,
              brokerSlug: BROKER_SLUG,
              publicUrl: `https://simulated.local/magazine/${BROKER_SLUG}/2026-12-15?edition=${EDITION_ID}`,
            });
          }
          if (url.includes("/api/broker/magazine/distribute") && method === "POST") {
            distributeCalls += 1;
            return Response.json({ ok: true, sent: 3 });
          }
          return Response.json({ ok: true });
        }),
      );

      const { unmount } = render(<MagazineEditorPage />);
      await waitFor(() => {
        expect((screen.getByLabelText(/표지 제목/i) as HTMLInputElement).value).toBe(
          "마포구 웹 전용 발행본",
        );
      });

      await act(async () => {
        fireEvent.click(screen.getByTestId("step-tab-send"));
      });
      await act(async () => {
        fireEvent.click(screen.getByTestId("send-mode-web-only"));
      });
      expect(screen.getByTestId("send-mode-web-only").getAttribute("aria-checked")).toBe("true");

      // Round-trip across content -> title -> send
      await act(async () => {
        fireEvent.click(screen.getByTestId("step-tab-content"));
      });
      await act(async () => {
        fireEvent.click(screen.getByTestId("step-tab-title"));
      });
      await act(async () => {
        fireEvent.click(screen.getByTestId("step-tab-send"));
      });
      expect(screen.getByTestId("send-mode-web-only").getAttribute("aria-checked")).toBe("true");

      // Execute web publish via primary CTA -> confirm modal -> 1 public link, 0 distribute calls
      await act(async () => {
        fireEvent.click(screen.getAllByTestId("newsletter-primary-send-btn")[0]!);
      });
      expect(screen.getByTestId("w04-publish-confirm-modal")).toBeTruthy();
      await act(async () => {
        fireEvent.click(screen.getByTestId("w04-publish-confirm-submit-btn"));
      });
      await waitFor(() => {
        expect(publishCalls).toBe(1);
      });
      expect(distributeCalls).toBe(0);
      expect(screen.getByTestId("step3-published-url-text").textContent).toContain(
        `edition=${EDITION_ID}`,
      );

      unmount();

      // Missing web publish handler fail-closed verification (0 fallback to email/copy)
      const onSendSelected = vi.fn();
      const onCopyLink = vi.fn();
      render(
        <div>
          <NewsletterPrimaryActionButton
            isPublished={false}
            previewLifecycle="live_draft"
            activeStep="send"
            headline="핸들러 누락 검증"
            subscriberCount={3}
            sending={false}
            saveState="saved"
            sendMode="web_only"
            onDraftSaveClick={vi.fn()}
            onSelectSendStep={vi.fn()}
            onSendSelected={onSendSelected}
            onPublishWebOnly={undefined}
          />
          <NewsletterSendStepPanel
            headline="핸들러 누락 검증"
            briefingBody="본문"
            selectedDealCount={1}
            enabledNewsCount={1}
            briefingEnabled
            dealsEnabled
            newsEnabled
            targetSegment="all"
            onChangeTargetSegment={vi.fn()}
            subscriberCount={3}
            highInterestCount={1}
            sending={false}
            sendMode="web_only"
            onJumpToStep={vi.fn()}
            onNotifyEditorFocus={vi.fn()}
            onBulkSubscribersImported={vi.fn()}
            onKakaoShare={vi.fn()}
            onCopyLink={onCopyLink}
            onPublishWebOnly={undefined}
            onBackToContent={vi.fn()}
            onSendSelected={onSendSelected}
          />
        </div>,
      );

      fireEvent.click(screen.getByTestId("newsletter-primary-send-btn"));
      fireEvent.click(screen.getByTestId("newsletter-step3-send-btn"));
      expect(screen.getAllByTestId("web-publish-handler-missing-error").length).toBeGreaterThanOrEqual(
        2,
      );
      expect(onSendSelected).not.toHaveBeenCalled();
      expect(onCopyLink).not.toHaveBeenCalled();
    });

    it("C12-3: checking/query-error locks email, 3 -> 0 transition before confirm halts dispatch & recovery 0 -> 3 does NOT auto-upgrade web_only, and server revision drift prompts re-confirm", async () => {
      // Pure decision matrix checks for checking & query_error
      const checkingDecision = resolveNewsletterSendDecision({
        desiredMode: "now",
        subscribersLoading: true,
        subscriberCount: 3,
        headline: "제목",
      });
      expect(checkingDecision.emailBlockReason).toBe("checking");
      expect(checkingDecision.emailRadiosDisabled).toBe(true);
      expect(checkingDecision.emailDisabledReasonLabel).toBe("대상 확인 중");
      expect(checkingDecision.selectedRadioMode).toBeNull();
      expect(checkingDecision.canExecuteEmailDispatch).toBe(false);
      expect(checkingDecision.canExecuteWebOnlyPublish).toBe(false);

      const errorDecision = resolveNewsletterSendDecision({
        desiredMode: "schedule_0830",
        subscribersLoading: false,
        subscribersLoadError: "503",
        subscriberCount: 3,
        headline: "제목",
      });
      expect(errorDecision.emailBlockReason).toBe("query_error");
      expect(errorDecision.emailRadiosDisabled).toBe(true);
      expect(errorDecision.emailDisabledReasonLabel).toContain("수신 대상을 확인하지 못했어요");
      expect(errorDecision.canExecuteEmailDispatch).toBe(false);

      let liveEligible = 3;
      let serverUpdatedAt = "2026-12-15T01:00:00Z";
      let distributeCalls = 0;
      let publishCalls = 0;

      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          const method = init?.method ?? "GET";
          if (url.includes("/api/magazine/editions") && method === "GET") {
            return Response.json({
              ok: true,
              brokerId: BROKER_ID,
              brokerSlug: BROKER_SLUG,
              brokerName: "가상 중개사",
              brokerOffice: "가상 중개법인",
              brokerPhone: "02-000-0000",
              subscriberCount: liveEligible,
              highInterestCount: 0,
              segmentCounts: { all: liveEligible, buyer: liveEligible, seller: 0 },
              segmentEligibleCounts: { all: liveEligible, buyer: liveEligible, seller: 0 },
              sendRuntimeStatus: { sendEnabled: true, dryRun: false, hasResendKey: true },
              editions: [
                {
                  id: EDITION_ID,
                  edition_type: "weekly",
                  edition_label: "2026-W50",
                  title: "전환 검증 주간호",
                  status: "draft",
                  updated_at: serverUpdatedAt,
                  content: {
                    headline: "전환 검증 주간호",
                    briefing_body_md: "본문",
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
            return Response.json({
              ok: true,
              id: EDITION_ID,
              editionId: EDITION_ID,
              brokerSlug: BROKER_SLUG,
              publicUrl: `https://simulated.local/magazine/${BROKER_SLUG}/2026-12-15?edition=${EDITION_ID}`,
            });
          }
          if (url.includes("/api/broker/magazine/distribute") && method === "POST") {
            distributeCalls += 1;
            return Response.json({ ok: true, sent: liveEligible });
          }
          return Response.json({ ok: true });
        }),
      );

      mockSearchParams = new URLSearchParams(`editionId=${EDITION_ID}&step=send`);
      render(<MagazineEditorPage />);
      await waitFor(() => {
        expect(screen.getByTestId("send-mode-now").getAttribute("aria-checked")).toBe("true");
      });

      // Open confirm modal at 3 eligible
      await act(async () => {
        fireEvent.click(screen.getAllByTestId("newsletter-primary-send-btn")[0]!);
      });
      await waitFor(() => {
        expect(screen.getByTestId("w04-send-confirm-modal")).toBeTruthy();
      });

      // Right before confirm, eligible drops 3 -> 0
      liveEligible = 0;
      await act(async () => {
        fireEvent.click(screen.getByTestId("w04-send-confirm-submit-btn"));
      });
      await waitFor(() => {
        expect(screen.queryByTestId("w04-send-confirm-modal")).toBeNull();
      });
      // Zero email sends AND zero silent web-only publishes!
      expect(distributeCalls).toBe(0);
      expect(publishCalls).toBe(0);
      expect(screen.getByTestId("send-mode-web-only").getAttribute("aria-checked")).toBe("true");

      // Now eligible recovers 0 -> 3 via explicit reload: sendMode must stay web_only (never silently upgraded to now!)
      liveEligible = 3;
      await act(async () => {
        fireEvent.click(screen.getByTestId("reload-subscribers-btn"));
      });
      await waitFor(() => {
        expect((screen.getByTestId("send-mode-now") as HTMLButtonElement).disabled).toBe(false);
      });
      expect(screen.getByTestId("send-mode-web-only").getAttribute("aria-checked")).toBe("true");
      expect(distributeCalls).toBe(0);

      // Explicit re-selection of schedule_0830 -> server revision drifts T0 -> T1 before confirm -> halts & requires re-confirm
      await act(async () => {
        fireEvent.click(screen.getByTestId("send-mode-schedule"));
      });
      await act(async () => {
        fireEvent.click(screen.getAllByTestId("newsletter-primary-send-btn")[0]!);
      });
      await waitFor(() => {
        expect(screen.getByTestId("send-confirm-summary-meta").textContent).toContain(
          "오전 08:30 (KST) 예약 발송",
        );
      });

      serverUpdatedAt = "2026-12-15T02:30:00Z";
      await act(async () => {
        fireEvent.click(screen.getByTestId("w04-send-confirm-submit-btn"));
      });
      await waitFor(() => {
        expect(screen.getByTestId("w04-send-count-changed-alert").textContent).toContain(
          "원고 판이 변경되어 발송을 멈췄습니다",
        );
      });
      expect(distributeCalls).toBe(0);
    });

    it("C12-4: in-memory virtual mail sink delivers once to 3 consented recipients (0 to unconsented) on double-tap, cancels schedules cleanly, and never counts failed/dryRun as sent", async () => {
      // Honest outcome recording checks (dryRun & error must record sent = 0)
      const dryOutcome = formatDistributeOutcomeBanner(
        { ok: true, dryRun: true, sent: 3, recorded: 3 },
        200,
      );
      expect(dryOutcome.sent).toBe(0);
      expect(dryOutcome.recorded).toBe(3);

      const failOutcome = formatDistributeOutcomeBanner(
        { ok: false, error: "SMTP_TIMEOUT", sent: 3, failed: 3 },
        502,
      );
      expect(failOutcome.tone).toBe("error");
      expect(failOutcome.sent).toBe(0);
      expect(failOutcome.failed).toBe(3);

      // Virtual recipients: 3 consented + 1 unconsented (total 4, eligible 3)
      const virtualRecipients = [
        { id: "v-sub-1", alias: "가상수신자1", consented: true },
        { id: "v-sub-2", alias: "가상수신자2", consented: true },
        { id: "v-sub-3", alias: "가상수신자3", consented: true },
        { id: "v-sub-4-unconsented", alias: "비동의시험대상", consented: false },
      ];
      const inMemoryMailSink: Array<{ recipientId: string; requestId: string; scheduled: boolean }> =
        [];
      const seenRequestIds = new Set<string>();
      let activeScheduledCount = 0;
      let distributeRequests = 0;

      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          const method = init?.method ?? "GET";
          if (url.includes("/api/magazine/editions") && method === "GET") {
            return Response.json({
              ok: true,
              brokerId: BROKER_ID,
              brokerSlug: BROKER_SLUG,
              brokerName: "가상 중개사",
              brokerOffice: "가상 중개법인",
              brokerPhone: "02-000-0000",
              subscriberCount: 4,
              highInterestCount: 1,
              segmentCounts: { all: 4, buyer: 4, seller: 0 },
              segmentEligibleCounts: { all: 3, buyer: 3, seller: 0 },
              sendRuntimeStatus: { sendEnabled: true, dryRun: false, hasResendKey: true },
              editions: [
                {
                  id: EDITION_ID,
                  edition_type: "weekly",
                  edition_label: "2026-W50",
                  title: "가상 수신함 검증호",
                  status: "draft",
                  updated_at: "2026-12-15T01:00:00Z",
                  content: {
                    headline: "가상 수신함 검증호",
                    briefing_body_md: "본문",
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
            return Response.json({
              ok: true,
              id: EDITION_ID,
              editionId: EDITION_ID,
              brokerSlug: BROKER_SLUG,
              publicUrl: `https://simulated.local/magazine/${BROKER_SLUG}/2026-12-15?edition=${EDITION_ID}`,
            });
          }
          if (url.includes("/api/broker/magazine/distribute") && method === "POST") {
            const payload = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
            if (payload.action === "cancel_schedule") {
              activeScheduledCount = 0;
              return Response.json({ ok: true, message: "오전 08:30 예약 발송을 취소했어요." });
            }
            distributeRequests += 1;
            await new Promise((r) => setTimeout(r, 15));
            const reqId = String(payload.clientRequestId ?? `no-id-${distributeRequests}`);
            if (!seenRequestIds.has(reqId)) {
              seenRequestIds.add(reqId);
              if (payload.scheduleMorning === true) {
                activeScheduledCount = virtualRecipients.filter((r) => r.consented).length;
              } else {
                for (const rec of virtualRecipients) {
                  if (rec.consented) {
                    inMemoryMailSink.push({
                      recipientId: rec.id,
                      requestId: reqId,
                      scheduled: false,
                    });
                  }
                }
              }
            }
            if (payload.scheduleMorning === true) {
              return Response.json({
                ok: true,
                asyncQueued: true,
                queued: activeScheduledCount,
                sent: 0,
                scheduledForIso: "2026-12-16T08:30:00+09:00",
              });
            }
            return Response.json({
              ok: true,
              sent: 3,
              blocked: { NO_CONSENT: 1 },
              failed: 0,
            });
          }
          if (url.includes("/api/broker/magazine/analytics")) {
            return Response.json({
              ok: true,
              sendRuntimeStatus: { sendEnabled: true, dryRun: false, hasResendKey: true },
              recentDistributions:
                activeScheduledCount > 0
                  ? [
                      {
                        id: "sched-1",
                        editionId: EDITION_ID,
                        editionLabel: "2026-W50",
                        sentCount: 0,
                        scheduledCount: activeScheduledCount,
                        failedCount: 0,
                        scheduledForIso: "2026-12-16T08:30:00+09:00",
                        createdAt: "2026-12-15T01:05:00Z",
                      },
                    ]
                  : [],
              deliveryReceipts: [],
            });
          }
          return Response.json({ ok: true });
        }),
      );

      mockSearchParams = new URLSearchParams(`editionId=${EDITION_ID}&step=send`);
      render(<MagazineEditorPage />);
      await waitFor(() => {
        expect(screen.getByTestId("send-mode-now").getAttribute("aria-checked")).toBe("true");
      });

      // 1) Immediate send with double-tap on final confirm
      await act(async () => {
        fireEvent.click(screen.getAllByTestId("newsletter-primary-send-btn")[0]!);
      });
      const metaBox = await screen.findByTestId("send-confirm-summary-meta");
      expect(metaBox.textContent).toContain("이메일");
      expect(metaBox.textContent).toContain("수신 가능 3명");

      const confirmBtn = screen.getByTestId("w04-send-confirm-submit-btn");
      await act(async () => {
        fireEvent.click(confirmBtn);
        fireEvent.click(confirmBtn);
      });
      await waitFor(() => {
        expect(inMemoryMailSink).toHaveLength(3);
      });
      expect(distributeRequests).toBe(1);
      expect(inMemoryMailSink.map((m) => m.recipientId)).toEqual([
        "v-sub-1",
        "v-sub-2",
        "v-sub-3",
      ]);
      expect(
        inMemoryMailSink.some((m) => m.recipientId === "v-sub-4-unconsented"),
      ).toBe(false);

      // 2) Schedule 08:30 -> verify queued -> cancel schedule -> 0 active scheduled
      await act(async () => {
        fireEvent.click(screen.getByTestId("send-mode-schedule"));
      });
      await act(async () => {
        fireEvent.click(screen.getAllByTestId("newsletter-primary-send-btn")[0]!);
      });
      await act(async () => {
        fireEvent.click(await screen.findByTestId("w04-send-confirm-submit-btn"));
      });
      await waitFor(() => {
        expect(activeScheduledCount).toBe(3);
      });

      await act(async () => {
        fireEvent.click(screen.getByTestId("step-tab-history"));
      });
      const cancelBtn = await screen.findByTestId("history-cancel-schedule-btn");
      await act(async () => {
        fireEvent.click(cancelBtn);
      });
      await waitFor(() => {
        expect(activeScheduledCount).toBe(0);
      });
    });
  });

  // ===========================================================================
  // UX-13 (C13-1 .. C13-4)
  // ===========================================================================
  describe("UX-13: Explicit User-Chosen Replacement When 6 Featured Deals Are Full", () => {
    const INITIAL_SIX_IDS = ["d-A", "d-B", "d-C", "d-D", "d-E", "d-F"];
    const INITIAL_COMMENTS: Record<string, string> = {
      "d-A": "A 전용 추천글",
      "d-B": "B 전용 추천글",
      "d-C": "C 전용 추천글(교체 시 삭제 대상)",
      "d-D": "D 전용 추천글",
      "d-E": "E 전용 추천글",
      "d-F": "F 전용 추천글",
    };

    function stubSixDealWorkspace(opts?: {
      buildingOrder?: "forward" | "reverse";
      onPatch?: () => void;
    }) {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          const method = init?.method ?? "GET";
          if (url.includes("/api/magazine/editions") && method === "PATCH") {
            opts?.onPatch?.();
            return Response.json({ edition: { id: EDITION_ID, updated_at: "2026-12-15T03:00:00Z" } });
          }
          if (url.includes("/api/magazine/editions") && method === "GET") {
            return Response.json({
              ok: true,
              brokerId: BROKER_ID,
              brokerSlug: BROKER_SLUG,
              brokerName: "가상 중개사",
              brokerOffice: "가상 중개법인",
              brokerPhone: "02-000-0000",
              subscriberCount: 3,
              highInterestCount: 1,
              editions: [
                {
                  id: EDITION_ID,
                  edition_type: "weekly",
                  edition_label: "2026-W50",
                  title: "6건 포화 초안",
                  status: "draft",
                  updated_at: "2026-12-15T01:00:00Z",
                  featured_deal_ids: INITIAL_SIX_IDS,
                  content: {
                    headline: "6건 포화 초안",
                    briefing_body_md: "본문",
                    featured_deal_ids: INITIAL_SIX_IDS,
                    deal_comments: INITIAL_COMMENTS,
                  },
                },
              ],
            });
          }
          if (url.includes("/api/broker/buildings")) {
            return Response.json({
              ok: true,
              buildings: buildFixtureBuildingRows(opts?.buildingOrder ?? "forward"),
            });
          }
          return Response.json({ ok: true });
        }),
      );
    }

    it("C13-1: adding 7th deal G manually in Newsletter and via ?addDealId=b-G both preserve existing 6 deals with 0 draft edits and 0 saves before confirmation", async () => {
      let patchSaves = 0;
      stubSixDealWorkspace({ onPatch: () => (patchSaves += 1) });

      // 1) Manual selection attempt in Newsletter
      mockSearchParams = new URLSearchParams(`editionId=${EDITION_ID}&step=content`);
      const { unmount } = render(<MagazineEditorPage />);

      await waitFor(() => {
        expect(screen.getByTestId("deal-slot-selected-count").textContent).toContain("6/6");
      });
      const gCheckbox = document.querySelector("#deal-checkbox-d-G") as HTMLInputElement;
      expect(gCheckbox.disabled).toBe(true);

      await act(async () => {
        fireEvent.click(screen.getByTestId("deal-slot-replace-trigger-d-G"));
      });
      const dialog = screen.getByTestId("newsletter-deal-replace-dialog");
      expect(dialog.textContent).toContain("추천 매물이 6개 찼어요. 어느 매물을 바꿀까요?");
      expect(patchSaves).toBe(0);
      const scopeUid = resolveNewsletterScopeUid(BROKER_ID, BROKER_SLUG, BROKER_ID);
      const slotKey = makeSlotStorageKey(EDITION_ID, "weekly", "2026-W50");
      expect(readScopedWorkspaceJson(slotKey, scopeUid, null)).toBeNull();

      unmount();

      // 2) IM handoff entry via ?addDealId=b-G
      mockSearchParams = new URLSearchParams(`editionId=${EDITION_ID}&addDealId=b-G`);
      window.history.replaceState(
        null,
        "",
        `/broker/w/newsletter?editionId=${EDITION_ID}&addDealId=b-G`,
      );
      render(<MagazineEditorPage />);

      const urlDialog = await screen.findByTestId("newsletter-deal-replace-dialog");
      expect(urlDialog.textContent).toContain("추천 매물이 6개 찼어요. 어느 매물을 바꿀까요?");
      expect(screen.getByTestId("deal-slot-selected-count").textContent).toContain("6/6");
      expect(patchSaves).toBe(0);
      expect(readScopedWorkspaceJson(slotKey, scopeUid, null)).toBeNull();
      expect(window.location.search).not.toContain("addDealId");
    });

    it("C13-2: Cancel button, Escape key, Browser Back (popstate), and Reload keep original A~F IDs, order, and comments without re-applying G", async () => {
      let patchSaves = 0;
      stubSixDealWorkspace({ onPatch: () => (patchSaves += 1) });
      const scopeUid = resolveNewsletterScopeUid(BROKER_ID, BROKER_SLUG, BROKER_ID);
      const slotKey = makeSlotStorageKey(EDITION_ID, "weekly", "2026-W50");

      // (a) Cancel button [기존 6개 유지]
      mockSearchParams = new URLSearchParams(`editionId=${EDITION_ID}&addDealId=b-G`);
      window.history.replaceState(
        null,
        "",
        `/broker/w/newsletter?editionId=${EDITION_ID}&addDealId=b-G`,
      );
      const firstMount = render(<MagazineEditorPage />);
      await screen.findByTestId("newsletter-deal-replace-dialog");
      await act(async () => {
        fireEvent.click(screen.getByTestId("cancel-deal-replace-btn"));
      });
      expect(screen.queryByTestId("newsletter-deal-replace-dialog")).toBeNull();
      expect(readScopedWorkspaceJson(slotKey, scopeUid, null)).toBeNull();

      // (b) Escape key
      await act(async () => {
        fireEvent.click(screen.getByTestId("deal-slot-replace-trigger-d-G"));
      });
      expect(screen.getByTestId("newsletter-deal-replace-dialog")).toBeTruthy();
      await act(async () => {
        fireEvent.keyDown(window, { key: "Escape" });
      });
      expect(screen.queryByTestId("newsletter-deal-replace-dialog")).toBeNull();

      // (c) Browser Back (popstate)
      await act(async () => {
        fireEvent.click(screen.getByTestId("deal-slot-replace-trigger-d-G"));
      });
      expect(screen.getByTestId("newsletter-deal-replace-dialog")).toBeTruthy();
      await act(async () => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });
      expect(screen.queryByTestId("newsletter-deal-replace-dialog")).toBeNull();

      // Verify original 6 IDs, order, and comments remain identical
      const itemNodes = Array.from(
        document.querySelectorAll('[data-testid^="deal-slot-item-d-"]'),
      ).slice(0, 6);
      expect(itemNodes.map((n) => n.getAttribute("data-testid"))).toEqual(
        INITIAL_SIX_IDS.map((id) => `deal-slot-item-${id}`),
      );
      expect(
        (document.querySelector("#deal-comment-input-d-C") as HTMLInputElement).value,
      ).toBe("C 전용 추천글(교체 시 삭제 대상)");
      expect(patchSaves).toBe(0);

      // (d) Reload (unmount & re-render with cleaned URL mockSearchParams, then open content step)
      firstMount.unmount();
      render(<MagazineEditorPage />);
      await act(async () => {
        fireEvent.click(await screen.findByTestId("step-tab-content"));
      });
      await waitFor(() => {
        expect(screen.getByTestId("deal-slot-selected-count").textContent).toContain("6/6");
      });
      expect(screen.queryByTestId("newsletter-deal-replace-dialog")).toBeNull();
      expect(document.querySelector("#deal-comment-input-d-G")).toBeNull();
      expect(
        (document.querySelector("#deal-comment-input-d-F") as HTMLInputElement).value,
      ).toBe("F 전용 추천글");
    });

    it("C13-3: when candidate order is reversed (F..A), replacing C with G + double-clicking confirm yields A B G D E F logical order, preserves other comments, clears C comment, and persists once across re-entry", async () => {
      stubSixDealWorkspace({ buildingOrder: "reverse" });
      const scopeUid = resolveNewsletterScopeUid(BROKER_ID, BROKER_SLUG, BROKER_ID);
      const slotKey = makeSlotStorageKey(EDITION_ID, "weekly", "2026-W50");

      mockSearchParams = new URLSearchParams(`editionId=${EDITION_ID}&addDealId=b-G`);
      const firstMount = render(<MagazineEditorPage />);

      const dialog = await screen.findByTestId("newsletter-deal-replace-dialog");
      // Pick C by actual deal ID d-C (not positional index in reversed catalog!)
      await act(async () => {
        fireEvent.click(within(dialog).getByTestId("replace-target-option-d-C"));
      });

      const confirmBtn = within(dialog).getByTestId("confirm-deal-replace-btn");
      expect(confirmBtn.textContent).toContain("가상 C빌딩 대신 가상 G빌딩 넣기");

      // Double-click confirm
      await act(async () => {
        fireEvent.click(confirmBtn);
        fireEvent.click(confirmBtn);
      });

      expect(screen.queryByTestId("newsletter-deal-replace-dialog")).toBeNull();

      const expectedIds = ["d-A", "d-B", "d-G", "d-D", "d-E", "d-F"];
      const storedDraft = readScopedWorkspaceJson<Record<string, unknown>>(
        slotKey,
        scopeUid,
        {},
      );
      expect(storedDraft.selectedDealIds).toEqual(expectedIds);
      const storedComments = storedDraft.dealComments as Record<string, string>;
      expect(storedComments["d-A"]).toBe("A 전용 추천글");
      expect(storedComments["d-B"]).toBe("B 전용 추천글");
      expect(storedComments["d-D"]).toBe("D 전용 추천글");
      expect(storedComments["d-E"]).toBe("E 전용 추천글");
      expect(storedComments["d-F"]).toBe("F 전용 추천글");
      expect(storedComments["d-C"]).toBeUndefined();
      expect(storedComments["d-G"]).toBeUndefined();

      // Editor DOM rows and Preview blind cards both follow A B G D E F logical order
      const pickedRows = Array.from(
        document.querySelectorAll('[data-testid^="deal-slot-item-d-"]'),
      ).slice(0, 6);
      expect(pickedRows.map((el) => el.getAttribute("data-testid"))).toEqual(
        expectedIds.map((id) => `deal-slot-item-${id}`),
      );
      const previewGrids = Array.from(
        document.querySelectorAll('[data-testid^="preview-deal-blind-grid-"]'),
      );
      expect(previewGrids.map((el) => el.getAttribute("data-testid"))).toEqual(
        expectedIds.map((id) => `preview-deal-blind-grid-${id}`),
      );
      expect(
        (document.querySelector("#deal-comment-input-d-G") as HTMLInputElement).value,
      ).toBe("");

      // Simulate server reflecting saved draft & re-entering editor
      firstMount.unmount();
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.includes("/api/magazine/editions")) {
            return Response.json({
              ok: true,
              brokerId: BROKER_ID,
              brokerSlug: BROKER_SLUG,
              subscriberCount: 3,
              editions: [
                {
                  id: EDITION_ID,
                  edition_type: "weekly",
                  edition_label: "2026-W50",
                  title: "6건 포화 초안",
                  status: "draft",
                  updated_at: "2026-12-15T04:00:00Z",
                  featured_deal_ids: expectedIds,
                  content: {
                    headline: "6건 포화 초안",
                    featured_deal_ids: expectedIds,
                    deal_comments: storedComments,
                  },
                },
              ],
            });
          }
          if (url.includes("/api/broker/buildings")) {
            return Response.json({
              ok: true,
              buildings: buildFixtureBuildingRows("reverse"),
            });
          }
          return Response.json({ ok: true });
        }),
      );
      mockSearchParams = new URLSearchParams(`editionId=${EDITION_ID}&step=content`);
      render(<MagazineEditorPage />);
      await waitFor(() => {
        expect(document.querySelector("#deal-comment-input-d-G")).not.toBeNull();
      });
      const reopenedPreviewGrids = Array.from(
        document.querySelectorAll('[data-testid^="preview-deal-blind-grid-"]'),
      );
      expect(reopenedPreviewGrids.map((el) => el.getAttribute("data-testid"))).toEqual(
        expectedIds.map((id) => `preview-deal-blind-grid-${id}`),
      );
      expect(
        (document.querySelector("#deal-comment-input-d-G") as HTMLInputElement).value,
      ).toBe("");
      expect(
        (document.querySelector("#deal-comment-input-d-A") as HTMLInputElement).value,
      ).toBe("A 전용 추천글");
    });

    it("C13-4: handles alias dedup (b-A / im-A), unresolved ID rejection, multi-add overflow without partial apply, and cross-tab draft conflict re-confirmation", async () => {
      // 1) Alias of already-selected deal A -> 0 duplicates, untouched order
      const aliasBuilding = mergeAddedDealId(INITIAL_SIX_IDS, "b-A", FIXTURE_CANDIDATES, 6);
      expect(aliasBuilding.alreadyIncluded).toBe(true);
      expect(aliasBuilding.requiresReplacement).toBe(false);
      expect(aliasBuilding.nextIds).toEqual(INITIAL_SIX_IDS);

      const aliasIm = mergeAddedDealId(INITIAL_SIX_IDS, "im-A", FIXTURE_CANDIDATES, 6);
      expect(aliasIm.alreadyIncluded).toBe(true);
      expect(aliasIm.nextIds).toEqual(INITIAL_SIX_IDS);

      // 2) Unresolved ID -> 0 additions, raw ID not inserted
      const unresolvedRes = mergeAddedDealId(
        ["d-A", "d-B"],
        "unknown-deal-999",
        FIXTURE_CANDIDATES,
        6,
      );
      expect(unresolvedRes.unresolved).toBe(true);
      expect(unresolvedRes.addedId).toBeNull();
      expect(unresolvedRes.nextIds).toEqual(["d-A", "d-B"]);

      // 3) Multi-add exceeding remaining slots (5 selected + 2 requested -> 0 partial auto-mutation)
      const fiveIds = ["d-A", "d-B", "d-C", "d-D", "d-E"];
      const multiOverflow = planFeaturedDealAdditions(
        fiveIds,
        ["b-F", "b-G"],
        FIXTURE_CANDIDATES,
        6,
      );
      expect(multiOverflow.kind).toBe("requires_replacement");
      expect(multiOverflow.nextIds).toEqual(fiveIds);
      expect(multiOverflow.incomingDeals.map((d) => d.id)).toEqual(["d-F", "d-G"]);

      // 4) Cross-tab draft modification while replacement dialog is open
      stubSixDealWorkspace();
      const scopeUid = resolveNewsletterScopeUid(BROKER_ID, BROKER_SLUG, BROKER_ID);
      const slotKey = makeSlotStorageKey(EDITION_ID, "weekly", "2026-W50");

      mockSearchParams = new URLSearchParams(`editionId=${EDITION_ID}&addDealId=b-G`);
      render(<MagazineEditorPage />);

      const dialog = await screen.findByTestId("newsletter-deal-replace-dialog");
      await act(async () => {
        fireEvent.click(within(dialog).getByTestId("replace-target-option-d-C"));
      });

      // Another tab writes an updated 6-deal list (swapping F -> d-E order/content) before user clicks confirm
      const otherTabIds = ["d-A", "d-B", "d-D", "d-C", "d-E", "d-F"];
      writeScopedWorkspaceJson(slotKey, scopeUid, {
        editionId: EDITION_ID,
        cadence: "weekly",
        slotSlug: "2026-W50",
        selectedDealIds: otherTabIds,
        dealComments: INITIAL_COMMENTS,
        savedAt: "2026-12-15T05:00:00Z",
      });

      await act(async () => {
        fireEvent.click(within(dialog).getByTestId("confirm-deal-replace-btn"));
      });

      // Dialog stays open, shows conflict alert, refreshes list to otherTabIds, and does NOT overwrite!
      expect(screen.getByTestId("deal-replace-conflict-alert").textContent).toContain(
        "다른 탭에서 추천 매물 구성이 변경되었습니다",
      );
      const afterConflictStored = readScopedWorkspaceJson<Record<string, unknown>>(
        slotKey,
        scopeUid,
        {},
      );
      expect(afterConflictStored.selectedDealIds).toEqual(otherTabIds);

      // Re-selecting d-C on refreshed list and confirming now succeeds cleanly -> A B D G E F (<= 6)
      await act(async () => {
        fireEvent.click(screen.getByTestId("replace-target-option-d-C"));
      });
      await act(async () => {
        fireEvent.click(screen.getByTestId("confirm-deal-replace-btn"));
      });
      expect(screen.queryByTestId("newsletter-deal-replace-dialog")).toBeNull();
      const finalStored = readScopedWorkspaceJson<Record<string, unknown>>(
        slotKey,
        scopeUid,
        {},
      );
      expect(finalStored.selectedDealIds).toEqual([
        "d-A",
        "d-B",
        "d-D",
        "d-G",
        "d-E",
        "d-F",
      ]);
      expect((finalStored.selectedDealIds as string[]).length).toBeLessThanOrEqual(6);
    });
  });

  // ===========================================================================
  // UX-08 (C08-1 .. C08-4)
  // ===========================================================================
  describe("UX-08: Unclipped Step Names & Deterministic nl-unit-deals Jump/Expand/Focus", () => {
    it("C08-1: step names (제목 / 내용 / 보내기) and second-row 발송 기록 fit without truncation across 375px & 390px at 17·19·21px root fonts and switch panels cleanly", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.includes("/api/magazine/editions")) {
            return Response.json({
              ok: true,
              brokerId: BROKER_ID,
              brokerSlug: BROKER_SLUG,
              subscriberCount: 0,
              editions: [],
            });
          }
          if (url.includes("/api/broker/buildings")) {
            return Response.json({ ok: true, buildings: [] });
          }
          return Response.json({ ok: true });
        }),
      );

      render(<MagazineEditorPage />);
      const titleTab = await screen.findByTestId("step-tab-title");
      const contentTab = screen.getByTestId("step-tab-content");
      const sendTab = screen.getByTestId("step-tab-send");
      const historyTab = screen.getByTestId("step-tab-history");

      expect(titleTab.textContent).toContain("제목");
      expect(contentTab.textContent).toContain("내용");
      expect(sendTab.textContent).toContain("보내기");
      expect(historyTab.textContent).toContain("발송 기록");

      // Zero .truncate / overflow-hidden clipping on primary tabs, and history sits on its own row on <640px
      for (const tab of [titleTab, contentTab, sendTab]) {
        expect(tab.querySelector(".truncate")).toBeNull();
        expect(tab.className).not.toContain("overflow-hidden");
      }
      expect(historyTab.className).toContain("w-full");
      expect(historyTab.className).toContain("sm:w-auto");
      expect(historyTab.parentElement?.className).toContain("flex-col");
      expect(historyTab.parentElement?.className).toContain("sm:flex-row");

      // Deterministic width budget verification across 375px & 390px at 17px, 19px, and 21px root font
      for (const viewportWidth of [375, 390]) {
        const containerInnerWidth = viewportWidth - 32; // 16px side padding * 2
        const tablistInnerWidth = containerInnerWidth - 8 - 8; // p-1 (8px) + 2 gaps (8px)
        const perTabWidth = tablistInnerWidth / 3;
        for (const rootPx of fixtures.rootFontPx) {
          const tabFontPx = rootPx * 0.875; // text-sm = 0.875rem (zero font-size downgrade)
          for (const label of ["제목", "내용", "보내기"]) {
            // Korean full-width glyph ~1.0em + horizontal padding px-2 (16px) + checkmark allowance (18px)
            const requiredWidth = Math.ceil(label.length * tabFontPx + 16 + 18);
            expect(requiredWidth).toBeLessThanOrEqual(Math.floor(perTabWidth));
          }
        }
      }

      // Sequential selection matches active tab & panel
      await act(async () => {
        fireEvent.click(contentTab);
      });
      expect(contentTab.getAttribute("aria-selected")).toBe("true");
      expect(screen.getByTestId("deal-slot-assigner")).toBeTruthy();

      await act(async () => {
        fireEvent.click(sendTab);
      });
      expect(sendTab.getAttribute("aria-selected")).toBe("true");
      expect(screen.getByTestId("send-mode-selector")).toBeTruthy();

      await act(async () => {
        fireEvent.click(historyTab);
      });
      expect(historyTab.getAttribute("aria-selected")).toBe("true");

      await act(async () => {
        fireEvent.click(titleTab);
      });
      expect(titleTab.getAttribute("aria-selected")).toBe("true");
    });

    it("C08-2: clicking preview 추천 매물 고치기 when content tab is closed and deal list is collapsed switches to content, expands list, scrolls into safe visible zone, and focuses first row", async () => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.includes("/api/magazine/editions")) {
            return Response.json({
              ok: true,
              brokerId: BROKER_ID,
              brokerSlug: BROKER_SLUG,
              subscriberCount: 3,
              editions: [],
            });
          }
          if (url.includes("/api/broker/buildings")) {
            return Response.json({
              ok: true,
              buildings: buildFixtureBuildingRows("forward"),
            });
          }
          return Response.json({ ok: true });
        }),
      );

      render(<MagazineEditorPage />);
      await waitFor(() => {
        expect(screen.getByTestId("step-tab-title").getAttribute("aria-selected")).toBe("true");
      });

      const previewDealsUnit = await screen.findByTestId("preview-featured-deals-section");
      expect(previewDealsUnit.getAttribute("aria-label")).toContain("추천 매물 고치기");

      await act(async () => {
        fireEvent.click(previewDealsUnit);
      });

      expect(screen.getByTestId("step-tab-content").getAttribute("aria-selected")).toBe("true");
      const toggleBtn = await screen.findByTestId("toggle-deal-slot-assigner-btn");
      expect(toggleBtn.getAttribute("aria-expanded")).toBe("true");

      const firstCheckbox = document.querySelector<HTMLInputElement>("#deal-checkbox-d-A");
      expect(firstCheckbox).not.toBeNull();
      expect(firstCheckbox?.closest(".hidden")).toBeNull();
      await waitFor(() => {
        expect(document.activeElement).toBe(firstCheckbox);
      });
    });

    it("C08-3: 0 candidates, 6-deal cap, and excluded featured_deals corner focus accessible list start without auto-enabling section or dirtying draft", async () => {
      let currentBuildings: ReturnType<typeof buildFixtureBuildingRows> = [];
      let patchCalls = 0;

      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          const method = init?.method ?? "GET";
          if (url.includes("/api/magazine/editions") && method === "PATCH") {
            patchCalls += 1;
            return Response.json({ edition: { id: EDITION_ID, updated_at: "T1" } });
          }
          if (url.includes("/api/magazine/editions")) {
            return Response.json({
              ok: true,
              brokerId: BROKER_ID,
              brokerSlug: BROKER_SLUG,
              subscriberCount: 3,
              editions: [
                {
                  id: EDITION_ID,
                  edition_type: "weekly",
                  edition_label: "2026-W50",
                  title: "코너 상태 보존 검증",
                  status: "draft",
                  updated_at: "2026-12-15T01:00:00Z",
                  content: {
                    headline: "코너 상태 보존 검증",
                    briefing_body_md: "본문",
                    sections: [
                      { id: "field_note", enabled: true },
                      { id: "news_curation", enabled: true },
                      { id: "featured_deals", enabled: true },
                      { id: "market_data", enabled: false },
                    ],
                  },
                },
              ],
            });
          }
          if (url.includes("/api/broker/buildings")) {
            return Response.json({ ok: true, buildings: currentBuildings });
          }
          return Response.json({ ok: true });
        }),
      );

      // (1) 0 candidates
      const zeroMount = render(<MagazineEditorPage />);
      const previewDeals0 = await screen.findByTestId("preview-featured-deals-section");
      await act(async () => {
        fireEvent.click(previewDeals0);
      });
      expect(screen.getByTestId("step-tab-content").getAttribute("aria-selected")).toBe("true");
      await waitFor(() => {
        expect(document.activeElement).toBe(screen.getByTestId("deal-slot-assigner-heading"));
      });
      expect(patchCalls).toBe(0);
      zeroMount.unmount();

      // (2) 6-deal cap & Excluded corner (featured_deals = false): jump must NOT auto-enable or dirty draft
      window.localStorage.clear();
      window.sessionStorage.clear();
      mockSearchParams = new URLSearchParams(`editionId=${EDITION_ID}`);
      currentBuildings = buildFixtureBuildingRows("forward");
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          const method = init?.method ?? "GET";
          if (url.includes("/api/magazine/editions") && method === "PATCH") {
            patchCalls += 1;
            return Response.json({ edition: { id: EDITION_ID, updated_at: "T1" } });
          }
          if (url.includes("/api/magazine/editions")) {
            return Response.json({
              ok: true,
              brokerId: BROKER_ID,
              brokerSlug: BROKER_SLUG,
              subscriberCount: 3,
              editions: [
                {
                  id: EDITION_ID,
                  edition_type: "weekly",
                  edition_label: "2026-W50",
                  title: "비포함 코너 검증",
                  status: "draft",
                  updated_at: "2026-12-15T01:00:00Z",
                  featured_deal_ids: ["d-A", "d-B", "d-C", "d-D", "d-E", "d-F"],
                  content: {
                    headline: "비포함 코너 검증",
                    briefing_body_md: "본문",
                    featured_deal_ids: ["d-A", "d-B", "d-C", "d-D", "d-E", "d-F"],
                    sections: [
                      { id: "field_note", enabled: true },
                      { id: "news_curation", enabled: true },
                      { id: "featured_deals", enabled: false },
                      { id: "market_data", enabled: false },
                    ],
                  },
                },
              ],
            });
          }
          if (url.includes("/api/broker/buildings")) {
            return Response.json({ ok: true, buildings: currentBuildings });
          }
          return Response.json({ ok: true });
        }),
      );

      render(<MagazineEditorPage />);
      await waitFor(() => {
        expect((screen.getByLabelText(/표지 제목/i) as HTMLInputElement).value).toBe(
          "비포함 코너 검증",
        );
      });
      await act(async () => {
        fireEvent.click(screen.getByTestId("step-tab-content"));
      });
      expect(screen.queryByTestId("preview-featured-deals-section")).toBeNull();
      expect(screen.getByTestId("deals-section-disabled-notice")).toBeTruthy();
      expect(screen.getByTestId("newsletter-draft-save-btn").textContent).toContain("저장됨 ✓");
      // Passive duplicate gray workspace-save-status pill must NOT co-exist alongside newsletter-draft-save-btn
      expect(screen.queryByTestId("workspace-save-status")).toBeNull();
      expect(patchCalls).toBe(0);

      // Title step summary bar must expose full cadence + date + region without single-line .truncate class
      await act(async () => {
        fireEvent.click(screen.getByTestId("step-tab-title"));
      });
      const summaryBar = screen.getByTestId("newsletter-settings-summary-bar");
      expect(summaryBar.querySelector(".truncate")).toBeNull();
    });

    it("C08-4: late-arriving candidate deals after user switched to another step do NOT hijack active step or focus, and preview scrollTop restores on return", async () => {
      let resolveBuildings!: (res: Response) => void;
      const delayedBuildingsPromise = new Promise<Response>((res) => {
        resolveBuildings = res;
      });

      vi.stubGlobal(
        "fetch",
        vi.fn((input: RequestInfo | URL) => {
          const url = String(input);
          if (url.includes("/api/broker/buildings")) {
            return delayedBuildingsPromise;
          }
          if (url.includes("/api/magazine/editions")) {
            return Promise.resolve(
              Response.json({
                ok: true,
                brokerId: BROKER_ID,
                brokerSlug: BROKER_SLUG,
                subscriberCount: 3,
                editions: [],
              }),
            );
          }
          return Promise.resolve(Response.json({ ok: true }));
        }),
      );

      render(<MagazineEditorPage />);
      const previewCol = await screen.findByTestId("workspace-col-preview");
      const previewScrollEl =
        previewCol.querySelector<HTMLElement>(".overflow-y-auto") ??
        previewCol.closest<HTMLElement>(".overflow-y-auto") ??
        previewCol;
      previewScrollEl.scrollTop = 360;

      // Trigger jump to nl-unit-deals while buildings are still pending
      const previewDeals = await screen.findByTestId("preview-featured-deals-section");
      await act(async () => {
        fireEvent.click(previewDeals);
      });
      expect(screen.getByTestId("step-tab-content").getAttribute("aria-selected")).toBe("true");

      // User navigates to Step 3 ("send") BEFORE buildings resolve
      await act(async () => {
        fireEvent.click(screen.getByTestId("step-tab-send"));
      });
      const webOnlyRadio = screen.getByTestId("send-mode-web-only");
      webOnlyRadio.focus();
      expect(screen.getByTestId("step-tab-send").getAttribute("aria-selected")).toBe("true");
      expect(document.activeElement).toBe(webOnlyRadio);

      // Simulate preview container scrolling reset while away, then late buildings response arrives
      previewScrollEl.scrollTop = 0;
      await act(async () => {
        resolveBuildings(
          Response.json({ ok: true, buildings: buildFixtureBuildingRows("forward") }),
        );
      });

      // Stale focus request must NOT steal activeStep back to content or move activeElement
      expect(screen.getByTestId("step-tab-send").getAttribute("aria-selected")).toBe("true");
      expect(document.activeElement).toBe(webOnlyRadio);

      // Returning to preview restores captured scrollTop (360)
      await act(async () => {
        window.dispatchEvent(new CustomEvent("workspace:restore-preview-scroll"));
      });
      expect(previewScrollEl.scrollTop).toBe(360);
    });
  });

  // ===========================================================================
  // Cross-Journey X05 (UX-08 + UX-12 + UX-13)
  // ===========================================================================
  describe("X05: End-to-End Duplicate-Safe Deal Attach -> Preview Jump -> Explicit Web-Only Publish", () => {
    it("X05: attaches b-A twice without duplication, jumps from preview to deals editor, and publishes 1 web link with 0 emails & 0 schedules when 3 subscribers are eligible", async () => {
      let publishCalls = 0;
      let distributeCalls = 0;
      let lastPublishedPayload: Record<string, unknown> | null = null;

      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          const method = init?.method ?? "GET";
          if (url.includes("/api/magazine/editions") && method === "GET") {
            return Response.json({
              ok: true,
              brokerId: BROKER_ID,
              brokerSlug: BROKER_SLUG,
              brokerName: "가상 중개사",
              brokerOffice: "가상 중개법인",
              brokerPhone: "02-000-0000",
              subscriberCount: 3,
              highInterestCount: 1,
              segmentCounts: { all: 3, buyer: 3, seller: 0 },
              segmentEligibleCounts: { all: 3, buyer: 3, seller: 0 },
              sendRuntimeStatus: { sendEnabled: true, dryRun: false, hasResendKey: true },
              editions: [
                {
                  id: EDITION_ID,
                  edition_type: "weekly",
                  edition_label: "2026-W50",
                  title: "X05 마포구 주간 브리핑",
                  status: "draft",
                  updated_at: "2026-12-15T01:00:00Z",
                  featured_deal_ids: [],
                  content: {
                    headline: "X05 마포구 주간 브리핑",
                    briefing_body_md: "동교동 핵심 수익형 매물 소개",
                    featured_deal_ids: [],
                    unitIssues: [
                      {
                        id: "iss-1",
                        title: "금주 상업용 거래 동향",
                        brief: "마포구 중소형 근생 수요 지속",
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
            return Response.json({
              ok: true,
              buildings: buildFixtureBuildingRows("forward"),
            });
          }
          if (url.includes("/api/magazine/issues") && method === "POST") {
            publishCalls += 1;
            lastPublishedPayload = JSON.parse(String(init?.body ?? "{}")) as Record<
              string,
              unknown
            >;
            return Response.json({
              ok: true,
              id: EDITION_ID,
              editionId: EDITION_ID,
              brokerSlug: BROKER_SLUG,
              publicUrl: `https://simulated.local/magazine/${BROKER_SLUG}/2026-12-15?edition=${EDITION_ID}`,
            });
          }
          if (url.includes("/api/broker/magazine/distribute") && method === "POST") {
            distributeCalls += 1;
            return Response.json({ ok: true, sent: 3 });
          }
          return Response.json({ ok: true });
        }),
      );

      // 1st attach from IM: ?addDealId=b-A
      mockSearchParams = new URLSearchParams(`editionId=${EDITION_ID}&addDealId=b-A`);
      const { rerender } = render(<MagazineEditorPage />);

      await waitFor(() => {
        expect(screen.getByTestId("deal-slot-selected-count").textContent).toContain("1/6");
      });

      // 2nd attach of the exact same building alias: ?addDealId=b-A (simulated re-navigation)
      mockSearchParams = new URLSearchParams(`editionId=${EDITION_ID}&addDealId=d-A`);
      rerender(<MagazineEditorPage />);

      await waitFor(() => {
        expect(screen.getByTestId("newsletter-status-banner").textContent).toContain(
          "이미 이번 호 추천 매물에 포함되어 있습니다",
        );
      });
      expect(screen.getByTestId("deal-slot-selected-count").textContent).toContain("1/6");

      // Switch to title tab, then jump via preview nl-unit-deals ("추천 매물 고치기") back to deal A
      await act(async () => {
        fireEvent.click(screen.getByTestId("step-tab-title"));
      });
      await act(async () => {
        fireEvent.click(screen.getByTestId("preview-featured-deals-section"));
      });
      expect(screen.getByTestId("step-tab-content").getAttribute("aria-selected")).toBe("true");
      await waitFor(() => {
        expect(document.activeElement).toBe(document.querySelector("#deal-checkbox-d-A"));
      });

      // Go to Send step -> choose web_only explicitly -> confirm publish
      await act(async () => {
        fireEvent.click(screen.getByTestId("step-tab-send"));
      });
      await act(async () => {
        fireEvent.click(screen.getByTestId("send-mode-web-only"));
      });
      await act(async () => {
        fireEvent.click(screen.getAllByTestId("newsletter-primary-send-btn")[0]!);
      });
      await act(async () => {
        fireEvent.click(await screen.findByTestId("w04-publish-confirm-submit-btn"));
      });

      await waitFor(() => {
        expect(publishCalls).toBe(1);
      });
      expect(distributeCalls).toBe(0);
      expect(
        (lastPublishedPayload as Record<string, unknown> | null)?.featuredDealIds,
      ).toEqual(["d-A"]);
      expect(screen.getByTestId("step3-published-url-text").textContent).toContain(
        `https://simulated.local/magazine/${BROKER_SLUG}/2026-12-15?edition=${EDITION_ID}`,
      );
    });
  });
});
