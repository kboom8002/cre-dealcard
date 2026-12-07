// @vitest-environment jsdom
/**
 * @file src/tests/qa/showcase-triad-critique.test.tsx
 * @description v6.0 3인 다면 품평(기획자 2인 + 중개인 1인) 스키마, 카피 블록 1클릭 첨삭,
 *   세션 격리, GET ?mode=sessions 다중 세션 취합 및 중개인 직권 수선(Broker Veto P0) 검증.
 */
import React, { act } from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { NextRequest } from "next/server";

let mockQueryString = "";

vi.mock("next/navigation", () => ({
  usePathname: () => "/qa-showcase",
  useSearchParams: () => new URLSearchParams(mockQueryString),
}));

vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => {
    throw new Error("Offline unit test");
  },
}));

vi.mock("@/lib/auth-guard", () => ({
  requireBroker: vi.fn().mockResolvedValue({ error: "unauthenticated", user: null }),
}));

import fs from "fs";
import path from "path";
import { GET, POST } from "@/app/api/public/qa-workbench/route";
import QaBrokerSignoffPage from "@/app/qa-broker/signoff/page";
import QaShowcasePage from "@/app/qa-showcase/page";
import { BROKER_RUBRIC_6 } from "@/lib/testguide/qa-signoff-fasttrack-data";
import { resolveBrokerCohortSessionIds } from "@/lib/qa/qa-client-auth";
import {
  DEALCARD_SHOWCASE_8,
  IM_SHOWCASE_8,
  NEWSLETTER_SHOWCASE_6,
} from "@/lib/qa/output-showcase-scenarios";
import {
  SHOWCASE_ASPECT_RUBRICS,
  buildTriadComparisonReport,
  extractScenarioCopyBlocks,
  resolveTriadReviewerMap,
  renderTriadSummaryMarkdown,
} from "@/lib/qa/showcase-multi-critique-schema";

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function setNativeTextareaValue(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value"
  )?.set;
  if (setter) {
    setter.call(el, value);
  } else {
    el.value = value;
  }
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("Showcase v6.0 Triad Multi-Aspect Deliverable & Copy Critique", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    mockQueryString = "";
    window.localStorage.clear();
    globalThis.__CRE_QA_WORKBENCH_PINS__ = [];
    globalThis.__CRE_QA_WORKBENCH_SESSIONS__ = new Map();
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
  });

  it("defines 5 distinct critique axes per deliverable category and extracts non-empty copy blocks", () => {
    expect(SHOWCASE_ASPECT_RUBRICS.newsletter).toHaveLength(5);
    expect(SHOWCASE_ASPECT_RUBRICS.dealcard).toHaveLength(5);
    expect(SHOWCASE_ASPECT_RUBRICS.im).toHaveLength(5);

    const allAxisIds = [
      ...SHOWCASE_ASPECT_RUBRICS.newsletter.map((a) => a.id),
      ...SHOWCASE_ASPECT_RUBRICS.dealcard.map((a) => a.id),
      ...SHOWCASE_ASPECT_RUBRICS.im.map((a) => a.id),
    ];
    expect(new Set(allAxisIds).size).toBe(15);

    const nlBlocks = extractScenarioCopyBlocks(NEWSLETTER_SHOWCASE_6[0]);
    const dcBlocks = extractScenarioCopyBlocks(DEALCARD_SHOWCASE_8[0]);
    const imBlocks = extractScenarioCopyBlocks(IM_SHOWCASE_8[0]);

    expect(nlBlocks.length).toBeGreaterThanOrEqual(3);
    expect(dcBlocks.length).toBeGreaterThanOrEqual(3);
    expect(imBlocks.length).toBeGreaterThanOrEqual(3);
    expect(nlBlocks.every((b) => b.text.trim().length > 0)).toBe(true);
    expect(dcBlocks.every((b) => b.text.trim().length > 0)).toBe(true);
    expect(imBlocks.every((b) => b.text.trim().length > 0)).toBe(true);
  });

  it("elevates Broker Veto (score <= 2 or FAIL) to P0 ahead of high planner scores and renders markdown summary", () => {
    const report = buildTriadComparisonReport({
      reviewerNames: {
        planner1: "김기획",
        planner2: "박기획",
        broker: "이대표중개사",
      },
      recordsByReviewer: {
        planner1: {
          "NL-M1": {
            status: "PASS",
            aspectScores: {
              nl_hook: 5,
              nl_tone: 5,
              nl_data_trust: 5,
              nl_deal_bridge: 5,
              nl_visual_ergo: 5,
            },
            updatedAt: "2026-12-06T12:00:00.000Z",
          },
          "DC-01": {
            status: "PASS",
            aspectScores: {
              dc_hook: 5,
              dc_lexicon: 5,
              dc_spec_clarity: 5,
              dc_blind_balance: 5,
              dc_kakao_cta: 5,
            },
            updatedAt: "2026-12-06T12:00:00.000Z",
          },
        },
        planner2: {
          "NL-M1": {
            status: "PASS",
            aspectScores: {
              nl_hook: 5,
              nl_tone: 4,
              nl_data_trust: 5,
              nl_deal_bridge: 5,
              nl_visual_ergo: 5,
            },
            updatedAt: "2026-12-06T12:00:00.000Z",
          },
          "DC-01": {
            status: "PASS",
            aspectScores: {
              dc_hook: 4,
              dc_lexicon: 5,
              dc_spec_clarity: 5,
              dc_blind_balance: 5,
              dc_kakao_cta: 5,
            },
            updatedAt: "2026-12-06T12:00:00.000Z",
          },
        },
        broker: {
          "NL-M1": {
            status: "NEEDS_POLISH",
            aspectScores: {
              nl_hook: 4,
              nl_tone: 2, // Broker Veto trigger (<= 2)
              nl_data_trust: 4,
              nl_deal_bridge: 4,
              nl_visual_ergo: 4,
            },
            updatedAt: "2026-12-06T12:05:00.000Z",
          },
          "DC-01": {
            status: "PASS",
            aspectScores: {
              dc_hook: 5,
              dc_lexicon: 5,
              dc_spec_clarity: 5,
              dc_blind_balance: 5,
              dc_kakao_cta: 5,
            },
            updatedAt: "2026-12-06T12:05:00.000Z",
          },
        },
      },
      pins: [
        {
          id: "pin-test-1",
          sessionId: "qa-output-showcase-broker",
          targetLabel: "NL-M1 · 중개인 오프닝 브리핑 본문",
          caseId: "NL-M1",
          reviewerId: "broker",
          reviewerName: "이대표중개사",
          reasonCategory: "jargon_plain_korean",
          originalText: "스프레드 축소 국면",
          suggestedText: "대출금리와 임대수익률 차이가 줄어드는 시기",
          pinMode: "redpen",
          note: "고객 눈높이 한국어로 순화 필요",
          createdAt: "2026-12-06T12:06:00.000Z",
        },
      ],
    });

    expect(report.countsByTier.P0_BROKER_VETO_OR_FAIL).toBe(1);
    expect(report.countsByTier.PASS_READY).toBe(1);
    expect(report.rows[0].caseId).toBe("NL-M1");
    expect(report.rows[0].brokerVeto).toBe(true);
    expect(report.rows[0].deltaBrokerVsPlanners).toBeLessThan(-1.0);

    const md = renderTriadSummaryMarkdown(report, [
      {
        id: "pin-test-1",
        sessionId: "qa-output-showcase-broker",
        targetLabel: "NL-M1 · 중개인 오프닝 브리핑 본문",
        caseId: "NL-M1",
        reviewerId: "broker",
        reviewerName: "이대표중개사",
        reasonCategory: "jargon_plain_korean",
        originalText: "스프레드 축소 국면",
        suggestedText: "대출금리와 임대수익률 차이가 줄어드는 시기",
        pinMode: "redpen",
        note: "고객 눈높이 한국어로 순화 필요",
        createdAt: "2026-12-06T12:06:00.000Z",
      },
    ]);
    expect(md).toContain("🚨 P0(중개인직권)");
    expect(md).toContain("이대표중개사");
    expect(md).toContain("대출금리와 임대수익률 차이가 줄어드는 시기");
  });

  it("isolates planner1, planner2, and broker sessions in UI + API and aggregates them in Triad Summary Board", async () => {
    mockQueryString = "reviewer=planner1";

    const fetchMock = vi
      .fn()
      .mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        const urlStr = String(input);
        const fullUrl = urlStr.startsWith("http")
          ? urlStr
          : `http://localhost:3000${urlStr}`;
        if (init?.method === "POST") {
          return await POST(
            new NextRequest(fullUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: String(init.body || "{}"),
            })
          );
        }
        return await GET(new NextRequest(fullUrl));
      });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(<QaShowcasePage />);
    });

    // 1) Planner 1 rates NL-D1 hook = 5 and picks copy block to submit Red-Pen
    const hook5Btn = container.querySelector(
      '[data-testid="showcase-aspect-score-nl_hook-5"]'
    ) as HTMLButtonElement;
    expect(hook5Btn).not.toBeNull();
    await act(async () => {
      hook5Btn.click();
    });

    const pickHeadlineBtn = container.querySelector(
      '[data-testid="showcase-copy-pick-NL-D1-headline"]'
    ) as HTMLButtonElement;
    expect(pickHeadlineBtn).not.toBeNull();
    await act(async () => {
      pickHeadlineBtn.click();
    });

    const origInput = container.querySelector(
      '[data-testid="showcase-pin-original-input"]'
    ) as HTMLTextAreaElement;
    expect(origInput.value.length).toBeGreaterThan(3);

    const reasonBtn = container.querySelector(
      '[data-testid="showcase-reason-tag-hook_persuasion_weak"]'
    ) as HTMLButtonElement;
    await act(async () => {
      reasonBtn.click();
    });

    const suggestedInput = container.querySelector(
      '[data-testid="showcase-pin-suggested-input"]'
    ) as HTMLTextAreaElement;
    await act(async () => {
      setNativeTextareaValue(
        suggestedInput,
        "[강남·성수 급매 브리핑] 금리 동결기 주목할 실수익 빌딩 2선"
      );
    });

    const pinSubmitBtn = container.querySelector(
      '[data-testid="showcase-pin-submit-btn"]'
    ) as HTMLButtonElement;
    await act(async () => {
      pinSubmitBtn.click();
    });

    // 2) Switch to Broker tab -> NL-D1 must start clean (unrated) for Broker, then Broker scores nl_tone = 2
    const brokerReviewerTab = container.querySelector(
      '[data-testid="showcase-reviewer-tab-broker"]'
    ) as HTMLButtonElement;
    await act(async () => {
      brokerReviewerTab.click();
    });

    const brokerHook5Btn = container.querySelector(
      '[data-testid="showcase-aspect-score-nl_hook-5"]'
    ) as HTMLButtonElement;
    expect(brokerHook5Btn.getAttribute("aria-pressed")).toBe("false");

    const brokerTone2Btn = container.querySelector(
      '[data-testid="showcase-aspect-score-nl_tone-2"]'
    ) as HTMLButtonElement;
    await act(async () => {
      brokerTone2Btn.click();
    });

    // 3) Open Triad Summary Board -> must aggregate planner1 + broker + redpen pin and flag P0 = 1건
    const openTriadBtn = container.querySelector(
      '[data-testid="showcase-open-triad-summary-btn"]'
    ) as HTMLButtonElement;
    await act(async () => {
      openTriadBtn.click();
    });

    const summaryBoard = container.querySelector(
      '[data-testid="showcase-triad-summary-board"]'
    );
    expect(summaryBoard).not.toBeNull();
    expect(
      container.querySelector('[data-testid="triad-tier-p0-count"]')?.textContent
    ).toBe("1건");
    expect(
      container.querySelector('[data-testid="triad-row-NL-D1"]')?.textContent
    ).toContain("P0 중개인직권");
  });

  it("activates clean Minimalist Broker Mode with cohort isolation (?reviewer=broker&cohort=triad1) and syncs to compact signoff (?compact=1&cohort=triad1)", async () => {
    const triadMap = resolveTriadReviewerMap("triad1");
    const signoffCohort = resolveBrokerCohortSessionIds("triad1");
    expect(triadMap.broker.sessionId).toBe("qa-output-showcase-broker-triad1");
    expect(triadMap.broker.sessionId).toBe(signoffCohort.showcaseSessionId);
    expect(triadMap.planner1.sessionId).toBe("qa-showcase-v6-planner1-triad1");
    expect(triadMap.planner2.sessionId).toBe("qa-showcase-v6-planner2-triad1");

    const fetchMock = vi
      .fn()
      .mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        const urlStr = String(input);
        const fullUrl = urlStr.startsWith("http")
          ? urlStr
          : `http://localhost:3000${urlStr}`;
        if (init?.method === "POST") {
          return await POST(
            new NextRequest(fullUrl, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: String(init.body || "{}"),
            })
          );
        }
        return await GET(new NextRequest(fullUrl));
      });
    vi.stubGlobal("fetch", fetchMock);

    mockQueryString = "reviewer=broker&cohort=triad1";
    await act(async () => {
      root.render(<QaShowcasePage />);
    });

    // Minimal Broker Mode hides dev chrome and 14-question tab/banner while showing compact broker strip
    expect(
      container.querySelector('[data-testid="showcase-minimal-broker-bar"]')
    ).not.toBeNull();
    expect(
      container.querySelector('[data-testid="showcase-minimal-scenario-strip"]')
    ).not.toBeNull();
    expect(
      container.querySelector('[data-testid="showcase-build-stamp-badge"]')
    ).toBeNull();
    expect(
      container.querySelector('[data-testid="showcase-tab-questions"]')
    ).toBeNull();
    expect(
      container.querySelector('[data-testid="showcase-questions-callout"]')
    ).toBeNull();
    expect(
      container.querySelector('[data-testid="showcase-triad-reviewer-bar"]')
    ).toBeNull();

    // Broker clicks PASS on NL-D1 in triad1 cohort
    const passBtn = container.querySelector(
      '[data-testid="showcase-verdict-pass"]'
    ) as HTMLButtonElement;
    expect(passBtn.textContent).toContain("고객에게 바로 발송 가능");
    await act(async () => {
      passBtn.click();
    });

    // Render compact signoff (?compact=1&cohort=triad1) -> must show 1 / 22 synced verdict and clean 6-axis rubric
    mockQueryString = "compact=1&cohort=triad1";
    await act(async () => {
      root.render(<QaBrokerSignoffPage />);
    });

    expect(
      container.querySelector('[data-testid="broker-signoff-compact-root"]')
    ).not.toBeNull();
    expect(
      container.querySelector('[data-testid="broker-verdict-summary-card"]')
        ?.textContent
    ).toContain("1 / 22건 검토됨");
    expect(
      container.querySelector(
        `[data-testid="broker-rubric-${BROKER_RUBRIC_6[0].id}-5"]`
      )
    ).not.toBeNull();

    // Verify /login?switch=1 explicit account switch guard in src/proxy.ts
    const proxySrc = fs.readFileSync(
      path.join(process.cwd(), "src/proxy.ts"),
      "utf8"
    );
    expect(proxySrc).toContain("request.nextUrl.searchParams.get('switch') === '1'");
    expect(proxySrc).toContain("if (isAuthRoute && user && !wantsAccountSwitch)");
  });
});
