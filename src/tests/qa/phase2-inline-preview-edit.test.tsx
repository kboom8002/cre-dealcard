// @vitest-environment jsdom
import React from "react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { AxiosGlassIssueCard } from "@/components/magazine/AxiosGlassIssueCard";
import { NewsletterPreviewCard } from "@/app/(broker)/broker/magazine-editor/_components/NewsletterPreviewCard";
import { KakaoBubblePreview } from "@/components/broker/deal-card/KakaoBubblePreview";

beforeAll(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }))),
  );
});

function mountDom(element: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(element);
  });
  return {
    container,
    rerender(nextEl: React.ReactElement) {
      act(() => {
        root.render(nextEl);
      });
    },
    unmount() {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

describe("Phase 2 — Zero-Chrome In-Place Preview Editing & Broker-Only < 80% Attention UI", () => {
  it("V-P2-01: public viewer (size='viewer') never renders confidence banners or inline-editable attributes even if passed", () => {
    const publicHtml = renderToStaticMarkup(
      <ul>
        <AxiosGlassIssueCard
          index={0}
          size="viewer"
          tone="sky"
          title="역삼동 오피스 약 1,200억 원 매각 추진"
          brief="업계에 따르면 협상 중인 것으로 알려졌다."
          channelLabel="부동산·빌딩"
          source="단독매체"
          confidenceSlotKey="card.0"
          confidenceAttentionLabel="확인 권장 · 단독 보도 추정치"
          onInlineEditIssue={() => {}}
        />
      </ul>,
    );
    expect(publicHtml).not.toContain("확인 권장");
    expect(publicHtml).not.toContain("data-inline-editable");
    expect(publicHtml).not.toContain("data-confidence-banner");
  });

  it("V-P2-02: NewsletterPreviewCard shows < 80% banner only on low-confidence cards, dismisses on 1-tap ack, and commits/restores inline edits", () => {
    const onChangeHeadline = vi.fn();
    const onUpdateIssue = vi.fn();

    const issues = [
      {
        id: "verified-1",
        title: "고속터미널역 앞 20층 업무복합건물 들어선다",
        brief:
          "서울시 도시·건축공동위원회가 서초구 반포동 역세권 활성화사업 지구단위계획안을 수정가결했습니다. 지하철 환승역 인근에 지상 20층 업무·근생 복합시설이 신축됩니다.",
        memoTone: "sky" as const,
        channel: "real_estate",
        sources: ["머니투데이", "서울시"],
        url: "https://news.mt.co.kr/1",
      },
      {
        id: "rumor-2",
        title: "역삼동 오피스 약 1,200억 원 매각 추진",
        brief:
          "업계에 따르면 역삼동 소재 중형 오피스 빌딩이 약 1,200억 원 수준에서 원매자와 협상 중인 것으로 알려졌다. 실사 결과에 따라 조건이 조정될 것으로 전해진다.",
        memoTone: "amber" as const,
        channel: "real_estate",
        sources: ["단독매체"],
        url: "https://example.com/2",
      },
    ];

    const mounted = mountDom(
      <NewsletterPreviewCard
        previewLifecycle="live_draft"
        activeUnitId={null}
        onFocusEditorUnit={() => {}}
        yearMonthLabel="2026년 12월 4주차"
        issueDate="2026-12-27"
        marketTemp={null}
        headline="초기 AI 표지 제목"
        brokerName="서교석"
        brokerOffice="크리딜 부동산중개"
        brokerPhone="02-555-0100"
        cadence="weekly"
        monthlyRegion="gbd"
        monthlyCharts={[]}
        formattedPreviewBriefing={"• 반포 복합개발 심의 통과\n• 역삼 오피스 매각 협상"}
        unitIssues={issues}
        selectedDeals={[]}
        dealComments={{}}
        isSectionEnabled={() => true}
        editionEntityId="ed-test-1"
        onInlineChangeHeadline={onChangeHeadline}
        onInlineUpdateIssue={onUpdateIssue}
      />,
    );

    try {
      // Card 0 (>= 80%) has NO confidence banner; Card 1 (< 80% single-source rumor) HAS confidence banner
      expect(
        mounted.container.querySelector('[data-testid="nl-confidence-banner-0"]'),
      ).toBeNull();
      const banner1 = mounted.container.querySelector(
        '[data-testid="nl-confidence-banner-1"]',
      );
      expect(banner1?.textContent).toContain("확인 권장 · 단독 보도 추정치");

      // Click [확인함] -> 1-tap feedback [이상 없음] -> banner disappears
      const ackBtn = mounted.container.querySelector(
        '[data-testid="nl-confidence-banner-1-ack-btn"]',
      ) as HTMLButtonElement;
      expect(ackBtn).not.toBeNull();
      act(() => {
        ackBtn.click();
      });
      const goodBtn = Array.from(
        mounted.container.querySelectorAll('[data-testid="nl-confidence-banner-1-feedback"] button'),
      ).find((b) => b.textContent?.includes("이상 없음")) as HTMLButtonElement;
      expect(goodBtn).toBeDefined();
      act(() => {
        goodBtn.click();
      });
      expect(
        mounted.container.querySelector('[data-testid="nl-confidence-banner-1"]'),
      ).toBeNull();

      // Click cover headline to edit inline
      const coverEditable = mounted.container.querySelector(
        '[data-testid="nl-inline-cover-headline"]',
      ) as HTMLElement;
      expect(coverEditable).not.toBeNull();
      act(() => {
        coverEditable.click();
      });
      const input = mounted.container.querySelector(
        '[data-testid="nl-inline-cover-headline-input"]',
      ) as HTMLInputElement;
      expect(input).not.toBeNull();

      act(() => {
        const setter = Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype,
          "value",
        )?.set;
        setter?.call(input, "수서·반포 개발 호재, 강남 중소형 빌딩 수지 점검");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      const saveBtn = mounted.container.querySelector(
        '[data-testid="nl-inline-cover-headline-save-btn"]',
      ) as HTMLButtonElement;
      act(() => {
        saveBtn.click();
      });

      expect(onChangeHeadline).toHaveBeenCalledWith(
        "수서·반포 개발 호재, 강남 중소형 빌딩 수지 점검",
      );
    } finally {
      mounted.unmount();
    }
  });

  it("V-P2-03: DealCard KakaoBubblePreview supports inline point editing with automatic blind-guard sanitization and < 80% missing-spec banner", () => {
    const onChangePoint = vi.fn();

    const mounted = mountDom(
      <KakaoBubblePreview
        card4={{
          headline: "역삼역 도보 4분 코너 근생",
          region: "강남구 역삼동",
          use: "근린생활시설",
          area: "200~300평",
          priceBand: "가격 협의",
          points: ["역세권 코너 가시성 우수", "전 층 임차 완료", "승강기 리모델링 완료"],
        }}
        dealId="dc-test-1"
        lifecycle="live_draft"
        onActivateUnit={() => {}}
        onInlineChangeHeadline={() => {}}
        onInlineChangePoint={onChangePoint}
      />,
    );

    try {
      // Price is '가격 협의' -> < 80% confidence banner renders specific F-12 label
      const dcBanner = mounted.container.querySelector(
        '[data-testid="dc-confidence-banner"]',
      );
      expect(dcBanner?.textContent).toContain("확인 권장 · 가격 미기재");

      // Click point 0 to edit inline and attempt to enter a phone number (blind-guard must strip!)
      const pt0 = mounted.container.querySelector(
        '[data-testid="dc-inline-point-0"]',
      ) as HTMLElement;
      expect(pt0).not.toBeNull();
      act(() => {
        pt0.click();
      });
      const ptInput = mounted.container.querySelector(
        '[data-testid="dc-inline-point-0-input"]',
      ) as HTMLInputElement;
      expect(ptInput).not.toBeNull();
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype,
          "value",
        )?.set;
        setter?.call(ptInput, "역삼역 도보 3분 코너 문의 010-1234-5678");
        ptInput.dispatchEvent(new Event("input", { bubbles: true }));
      });
      const saveBtn = mounted.container.querySelector(
        '[data-testid="dc-inline-point-0-save-btn"]',
      ) as HTMLButtonElement;
      act(() => {
        saveBtn.click();
      });

      expect(onChangePoint).toHaveBeenCalledTimes(1);
      const committedText = onChangePoint.mock.calls[0]?.[1] as string;
      expect(committedText).not.toContain("010-1234-5678");
      expect(committedText).toContain("역삼역");
    } finally {
      mounted.unmount();
    }
  });

  it("V-P2-04: NewsletterPreviewCard in pre_generation (empty headline) still surfaces < 80% fallback attention banner and enables inline click-to-edit", () => {
    const onChangeHeadline = vi.fn();
    const onUpdateIssue = vi.fn();

    const fallbackIssues = [
      {
        id: "curated-re-1",
        isCuratedFallback: true,
        title: "역세권 중소형 빌딩, 실사용과 안정 임대 찾는 매수자 늘어",
        brief:
          "강남·성수·마포 역세권 중소형 빌딩으로 법인 사옥 겸 안정적 임대 목적의 실수요 매수 문의가 꾸준히 이어지고 있습니다.",
        memoTone: "sky" as const,
        channel: "real_estate",
        sources: ["참고 예시"],
      },
    ];

    const mounted = mountDom(
      <NewsletterPreviewCard
        previewLifecycle="pre_generation"
        activeUnitId={null}
        onFocusEditorUnit={() => {}}
        yearMonthLabel="2026년 12월 4주차"
        issueDate="2026-12-27"
        marketTemp={null}
        headline=""
        brokerName="검증중개사"
        brokerOffice="검증중개법인"
        brokerPhone="02-555-0188"
        cadence="weekly"
        monthlyRegion="gbd"
        monthlyCharts={[]}
        formattedPreviewBriefing=""
        unitIssues={fallbackIssues}
        selectedDeals={[]}
        dealComments={{}}
        isSectionEnabled={() => true}
        editionEntityId="ed-pre-gen-1"
        onInlineChangeHeadline={onChangeHeadline}
        onInlineUpdateIssue={onUpdateIssue}
      />,
    );

    try {
      const banner0 = mounted.container.querySelector(
        '[data-testid="nl-confidence-banner-0"]',
      );
      expect(banner0?.textContent).toContain("확인 권장 · 참고 예시 문구");

      const coverEditable = mounted.container.querySelector(
        '[data-testid="nl-inline-cover-headline"]',
      ) as HTMLElement;
      expect(coverEditable).not.toBeNull();
      act(() => {
        coverEditable.click();
      });
      const coverInput = mounted.container.querySelector(
        '[data-testid="nl-inline-cover-headline-input"]',
      ) as HTMLInputElement;
      expect(coverInput).not.toBeNull();
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype,
          "value",
        )?.set;
        setter?.call(coverInput, "강남 수서 오피스…두 곳 일괄매각 길 열었다");
        coverInput.dispatchEvent(new Event("input", { bubbles: true }));
      });
      act(() => {
        (
          mounted.container.querySelector(
            '[data-testid="nl-inline-cover-headline-save-btn"]',
          ) as HTMLButtonElement
        ).click();
      });
      expect(onChangeHeadline).toHaveBeenCalledWith(
        "강남 수서 오피스…두 곳 일괄매각 길 열었다",
      );

      const cardTitle0 = mounted.container.querySelector(
        '[data-testid="nl-inline-card-title-0"]',
      ) as HTMLElement;
      expect(cardTitle0).not.toBeNull();
    } finally {
      mounted.unmount();
    }
  });
});
