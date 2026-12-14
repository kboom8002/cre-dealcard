// @vitest-environment jsdom
import React, { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let mockSearchParamsStr = "";

vi.mock("next/navigation", () => ({
  usePathname: () => "/broker/w/newsletter",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(mockSearchParamsStr),
}));

import { sanitizeLiveSingleLineInput } from "@/domain/magazine/issue-clustering";
import { IssueMetadataForm } from "@/components/magazine-editor/IssueMetadataForm";
import { NewsletterTitleStepPanel } from "@/app/(broker)/broker/magazine-editor/_components/NewsletterTitleStepPanel";
import MagazineEditorPage from "@/app/(broker)/broker/magazine-editor/page";
import { buildDefaultMonthlyGraphicPair } from "@/domain/magazine/monthly-stats-hydration";

describe("Newsletter Essentialism & Draft-First UX", () => {
  beforeEach(() => {
    mockSearchParamsStr = "";
    window.localStorage.clear();
    Element.prototype.scrollIntoView = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/api/magazine/editions")) {
          return Response.json({
            ok: true,
            brokerId: "11111111-1111-4111-8111-111111111111",
            brokerSlug: "gangnam-ace",
            brokerName: "이상은",
            brokerOffice: "에이스중개법인",
            subscriberCount: 12,
            editions: [],
          });
        }
        if (url.includes("/api/broker/buildings")) {
          return Response.json({ ok: true, buildings: [] });
        }
        if (url.includes("/api/broker/magazine/monthly-stats")) {
          return Response.json({
            ok: true,
            regionKey: "gbd",
            liveDbAvailable: false,
            charts: buildDefaultMonthlyGraphicPair("gbd"),
          });
        }
        return Response.json({ ok: true });
      }),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("1. defaults cadence to weekly and honors ?cadence=monthly query override", async () => {
    render(<MagazineEditorPage />);
    await waitFor(() => {
      const quickCard = screen.getByTestId("magazine-quick-draft-card");
      expect(quickCard.textContent).toContain("주간");
    });

    cleanup();
    mockSearchParamsStr = "cadence=monthly";
    render(<MagazineEditorPage />);
    await waitFor(() => {
      const quickCard = screen.getByTestId("magazine-quick-draft-card");
      expect(quickCard.textContent).toContain("월간");
    });
  });

  it("2. preserves spaces during live typing in IssueMetadataForm headline input", async () => {
    expect(sanitizeLiveSingleLineInput("강남 꼬마빌딩 주간 브리핑 ", 60)).toBe(
      "강남 꼬마빌딩 주간 브리핑 ",
    );
    expect(sanitizeLiveSingleLineInput("강남\r\n꼬마빌딩\n매물 ", 60)).toBe(
      "강남 꼬마빌딩 매물 ",
    );

    function Harness() {
      const [val, setVal] = useState("");
      return <IssueMetadataForm headline={val} onChangeHeadline={setVal} />;
    }

    render(<Harness />);
    const input = document.getElementById("newsletter-headline-input") as HTMLInputElement;
    expect(input).not.toBeNull();

    await act(async () => {
      fireEvent.change(input, { target: { value: "강남 " } });
    });
    expect(input.value).toBe("강남 ");

    await act(async () => {
      fireEvent.change(input, { target: { value: "강남 꼬마빌딩 주간 브리핑" } });
    });
    expect(input.value).toBe("강남 꼬마빌딩 주간 브리핑");
  });

  it("3. places MagazineQuickDraftCard before IssueMetadataForm, collapses settings, hides static presets, and shows AI alternative titles", () => {
    const { container } = render(
      <NewsletterTitleStepPanel
        issueYear={2026}
        issueMonth={12}
        cadence="weekly"
        issueDateStr="2026-12-14"
        yearMonthLabel="2026년 12월 2주차"
        brokerName="이상은"
        headline="성수동 지식산업센터 임대 수요 확대"
        aiAlternativeHeadlines={[
          "성수 IT·콘텐츠 기업 이전 수요와 공실 방어 흐름",
          "금리 동결 국면 성수권역 중대형 오피스 수익률 점검",
        ]}
        summary="요약"
        briefingTitle="이번 주 브리핑"
        briefingBody="본문"
        marketTemp="선별 매수"
        regionFocus="성수"
        onChangeRegionFocus={vi.fn()}
        preferredRegions={["성수"]}
        preferredChannels={[]}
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

    const ordered = Array.from(
      container.querySelectorAll(
        '[data-testid="magazine-quick-draft-card"], #newsletter-headline-input',
      ),
    ).map((el) => el.getAttribute("data-testid") || el.id);

    expect(ordered).toEqual(["magazine-quick-draft-card", "newsletter-headline-input"]);
    expect(container.querySelector('[data-testid="newsletter-title-presets"]')).toBeNull();

    const altTitles = screen.getByTestId("newsletter-ai-alt-titles");
    expect(altTitles.textContent).toContain("다른 제목 제안 (2)");
    expect(altTitles.textContent).toContain("성수 IT·콘텐츠 기업 이전 수요");

    const settingsBar = screen.getByTestId("newsletter-settings-summary-bar");
    expect(settingsBar).toBeTruthy();
  });
});
