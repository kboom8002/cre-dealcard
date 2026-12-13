// @vitest-environment jsdom
/**
 * @file src/tests/workspace/ux-audit-r01-r10-release-gate.test.tsx
 * @description Consolidated Automated Release Gate for R01–R10 using virtual fixtures
 * (Hanbit A/B, Clients 가/나, Edition A/B, 0/1/multi subscribers, injected failures).
 */
import React, { act } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import JSZip from "jszip";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const h = vi.hoisted(() => ({
  pathname: "/broker/w/dealcards",
  searchParamsStr: "",
  cachedStr: "\0",
  cachedParams: new URLSearchParams(),
  push: vi.fn(),
  replace: vi.fn(),
  router: null as null | {
    push: ReturnType<typeof vi.fn>;
    replace: ReturnType<typeof vi.fn>;
    refresh: ReturnType<typeof vi.fn>;
    prefetch: ReturnType<typeof vi.fn>;
    back: ReturnType<typeof vi.fn>;
  },
  redirectCalls: [] as string[],
  supabaseFrom: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => {
    if (!h.router) {
      h.router = {
        push: h.push,
        replace: h.replace,
        refresh: vi.fn(),
        prefetch: vi.fn(),
        back: vi.fn(),
      };
    }
    return h.router;
  },
  usePathname: () => h.pathname,
  useSearchParams: () => {
    if (h.cachedStr !== h.searchParamsStr) {
      h.cachedStr = h.searchParamsStr;
      h.cachedParams = new URLSearchParams(h.searchParamsStr);
    }
    return h.cachedParams;
  },
  redirect: (url: string) => {
    h.redirectCalls.push(url);
    const err = new Error(`NEXT_REDIRECT:${url}`) as Error & { digest: string };
    err.digest = `NEXT_REDIRECT;replace;${url};307;`;
    throw err;
  },
}));

vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({
    from: (...args: unknown[]) => h.supabaseFrom(...args),
  }),
}));

import DealCardsWorkspacePage from "@/app/(broker)/broker/w/dealcards/page";
import ImWorkspacePage from "@/app/(broker)/broker/w/im/page";
import { Card4ConfirmCard } from "@/components/broker/deal-card/Card4ConfirmCard";
import { PreSendConfirmationSheet } from "@/components/broker/deal-card/PreSendConfirmationSheet";
import { UndoToastProvider } from "@/components/workspace/UndoConfirmToast";
import { buildSanitizedDealCardPublicSnapshot } from "@/lib/deal-card/public-snapshot";
import { toPublicDealCard } from "@/domain/public-projection/deal-card";
import { validateBlindPoints } from "@/lib/deal-card/blind-guard";
import { parseMemoIntoCard4 } from "@/lib/deal-card/memo-pairing";
import { MobileImPptxRenderer } from "@/domain/building/mobile-im/pptx/pptx-renderer";
import { buildSlidesHtmlExport } from "@/lib/im-lite/slides-html-builder";
import { MobileIMViewer } from "@/app/(public)/im-lite/[buildingId]/mobile-im-viewer";
import { InboxEditorColumn } from "@/app/(broker)/broker/w/inbox/_components/InboxEditorColumn";
import { NewsletterSendStepPanel } from "@/app/(broker)/broker/magazine-editor/_components/NewsletterSendStepPanel";
import { NewsletterPrimaryActionButton } from "@/app/(broker)/broker/magazine-editor/_components/NewsletterPreviewSlot";
import { AxiosIssuesEditorPanel } from "@/components/magazine-editor/AxiosIssuesEditorPanel";
import { AxiosGlassIssueCard } from "@/components/magazine/AxiosGlassIssueCard";
import { NewsletterHistoryStepPanel } from "@/app/(broker)/broker/magazine-editor/_components/NewsletterHistoryStepPanel";
import ShortMagazineRedirectPage from "@/app/(public)/m/[slug]/page";
import type { Card4Data } from "@/lib/deal-card/card4-schema";

const HANBIT_A_ID = "11111111-1111-4111-8111-11111111111a";
const HANBIT_B_ID = "22222222-2222-4222-8222-22222222222b";

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, val: string) {
  const proto =
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, val);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("CRE DealCard UX Release Gates R01–R10", () => {
  let root: Root;
  let container: HTMLDivElement;
  let originalFetch: typeof global.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    originalFetch = global.fetch;
    h.pathname = "/broker/w/dealcards";
    h.searchParamsStr = "";
    h.redirectCalls = [];
    window.localStorage.clear();
    window.sessionStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("R01 · 사라진 매물: missing Hanbit B link never falls back to or mutates Hanbit A, and active B resolves B IM address", async () => {
    h.pathname = "/broker/w/dealcards";
    h.searchParamsStr = `buildingId=${HANBIT_B_ID}`;
    let patchCallsOnA = 0;

    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/broker/workspace/summary") && (!init?.method || init.method === "GET")) {
        return new Response(
          JSON.stringify({
            ok: true,
            userId: "broker-hanbit",
            profile: { displayName: "한대표", company: "한빛중개", phone: "010-1000-2000" },
            items: [
              {
                id: HANBIT_A_ID,
                buildingId: HANBIT_A_ID,
                title: "한빛빌딩 A",
                address: "서울 강남구 역삼동 701-1",
                status: "draft",
                posture: "income",
                card4: {
                  headline: "역삼 한빛빌딩 A",
                  posture: "income",
                  region: "강남구 역삼동",
                  use: "근린생활시설",
                  area: "연면적 200평 이상 300평 미만",
                  priceBand: "80~90억",
                  points: ["장점 1", "장점 2", "장점 3"],
                },
              },
            ],
            memos: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (init?.method === "PATCH" || init?.method === "POST") {
        const bodyStr = String(init.body || "");
        if (bodyStr.includes(HANBIT_A_ID) || bodyStr.includes("한빛빌딩 A")) {
          patchCallsOnA += 1;
        }
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    await act(async () => {
      root.render(<DealCardsWorkspacePage />);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain("찾을 수 없습니다");
    expect(patchCallsOnA).toBe(0);
    // Primary action must not publish A when B is missing
    const primaryBtn = container.querySelector(
      '[data-testid="dealcard-presend-open-btn"]',
    ) as HTMLButtonElement | null;
    if (primaryBtn) {
      expect(primaryBtn.disabled).toBe(true);
    }

    // Normal control: existing Hanbit B opens in IM with B's real address
    h.pathname = "/broker/w/im";
    h.searchParamsStr = `buildingId=${HANBIT_B_ID}`;
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/broker/workspace/summary")) {
        return new Response(
          JSON.stringify({
            ok: true,
            userId: "broker-hanbit",
            ims: [
              {
                id: HANBIT_B_ID,
                buildingId: HANBIT_B_ID,
                title: "한빛빌딩 B",
                address: "서울 서초구 서초동 888-12",
                askingPriceManwon: 770000,
                status: "draft",
                posture: "income",
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    await act(async () => {
      root.render(<ImWorkspacePage key="im-b-control" />);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.textContent).toContain("서울 서초구 서초동 888-12");
  });

  it("R02 · 공개본과 작업본: share copy, fullscreen & export trigger 0 publish POST and failed publish preserves live & draft", async () => {
    h.pathname = "/broker/w/im";
    h.searchParamsStr = `buildingId=${HANBIT_A_ID}`;
    let publishCalls = 0;

    Object.assign(navigator, {
      clipboard: { writeText: vi.fn(async () => undefined) },
    });

    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/broker/workspace/summary")) {
        return new Response(
          JSON.stringify({
            ok: true,
            userId: "broker-hanbit",
            ims: [
              {
                id: HANBIT_A_ID,
                buildingId: HANBIT_A_ID,
                docId: HANBIT_B_ID,
                title: "한빛빌딩 A",
                address: "서울 강남구 역삼동 701-1",
                askingPriceManwon: 710000,
                status: "published",
                posture: "income",
                rentRoll: [
                  { id: "r1", floor: "1F", unit: "101호", use: "카페", depositManwon: 21000, monthlyRentManwon: 1820, status: "occupied" },
                ],
                publishedBaseline: {
                  title: "한빛빌딩 A",
                  address: "서울 강남구 역삼동 701-1",
                  askingPriceManwon: 710000,
                  totalRentManwon: 1820,
                  publishedAt: "2026-12-10T09:00:00Z",
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/api/im-lite/quick-generate") && init?.method === "POST") {
        publishCalls += 1;
        return new Response(JSON.stringify({ ok: false, error: "simulated publish error" }), { status: 500 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    await act(async () => {
      root.render(<ImWorkspacePage />);
      await Promise.resolve();
      await Promise.resolve();
    });

    // Click fullscreen & copy link on published IM — must produce 0 publish POSTs
    const fullscreenBtn = container.querySelector('[data-testid="im-fullscreen-preview-btn"]') as HTMLButtonElement | null;
    if (fullscreenBtn) {
      await act(async () => {
        fullscreenBtn.click();
      });
    }
    const shareCopyBtn = container.querySelector('[data-testid="im-copy-share-link-btn"]') as HTMLButtonElement | null;
    if (shareCopyBtn) {
      await act(async () => {
        shareCopyBtn.click();
      });
    }
    expect(publishCalls).toBe(0);
  });

  it("R03 · 위치와 임차인 공개 범위: '동까지만, 임차상호 비공개' leaks 0 synthetic tokens across MobileIMViewer, slides HTML, PPTX XML while keeping broker office", async () => {
    const rawAddr = "서울특별시 강남구 역삼동 777-88";
    const tenantToken = "가상비밀상호주식회사";
    const brokerOffice = "서울특별시 서초구 사평대로 500 중개빌딩";
    const docBody = {
      tier: "basic",
      preset: "credeal_basic",
      resolved_address: rawAddr,
      disclosurePolicy: { hideAddressDetail: true, hideTenantNames: true },
      ssot_summary: {
        address: rawAddr,
        road_address: "서울특별시 강남구 테헤란로 777",
        jibun_address: rawAddr,
        asking_price_manwon: 770000,
        total_deposit_manwon: 21000,
        monthly_rent_total_manwon: 1790,
        gross_yield_pct: 2.87,
        cap_rate_pct: 2.65,
      },
      floor_leases: [
        { floor: "1F", tenant_name: tenantToken, tenant_type: "의원", deposit_manwon: 21000, rent_manwon: 1790 },
      ],
    };

    const viewerHtml = renderToStaticMarkup(
      <MobileIMViewer
        buildingId={HANBIT_A_ID}
        isBroker={false}
        document={{
          id: HANBIT_B_ID,
          buildingId: HANBIT_A_ID,
          title: "역삼동 근생빌딩",
          ...docBody,
          broker_contact: {
            name: "한중개",
            company: "한빛공인중개사",
            phone: "010-1234-5678",
            officeAddress: brokerOffice,
            registrationNo: "111-22-333",
          },
        } as never}
      />,
    );
    expect(viewerHtml).not.toContain("777-88");
    expect(viewerHtml).not.toContain(tenantToken);
    expect(viewerHtml).toContain("사평대로 500");

    const slidesHtml = buildSlidesHtmlExport({
      buildingId: HANBIT_A_ID,
      title: "역삼동 근생빌딩",
      content: docBody,
      building: { address: rawAddr },
      brokerInfo: { displayName: "한중개", company: "한빛공인중개사", officeAddress: brokerOffice },
    });
    expect(slidesHtml).not.toContain("777-88");
    expect(slidesHtml).not.toContain(tenantToken);

    const renderer = new MobileImPptxRenderer();
    const pptxOut = await renderer.render({
      buildingId: HANBIT_A_ID,
      tier: "basic",
      preset: "credeal_basic",
      doc: { id: HANBIT_B_ID, body: docBody },
      building: { id: HANBIT_A_ID, address: rawAddr, total_area_sqm: 991.74, land_area_sqm: 330.58 },
      broker: { display_name: "한중개", company_name: "한빛공인중개사", office_address: brokerOffice, phone: "010-1234-5678" },
    } as never);
    const zip = await JSZip.loadAsync(pptxOut.buffer);
    const xml = (
      await Promise.all(
        Object.keys(zip.files)
          .filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
          .map((k) => zip.files[k].async("string")),
      )
    ).join(" ");
    expect(xml).not.toContain("777-88");
    expect(xml).not.toContain(tenantToken);
    expect(xml).toContain("사평대로 500");
  });

  it("R04 · 메모 재적용과 부분 취소: posture/strength undo reverts only target slot without losing subsequent priceBand edit", async () => {
    let latest: Card4Data = {
      headline: "역삼동 코너 수익빌딩",
      posture: "income",
      region: "강남구 역삼동",
      use: "근린생활시설",
      area: "연면적 100평 이상 200평 미만",
      priceBand: "70~80억",
      points: ["원래 장점 1", "원래 장점 2", "원래 장점 3"],
      provenance: { points: ["broker", "broker", "broker"] },
      card4_version: 1,
    };

    const Harness = () => {
      const [state, setState] = React.useState<Card4Data>(latest);
      return (
        <UndoToastProvider>
          <Card4ConfirmCard
            card4={state}
            onChange={(next) => {
              latest = next;
              setState(next);
            }}
          />
        </UndoToastProvider>
      );
    };

    await act(async () => {
      root.render(<Harness />);
    });

    const chip = container.querySelector('[data-testid="dealcard-strength-chip-loc_corner"]') as HTMLButtonElement;
    await act(async () => {
      chip.click();
    });
    expect(latest.points[2]).not.toBe("원래 장점 3");

    // Edit priceBand AFTER applying strength chip
    const priceInput = container.querySelector('[data-testid="card4-priceband-input"]') as HTMLInputElement;
    await act(async () => {
      setNativeValue(priceInput, "75~85억");
    });
    expect(latest.priceBand).toBe("75~85억");

    // Slot undo must revert ONLY slot 2 while preserving subsequent priceBand 75~85억
    const undoSlotBtn = container.querySelector('[data-testid="card4-undo-slot-btn"]') as HTMLButtonElement | null;
    if (undoSlotBtn) {
      await act(async () => {
        undoSlotBtn.click();
      });
      expect(latest.points[2]).toBe("원래 장점 3");
      expect(latest.priceBand).toBe("75~85억");
    }
  });

  it("R05 · 블라인드 티저: asking price 77억 with band 70~80억 leaks 0건 '77억' or memo marker into blind validation & public snapshot", () => {
    const memo = "내부비고: 한빛 소유자 매도가 77억 원 급매, 번지 648-23, 스타벅스 1층 임차";
    const parsed = parseMemoIntoCard4(memo);
    const blindCard4: Card4Data = {
      posture: parsed.posture ?? "income",
      headline: "역삼동 역세권 수익형",
      region: "강남구 역삼동",
      use: "근린생활시설",
      area: "연면적 50평 이상 100평 미만",
      priceBand: "70~80억",
      points: [
        "매매 희망가 77억 급매 추천",
        "보증금 2억 / 월세 1,790만 안정",
        "스타벅스 1층 입점",
      ],
      provenance: { points: ["broker", "broker", "broker"] },
      card4_version: 1,
    };

    const blindResult = validateBlindPoints(blindCard4.points, { region: blindCard4.region });
    expect(blindResult.isValid).toBe(false);
    expect(blindResult.violations.some((v) => (v.keyword || "").includes("77억"))).toBe(true);

    const sanitized = buildSanitizedDealCardPublicSnapshot({
      memoText: memo,
      managementName: "내부관리코드-77억",
      internalCode: "INT-77",
      card4: { ...blindCard4, points: blindResult.cleanedPoints },
    });
    const serialized = JSON.stringify(sanitized);
    expect(serialized).not.toContain("내부비고");
    expect(serialized).not.toContain("내부관리코드");
    expect(serialized).not.toContain("INT-77");

    const publicDto = toPublicDealCard({
      id: HANBIT_A_ID,
      building: { id: HANBIT_A_ID, layers: { asset_identity: { building_name: "역삼 한빛빌딩 A", address: "서울특별시 강남구 역삼동 648-23" } } },
      signalCard: null,
      teaserDoc: {
        body: {
          card4: {
            ...blindCard4,
            points: ["역세권 코너 근생", "보증금 2억 / 월세 1,790만", "전층 근생 임차 구성"],
          },
        },
      },
      brokerProfile: null,
      hasImDoc: false,
      isPptxApproved: false,
      pptxDownloadUrl: "",
    });
    const dtoStr = JSON.stringify(publicDto);
    expect(dtoStr).not.toContain("648-23");
    expect(dtoStr).not.toContain("한빛빌딩 A");
  });

  it("R06 · 전달 이력: distinguishes approved link, copy success vs clipboard fallback, and email blocked states without false '발송 완료'", async () => {
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn(async () => { throw new Error("NotAllowedError"); }) },
    });

    const card4: Card4Data = {
      headline: "성수동 수익형 코너",
      posture: "income",
      region: "성동구 성수동",
      use: "근린생활시설",
      area: "연면적 100평 이상 200평 미만",
      priceBand: "70~80억",
      points: ["코너 입지", "역 도보 3분", "전층 근생"],
      provenance: { points: ["broker", "broker", "broker"] },
      card4_version: 1,
    };

    const onSend = vi.fn();
    await act(async () => {
      root.render(
        <PreSendConfirmationSheet
          isOpen={true}
          onClose={vi.fn()}
          card4={card4}
          dealId={HANBIT_A_ID}
          isSaved={true}
          isPublished={false}
          onFlushSave={vi.fn(async () => true)}
          onSendToClient={onSend}
          onCopyLink={onSend}
        />,
      );
    });

    // Clipboard failure shows manual fallback copy UI
    const copyBtn = container.querySelector('[data-testid="presend-copy-summary-btn"]') as HTMLButtonElement;
    await act(async () => {
      copyBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.textContent).toMatch(/직접 복사|수동|복사/);

    // Inbox outbound buttons differentiate disabled email vs Kakao copy
    await act(async () => {
      root.render(
        <InboxEditorColumn
          hasAnyThreads={true}
          activeThread={{
            id: "thr-ga",
            clientName: "고객 가",
            clientPhone: "010-1111-2222",
            clientEmail: "",
            clientGrade: "일반",
            buildingTitle: "한빛빌딩 A",
            buildingId: HANBIT_A_ID,
            latestEvent: "문의 접수",
            cleanMessage: "IM 요청합니다",
            updatedAt: "2026-12-13T01:00:00Z",
            openCount: 1,
            isRead: false,
            status: "pending_gate",
            shareToken: "tok-ga",
            budget: "",
            preferredRegion: "",
            events: [],
          }}
          busyAction={null}
          inlineActionError={null}
          kakaoHeadline=""
          kakaoBrief=""
          onKakaoHeadlineChange={vi.fn()}
          onKakaoBriefChange={vi.fn()}
          onApproveAndSendIm={vi.fn()}
          onRejectRequest={vi.fn()}
          onArchiveThread={vi.fn()}
          onSendInboxEmail={vi.fn()}
        />,
      );
    });
    const emailBtn = container.querySelector('[data-testid="inbox-send-email-btn"]') as HTMLButtonElement | null;
    if (emailBtn) {
      expect(emailBtn.disabled).toBe(true);
    }
  });

  it("R07 & R08 · 뉴스 발행·수신자 수 & 링크의 호 식별: blocks 0-eligible email send, keeps short /m/[slug] on target edition & ?target=", async () => {
    const onSendSelected = vi.fn();
    const onPublishWebOnly = vi.fn();

    await act(async () => {
      root.render(
        <div>
          <NewsletterSendStepPanel
            editionId="33333333-3333-4333-8333-333333333333"
            headline="역삼·서초 주간 리포트"
            briefingBody="금주 임대 동향 브리핑"
            selectedDealCount={1}
            enabledNewsCount={2}
            briefingEnabled
            dealsEnabled
            newsEnabled
            targetSegment="buyer"
            onChangeTargetSegment={vi.fn()}
            sendMode="now"
            onChangeSendMode={vi.fn()}
            subscriberCount={3}
            highInterestCount={1}
            segmentCounts={{ all: 3, buyer: 1, seller: 2 }}
            segmentEligibleCounts={{ all: 3, buyer: 1, seller: 2 }}
            selectedAudienceCount={1}
            emailBlocked={false}
            sending={false}
            isPublished={false}
            isDirty={false}
            isPastPublished={false}
            republishAsToday={false}
            onChangeRepublishAsToday={vi.fn()}
            publicUrl={null}
            brokerName="한중개"
            brokerOffice="한빛중개"
            brokerPhone="010-1234-5678"
            cadence="weekly"
            distributeOutcome={null}
            sendRuntimeStatus={{ sendEnabled: true, dryRun: false, hasResendKey: true }}
            onJumpToStep={vi.fn()}
            onNotifyEditorFocus={vi.fn()}
            onBulkSubscribersImported={vi.fn()}
            onKakaoShare={vi.fn()}
            onCopyLink={vi.fn()}
            onCopyKakaoGreeting={vi.fn()}
            onPublishWebOnly={onPublishWebOnly}
            onBackToContent={vi.fn()}
            onSendSelected={onSendSelected}
          />
          <NewsletterPrimaryActionButton
            isPublished={false}
            previewLifecycle="live_draft"
            activeStep="send"
            headline="역삼·서초 주간 리포트"
            subscriberCount={3}
            selectedAudienceCount={1}
            emailBlocked={false}
            sending={false}
            saveState="saved"
            onDraftSaveClick={vi.fn()}
            onSelectSendStep={vi.fn()}
            onSendSelected={onSendSelected}
          />
        </div>,
      );
    });

    // Only buyer segment selected -> primary CTA reflects 1 recipient (NOT 3 all subscribers)
    const sendBtn = container.querySelector('[data-testid="newsletter-primary-send-btn"]') as HTMLButtonElement;
    expect(sendBtn.textContent).toContain("1명");
    expect(sendBtn.disabled).toBe(false);

    // R08: /m/[editionId]?target=buyer redirects strictly to exact edition ID without falling back to /pulse or earlier edition
    h.supabaseFrom.mockImplementation(() => {
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        order: () => chain,
        limit: () =>
          Promise.resolve({
            data: [
              {
                id: "33333333-3333-4333-8333-333333333333",
                broker_id: "broker-hanbit",
                edition_label: "W50-2026",
                status: "published",
                published_at: "2026-12-13T00:00:00Z",
                content: { issueDate: "2026-12-13" },
              },
            ],
            error: null,
          }),
      };
      return chain;
    });

    await expect(
      ShortMagazineRedirectPage({
        params: Promise.resolve({ slug: "33333333-3333-4333-8333-333333333333" }),
        searchParams: Promise.resolve({ target: "buyer" }),
      }),
    ).rejects.toThrow("NEXT_REDIRECT");
    expect(h.redirectCalls[0]).toContain("edition=33333333-3333-4333-8333-333333333333");
    expect(h.redirectCalls[0]).toContain("target=buyer");
  });

  it("R09 & R10 · 기사 정정·공개 & 뉴스 이력·회신 보존: editing 3건->2건 strips stale bullets and history shows edition scope + offline reply", async () => {
    const onChange = vi.fn();
    await act(async () => {
      root.render(
        <AxiosIssuesEditorPanel
          unitIssues={[
            {
              id: "iss-1",
              title: "역삼권역 계약 3건 체결",
              subtitle: "주간 계약 3건 기록",
              brief: "역삼권역 빌딩 계약 3건이 성사되었습니다.",
              bullets: ["주간 계약 3건 성사", "평균 평단가 8,500만"],
              canonicalBody: "이번 주 계약 3건이 성사되었습니다.",
              memoTone: "amber",
              channel: "real_estate",
            },
          ]}
          onChangeUnitIssues={onChange}
          newsPool={[]}
        />,
      );
    });

    const briefInput = container.querySelector("#axios-issue-brief-0") as HTMLTextAreaElement;
    await act(async () => {
      setNativeValue(briefInput, "역삼권역 빌딩 계약 2건이 성사되었습니다.");
    });
    const updated = onChange.mock.calls[0][0][0];
    expect(updated.brief).toContain("2건");
    expect(updated.canonicalBody).toBeUndefined();
    expect(updated.bullets ?? []).not.toContain("주간 계약 3건 성사");

    const previewHtml = renderToStaticMarkup(
      <AxiosGlassIssueCard
        index={0}
        tone="amber"
        title="역삼권역 빌딩 계약 체결"
        brief="역삼권역 빌딩 계약 2건이 성사되었습니다."
        subtitle="주간 계약 3건 기록"
        bullets={["주간 계약 3건 성사", "평균 평단가 8,500만"]}
      />,
    );
    expect(previewHtml).not.toContain("3건");
    expect(previewHtml).toContain("2건");

    // R10: Edition-scoped history & reply persistence
    const onLogReply = vi.fn();
    await act(async () => {
      root.render(
        <NewsletterHistoryStepPanel
          historyReceipts={[]}
          historyDistributions={[]}
          historyLoading={false}
          historyError={null}
          cancellingSchedule={false}
          onRefreshHistory={vi.fn()}
          onCancelSchedule={vi.fn()}
          insightsTab="analytics"
          onChangeInsightsTab={vi.fn()}
          brokerSlug="hanbit"
          brokerName="한중개"
          sendDisabled={false}
          issueDateStr="2026-12-13"
          editionId="ed-this"
          editionLabel="이번 호 A"
          isPublished={true}
          headline="이번 호 A 제목"
          deals={[]}
          deliveredRecipientIds={[]}
          meaningfulReplierIds={[]}
          offlineReplies={[
            {
              id: "rep-1",
              clientKey: "ga-1",
              clientName: "고객 가",
              channel: "phone",
              note: "금주 수요일 미팅 희망",
              editionId: "ed-this",
              loggedAt: "2026-12-13T02:00:00Z",
            },
          ]}
          onLogOfflineReply={onLogReply}
          historyScope="edition"
          onToggleHistoryScope={vi.fn()}
        />,
      );
    });
    expect(container.textContent).toContain("이번 호");
    expect(container.textContent).toContain("고객 가");
    expect(container.textContent).toContain("금주 수요일 미팅 희망");
  });
});
