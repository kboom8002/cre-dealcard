// @vitest-environment jsdom
/**
 * @file src/tests/unit/magazine/newsletter-track2-completion.test.tsx
 * @description Track 2 완성 검증:
 *   1) get_stratified_news_pool 라운드로빈 SQL 마이그레이션 & magazine_dispatch_logs 5주기 CHECK 제약
 *   2) MagazineQuickDraftCard 원클릭 통합 초안(`POST /api/broker/studio/ai-edition`) UI 배선 + Undo 롤백
 *   3) magazine-editor/page.tsx 통합 초안 핸들러 연결
 */
import React from "react";
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, fireEvent, waitFor, cleanup } from "@testing-library/react";
import {
  MagazineQuickDraftCard,
  type FullEditionDraftSnapshot,
} from "@/components/broker/studio/MagazineQuickDraftCard";
import type { AxiosUnitIssue } from "@/domain/magazine/types";

describe("Track 2 — Round-Robin SQL DDL + 원클릭 AI 통합 초안 UI", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });
  afterEach(() => {
    cleanup();
  });

  it("1. 20261214000002 마이그레이션이 ch_rn ASC 라운드로빈 정렬, PUBLIC/anon REVOKE, 5주기 kind CHECK를 선언한다", () => {
    const sqlPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261214000002_track2_round_robin_news_pool_and_dispatch_kind.sql",
    );
    const sql = fs.readFileSync(sqlPath, "utf8");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.get_stratified_news_pool");
    expect(sql).toMatch(/ORDER BY\s+r\.ch_rn ASC,\s+r\.is_region_matched DESC/);
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.get_stratified_news_pool");
    expect(sql).toContain("CHECK (kind IN ('daily', 'weekly', 'monthly', 'special', 'flash'))");
  });

  it("2. MagazineQuickDraftCard는 onApplyFullEdition 제공 시 [이슈까지 한 번에 쓰기]로 /api/broker/studio/ai-edition을 호출하고 전체 스냅샷을 반영한다", async () => {
    const captured: { url?: string; body?: Record<string, unknown> } = {};
    const mockIssues: AxiosUnitIssue[] = [
      {
        id: "iss-1",
        title: "강남권 중대형 오피스 거래량 반등",
        brief: "실거래 5건 기준 연면적 평당가 6,654만 원선을 기록했습니다.",
        channel: "real_estate",
        memoTone: "sky",
        sentiment: "bullish",
        sources: ["국토교통부 실거래가"],
      },
      {
        id: "iss-2",
        title: "기업대출 금리 4.1%대 횡보",
        brief: "자금 조달 금리가 전월 대비 보합세를 이어가고 있습니다.",
        channel: "economy_finance",
        memoTone: "amber",
        sentiment: "neutral",
        sources: ["한국은행 ECOS"],
      },
    ];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      captured.url = String(input);
      captured.body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          headline: "강남 오피스 거래 반등, 금리 보합 속 선별 매수 점검",
          briefingBody:
            "• 강남권 통건물 5건 기준 중앙값 6,654만 원선을 기록했습니다.\n• 기업대출 금리는 4.1%대에서 보합 흐름을 유지합니다.\n• 임대 안정성이 확인된 역세권 자산을 우선 비교해 보시기 바랍니다.",
          unitIssues: mockIssues,
          l0P0Count: 0,
          usedHolisticDesk: true,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const applied: FullEditionDraftSnapshot[] = [];
    const { getByTestId } = render(
      <MagazineQuickDraftCard
        monthLabel="2026년 12월"
        cadence="weekly"
        issueDate="2026-12-14"
        preferredRegions={["강남구", "송파구"]}
        preferredChannels={["real_estate", "economy_finance"]}
        audienceRole="buyer"
        toneStance="neutral"
        currentDraft={{ headline: "기존 제목", summary: "", briefingTitle: "", briefingBody: "" }}
        currentUnitIssues={[]}
        onApplyDraft={vi.fn()}
        onApplyFullEdition={(snap) => applied.push(snap)}
      />,
    );

    const btn = getByTestId("ai-full-edition-btn");
    fireEvent.click(btn);

    await waitFor(() => {
      expect(applied).toHaveLength(1);
    });

    expect(captured.url).toBe("/api/broker/studio/ai-edition");
    expect(captured.body?.cadence).toBe("weekly");
    expect(captured.body?.issueDate).toBe("2026-12-14");
    expect(captured.body?.preferredRegions).toEqual(["강남구", "송파구"]);
    expect(applied[0].headline).toContain("강남 오피스 거래 반등");
    expect(applied[0].unitIssues).toHaveLength(2);
    expect(applied[0].usedHolisticDesk).toBe(true);
  });

  it("3. onApplyFullEdition 미전달 시 기존 단일 [ai-draft-btn] 레이아웃을 그대로 유지한다", () => {
    const { queryByTestId, getByTestId } = render(
      <MagazineQuickDraftCard
        monthLabel="2026년 12월"
        currentDraft={{ headline: "", summary: "", briefingTitle: "", briefingBody: "" }}
        onApplyDraft={vi.fn()}
      />,
    );
    expect(getByTestId("ai-draft-btn")).toBeTruthy();
    expect(queryByTestId("ai-full-edition-btn")).toBeNull();
  });

  it("4. magazine-editor/page.tsx 가 onApplyFullEdition 핸들러를 NewsletterTitleStepPanel에 연결한다", () => {
    const pageSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/(broker)/broker/magazine-editor/page.tsx"),
      "utf8",
    );
    expect(pageSrc).toContain("onApplyFullEdition=");
    expect(pageSrc).toContain("s.setUnitIssues(next.unitIssues)");
    expect(pageSrc).toContain("isLowSampleMonthlyTx=");
  });
});
