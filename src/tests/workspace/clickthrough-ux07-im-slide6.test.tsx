// @vitest-environment jsdom
/**
 * @file src/tests/workspace/clickthrough-ux07-im-slide6.test.tsx
 * @description UX-07 (P1) — 6번째 임대차 발표면에서 합계와 생략 행을 확인하게 한다
 *
 * Acceptance & Cross-cut Coverage:
 *  - C07-1: 390×844, 21px root font, 8 leased rooms (`overflowRows` 8,000만 deposit / 1,240만 monthly rent).
 *           16:9 slide archetype preserved without top/bottom clipping (`justify-start` + outside footer),
 *           unclipped totals + `8호실 전체 합계 · 4호실 표시`, sibling `8호실 모두 보기` button (`min-h-[48px]`,
 *           never nested inside `role="button"`), accessible dialog (`role="dialog"`, `aria-modal="true"`)
 *           showing all 8 masked rows + verified totals + `6 / 9면` badge, and focus restoration to
 *           `im-slide6-view-all-btn` on the exact same slide upon `닫기` or `Escape`.
 *  - C07-2 & X07: 3-row test property (`rent` 13,000만 deposit / 940만 monthly rent).
 *           Editing 3F (`301호`) monthly rent `270 -> 280` updates input & Slide 6 (`4,000/280만`,
 *           `월세 합계 950만 원`, `보증금 합계 13,000만 원`) across preview tab round-trips (`모바일 IM` ↔ `발표자료`),
 *           while keeping save & customer-published revision independent (`published_dirty`, 0 auto-publish).
 *  - C07-3: 1180×820 & 1440×900 viewports with 0, 4, and 5 rows + keyboard (`Enter`, `Space`) & mouse selection.
 *           0 rows -> empty prompt (`im-slide6-empty-notice`), 4 rows -> no duplicate/omission clutter,
 *           5 rows -> `5호실 전체 합계 · 4호실 표시` + `5호실 모두 보기`, integrated/unconfirmed contract
 *           deduplication via `summarizeRentRollContracts`, and `Enter` / `Space` / click focus transfer to editor.
 *  - C07-4 & X04: Modified 3-row draft (`950만 원`) vs preserved pre-publish revision (`940만 원`).
 *           Verifies `resolveExportTarget` edition routing (`draft` vs `published` without overwriting live docId)
 *           and renders real `.pptx` binary ZIP buffers (`MobileImPptxRenderer`) + Single-SSOT 16:9 Vector PDF HTML
 *           (`renderPreparedDeckToVectorHtml`) for both revisions, verifying `950` vs `940`, `13,000` deposit,
 *           exact 3 source rows (0 phantom rows), and 0 private markers (`TEST-PRIVATE-*`, `010-0000-0000`).
 */

import React, { act, useState } from "react";
import { createHash } from "node:crypto";
import JSZip from "jszip";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRoot, type Root } from "react-dom/client";
import ImWorkspacePage from "@/app/(broker)/broker/w/im/page";
import { ImSlideVisualCard } from "@/app/(broker)/broker/w/im/_components/ImSlideVisualCard";
import {
  buildBasicImSlides,
  buildImSyncUnits,
  DEFAULT_IM_AXIOS_HIGHLIGHTS,
  type ImEditorTabKey,
  type ImListItem,
} from "@/app/(broker)/broker/w/im/_components/im-workspace-types";
import { useEditorPreviewSync } from "@/components/workspace/preview-sync/useEditorPreviewSync";
import type { RentRollRowItem } from "@/lib/rent-roll/tsv-parser";
import { summarizeRentRollContracts } from "@/lib/rent-roll/summarize-contracts";
import { extractPureBuildingFacts } from "@/domain/building/im-core/facts";
import { buildBasicImDocument } from "@/domain/building/im-core/basic-im-document";
import { MobileImPptxRenderer, type MobileImPptxInput } from "@/domain/building/mobile-im/pptx/pptx-renderer";
import { renderPreparedDeckToVectorHtml } from "@/domain/building/mobile-im/pdf/basic-im-vector-html";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockReplace = vi.fn();
const mockPush = vi.fn();
let mockSearchParams = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
  usePathname: () => "/broker/w/im",
  useSearchParams: () => mockSearchParams,
}));

const PRIVATE_MARKERS = [
  "TEST-PRIVATE-LOT-123-45",
  "TEST-PRIVATE-SHOP-Q",
  "010-0000-0000",
  "TEST-PRIVATE-MEMO",
] as const;

const FIXTURE_RENT_3_ROWS: RentRollRowItem[] = [
  {
    id: "U1",
    floor: "1F",
    unit: "101호",
    use: "카페",
    tenantName: "TEST-PRIVATE-SHOP-Q",
    status: "occupied",
    depositManwon: 5000,
    monthlyRentManwon: 380,
    maintenanceManwon: 0,
    contractGroup: "K0",
    leaseExpiry: "2027-05",
  },
  {
    id: "U2",
    floor: "2F",
    unit: "201호",
    use: "의원",
    tenantName: "TEST-PRIVATE-SHOP-Q",
    status: "occupied",
    depositManwon: 4000,
    monthlyRentManwon: 290,
    maintenanceManwon: 0,
    contractGroup: "K1",
    leaseExpiry: "2027-11",
  },
  {
    id: "U3",
    floor: "3F",
    unit: "301호",
    use: "오피스",
    tenantName: "TEST-PRIVATE-SHOP-Q",
    status: "occupied",
    depositManwon: 4000,
    monthlyRentManwon: 270,
    maintenanceManwon: 0,
    contractGroup: "K2",
    leaseExpiry: "2028-02",
  },
];

const FIXTURE_OVERFLOW_8_ROWS: RentRollRowItem[] = [
  { id: "H1", floor: "1F", unit: "101호", use: "근린생활시설", tenantName: "TEST-PRIVATE-SHOP-Q", status: "occupied", depositManwon: 1000, monthlyRentManwon: 120, maintenanceManwon: 0, leaseExpiry: "" },
  { id: "H2", floor: "2F", unit: "201호", use: "근린생활시설", tenantName: "TEST-PRIVATE-SHOP-Q", status: "occupied", depositManwon: 1000, monthlyRentManwon: 130, maintenanceManwon: 0, leaseExpiry: "" },
  { id: "H3", floor: "3F", unit: "301호", use: "업무시설", tenantName: "TEST-PRIVATE-SHOP-Q", status: "occupied", depositManwon: 1000, monthlyRentManwon: 140, maintenanceManwon: 0, leaseExpiry: "" },
  { id: "H4", floor: "4F", unit: "401호", use: "업무시설", tenantName: "TEST-PRIVATE-SHOP-Q", status: "occupied", depositManwon: 1000, monthlyRentManwon: 150, maintenanceManwon: 0, leaseExpiry: "" },
  { id: "H5", floor: "5F", unit: "501호", use: "업무시설", tenantName: "TEST-PRIVATE-SHOP-Q", status: "occupied", depositManwon: 1000, monthlyRentManwon: 160, maintenanceManwon: 0, leaseExpiry: "" },
  { id: "H6", floor: "6F", unit: "601호", use: "업무시설", tenantName: "TEST-PRIVATE-SHOP-Q", status: "occupied", depositManwon: 1000, monthlyRentManwon: 170, maintenanceManwon: 0, leaseExpiry: "" },
  { id: "H7", floor: "7F", unit: "701호", use: "업무시설", tenantName: "TEST-PRIVATE-SHOP-Q", status: "occupied", depositManwon: 1000, monthlyRentManwon: 180, maintenanceManwon: 0, leaseExpiry: "" },
  { id: "H8", floor: "8F", unit: "801호", use: "업무시설", tenantName: "TEST-PRIVATE-SHOP-Q", status: "occupied", depositManwon: 1000, monthlyRentManwon: 190, maintenanceManwon: 0, leaseExpiry: "" },
];

function setViewportAndRootFont(width: number, height: number, rootFontPx: number) {
  Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: width });
  Object.defineProperty(window, "innerHeight", { writable: true, configurable: true, value: height });
  document.documentElement.style.fontSize = `${rootFontPx}px`;
  window.dispatchEvent(new Event("resize"));
}

function setNativeInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
  descriptor?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function buildSlide6Summary(rows: RentRollRowItem[], totalSlides = 9) {
  const summary = summarizeRentRollContracts(rows);
  const slides = buildBasicImSlides({
    cleanCoverTitle: "가상 강변빌딩",
    address: "서울특별시 마포구 동교동 TEST-PRIVATE-LOT-123-45",
    askingPriceManwon: 750_000,
    postureKoreanLabel: "임대수익용",
    axiosHighlights: DEFAULT_IM_AXIOS_HIGHLIGHTS,
    calculatedYield: 1.56,
    gfaSqm: "1088.6",
    completionDate: "2019-05-10",
    rentRollLength: rows.length,
    landAreaSqm: "340.0",
    zoning: "제2종일반주거지역",
    totalDepositManwon: summary.totalDepositManwon,
    totalRentManwon: summary.totalMonthlyRentManwon,
    photoEntries: [],
    handoverNote: "명도 일정 협의 가능",
    brokerageName: "가상중개법인",
    brokerName: "김시험",
    brokerPhone: "02-000-0000",
    disclosurePolicy: { hideAddressDetail: true, hideTenantNames: true },
  });
  const slide6 = slides.find((s) => s.id === "06")!;
  return {
    slide6,
    totalSlides,
    contractSummary: summary,
  };
}

async function extractPptxSlideTexts(buffer: Buffer): Promise<{
  sha256: string;
  slides: Array<{ name: string; text: string }>;
  allText: string;
}> {
  const sha256 = createHash("sha256").update(buffer).digest("hex");
  const zip = await JSZip.loadAsync(buffer);
  const slideNames = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => {
      const na = Number(a.match(/slide(\d+)\.xml/)?.[1] || 0);
      const nb = Number(b.match(/slide(\d+)\.xml/)?.[1] || 0);
      return na - nb;
    });

  const slides: Array<{ name: string; text: string }> = [];
  for (const name of slideNames) {
    const xml = await zip.files[name].async("string");
    const runs = Array.from(xml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)).map((m) =>
      m[1]
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
    );
    slides.push({ name, text: runs.join(" ") });
  }
  return {
    sha256,
    slides,
    allText: slides.map((s) => s.text).join("\n"),
  };
}

describe("UX-07 (P1): Slide 6 Rent-Roll Totals, Omitted-Row Full Table Modal, and Draft/Published Export Parity", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    mockReplace.mockReset();
    mockPush.mockReset();
    mockSearchParams = new URLSearchParams();
    Element.prototype.scrollIntoView = vi.fn();
    window.scrollTo = vi.fn();
    setViewportAndRootFont(1440, 900, 17);
  });

  afterEach(() => {
    cleanup();
    document.documentElement.style.fontSize = "";
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("C07-1: at 390×844 & 21px with 8 rooms, renders unclipped deposit/rent totals + '8호실 전체 합계 · 4호실 표시' outside aspect-video, opens 8-row modal via sibling button, and restores focus to '6 / 9면' on close & Escape", () => {
    setViewportAndRootFont(390, 844, 21);

    const onFocusUnit = vi.fn();
    const { slide6, contractSummary } = buildSlide6Summary(FIXTURE_OVERFLOW_8_ROWS, 9);
    expect(contractSummary.totalDepositManwon).toBe(8000);
    expect(contractSummary.totalMonthlyRentManwon).toBe(1240);

    render(
      <ImSlideVisualCard
        slide={slide6}
        totalSlides={9}
        onFocusUnit={onFocusUnit}
        postureKoreanLabel="임대수익용"
        axiosHighlights={DEFAULT_IM_AXIOS_HIGHLIGHTS}
        rentRoll={FIXTURE_OVERFLOW_8_ROWS}
        photoEntries={[]}
        zoning="제2종일반주거지역"
        gfaSqm="1088.6"
        totalRentManwon={contractSummary.totalMonthlyRentManwon}
        brokerageName="가상중개법인"
        disclosurePolicy={{ hideAddressDetail: true, hideTenantNames: true }}
      />
    );

    const cardWrapper = screen.getByTestId("im-slide6-card");
    const slideFrame = screen.getByTestId("im-slide-preview-06");
    const summaryFooter = screen.getByTestId("im-slide6-summary-footer");
    const totalsReadout = screen.getByTestId("im-slide6-totals-readout");
    const omissionSummary = screen.getByTestId("im-slide6-omission-summary");
    const viewAllBtn = screen.getByTestId("im-slide6-view-all-btn");

    // 1. 16:9 presentation archetype preserved, top-aligned (`justify-start`, NOT `justify-center`)
    expect(slideFrame.className).toContain("aspect-video");
    expect(slideFrame.textContent).toContain("6 / 9면");
    expect(slideFrame.textContent).toContain("층별 임대차 현황");
    const bodyEl = screen.getByTestId("im-slide6-rows-preview").parentElement!;
    expect(bodyEl.className).toContain("justify-start");
    expect(bodyEl.className).not.toContain("justify-center");

    // Only 4 rows shown inside the 16:9 miniature so 111px height never clips
    expect(screen.queryByTestId("im-slide6-preview-row-0")).not.toBeNull();
    expect(screen.queryByTestId("im-slide6-preview-row-3")).not.toBeNull();
    expect(screen.queryByTestId("im-slide6-preview-row-4")).toBeNull();

    // 2. Unclipped footer sits OUTSIDE the aspect-video `overflow-hidden` box and OUTSIDE `role="button"`
    expect(slideFrame.contains(summaryFooter)).toBe(false);
    expect(cardWrapper.contains(slideFrame)).toBe(true);
    expect(cardWrapper.contains(summaryFooter)).toBe(true);
    expect(viewAllBtn.closest('[role="button"]')).toBeNull();
    expect(viewAllBtn.className).toContain("min-h-[48px]");

    // 3. Totals, omission count, and CTA copy match UX-07 spec; screen-reader duplicate inner metric is aria-hidden
    expect(totalsReadout.textContent).toContain("보증금 합계 8,000만 원");
    expect(totalsReadout.textContent).toContain("월세 합계 1,240만 원");
    expect(omissionSummary.textContent).toBe("8호실 전체 합계 · 4호실 표시");
    expect(viewAllBtn.textContent).toBe("8호실 모두 보기");
    const innerMetricSpan = Array.from(slideFrame.querySelectorAll("span")).find((s) =>
      s.textContent?.includes("월 임대수익")
    );
    expect(innerMetricSpan?.getAttribute("aria-hidden")).toBe("true");

    // 4. Blind tenant disclosure masking holds on card
    for (const marker of PRIVATE_MARKERS) {
      expect(cardWrapper.textContent).not.toContain(marker);
    }

    // 5. Clicking '8호실 모두 보기' opens accessible dialog WITHOUT triggering click-to-edit (`onFocusUnit`)
    viewAllBtn.focus();
    expect(document.activeElement).toBe(viewAllBtn);
    fireEvent.click(viewAllBtn);
    expect(onFocusUnit).not.toHaveBeenCalled();

    const modal = screen.getByTestId("im-slide6-full-table-modal");
    expect(modal.getAttribute("role")).toBe("dialog");
    expect(modal.getAttribute("aria-modal")).toBe("true");
    expect(screen.getByTestId("im-slide6-modal-slide-indicator").textContent).toBe("6 / 9면");

    const closeBtn = screen.getByTestId("im-slide6-modal-close-btn");
    expect(document.activeElement).toBe(closeBtn);

    // Verify all 8 rows (101호..801호, 120만..190만) and verified totals (8,000만 / 1,240만), 0 private markers
    for (let idx = 0; idx < 8; idx += 1) {
      const rowEl = screen.getByTestId(`im-slide6-modal-row-${idx}`);
      expect(rowEl.textContent).toContain(`${idx + 1}F · ${idx + 1}01호`);
      expect(rowEl.textContent).toContain("1,000만 원");
      expect(rowEl.textContent).toContain(`${120 + idx * 10}만 원`);
      for (const marker of PRIVATE_MARKERS) {
        expect(rowEl.textContent).not.toContain(marker);
      }
    }
    const tfoot = screen.getByTestId("im-slide6-modal-tfoot");
    expect(tfoot.textContent).toContain("전체 8호실 합계");
    expect(tfoot.textContent).toContain("8,000만 원");
    expect(tfoot.textContent).toContain("1,240만 원");

    // 6. Close via '닫기' button -> restores focus to `im-slide6-view-all-btn` on the exact same `6 / 9면` slide
    fireEvent.click(closeBtn);
    expect(screen.queryByTestId("im-slide6-full-table-modal")).toBeNull();
    expect(document.activeElement).toBe(viewAllBtn);
    expect(screen.getByTestId("im-slide-preview-06").textContent).toContain("6 / 9면");

    // 7. Re-open and close via `Escape` key -> focus returns to `im-slide6-view-all-btn` without triggering editor jump
    fireEvent.click(viewAllBtn);
    expect(screen.getByTestId("im-slide6-full-table-modal")).not.toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("im-slide6-full-table-modal")).toBeNull();
    expect(document.activeElement).toBe(viewAllBtn);
    expect(onFocusUnit).not.toHaveBeenCalled();
  });

  it("C07-2 & C07-4 (Workspace UI): editing 3F monthly rent 270 -> 280 updates Slide 6 (3F 280만, 월세 950만 원, 보증금 13,000만 원) across preview tab round-trips while keeping save/customer-published state independent and routing published vs draft exports separately", async () => {
    setViewportAndRootFont(1440, 900, 19);

    const PUBLISHED_BLD_UUID = "11111111-2222-4333-8444-555555555555";
    const PUBLISHED_DOC_ID = "aaaa1111-2222-4333-8444-555555555555";
    const DRAFT_DOC_ID = "bbbb1111-2222-4333-8444-555555555555";

    mockSearchParams = new URLSearchParams(`buildingId=${PUBLISHED_BLD_UUID}`);

    const initialPublishedItem: ImListItem = {
      id: "im-A",
      buildingId: PUBLISHED_BLD_UUID,
      documentId: PUBLISHED_DOC_ID,
      title: "가상 강변빌딩",
      address: "서울특별시 마포구 동교동 123-45",
      investmentPosture: "core_income",
      askingPriceManwon: 750_000,
      grossYieldPct: 1.53,
      status: "published",
      versionLabel: "v1 공개 중 ★",
      updatedAt: "2026-12-15T01:00:00.000Z",
      updatedAtIso: "2026-12-15T01:00:00.000Z",
      gfaSqm: "1088.6",
      landAreaSqm: "340.0",
      zoning: "제2종일반주거지역",
      completionDate: "2019-05-10",
      handoverNote: "명도 일정 협의 가능",
      axiosHighlights: [
        {
          id: "hl-1",
          headline: "동교동 코너 상권 · 전 층 우량 임차 운영",
          brief: "지하철 주동선 인접 코너 입지",
          tone: "amber",
        },
        {
          id: "hl-2",
          headline: "안정적인 보증금·임대료 현금흐름 확보",
          brief: "장기 임차 구성으로 공실 위험 낮음",
          tone: "sky",
        },
        {
          id: "hl-3",
          headline: "반듯한 코너 대지 · 중장기 가치 상승 여력",
          brief: "업종 재구성 여력 우수",
          tone: "mint",
        },
      ],
      rentRoll: FIXTURE_RENT_3_ROWS.map((r) => ({ ...r })),
      publishedBaseline: {
        title: "가상 강변빌딩",
        askingPriceManwon: 750_000,
        totalRentManwon: 940,
        grossYieldPct: 1.53,
        rentRollCount: 3,
        photoCount: 0,
      },
      isDirty: false,
      hasUnpublishedEdits: false,
      isSample: false,
    };

    const quickGenerateCalls: Array<Record<string, unknown>> = [];
    const pptxDownloadUrls: string[] = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method || "GET").toUpperCase();

      if (url.includes("/api/broker/workspace/summary") && method === "GET") {
        return new Response(
          JSON.stringify({
            ok: true,
            viewerUserId: "broker-a-test",
            ims: [initialPublishedItem],
            dealcards: [],
            brokerProfile: {
              displayName: "김시험",
              companyName: "가상중개법인",
              phone: "02-000-0000",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/api/broker/workspace/summary") && method === "PATCH") {
        return new Response(
          JSON.stringify({ ok: true, persisted: true, updatedAt: "2026-12-15T02:00:00.000Z" }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("/api/broker/im-lite/quick-generate") && method === "POST") {
        const parsed = JSON.parse(String(init?.body || "{}"));
        quickGenerateCalls.push(parsed);
        return new Response(
          JSON.stringify({
            ok: true,
            buildingId: PUBLISHED_BLD_UUID,
            documentId: DRAFT_DOC_ID,
            publishStatus: parsed.publishStatus || "draft",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes(`/api/public/im-lite/${PUBLISHED_BLD_UUID}/pptx`)) {
        pptxDownloadUrls.push(url);
        return new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), {
          status: 200,
          headers: {
            "Content-Type":
              "application/vnd.openxmlformats-officedocument.presentationml.presentation",
          },
        });
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    if (typeof URL.createObjectURL !== "function") {
      URL.createObjectURL = vi.fn(() => "blob:test-pptx");
    } else {
      vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test-pptx");
    }
    if (typeof URL.revokeObjectURL !== "function") {
      URL.revokeObjectURL = vi.fn();
    } else {
      vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root: Root = createRoot(container);

    await act(async () => {
      root.render(<ImWorkspacePage />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Initially clean published state (940만 원)
    const causalityBefore = container.querySelector('[data-testid="preview-causality-bar"]');
    expect(causalityBefore?.getAttribute("data-lifecycle")).toBe("published_clean");

    // Open Step 2 (임대현황) tab in editor
    const rentRollStepBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("임대현황")
    )!;
    await act(async () => {
      rentRollStepBtn.click();
    });

    // Find 3F (row index 2, 301호) monthly rent input (currently 270) and edit to 280
    const rentInputRow2 = container.querySelector(
      'input[data-rr-cell="2:monthlyRentManwon"]'
    ) as HTMLInputElement;
    expect(rentInputRow2).not.toBeNull();
    expect(rentInputRow2.value.replace(/,/g, "")).toBe("270");

    await act(async () => {
      setNativeInputValue(rentInputRow2, "280");
    });
    expect(rentInputRow2.value.replace(/,/g, "")).toBe("280");

    // Customer-published revision stays independent (`published_dirty`, 0 auto-publish calls)
    const causalityAfterEdit = container.querySelector('[data-testid="preview-causality-bar"]');
    expect(causalityAfterEdit?.getAttribute("data-lifecycle")).toBe("published_dirty");
    expect(quickGenerateCalls).toHaveLength(0);

    // Round-trip preview tabs: 모바일 IM -> 발표자료 -> 모바일 IM -> 발표자료
    const pptxTabBtn = container.querySelector('[data-testid="im-preview-tab-pptx"]') as HTMLButtonElement;
    const mobileTabBtn = container.querySelector('[data-testid="im-preview-tab-mobile"]') as HTMLButtonElement;
    expect(pptxTabBtn).not.toBeNull();
    expect(mobileTabBtn).not.toBeNull();

    await act(async () => {
      pptxTabBtn.click();
    });
    await act(async () => {
      mobileTabBtn.click();
    });
    await act(async () => {
      pptxTabBtn.click();
    });

    // Verify input & Slide 6 match: 3F 280만, 월세 950만 원, 보증금 13,000만 원 (1억 3,000만 원), 0 omission clutter
    expect(rentInputRow2.value.replace(/,/g, "")).toBe("280");
    const slide6Card = container.querySelector('[data-testid="im-slide6-card"]') as HTMLElement;
    expect(slide6Card).not.toBeNull();
    expect(slide6Card.textContent).toContain("3F");
    expect(slide6Card.textContent).toContain("4,000/280만");
    expect(slide6Card.textContent).toContain("월세 합계 950만 원");
    expect(slide6Card.textContent).toContain("보증금 합계 13,000만 원 (1억 3,000만 원)");
    expect(container.querySelector('[data-testid="im-slide6-omission-summary"]')).toBeNull();
    expect(container.querySelector('[data-testid="im-slide6-view-all-btn"]')).toBeNull();

    // Switch to Step 4 (사진·발행) and verify export scope independence (`published` vs `draft`)
    const mediaPublishBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("사진")
    )!;
    await act(async () => {
      mediaPublishBtn.click();
    });

    const scopePublishedBtn = container.querySelector(
      '[data-testid="im-export-scope-published-btn"]'
    ) as HTMLButtonElement;
    const scopeDraftBtn = container.querySelector(
      '[data-testid="im-export-scope-draft-btn"]'
    ) as HTMLButtonElement;
    const downloadPptxBtn = container.querySelector(
      '[data-testid="im-download-pptx-btn"]'
    ) as HTMLButtonElement;
    expect(scopePublishedBtn).not.toBeNull();
    expect(scopeDraftBtn).not.toBeNull();
    expect(downloadPptxBtn).not.toBeNull();

    // 1) Select preserved customer-published edition (`940만 원`) -> downloads PUBLISHED_DOC_ID with 0 quick-generate calls
    await act(async () => {
      scopePublishedBtn.click();
    });
    await act(async () => {
      downloadPptxBtn.click();
      await Promise.resolve();
    });
    expect(quickGenerateCalls).toHaveLength(0);
    expect(pptxDownloadUrls[0]).toContain(`doc=${PUBLISHED_DOC_ID}`);

    // 2) Select modified draft edition (`950만 원`) -> provisions draft with `preservePublishedSnapshot: true` and downloads DRAFT_DOC_ID
    await act(async () => {
      scopeDraftBtn.click();
    });
    await act(async () => {
      downloadPptxBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(quickGenerateCalls).toHaveLength(1);
    expect(quickGenerateCalls[0]?.preservePublishedSnapshot).toBe(true);
    expect(quickGenerateCalls[0]?.publishStatus).toBe("draft");
    expect(pptxDownloadUrls[1]).toContain(`doc=${DRAFT_DOC_ID}`);

    // 3) Re-selecting preserved published edition STILL points to PUBLISHED_DOC_ID (live docId never overwritten!)
    await act(async () => {
      scopePublishedBtn.click();
    });
    await act(async () => {
      downloadPptxBtn.click();
      await Promise.resolve();
    });
    expect(pptxDownloadUrls[2]).toContain(`doc=${PUBLISHED_DOC_ID}`);

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("C07-3: at 1180px & 1440px, handles 0 rows (empty prompt), 4 rows (no duplicate/omission clutter), 5 rows (full 5-room sum + integrated deduplication), and moves focus to editor via Mouse, Enter, and Space", () => {
    function Slide6SyncHarness({ rows }: { rows: RentRollRowItem[] }) {
      const [activeTab, setActiveTab] = useState<ImEditorTabKey>("specs");
      const units = buildImSyncUnits({
        askingPriceManwon: 750_000,
        onOpenBrokerSection: () => {},
      });
      const { activeUnitId, focusEditorUnit } = useEditorPreviewSync({
        units,
        onSelectTab: setActiveTab,
      });
      const { slide6, contractSummary } = buildSlide6Summary(rows, 9);

      return (
        <div>
          <span data-testid="harness-active-tab">{activeTab}</span>
          <ImSlideVisualCard
            slide={slide6}
            totalSlides={9}
            activeUnitId={activeUnitId}
            onFocusUnit={focusEditorUnit}
            postureKoreanLabel="임대수익용"
            axiosHighlights={DEFAULT_IM_AXIOS_HIGHLIGHTS}
            rentRoll={rows}
            photoEntries={[]}
            zoning="제2종일반주거지역"
            gfaSqm="1088.6"
            totalRentManwon={contractSummary.totalMonthlyRentManwon}
            brokerageName="가상중개법인"
            disclosurePolicy={{ hideAddressDetail: true, hideTenantNames: true }}
          />
          <div
            data-testid="rent-roll-grid"
            className={activeTab === "rentroll" ? "block" : "hidden"}
          >
            <input
              data-rr-cell="0:floor"
              data-testid="target-rentroll-first-cell"
              defaultValue={rows[0]?.floor || ""}
            />
          </div>
        </div>
      );
    }

    for (const [vw, vh] of [
      [1180, 820],
      [1440, 900],
    ] as const) {
      setViewportAndRootFont(vw, vh, 17);

      // 1) 0 rows -> empty prompt, no summary footer, Enter jumps to editor
      const { rerender, unmount } = render(<Slide6SyncHarness rows={[]} />);
      expect(screen.getByTestId("im-slide6-empty-notice").textContent).toContain(
        "등록된 임대 호실이 없습니다"
      );
      expect(screen.queryByTestId("im-slide6-summary-footer")).toBeNull();
      expect(screen.queryByTestId("im-slide6-omission-summary")).toBeNull();
      expect(screen.queryByTestId("im-slide6-view-all-btn")).toBeNull();

      const slide0Rows = screen.getByTestId("im-slide-preview-06");
      fireEvent.keyDown(slide0Rows, { key: "Enter" });
      expect(screen.getByTestId("harness-active-tab").textContent).toBe("rentroll");
      expect(document.activeElement).toBe(screen.getByTestId("target-rentroll-first-cell"));

      // 2) 4 rows -> all 4 rows shown, totals shown once, ZERO duplicate/omission notice, Space jumps to editor
      const fourRows = FIXTURE_OVERFLOW_8_ROWS.slice(0, 4); // 4 * 1000 = 4,000만 / 120+130+140+150 = 540만
      rerender(<Slide6SyncHarness rows={fourRows} />);
      expect(screen.queryByTestId("im-slide6-empty-notice")).toBeNull();
      expect(screen.queryByTestId("im-slide6-preview-row-3")).not.toBeNull();
      expect(screen.getByTestId("im-slide6-totals-readout").textContent).toContain(
        "보증금 합계 4,000만 원"
      );
      expect(screen.getByTestId("im-slide6-totals-readout").textContent).toContain(
        "월세 합계 540만 원"
      );
      expect(screen.queryByTestId("im-slide6-omission-summary")).toBeNull();
      expect(screen.queryByTestId("im-slide6-view-all-btn")).toBeNull();
      expect(screen.getByTestId("im-slide6-card").textContent).not.toContain("전체 합계");
      expect(screen.getByTestId("im-slide6-card").textContent).not.toContain("+ 외");

      (document.activeElement as HTMLElement | null)?.blur?.();
      fireEvent.keyDown(screen.getByTestId("im-slide-preview-06"), { key: " " });
      expect(document.activeElement).toBe(screen.getByTestId("target-rentroll-first-cell"));

      // 3) 5 rows -> 4 displayed + '5호실 전체 합계 · 4호실 표시' + '5호실 모두 보기' + Mouse click jumps to editor
      const fiveRows = FIXTURE_OVERFLOW_8_ROWS.slice(0, 5); // 5 * 1000 = 5,000만 / 540 + 160 = 700만
      rerender(<Slide6SyncHarness rows={fiveRows} />);
      expect(screen.getByTestId("im-slide6-omission-summary").textContent).toBe(
        "5호실 전체 합계 · 4호실 표시"
      );
      expect(screen.getByTestId("im-slide6-view-all-btn").textContent).toBe("5호실 모두 보기");
      expect(screen.getByTestId("im-slide6-totals-readout").textContent).toContain(
        "보증금 합계 5,000만 원"
      );
      expect(screen.getByTestId("im-slide6-totals-readout").textContent).toContain(
        "월세 합계 700만 원"
      );

      (document.activeElement as HTMLElement | null)?.blur?.();
      fireEvent.click(screen.getByTestId("im-slide-preview-06"));
      expect(document.activeElement).toBe(screen.getByTestId("target-rentroll-first-cell"));

      // 4) Integrated contract (`merged_contract`) + `unconfirmed` row never double-count in Slide 6 totals
      const integratedFiveRows: RentRollRowItem[] = [
        { id: "M1", floor: "B1", unit: "B101호", use: "스튜디오", status: "occupied", contractGroup: "GRP-B", depositManwon: 5000, monthlyRentManwon: 400, maintenanceManwon: 0, leaseExpiry: "" },
        { id: "M2", floor: "B2", unit: "B201호", use: "창고", status: "merged_contract", contractGroup: "GRP-B", parentContractId: "M1", depositManwon: 5000, monthlyRentManwon: 400, maintenanceManwon: 0, leaseExpiry: "" },
        { id: "M3", floor: "1F", unit: "101호", use: "카페", status: "occupied", depositManwon: 5000, monthlyRentManwon: 380, maintenanceManwon: 0, leaseExpiry: "" },
        { id: "M4", floor: "2F", unit: "201호", use: "의원", status: "occupied", depositManwon: 4000, monthlyRentManwon: 290, maintenanceManwon: 0, leaseExpiry: "" },
        { id: "M5", floor: "3F", unit: "301호", use: "미확인", status: "unconfirmed", depositManwon: 9999, monthlyRentManwon: 999, maintenanceManwon: 0, leaseExpiry: "" },
      ];
      rerender(<Slide6SyncHarness rows={integratedFiveRows} />);
      // Expected sum: M1 (5000/400) + M3 (5000/380) + M4 (4000/290) = 14,000만 deposit, 1,070만 monthly rent
      const integratedTotals = screen.getByTestId("im-slide6-totals-readout").textContent || "";
      expect(integratedTotals).toContain("14,000만 원");
      expect(integratedTotals).toContain("1,070만 원");
      expect(screen.getByTestId("im-slide6-summary-footer").textContent).toContain(
        "미확인 1호실 제외"
      );

      unmount();
    }
  });

  it("C07-4 & X04 (Artifact Parity): renders real PPTX binaries and Vector PDF HTML for preserved published (940만 원) vs modified draft (950만 원) with exact 3 rows, 0 phantom rows, and 0 private markers", async () => {
    const draft3Rows: RentRollRowItem[] = FIXTURE_RENT_3_ROWS.map((r) =>
      r.id === "U3" ? { ...r, monthlyRentManwon: 280 } : { ...r }
    );

    function buildRevisionPptxInput(
      revisionTag: "published" | "draft",
      rows: RentRollRowItem[]
    ): { pptxInput: MobileImPptxInput; summary: ReturnType<typeof summarizeRentRollContracts>; basicDoc: ReturnType<typeof buildBasicImDocument> } {
      const summary = summarizeRentRollContracts(rows);
      const areaPerFloor = 362.8;
      const mappedFloorLeases = rows.map((r) => ({
        floor: r.floor,
        unit_label: r.unit,
        tenant_type: r.use,
        tenant_name: r.tenantName, // contains TEST-PRIVATE-SHOP-Q to prove blind disclosure strips it!
        area_sqm: areaPerFloor,
        deposit_manwon: r.depositManwon,
        rent_manwon: r.monthlyRentManwon,
        mgmt_fee_manwon: 0,
        lease_state: "임대중",
        is_vacant: false,
      }));

      const facts = extractPureBuildingFacts({
        building_name: "가상 강변빌딩",
        address: "서울특별시 마포구 동교동",
        asking_price_manwon: 750_000,
        land_area_sqm: 340,
        gross_floor_area_sqm: 1088.4,
        total_gross_area_sqm: 1088.4,
        zoning: "제2종일반주거지역",
        floors_above: 3,
        floors_below: 0,
        building_coverage_ratio_pct: 58.2,
        floor_area_ratio_pct: 198.5,
        parking_spaces: 6,
        elevators: 1,
        completion_date: "2019-05-10",
        monthly_rent_total_manwon: summary.totalMonthlyRentManwon,
        deposit_total_manwon: summary.totalDepositManwon,
        rent_roll: mappedFloorLeases,
        points: [
          "동교동 주동선 코너 근린생활 빌딩",
          `전 층 임대 운영 중 · 월 임대수익 ${summary.totalMonthlyRentManwon.toLocaleString("ko-KR")}만 원`,
          "제2종일반주거지역 반듯한 대지 형상",
        ],
        photos: [],
        comps: [],
        brokerOffice: {
          name: "가상중개법인",
          representative: "김시험",
          registrationNo: "11440-2026-00001",
          phone: "02-000-0000",
          address: "서울특별시 마포구 동교동",
        },
      });
      const basicDoc = buildBasicImDocument(facts);

      const pptxInput: MobileImPptxInput = {
        buildingId: `bld-ux07-${revisionTag}`,
        preset: "credeal_basic",
        posture: "income",
        doc: {
          title: "마포구 동교동 가상 강변빌딩",
          body: {
            coordinates: { lat: 37.5569, lng: 126.9239 },
            disclosurePolicy: { hideAddressDetail: true, hideTenantNames: true },
            disclosure_policy: { hideAddressDetail: true, hideTenantNames: true },
            rent_roll: mappedFloorLeases,
            floor_leases: mappedFloorLeases,
            ssot_summary: {
              building_name: "가상 강변빌딩",
              address: "서울특별시 마포구 동교동 123-45 TEST-PRIVATE-LOT-123-45",
              road_address: "서울특별시 마포구 동교로 123 TEST-PRIVATE-LOT-123-45",
              jibun_address: "서울특별시 마포구 동교동 123-45 TEST-PRIVATE-LOT-123-45",
              private_memo: "TEST-PRIVATE-MEMO · 소유주 010-0000-0000",
              asking_price_manwon: 750_000,
              asking_price_krw: 7_500_000_000,
              monthly_rent_manwon: summary.totalMonthlyRentManwon,
              monthly_rent_total_manwon: summary.totalMonthlyRentManwon,
              monthly_rent_total_krw: summary.totalMonthlyRentManwon * 10_000,
              deposit_manwon: summary.totalDepositManwon,
              total_deposit_manwon: summary.totalDepositManwon,
              deposit_total_krw: summary.totalDepositManwon * 10_000,
              land_area_sqm: 340,
              total_gross_area_sqm: 1088.4,
              completion_year: 2019,
              zoning: "제2종일반주거지역",
              floors_above: 3,
              floors_below: 0,
              parking_count: 6,
              elevator_count: 1,
              bcr_pct: 58.2,
              far_pct: 198.5,
              main_purpose: "근린생활시설",
              disclosure_policy: { hideAddressDetail: true, hideTenantNames: true },
            },
          },
          sections: [],
        },
        broker: {
          display_name: "김시험",
          representative_name: "김시험",
          company_name: "가상중개법인",
          phone: "02-000-0000",
          registration_no: "11440-2026-00001",
          office_address: "서울특별시 마포구 양화로 100",
        },
      };

      return { pptxInput, summary, basicDoc };
    }

    const pubRev = buildRevisionPptxInput("published", FIXTURE_RENT_3_ROWS);
    const draftRev = buildRevisionPptxInput("draft", draft3Rows);

    // 1. Domain BasicImDocument SSOT verification
    expect(pubRev.summary.totalMonthlyRentManwon).toBe(940);
    expect(pubRev.summary.totalDepositManwon).toBe(13000);
    expect(draftRev.summary.totalMonthlyRentManwon).toBe(950);
    expect(draftRev.summary.totalDepositManwon).toBe(13000);
    expect(pubRev.basicDoc.facts.rent.monthlyRentTotalManwon).toBe(940);
    expect(pubRev.basicDoc.facts.rent.depositTotalManwon).toBe(13000);
    expect(draftRev.basicDoc.facts.rent.monthlyRentTotalManwon).toBe(950);
    expect(draftRev.basicDoc.facts.rent.depositTotalManwon).toBe(13000);

    const pubDocRentSection = pubRev.basicDoc.sections.find((s) => s.sectionType === "rentroll");
    const draftDocRentSection = draftRev.basicDoc.sections.find((s) => s.sectionType === "rentroll");
    expect(pubDocRentSection?.data.rows).toHaveLength(3);
    expect(draftDocRentSection?.data.rows).toHaveLength(3);
    expect(pubDocRentSection?.data.monthlyRentTotalManwon).toBe(940);
    expect(draftDocRentSection?.data.monthlyRentTotalManwon).toBe(950);

    // 2. Real PPTX binary generation + XML slide extraction for BOTH revisions
    const renderer = new MobileImPptxRenderer();
    const [pubPptxRes, draftPptxRes] = await Promise.all([
      renderer.render(pubRev.pptxInput),
      renderer.render(draftRev.pptxInput),
    ]);
    const [pubPptxExtracted, draftPptxExtracted] = await Promise.all([
      extractPptxSlideTexts(pubPptxRes.buffer),
      extractPptxSlideTexts(draftPptxRes.buffer),
    ]);

    expect(pubPptxExtracted.sha256).not.toBe(draftPptxExtracted.sha256);

    const pubRentSlide = pubPptxExtracted.slides.find((s) =>
      s.text.includes("층별 임대차 현황")
    )!;
    const draftRentSlide = draftPptxExtracted.slides.find((s) =>
      s.text.includes("층별 임대차 현황")
    )!;
    expect(pubRentSlide).toBeDefined();
    expect(draftRentSlide).toBeDefined();

    // Preserved published PPTX Rent-Roll slide: exact 3 rows (380, 290, 270; deposits 5,000, 4,000), blind tenant masking, 0 phantom rows, deck total 940
    expect(pubRentSlide.text).toContain("1F");
    expect(pubRentSlide.text).toContain("101호");
    expect(pubRentSlide.text).toContain("2F");
    expect(pubRentSlide.text).toContain("201호");
    expect(pubRentSlide.text).toContain("3F");
    expect(pubRentSlide.text).toContain("301호");
    expect(pubRentSlide.text).toContain("5,000");
    expect(pubRentSlide.text).toContain("4,000");
    expect(pubRentSlide.text).toContain("380");
    expect(pubRentSlide.text).toContain("290");
    expect(pubRentSlide.text).toContain("270");
    expect(pubRentSlide.text).not.toContain("280");
    expect(pubRentSlide.text).not.toContain("4F");
    expect(pubPptxExtracted.allText).toContain("940");
    expect(pubPptxExtracted.allText).not.toContain("950");

    // Modified draft PPTX Rent-Roll slide: exact 3 rows (380, 290, 280; deposits 5,000, 4,000), blind tenant masking, 0 phantom rows, deck total 950
    expect(draftRentSlide.text).toContain("1F");
    expect(draftRentSlide.text).toContain("101호");
    expect(draftRentSlide.text).toContain("2F");
    expect(draftRentSlide.text).toContain("201호");
    expect(draftRentSlide.text).toContain("3F");
    expect(draftRentSlide.text).toContain("301호");
    expect(draftRentSlide.text).toContain("5,000");
    expect(draftRentSlide.text).toContain("4,000");
    expect(draftRentSlide.text).toContain("380");
    expect(draftRentSlide.text).toContain("290");
    expect(draftRentSlide.text).toContain("280");
    expect(draftRentSlide.text).not.toContain("270");
    expect(draftRentSlide.text).not.toContain("4F");
    expect(draftPptxExtracted.allText).toContain("950");
    expect(draftPptxExtracted.allText).not.toContain("940");

    // 3. Single-SSOT 16:9 Vector PDF HTML render verification for BOTH revisions
    const [pubDeck, draftDeck] = await Promise.all([
      renderer.prepareDeck(pubRev.pptxInput),
      renderer.prepareDeck(draftRev.pptxInput),
    ]);
    const [pubPdfHtml, draftPdfHtml] = await Promise.all([
      renderPreparedDeckToVectorHtml(pubDeck, { embedFonts: false }),
      renderPreparedDeckToVectorHtml(draftDeck, { embedFonts: false }),
    ]);

    const pubPdfSha = createHash("sha256").update(pubPdfHtml).digest("hex");
    const draftPdfSha = createHash("sha256").update(draftPdfHtml).digest("hex");
    expect(pubPdfSha).not.toBe(draftPdfSha);

    expect(pubPdfHtml).toContain("940");
    expect(pubPdfHtml).toContain("270");
    expect(draftPdfHtml).toContain("950");
    expect(draftPdfHtml).toContain("280");

    // 4. Zero private markers across ALL customer-facing PPTX slides and Vector PDF HTML
    for (const marker of PRIVATE_MARKERS) {
      expect(pubPptxExtracted.allText).not.toContain(marker);
      expect(draftPptxExtracted.allText).not.toContain(marker);
      expect(pubPdfHtml).not.toContain(marker);
      expect(draftPdfHtml).not.toContain(marker);
    }
  }, 45_000);
});
