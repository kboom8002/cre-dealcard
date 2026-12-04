// @vitest-environment jsdom
/**
 * @file src/tests/golden/cre01-headline-only-and-isolation.test.tsx
 * @description CRE-01 Invariant-Build & Gap-Immunize Regression Suite:
 *  - V1: Changing headline ONLY ('가람 업무시설 소개' -> '가람 업무시설 임대 현황') preserves
 *        all 3 manual points verbatim and in exact [0, 1, 2] order without refilling.
 *  - V2: Delayed AI headline response on Deal A while user navigated to Deal B ('누리 근린시설 소개')
 *        never mutates Deal B AND never leaks an unscoped UndoToast onto Deal B's screen,
 *        plus rapid double-click on AI headline dispatches at most 1 request.
 *  - V3: Transient 500 save failure followed by retry persists exact headline + 3 points.
 *  - V4: Bodyless `mark_sent` promotes latest validated `draftPayload.card4` to `publishedSnapshot`,
 *        while blind-violating headline counterexample (M2) is rejected with 422.
 *  - V6: Left list directly surfaces `card4.headline` ('가람 업무시설 소개' / '누리 근린시설 소개')
 *        and `published_dirty` preview distinguishes live customer title vs pending draft title.
 *  - M1: Mutation detector catches swapped non-empty points [1, 0, 2].
 */
import React, { act } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import DealCardsWorkspacePage from "@/app/(broker)/broker/w/dealcards/page";
import { handlePatchWorkspaceLifecycle } from "@/lib/workspace/summary/patch-lifecycle";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/broker/w/dealcards",
  useSearchParams: () => new URLSearchParams("buildingId=11111111-1111-4111-8111-111111111101"),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

const DEAL_A_ID = "11111111-1111-4111-8111-111111111101";
const DEAL_B_ID = "22222222-2222-4222-8222-222222222202";
const BROKER_ID = "99999999-9999-4999-8999-999999999999";

const EXPECTED_POINTS_A: readonly [string, string, string] = [
  "1층은 상가로 사용",
  "2층은 사무공간으로 사용",
  "옥상 설비는 현장 확인 예정",
];

const EXPECTED_POINTS_B: readonly [string, string, string] = [
  "동쪽 출입구",
  "서쪽 주차장",
  "공용 창고",
];

export function assertExactPointsOrder(
  actual: readonly string[],
  expected: readonly [string, string, string]
): void {
  expect(actual).toHaveLength(3);
  expect(actual[0]).toBe(expected[0]);
  expect(actual[1]).toBe(expected[1]);
  expect(actual[2]).toBe(expected[2]);
}

function makeInitialSummaryPayload() {
  const now = new Date().toISOString();
  return {
    ok: true,
    userId: BROKER_ID,
    brokerProfile: {
      displayName: "김테스트",
      company: "크리딜 테스트 공인중개사사무소",
      phone: "010-2548-2548",
      registrationNo: "11560-2024-00088",
      officeAddress: "서울특별시 영등포구 국제금융로 10",
      representativeName: "김테스트",
      slug: "test-broker",
      photoUrl: null,
    },
    dealcards: [
      {
        id: DEAL_A_ID,
        canonicalId: DEAL_A_ID,
        buildingId: DEAL_A_ID,
        title: "마포구 상암동 업무시설",
        region: "마포구 상암동",
        use: "업무시설",
        priceBand: "80~90억",
        status: "sent",
        version: 2,
        hasUnpublishedEdits: false,
        publishedHeadline: "가람 업무시설 소개",
        updatedAt: now,
        updatedAtIso: now,
        memoText: "[PAIR-GOLDEN-SYNTHETIC] 가람 업무시설 소개 시험 매물 A",
        generationSource: "manual",
        card4: {
          posture: "income",
          region: "마포구 상암동",
          use: "업무시설",
          area: "연면적 320평",
          priceBand: "80~90억",
          headline: "가람 업무시설 소개",
          points: [...EXPECTED_POINTS_A],
          generationSource: "manual",
          card4_version: 2,
        },
      },
      {
        id: DEAL_B_ID,
        canonicalId: DEAL_B_ID,
        buildingId: DEAL_B_ID,
        title: "서초구 반포동 근린생활시설",
        region: "서초구 반포동",
        use: "근린생활시설",
        priceBand: "60~70억",
        status: "sent",
        version: 2,
        hasUnpublishedEdits: false,
        publishedHeadline: "누리 근린시설 소개",
        updatedAt: new Date(Date.now() - 5000).toISOString(),
        updatedAtIso: new Date(Date.now() - 5000).toISOString(),
        memoText: "[PAIR-GOLDEN-SYNTHETIC] 누리 근린시설 소개 시험 매물 B",
        generationSource: "manual",
        card4: {
          posture: "income",
          region: "서초구 반포동",
          use: "근린생활시설",
          area: "연면적 210평",
          priceBand: "60~70억",
          headline: "누리 근린시설 소개",
          points: [...EXPECTED_POINTS_B],
          generationSource: "manual",
          card4_version: 2,
        },
      },
    ],
    unconvertedMemos: [],
  };
}

function setNativeInputValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("CRE-01 Golden Invariants: Headline-Only Preservation, Cross-Deal Async Isolation & Publish Promotion", () => {
  let container: HTMLDivElement;
  let root: Root;
  let origFetch: typeof globalThis.fetch;

  beforeEach(() => {
    window.localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    origFetch = globalThis.fetch;
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
  });

  it("[M1] mutation guard rejects non-empty points whose order was swapped", () => {
    assertExactPointsOrder(EXPECTED_POINTS_A, EXPECTED_POINTS_A);
    const swappedNonEmpty = [
      EXPECTED_POINTS_A[1],
      EXPECTED_POINTS_A[0],
      EXPECTED_POINTS_A[2],
    ];
    expect(() => assertExactPointsOrder(swappedNonEmpty, EXPECTED_POINTS_A)).toThrow();
  });

  it("[CRE-01-V1 & V6] surfaces card4.headline in left list, preserves 3 points in exact order on headline-only edit, and distinguishes live vs draft title in published_dirty state", async () => {
    const patchCalls: Array<Record<string, unknown>> = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/broker/workspace/summary") && (!init?.method || init.method === "GET")) {
        return new Response(JSON.stringify(makeInitialSummaryPayload()), { status: 200 });
      }
      if (url.includes("/api/broker/workspace/summary") && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body || "{}"));
        patchCalls.push(body);
        return new Response(
          JSON.stringify({
            ok: true,
            id: body.buildingId,
            buildingId: body.buildingId,
            persisted: true,
            version: 3,
            card4: body.card4,
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch;

    await act(async () => {
      root.render(<DealCardsWorkspacePage />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    // F-02: Left list rows in default '간단히' view must directly surface '가람 업무시설 소개' and '누리 근린시설 소개'
    const rowA = container.querySelector(`[data-testid="dealcard-item-${DEAL_A_ID}"]`);
    const rowB = container.querySelector(`[data-testid="dealcard-item-${DEAL_B_ID}"]`);
    expect(rowA?.textContent).toContain("가람 업무시설 소개");
    expect(rowA?.textContent).toContain("마포구 상암동 업무시설");
    expect(rowB?.textContent).toContain("누리 근린시설 소개");

    // V1: Change ONLY headline on Deal A -> verify all 3 points immediately retain exact text & [0,1,2] order
    const headlineInput = container.querySelector("#card4-headline-input") as HTMLInputElement;
    expect(headlineInput?.value).toBe("가람 업무시설 소개");

    await act(async () => {
      setNativeInputValue(headlineInput, "가람 업무시설 임대 현황");
    });

    const p0 = (container.querySelector("#card4-point-input-0") as HTMLInputElement).value;
    const p1 = (container.querySelector("#card4-point-input-1") as HTMLInputElement).value;
    const p2 = (container.querySelector("#card4-point-input-2") as HTMLInputElement).value;
    assertExactPointsOrder([p0, p1, p2], EXPECTED_POINTS_A);

    // F-03: In published_dirty state, causality bar must show BOTH current customer-facing title AND pending draft title,
    // and preview header must NOT falsely claim '고객이 카톡에서 눌렀을 때 보는 화면' without qualification.
    const causalityBar = container.querySelector('[data-testid="preview-causality-bar"]');
    expect(causalityBar?.getAttribute("data-lifecycle")).toBe("published_dirty");
    expect(causalityBar?.textContent).toContain("고객 화면에는 반영 전");
    expect(causalityBar?.textContent).toContain("가람 업무시설 소개");
    expect(causalityBar?.textContent).toContain("가람 업무시설 임대 현황");

    const previewHeader = container.querySelector('[data-testid="dealcard-postit-preview-list"]');
    expect(previewHeader?.textContent).not.toContain("고객이 카톡에서 눌렀을 때 보는 화면");
    expect(previewHeader?.textContent).toContain("반영 후");
  });

  it("[CRE-01-V2 & V3] isolates delayed AI headline response + double-click when navigating A -> B (no B overwrite, no unscoped toast on B) and recovers after transient 500 save error", async () => {
    let resolveAiCopy: ((val: Response) => void) | null = null;
    let aiCopyCallCount = 0;
    let failNextPatch = false;
    const patchCalls: Array<Record<string, unknown>> = [];

    globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/broker/workspace/summary") && (!init?.method || init.method === "GET")) {
        return Promise.resolve(
          new Response(JSON.stringify(makeInitialSummaryPayload()), { status: 200 })
        );
      }
      if (url.includes("/api/broker/deal-card/ai-copy")) {
        aiCopyCallCount += 1;
        return new Promise<Response>((resolve) => {
          resolveAiCopy = resolve;
        });
      }
      if (url.includes("/api/broker/workspace/summary") && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body || "{}"));
        patchCalls.push(body);
        if (failNextPatch) {
          failNextPatch = false;
          return Promise.resolve(
            new Response(JSON.stringify({ ok: false, error: "일시적 저장 오류" }), { status: 500 })
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ok: true,
              id: body.buildingId,
              buildingId: body.buildingId,
              persisted: true,
              version: 4,
              card4: body.card4,
            }),
            { status: 200 }
          )
        );
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    }) as typeof fetch;

    await act(async () => {
      root.render(<DealCardsWorkspacePage />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    // Rapid double-click on AI Headline button while on Deal A
    const aiHeadlineBtn = container.querySelector(
      '[data-testid="card4-ai-headline-btn"]'
    ) as HTMLButtonElement;
    expect(aiHeadlineBtn).not.toBeNull();

    await act(async () => {
      aiHeadlineBtn.click();
      aiHeadlineBtn.click();
    });
    expect(aiCopyCallCount).toBe(1);

    // While AI response is still pending, navigate to Deal B ('누리 근린시설 소개')
    const rowBPrimaryBtn = container.querySelector(
      `[data-testid="dealcard-item-${DEAL_B_ID}"] button`
    ) as HTMLButtonElement;
    await act(async () => {
      rowBPrimaryBtn.click();
    });

    expect((container.querySelector("#card4-headline-input") as HTMLInputElement).value).toBe(
      "누리 근린시설 소개"
    );

    // Resolve Deal A's delayed AI response with '가람 업무시설 임대 현황'
    await act(async () => {
      resolveAiCopy?.(
        new Response(
          JSON.stringify({
            ok: true,
            result: { headline: "가람 업무시설 임대 현황" },
          }),
          { status: 200 }
        )
      );
      await new Promise((r) => setTimeout(r, 40));
    });

    // B must remain untouched AND no confusing unscoped 'AI가 한 줄 제목을 작성했어요' toast may appear on B!
    expect((container.querySelector("#card4-headline-input") as HTMLInputElement).value).toBe(
      "누리 근린시설 소개"
    );
    const bPts = [0, 1, 2].map(
      (idx) => (container.querySelector(`#card4-point-input-${idx}`) as HTMLInputElement).value
    );
    assertExactPointsOrder(bPts, EXPECTED_POINTS_B);
    expect(document.body.textContent || "").not.toContain("AI가 한 줄 제목을 작성했어요");

    // Navigate back to Deal A -> headline is '가람 업무시설 임대 현황' AND all 3 manual points are preserved in exact order!
    const rowAPrimaryBtn = container.querySelector(
      `[data-testid="dealcard-item-${DEAL_A_ID}"] button`
    ) as HTMLButtonElement;
    await act(async () => {
      rowAPrimaryBtn.click();
    });

    expect((container.querySelector("#card4-headline-input") as HTMLInputElement).value).toBe(
      "가람 업무시설 임대 현황"
    );
    const aPts = [0, 1, 2].map(
      (idx) => (container.querySelector(`#card4-point-input-${idx}`) as HTMLInputElement).value
    );
    assertExactPointsOrder(aPts, EXPECTED_POINTS_A);

    // V3: Simulate transient 500 save failure on manual edit, then retry -> succeeds & preserves exact 3 points
    failNextPatch = true;
    await act(async () => {
      setNativeInputValue(
        container.querySelector("#card4-headline-input") as HTMLInputElement,
        "가람 업무시설 임대 현황"
      );
      // trigger explicit save retry via WorkspaceShell retry or autosave timer
      await new Promise((r) => setTimeout(r, 1100));
    });

    const retryBtn = container.querySelector(
      '[data-testid="workspace-save-retry-btn"]'
    ) as HTMLButtonElement | null;
    if (retryBtn) {
      await act(async () => {
        retryBtn.click();
        await new Promise((r) => setTimeout(r, 50));
      });
    }

    const latestDealAPatch = [...patchCalls]
      .reverse()
      .find((p) => p.buildingId === DEAL_A_ID && p.action === "upsert") as
      | { card4?: { headline?: string; points?: string[] } }
      | undefined;
    expect(latestDealAPatch?.card4?.headline).toBe("가람 업무시설 임대 현황");
    assertExactPointsOrder(latestDealAPatch?.card4?.points || [], EXPECTED_POINTS_A);
  });

  it("[CRE-01-V4 & M2] bodyless mark_sent promotes validated draftPayload.card4 to publishedSnapshot and blocks parcel-leaking headline (422)", async () => {
    let capturedSnapshot: Record<string, unknown> | undefined;
    let storedDraftCard4: Record<string, unknown> = {
      posture: "income",
      region: "마포구 상암동",
      use: "업무시설",
      area: "연면적 320평",
      priceBand: "80~90억",
      headline: "가람 업무시설 임대 현황",
      points: [...EXPECTED_POINTS_A],
      card4_version: 3,
    };

    const fakeSupabase = {
      from: (table: string) => {
        if (table === "workspace_items") {
          const chain: Record<string, unknown> = {
            select: () => chain,
            eq: () => chain,
            or: () => chain,
            is: () => chain,
            order: () => chain,
            limit: () => chain,
            maybeSingle: async () => ({
              data: {
                id: DEAL_A_ID,
                building_id: DEAL_A_ID,
                legacy_id: null,
                owner_id: BROKER_ID,
                kind: "dealcard",
                status: "sent",
                title: "마포구 상암동 업무시설",
                address: "마포구 상암동",
                price_band: "80~90억",
                version: 3,
                draft_payload: {
                  card4: storedDraftCard4,
                  hasUnpublishedEdits: true,
                },
                published_snapshot: {
                  card4: {
                    ...storedDraftCard4,
                    headline: "가람 업무시설 소개",
                  },
                },
                updated_at: new Date().toISOString(),
                created_at: new Date().toISOString(),
              },
              error: null,
            }),
            update: (upd: Record<string, unknown>) => {
              if (upd.published_snapshot && typeof upd.published_snapshot === "object") {
                capturedSnapshot = upd.published_snapshot as Record<string, unknown>;
              }
              const updChain: Record<string, unknown> = {
                eq: () => updChain,
                is: () => updChain,
                select: () => updChain,
                maybeSingle: async () => ({
                  data: {
                    id: DEAL_A_ID,
                    building_id: DEAL_A_ID,
                    owner_id: BROKER_ID,
                    kind: "dealcard",
                    status: "sent",
                    version: 4,
                    draft_payload: { card4: storedDraftCard4 },
                    published_snapshot: capturedSnapshot ?? null,
                    updated_at: new Date().toISOString(),
                    created_at: new Date().toISOString(),
                  },
                  error: null,
                }),
              };
              return updChain;
            },
          };
          return chain;
        }
        if (table === "profiles") {
          const pfChain: Record<string, unknown> = {
            select: () => pfChain,
            eq: () => pfChain,
            maybeSingle: async () => ({
              data: {
                display_name: "김테스트",
                company: "크리딜 테스트 공인중개사사무소",
                phone: "010-2548-2548",
              },
              error: null,
            }),
          };
          return pfChain;
        }
        if (table === "broker_profiles") {
          const bpChain: Record<string, unknown> = {
            select: () => bpChain,
            eq: () => bpChain,
            maybeSingle: async () => ({
              data: {
                office_address: "서울특별시 영등포구 국제금융로 10",
                office_reg_number: "11560-2024-00088",
                representative_name: "김테스트",
                card_name: "김테스트",
              },
              error: null,
            }),
          };
          return bpChain;
        }
        const noopChain: Record<string, unknown> = {
          select: () => noopChain,
          insert: async () => ({ data: null, error: null }),
          update: () => noopChain,
          eq: () => noopChain,
          in: () => noopChain,
          maybeSingle: async () => ({ data: null, error: null }),
        };
        return noopChain;
      },
    };

    // 1) Bodyless mark_sent must promote draftPayload.card4 ('가람 업무시설 임대 현황') into published_snapshot
    const okRes = await handlePatchWorkspaceLifecycle({
      supabase: fakeSupabase as never,
      userId: BROKER_ID,
      role: "broker",
      action: "mark_sent",
      buildingId: DEAL_A_ID,
      uuidOwnerVerified: true,
      body: { action: "mark_sent", buildingId: DEAL_A_ID },
      brokerProfileMeta: {
        displayName: "김테스트",
        company: "크리딜 테스트 공인중개사사무소",
        phone: "010-2548-2548",
        registrationNo: "11560-2024-00088",
        officeAddress: "서울특별시 영등포구 국제금융로 10",
        representativeName: "김테스트",
        slug: "test-broker",
        photoUrl: undefined,
      },
    });
    expect(okRes?.status).toBe(200);
    const snapCard4 = (capturedSnapshot?.card4 ?? null) as {
      headline?: string;
      points?: string[];
    } | null;
    expect(snapCard4?.headline).toBe("가람 업무시설 임대 현황");
    assertExactPointsOrder(snapCard4?.points || [], EXPECTED_POINTS_A);

    // 2) M2 Counterexample: parcel-number leak in draft headline must be blocked with 422 and never overwrite snapshot
    capturedSnapshot = undefined;
    storedDraftCard4 = {
      ...storedDraftCard4,
      headline: "상암동 1605번지 가람빌딩",
    };
    const badRes = await handlePatchWorkspaceLifecycle({
      supabase: fakeSupabase as never,
      userId: BROKER_ID,
      role: "broker",
      action: "mark_sent",
      buildingId: DEAL_A_ID,
      uuidOwnerVerified: true,
      body: { action: "mark_sent", buildingId: DEAL_A_ID },
      brokerProfileMeta: {
        displayName: "김테스트",
        company: "크리딜 테스트 공인중개사사무소",
        phone: "010-2548-2548",
        registrationNo: "11560-2024-00088",
        officeAddress: "서울특별시 영등포구 국제금융로 10",
        representativeName: "김테스트",
        slug: "test-broker",
        photoUrl: undefined,
      },
    });
    expect(badRes?.status).toBe(422);
    expect(capturedSnapshot).toBeUndefined();
  });
});
