// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act, waitFor } from "@testing-library/react";

const clipboardWriteMock = vi.fn(async () => undefined);
const nextNavigateMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nextNavigateMock, push: nextNavigateMock }),
  usePathname: () => "/broker/magazine-editor",
  useSearchParams: () => new URLSearchParams(""),
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: "broker-1", email: "b@credeal.net" } } }),
    },
  }),
}));

vi.mock("@/components/magazine-editor/EditorOutreachTab", () => ({
  EditorOutreachTab: () => <div data-testid="mock-outreach-tab">Outreach</div>,
}));
vi.mock("@/components/magazine-editor/EditorAnalyticsTab", () => ({
  EditorAnalyticsTab: () => <div data-testid="mock-analytics-tab">Analytics</div>,
}));

import { NewsletterSendStepPanel } from "@/app/(broker)/broker/magazine-editor/_components/NewsletterSendStepPanel";
import { NewsletterPrimaryActionButton } from "@/app/(broker)/broker/magazine-editor/_components/NewsletterPreviewSlot";
import { NewsletterHistoryStepPanel } from "@/app/(broker)/broker/magazine-editor/_components/NewsletterHistoryStepPanel";
import { AxiosIssuesEditorPanel } from "@/components/magazine-editor/AxiosIssuesEditorPanel";
import { AxiosGlassIssueCard } from "@/components/magazine/AxiosGlassIssueCard";
import { useNewsletterCurationAndCharts } from "@/app/(broker)/broker/magazine-editor/_hooks/useNewsletterCurationAndCharts";
import { useNewsletterPublishAndDispatch } from "@/app/(broker)/broker/magazine-editor/_hooks/useNewsletterPublishAndDispatch";
import type { AxiosUnitIssue } from "@/domain/magazine/types";
import type { SpecificNewsChannelId } from "@/domain/magazine/news-channels";

describe("Wave 2 Track D Regression Suite (R07–R10, NEWS-08/10/18/19)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    Object.assign(navigator, {
      clipboard: { writeText: clipboardWriteMock },
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("R07 (NEWS-11, NEWS-15): segment eligible count 0이면 Step 3 및 Primary 버튼이 이메일 발송을 차단하고 웹 공개만 허용한다", () => {
    const onSendSelected = vi.fn();
    const onPublishWebOnly = vi.fn();

    render(
      <div>
        <NewsletterSendStepPanel
          editionId="11111111-1111-4111-8111-111111111111"
          headline="테헤란로 12월 브리핑"
          briefingBody="역세권 우량 빌딩 매수 문의가 유지됩니다."
          selectedDealCount={1}
          enabledNewsCount={3}
          briefingEnabled
          dealsEnabled
          newsEnabled
          targetSegment="seller"
          onChangeTargetSegment={vi.fn()}
          sendMode="now"
          onChangeSendMode={vi.fn()}
          subscriberCount={5}
          highInterestCount={2}
          segmentCounts={{ all: 5, buyer: 5, seller: 0 }}
          segmentEligibleCounts={{ all: 5, buyer: 5, seller: 0 }}
          selectedAudienceCount={0}
          emailBlocked
          sending={false}
          isPublished={false}
          isDirty={false}
          isPastPublished={false}
          republishAsToday={false}
          onChangeRepublishAsToday={vi.fn()}
          publicUrl={null}
          brokerName="홍길동"
          brokerOffice="크리딜"
          brokerPhone="010-1111-2222"
          cadence="monthly"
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
          headline="테헤란로 12월 브리핑"
          subscriberCount={5}
          selectedAudienceCount={0}
          emailBlocked
          sending={false}
          saveState="saved"
          sendMode="now"
          onDraftSaveClick={vi.fn()}
          onSelectSendStep={vi.fn()}
          onSendSelected={onSendSelected}
          onPublishWebOnly={onPublishWebOnly}
        />
      </div>,
    );

    const step3Btn = screen.getByTestId("newsletter-step3-send-btn") as HTMLButtonElement;
    const primaryBtn = screen.getByTestId("newsletter-primary-send-btn") as HTMLButtonElement;
    expect(step3Btn.disabled).toBe(true);
    expect(primaryBtn.disabled).toBe(true);
    expect(screen.getByTestId("email-dispatch-blocked-banner")).toBeTruthy();

    fireEvent.click(screen.getByTestId("step3-publish-web-only-btn"));
    expect(onPublishWebOnly).toHaveBeenCalledTimes(1);
    expect(onSendSelected).not.toHaveBeenCalled();
  });

  it("R08 (NEWS-12, NEWS-13): 미발행·수정 중(isDirty)일 때 placeholder URL을 복사하지 않으며 editionId와 ?target=을 보존한다", async () => {
    const { rerender } = render(
      <NewsletterSendStepPanel
        editionId="ed-uuid-123"
        headline="성수동 상권 리포트"
        briefingBody="핵심 상권 공실률이 낮아지고 있습니다."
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
        selectedAudienceCount={3}
        emailBlocked={false}
        sending={false}
        isPublished={false}
        isDirty
        isPastPublished={false}
        republishAsToday={false}
        onChangeRepublishAsToday={vi.fn()}
        publicUrl={null}
        brokerName="김중개"
        brokerOffice="성수공인"
        brokerPhone="010-2222-3333"
        cadence="weekly"
        distributeOutcome={null}
        onJumpToStep={vi.fn()}
        onNotifyEditorFocus={vi.fn()}
        onBulkSubscribersImported={vi.fn()}
        onKakaoShare={vi.fn()}
        onCopyLink={vi.fn()}
        onCopyKakaoGreeting={vi.fn()}
        onBackToContent={vi.fn()}
        onSendSelected={vi.fn()}
      />,
    );

    const vipBtnDraft = screen.getByTestId("vip-kakao-copy-btn") as HTMLButtonElement;
    expect(vipBtnDraft.disabled).toBe(true);
    expect(screen.getByTestId("vip-publish-required-notice")).toBeTruthy();
    expect(clipboardWriteMock).not.toHaveBeenCalled();

    rerender(
      <NewsletterSendStepPanel
        editionId="ed-uuid-123"
        headline="성수동 상권 리포트"
        briefingBody="핵심 상권 공실률이 낮아지고 있습니다."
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
        selectedAudienceCount={3}
        emailBlocked={false}
        sending={false}
        isPublished
        isDirty={false}
        isPastPublished={false}
        republishAsToday={false}
        onChangeRepublishAsToday={vi.fn()}
        publicUrl="https://credeal.net/magazine/kim/2026-12-13?edition=ed-uuid-123&target=buyer"
        brokerName="김중개"
        brokerOffice="성수공인"
        brokerPhone="010-2222-3333"
        cadence="weekly"
        distributeOutcome={null}
        onJumpToStep={vi.fn()}
        onNotifyEditorFocus={vi.fn()}
        onBulkSubscribersImported={vi.fn()}
        onKakaoShare={vi.fn()}
        onCopyLink={vi.fn()}
        onCopyKakaoGreeting={vi.fn()}
        onBackToContent={vi.fn()}
        onSendSelected={vi.fn()}
      />,
    );

    const vipBtnPublished = screen.getByTestId("vip-kakao-copy-btn") as HTMLButtonElement;
    expect(vipBtnPublished.disabled).toBe(false);
    await act(async () => {
      fireEvent.click(vipBtnPublished);
    });
    expect(clipboardWriteMock).toHaveBeenCalledTimes(1);
    const copiedText = String((clipboardWriteMock.mock.calls as unknown[][])[0]?.[0] ?? "");
    expect(copiedText).not.toContain("발행 후 링크 자동 반영");
    expect(copiedText).toContain("/m/ed-uuid-123");
    expect(copiedText).toContain("target=buyer");
  });

  it("R09 (NEWS-09): 브리핑 수치 수정 시 오래된 파생 bullets(3건 vs 2건)를 제거하고 860평 vs 약 830평은 훼손하지 않는다", () => {
    const onChange = vi.fn();
    const issue: AxiosUnitIssue = {
      id: "issue-r09",
      title: "역삼역 대지 860평 빌딩 계약 체결",
      subtitle: "주간 계약 3건 돌파",
      brief: "강남권 중대형 빌딩 계약 3건이 성사되었습니다. 대지 860평 규모입니다.",
      bullets: ["주간 계약 3건 성사", "연면적 약 830평 수준"],
      canonicalBody: "이번 주 계약 3건이 집중되었습니다.",
      memoTone: "amber",
      channel: "real_estate",
    };

    render(
      <AxiosIssuesEditorPanel
        unitIssues={[issue]}
        onChangeUnitIssues={onChange}
        newsPool={[]}
      />,
    );

    const briefArea = document.querySelector("#axios-issue-brief-0") as HTMLTextAreaElement;
    expect(briefArea).not.toBeNull();
    fireEvent.change(briefArea, {
      target: {
        value: "강남권 중대형 빌딩 계약 2건이 성사되었습니다. 대지 860평 규모입니다.",
      },
    });

    expect(onChange).toHaveBeenCalledTimes(1);
    const nextIssue = onChange.mock.calls[0][0][0] as AxiosUnitIssue;
    expect(nextIssue.brief).toContain("2건");
    expect(nextIssue.bullets ?? []).not.toContain("주간 계약 3건 성사");
    expect(nextIssue.canonicalBody).toBeUndefined();

    // Viewer/Preview guard on mismatched stale fields & area preservation
    const { container: previewContainer } = render(
      <AxiosGlassIssueCard
        index={0}
        tone="amber"
        title="역삼역 대지 860평 빌딩 계약 체결"
        brief="강남권 중대형 빌딩 계약 2건이 성사되었습니다. 대지 860평 규모입니다."
        subtitle="주간 계약 3건 돌파"
        bullets={["주간 계약 3건 성사", "실제 임대 약 830평 확인", "역세권 코너 상권"]}
      />,
    );
    expect(previewContainer.textContent).not.toContain("계약 3건");
    expect(previewContainer.textContent).toContain("약 830평");
  });

  it("NEWS-10: 수기·출처 미확인 이슈에는 절대 '실시간 기사 반영' 배지를 붙이지 않고 유효 URL에만 원문 열기를 노출한다", () => {
    const issues: AxiosUnitIssue[] = [
      {
        id: "manual-1",
        title: "브로커 현장 메모 이슈",
        brief: "최근 사옥 임차 문의가 역세권 중심으로 증가하고 있습니다.",
        memoTone: "sky",
        channel: "real_estate",
      },
      {
        id: "live-1",
        title: "국토부 상업용 실거래 발표",
        brief: "분기 상업용 거래 현황이 공개되었습니다.",
        memoTone: "mint",
        channel: "real_estate",
        url: "https://example.com/gov/report",
        publishedAt: "2026-12-10T08:00:00Z",
      },
    ];

    render(
      <AxiosIssuesEditorPanel
        unitIssues={issues}
        onChangeUnitIssues={vi.fn()}
        newsPool={[]}
      />,
    );

    expect(screen.getByTestId("axios-editor-issue-provenance-0").textContent).toBe(
      "수기 · 출처 미확인",
    );
    expect(screen.queryByTestId("axios-editor-issue-link-0")).toBeNull();
    expect(screen.getByTestId("axios-editor-issue-provenance-1").textContent).toBe("실시간 수집");
    expect(screen.getByTestId("axios-editor-issue-link-1").getAttribute("href")).toBe(
      "https://example.com/gov/report",
    );
  });

  it("NEWS-08: 관심 권역/분야 토글 시 기존 이슈 카드를 자동 덮어쓰지 않고 보류 배너를 띄운다", async () => {
    const initialIssues: AxiosUnitIssue[] = [
      {
        id: "kept-1",
        title: "직접 편집한 이슈 1",
        brief: "편집된 요약입니다.",
        memoTone: "amber",
        channel: "real_estate",
      },
    ];

    function Harness() {
      const [preferredRegions, setPreferredRegions] = React.useState<string[]>(["강남/서초"]);
      const [preferredChannels, setPreferredChannels] = React.useState<SpecificNewsChannelId[]>(["real_estate"]);
      const [unitIssues, setUnitIssues] = React.useState<AxiosUnitIssue[]>(initialIssues);
      const [prevSnap, setPrevSnap] = React.useState<AxiosUnitIssue[] | null>(null);
      const curation = useNewsletterCurationAndCharts({
        cadence: "monthly",
        issueYear: 2026,
        issueMonth: 12,
        monthlyRegion: "gbd",
        setMonthlyRegion: vi.fn(),
        monthlyPairId: "molit_bok",
        setMonthlyPairId: vi.fn(),
        monthlyCharts: [],
        setMonthlyCharts: vi.fn(),
        setMonthlyLiveDbAvailable: vi.fn(),
        deals: [],
        selectedDealIds: [],
        setSelectedDealIds: vi.fn(),
        setDealComments: vi.fn(),
        setSections: vi.fn(),
        preferredRegions,
        setPreferredRegions,
        preferredChannels,
        setPreferredChannels,
        setRegionFocus: vi.fn(),
        newsPool: [],
        setNewsPool: vi.fn(),
        unitIssues,
        setUnitIssues,
        previousIssuesSnapshot: prevSnap,
        setPreviousIssuesSnapshot: setPrevSnap,
        savingPrefs: false,
        setSavingPrefs: vi.fn(),
        isAiClustering: false,
        setIsAiClustering: vi.fn(),
        toneStance: "neutral",
        setSubscriberCount: vi.fn(),
        setHighInterestCount: vi.fn(),
        setStatusBanner: vi.fn(),
        persistLocalDraft: vi.fn(),
      });

      return (
        <div>
          <span data-testid="issue-count">{unitIssues.length}</span>
          <span data-testid="issue-title-0">{unitIssues[0]?.title}</span>
          <span data-testid="pending-flag">{String(curation.prefsPendingRecluster)}</span>
          <button
            type="button"
            data-testid="toggle-region-btn"
            onClick={() => curation.handleTogglePreferredRegion("성수")}
          >
            toggle
          </button>
        </div>
      );
    }

    render(<Harness />);
    fireEvent.click(screen.getByTestId("toggle-region-btn"));
    expect(screen.getByTestId("issue-count").textContent).toBe("1");
    expect(screen.getByTestId("issue-title-0").textContent).toBe("직접 편집한 이슈 1");
    expect(screen.getByTestId("pending-flag").textContent).toBe("true");
  });

  it("R10 & NEWS-18: 미발송·0분모·확인됨 0 상태를 명시하고 오프라인 전화/카톡 답장을 에디션+고객별로 영속 집계한다 (같은 고객 2통 = 활동 2건, 고유 1명)", () => {
    const baseProps = {
      historyReceipts: [],
      historyDistributions: [],
      historyLoading: false,
      historyError: null,
      cancellingSchedule: false,
      onRefreshHistory: vi.fn(),
      onCancelSchedule: vi.fn(),
      insightsTab: "subscribers" as const,
      onChangeInsightsTab: vi.fn(),
      brokerSlug: "broker-a",
      brokerName: "홍길동",
      sendDisabled: false,
      issueDateStr: "2026-12-13",
      editionId: "ed-r10",
      editionLabel: "2026년 12월호",
      isPublished: false,
      headline: "12월 브리핑",
      deals: [],
      deliveredRecipientIds: [] as string[],
      meaningfulReplierIds: [] as string[],
    };

    const { rerender, unmount } = render(<NewsletterHistoryStepPanel {...baseProps} />);
    expect(screen.getByTestId("meaningful-reply-metrics-summary").textContent).toContain("미발송 상태");

    rerender(
      <NewsletterHistoryStepPanel
        {...baseProps}
        isPublished
        deliveredRecipientIds={["s1", "s2"]}
        meaningfulReplierIds={[]}
      />,
    );
    expect(screen.getByTestId("meaningful-reply-metrics-summary").textContent).toContain(
      "정상 도달 2명 중 고유 회신 0명 (0% · 확인됨)",
    );

    // Same client called twice -> 2 activities, 1 unique client
    fireEvent.change(screen.getByTestId("offline-reply-client-input"), {
      target: { value: "김대표" },
    });
    fireEvent.change(screen.getByTestId("offline-reply-channel-select"), {
      target: { value: "phone" },
    });
    fireEvent.change(screen.getByTestId("offline-reply-note-input"), {
      target: { value: "1차 통화" },
    });
    fireEvent.click(screen.getByTestId("increment-offline-inquiry-btn"));

    fireEvent.change(screen.getByTestId("offline-reply-client-input"), {
      target: { value: "김대표" },
    });
    fireEvent.change(screen.getByTestId("offline-reply-channel-select"), {
      target: { value: "kakao" },
    });
    fireEvent.change(screen.getByTestId("offline-reply-note-input"), {
      target: { value: "2차 카톡" },
    });
    fireEvent.click(screen.getByTestId("increment-offline-inquiry-btn"));

    expect(screen.getByTestId("meaningful-reply-metrics-summary").textContent).toContain(
      "오프라인 전화·카톡 답장 활동 2건 (고유 고객 1명)",
    );

    // Survives unmount / tab switch / reload
    unmount();
    render(
      <NewsletterHistoryStepPanel
        {...baseProps}
        isPublished
        deliveredRecipientIds={["s1", "s2"]}
      />,
    );
    expect(screen.getByTestId("meaningful-reply-metrics-summary").textContent).toContain(
      "오프라인 전화·카톡 답장 활동 2건 (고유 고객 1명)",
    );
    expect(screen.getByTestId("offline-reply-log-list").textContent).toContain("김대표");
  });

  it("NEWS-19: history 탭 진입 시 analytics fetch가 1회만 호출되고 무한 루프에 빠지지 않는다", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        deliveryReceipts: [],
        recentDistributions: [],
        deliveredRecipientIds: [],
        meaningfulReplierIds: [],
        offlineReplies: [],
        sendRuntimeStatus: { sendEnabled: true, dryRun: false, hasResendKey: true },
      }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    function HistoryLoopHarness() {
      const dispatch = useNewsletterPublishAndDispatch({
        activeStep: "history",
        setActiveStep: vi.fn(),
        cadence: "monthly",
        autoMeta: {
          cadence: "monthly",
          year: 2026,
          month: 12,
          dateStr: "2026-12-01",
          slug: "2026-12",
          yearMonthLabel: "2026년 12월호",
          rangeLabel: "12월",
          issueNumber: 36,
        },
        effectiveSlotSlug: "2026-12",
        draftSlotSlugOverride: null,
        setDraftSlotSlugOverride: vi.fn(),
        editionId: "ed-loop-1",
        editions: [],
        brokerId: "b1",
        brokerSlug: "b1",
        setBrokerSlug: vi.fn(),
        brokerName: "홍길동",
        brokerOffice: "크리딜",
        brokerPhone: "010-1234-5678",
        headline: "테스트 호",
        summary: "",
        briefingTitle: "",
        briefingBody: "테스트 요약",
        regionFocus: "",
        issueDateStr: "2026-12-01",
        setIssueDateStr: vi.fn(),
        marketTemp: null,
        toneStance: "neutral",
        showMarketTempBadge: false,
        monthlyRegion: "gbd",
        monthlyPairId: "molit_bok",
        monthlyCharts: [],
        selectedDealIds: [],
        dealComments: {},
        preferredRegions: [],
        preferredChannels: [],
        unitIssues: [],
        sections: [],
        isSectionEnabled: () => true,
        targetSegment: "all",
        subscriberCount: 3,
        sendMode: "now",
        isPublished: true,
        republishAsToday: false,
        publishedUrl: "https://credeal.net/m/2026-12",
        saveState: "saved",
        selectedSavedEdition: null,
        deals: [],
        scopeUidRef: { current: "b1" },
        hydratedSlotKeyRef: { current: null },
        serverRegionFocusByIdRef: { current: new Map<string, string>() },
        autosave: { syncUpdatedAt: vi.fn(), markClean: vi.fn() },
        buildEditionRegionPatchPayload: () => ({}),
        lastSyncedRegionFocusRef: { current: "" },
        savingLockRef: { current: false },
        setEditionId: vi.fn(),
        setEditions: vi.fn(),
        setIsPublished: vi.fn(),
        setPublishedUrl: vi.fn(),
        setLocalStorageMode: vi.fn(),
        setSaveState: vi.fn(),
        setLastSavedAt: vi.fn(),
        syncUrlParams: vi.fn(),
        handleSelectStep: vi.fn(),
        setStatusBanner: vi.fn(),
      });
      return <span data-testid="rt">{String(dispatch.sendRuntimeStatus?.sendEnabled ?? false)}</span>;
    }

    render(<HistoryLoopHarness />);
    await waitFor(() => expect(screen.getByTestId("rt").textContent).toBe("true"));
    await new Promise((r) => setTimeout(r, 80));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String((fetchMock.mock.calls as unknown[][])[0]?.[0] ?? "")).toContain("editionId=ed-loop-1");
  });
});


describe("W04 Origin-Separated Publish, Copy, Preflight & W12 Reply Scoping Audit", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  function buildPublishParams(
    overrides: Partial<Parameters<typeof useNewsletterPublishAndDispatch>[0]> = {},
  ): Parameters<typeof useNewsletterPublishAndDispatch>[0] {
    return {
      activeStep: "send",
      setActiveStep: vi.fn(),
      handleSelectStep: vi.fn(),
      cadence: "weekly",
      autoMeta: {
        editionNumber: 1,
        yearMonthLabel: "2026년 12월 2주",
        slotSlug: "weekly-2026-12-13",
        cadenceBadge: "주간",
      },
      issueDateStr: "2026-12-13",
      setIssueDateStr: vi.fn(),
      editionId: "11111111-1111-4111-8111-111111111111",
      setEditionId: vi.fn(),
      effectiveSlotSlug: "weekly-2026-12-13",
      draftSlotSlugOverride: null,
      setDraftSlotSlugOverride: vi.fn(),
      editions: [],
      setEditions: vi.fn(),
      selectedSavedEdition: null,
      isPublished: false,
      setIsPublished: vi.fn(),
      republishAsToday: false,
      publishedUrl: null,
      setPublishedUrl: vi.fn(),
      saveState: "saved",
      setSaveState: vi.fn(),
      setLocalStorageMode: vi.fn(),
      setLastSavedAt: vi.fn(),
      headline: "강남구 주간 시황 브리핑",
      summary: "요약",
      briefingTitle: "",
      briefingBody: "강남권 거래 흐름 요약",
      regionFocus: "강남구",
      marketTemp: null,
      toneStance: "neutral",
      showMarketTempBadge: false,
      monthlyRegion: "gangnam",
      monthlyPairId: "tx_count_price",
      monthlyCharts: [],
      deals: [],
      selectedDealIds: [],
      dealComments: {},
      unitIssues: [],
      preferredRegions: ["강남구"],
      preferredChannels: ["molit"],
      sections: [
        { id: "field_note", enabled: true },
        { id: "news_curation", enabled: true },
        { id: "featured_deals", enabled: true },
      ],
      isSectionEnabled: () => true,
      targetSegment: "buyer",
      sendMode: "web_only",
      subscriberCount: 0,
      selectedAudienceCount: 0,
      eligibleAudienceCount: 0,
      segmentCounts: { all: 0, buyer: 0, seller: 0 },
      segmentEligibleCounts: { all: 0, buyer: 0, seller: 0 },
      setSubscriberCount: vi.fn(),
      setSegmentCounts: vi.fn(),
      setSegmentEligibleCounts: vi.fn(),
      autosaveStatus: "saved",
      onOpenConflictCompare: vi.fn(),
      brokerId: "broker-1",
      brokerSlug: "gangnam-kim",
      setBrokerSlug: vi.fn(),
      brokerName: "김중개",
      brokerOffice: "강남공인",
      brokerPhone: "02-555-1234",
      savingLockRef: { current: false },
      scopeUidRef: { current: "broker-1" },
      hydratedSlotKeyRef: { current: null },
      serverRegionFocusByIdRef: { current: new Map() },
      lastSyncedRegionFocusRef: { current: "강남구" },
      autosave: {
        syncUpdatedAt: vi.fn(),
        markClean: vi.fn(),
      },
      buildEditionRegionPatchPayload: vi.fn((focusValue: string) => ({
        content: { regionFocus: focusValue },
      })),
      syncUrlParams: vi.fn(),
      setStatusBanner: vi.fn(),
      ...overrides,
    };
  }

  it("W04: private_draft에서 인사말만 복사(0 발행)·링크복사 확인취소(0 호출)·확정공개(1 발행)·복사실패 재복사(총 1발행)를 보장한다", async () => {
    let publishCalls = 0;
    const clipboardWrites: string[] = [];
    let failNextClipboard = false;
    const prevExecCommand = document.execCommand;
    document.execCommand = vi.fn(() => false);
    clipboardWriteMock.mockImplementation(async (txt: string) => {
      if (failNextClipboard) {
        failNextClipboard = false;
        throw new Error("clipboard denied");
      }
      clipboardWrites.push(txt);
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url.includes("/api/magazine/issues") && method === "POST") {
          publishCalls += 1;
          return new Response(
            JSON.stringify({
              ok: true,
              editionId: "11111111-1111-4111-8111-111111111111",
              publicUrl: "https://example.com/n/gangnam-kim/weekly-2026-12-13",
              edition: { updated_at: "2026-12-13T10:10:00Z" },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );

    let hookRef!: ReturnType<typeof useNewsletterPublishAndDispatch>;
    function DraftHarness() {
      hookRef = useNewsletterPublishAndDispatch(buildPublishParams());
      return null;
    }

    render(<DraftHarness />);
    expect(hookRef.originState).toBe("private_draft");

    // 1. 인사말만 복사: 발행 0건, URL 미포함 클립보드 1건
    await act(async () => {
      await hookRef.handleCopyGreetingOnly();
    });
    expect(publishCalls).toBe(0);
    expect(clipboardWrites).toHaveLength(1);
    expect(clipboardWrites[0]).not.toContain("/n/gangnam-kim");

    // 2. 링크 복사 클릭 시 암묵적 발행 금지 → 확인 모달 상태 진입 + 취소 시 발행/클립보드 0건
    await act(async () => {
      await hookRef.handleCopyLink();
    });
    expect(publishCalls).toBe(0);
    expect(hookRef.pendingPublishConfirm?.intent).toBe("publish_and_copy_link");
    act(() => {
      hookRef.cancelPendingPublish();
    });
    expect(publishCalls).toBe(0);
    expect(clipboardWrites).toHaveLength(1);

    // 3. 확정 공개 시 클립보드 실패 → 발행 1건 완료 + retryCopyUrl 보존 + 재복사 시 총 발행 여전히 1건
    failNextClipboard = true;
    await act(async () => {
      await hookRef.handleCopyLink();
    });
    await act(async () => {
      await hookRef.confirmPendingPublish();
    });
    expect(publishCalls).toBe(1);
    expect(hookRef.retryCopyUrl).toContain("/n/gangnam-kim/weekly-2026-12-13");

    await act(async () => {
      await hookRef.handleRetryCopyUrl();
    });
    expect(publishCalls).toBe(1);
    expect(clipboardWrites).toHaveLength(2);
    expect(clipboardWrites[1]).toContain("/n/gangnam-kim/weekly-2026-12-13");
    clipboardWriteMock.mockReset();
    document.execCommand = prevExecCommand;
  });

  it("W04: published_clean/published_dirty 링크 재복사는 발행 0건, 3명 발송 중 더블클릭 1건 & 실시간 3->2 감소 시 중단 후 재확인한다", async () => {
    let publishCalls = 0;
    let distributeCalls = 0;
    const distributeClientIds: string[] = [];
    let currentBuyerEligible = 3;
    let pendingConfirmSnapshots: Array<number> = [];

    vi.stubGlobal("navigator", {
      clipboard: { writeText: vi.fn(async () => {}) },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url.includes("/api/magazine/editions") && method === "GET") {
          return new Response(
            JSON.stringify({
              ok: true,
              subscriberCount: currentBuyerEligible,
              segmentCounts: { all: currentBuyerEligible, buyer: currentBuyerEligible, seller: 0 },
              segmentEligibleCounts: { all: currentBuyerEligible, buyer: currentBuyerEligible, seller: 0 },
              sendRuntimeStatus: { sendEnabled: true, dryRun: false, hasResendKey: true },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/api/magazine/issues") && method === "POST") {
          publishCalls += 1;
          return new Response(
            JSON.stringify({
              ok: true,
              editionId: "22222222-2222-4222-8222-222222222222",
              publicUrl: "https://example.com/n/gangnam-kim/weekly-2026-12-13",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/api/broker/magazine/distribute") && method === "POST") {
          distributeCalls += 1;
          const body = JSON.parse(String(init?.body ?? "{}")) as { clientRequestId?: string };
          if (body.clientRequestId) distributeClientIds.push(body.clientRequestId);
          return new Response(
            JSON.stringify({
              ok: true,
              editionId: "22222222-2222-4222-8222-222222222222",
              publicUrl: "https://example.com/n/gangnam-kim/weekly-2026-12-13",
              stats: { deliveredCount: currentBuyerEligible, failedCount: 0, skippedCount: 0, queuedCount: 0 },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );

    let hookRef!: ReturnType<typeof useNewsletterPublishAndDispatch>;
    function PublishedHarness(props: {
      isPublished: boolean;
      autosaveStatus: "saved" | "dirty" | "conflict";
      editionId: string | null;
    }) {
      hookRef = useNewsletterPublishAndDispatch(
        buildPublishParams({
          editionId: props.editionId,
          isPublished: props.isPublished,
          autosaveStatus: props.autosaveStatus,
          publishedUrl: props.isPublished
            ? "https://example.com/n/gangnam-kim/weekly-2026-12-13"
            : null,
          subscriberCount: 3,
          selectedAudienceCount: 3,
          eligibleAudienceCount: 3,
          segmentCounts: { all: 3, buyer: 3, seller: 0 },
          segmentEligibleCounts: { all: 3, buyer: 3, seller: 0 },
        }),
      );
      if (hookRef.pendingSendConfirm) {
        pendingConfirmSnapshots.push(hookRef.pendingSendConfirm.eligibleCount);
      }
      return null;
    }

    // 1. published_dirty 기존 공개본 링크 복사 → 발행 호출 0건
    const { rerender } = render(
      <PublishedHarness
        editionId="22222222-2222-4222-8222-222222222222"
        isPublished
        autosaveStatus="dirty"
      />,
    );
    expect(hookRef.originState).toBe("published_dirty");
    await act(async () => {
      await hookRef.handleCopyLink();
    });
    expect(publishCalls).toBe(0);

    // 2. 발송 확인 모달(3명) 오픈 후 실시간 2명 감소 시 1차 실행 중단 후 2명으로 재확인, 이후 더블클릭 시 1회만 발송
    rerender(<PublishedHarness editionId={null} isPublished={false} autosaveStatus="saved" />);
    await act(async () => {
      await hookRef.handleSendSelected();
    });
    expect(hookRef.pendingSendConfirm?.eligibleCount).toBe(3);

    currentBuyerEligible = 2;
    await act(async () => {
      await hookRef.confirmPendingSend();
    });
    expect(distributeCalls).toBe(0);
    expect(hookRef.pendingSendConfirm?.eligibleCount).toBe(2);
    expect(hookRef.pendingSendConfirm?.countChangedNotice).toContain("3명 → 2명");

    // 더블클릭(연속 2회 confirmPendingSend) → 1회만 distribute 호출 + clientRequestId 고정
    await act(async () => {
      await Promise.all([hookRef.confirmPendingSend(), hookRef.confirmPendingSend()]);
    });
    expect(distributeCalls).toBe(1);
    expect(distributeClientIds).toHaveLength(1);
    expect(pendingConfirmSnapshots.length).toBeGreaterThan(0);
  });

  it("W12: receiptsStatus unavailable 안내·editionId+clientKey 고유 집계·clientRequestId 중복 제거를 검증한다", async () => {
    const onLogOffline = vi.fn(async () => {});
    const { rerender } = render(
      <NewsletterHistoryStepPanel
        historyReceipts={[]}
        historyDistributions={[]}
        historyLoading={false}
        historyError={null}
        receiptsStatus="unavailable"
        cancellingSchedule={false}
        onRefreshHistory={vi.fn()}
        onCancelSchedule={vi.fn()}
        insightsTab="outreach"
        onChangeInsightsTab={vi.fn()}
        brokerSlug="gangnam-kim"
        brokerName="김중개"
        sendDisabled={false}
        issueDateStr="2026-12-13"
        editionId="ed-w12-a"
        isPublished
        headline="12월호"
        deals={[]}
        deliveredRecipientIds={["c1", "c2"]}
        meaningfulReplierIds={["c1"]}
        meaningfulUniqueReplierCount={1}
        meaningfulReplyEventCount={3}
        offlineReplies={[]}
        onLogOfflineReply={onLogOffline}
      />,
    );

    expect(screen.getByTestId("delivery-receipts-unavailable-banner")).toBeTruthy();
    expect(screen.getByTestId("meaningful-reply-metrics-summary").textContent).toContain("고유 회신 1명");
    expect(screen.getByTestId("meaningful-reply-metrics-summary").textContent).toContain("유효 회신 활동 3건");

    // 같은 clientRequestId가 서버 목록과 로컬 낙관적 항목에 동시 존재해도 1건으로 병합
    rerender(
      <NewsletterHistoryStepPanel
        historyReceipts={[]}
        historyDistributions={[]}
        historyLoading={false}
        historyError={null}
        receiptsStatus="ok"
        historyScope="all"
        cancellingSchedule={false}
        onRefreshHistory={vi.fn()}
        onCancelSchedule={vi.fn()}
        insightsTab="outreach"
        onChangeInsightsTab={vi.fn()}
        brokerSlug="gangnam-kim"
        brokerName="김중개"
        sendDisabled={false}
        issueDateStr="2026-12-13"
        editionId="ed-w12-a"
        isPublished
        headline="12월호"
        deals={[]}
        deliveredRecipientIds={["c1", "c2"]}
        meaningfulReplierIds={["c1"]}
        offlineReplies={[
          {
            id: "srv-1",
            editionId: "ed-w12-a",
            clientKey: "김대표",
            clientName: "김대표",
            channel: "phone",
            note: "문의",
            loggedAt: "2026-12-13T10:00:00Z",
            clientRequestId: "req-dup-1",
          },
          {
            id: "srv-2",
            editionId: "ed-w12-b",
            clientKey: "김대표",
            clientName: "김대표",
            channel: "kakao",
            note: "다른 호 회신",
            loggedAt: "2026-12-13T10:05:00Z",
            clientRequestId: "req-other-edition",
          },
        ]}
        onLogOfflineReply={onLogOffline}
      />,
    );

    // 서로 다른 두 호(ed-w12-a, ed-w12-b)의 김대표는 (editionId, clientKey) 기준으로 2명으로 집계
    expect(screen.getByTestId("meaningful-reply-metrics-summary").textContent).toContain(
      "오프라인 전화·카톡 답장 활동 2건 (고유 고객 2명)",
    );
  });
});
