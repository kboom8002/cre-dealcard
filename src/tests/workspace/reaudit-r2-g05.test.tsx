// @vitest-environment jsdom
/**
 * @file src/tests/workspace/reaudit-r2-g05.test.tsx
 * @description R2-G05 Acceptance Suite (R2-G05-01 .. R2-G05-06 + preflight.cjs AST/VM equivalence):
 *   - R2-G05-01 (F05 변경): full normalized content/article order/deal comment/chart/schedule/recipient fingerprint
 *   - R2-G05-02 (F05 응답): fail-closed live preflight on 404, 200 {}, 503, timeout, missing segment, and ok:0 distinction
 *   - R2-G05-03 (F05 권한): same-count recipient swap detection, consent revocation, and cross-broker ownership block
 *   - R2-G05-04 (F05 웹 전용): 0 subscribers / paused send -> web-only publish (title required, 1 web publish, 0 email/schedule/kakao)
 *   - R2-G05-05 (F05 중복): double-click, concurrent inflight, and durable ledger retry idempotency (<=1 per recipient)
 *   - R2-G05-06 (F05 예약): edition/batch-scoped cancel_schedule, isolated immediate send, and worker-time re-verification
 */

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";
import React from "react";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import fixtures from "../../../docs/chatgpt-ux/2026-12-15-reaudit-r2/qa/fixtures.json";

const hoisted = vi.hoisted(() => ({
  serviceDb: null as unknown,
  authCtx: {
    userId: "11111111-4444-4444-8444-111111111101",
    slug: "broker-a",
    brokerKeys: ["broker-a", "11111111-4444-4444-8444-111111111101"],
    displayName: "갑중개사",
  } as { userId: string; slug: string; brokerKeys: string[]; displayName: string },
  sentEmails: [] as Array<{ to: string; subject: string; idempotencyKey?: string }>,
  sentKakaos: [] as Array<{ phone: string }>,
}));

vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => hoisted.serviceDb,
}));

vi.mock("@/lib/magazine/authz", async () => {
  const actual = await vi.importActual<typeof import("@/lib/magazine/authz")>(
    "@/lib/magazine/authz",
  );
  return {
    ...actual,
    requireBrokerContext: vi.fn(async () => ({ ctx: hoisted.authCtx, error: null })),
    assertOwnsRow: vi.fn(
      async (
        sb: { from: (t: string) => { select: (c: string) => unknown } },
        table: string,
        id: string,
        ctx: { userId: string; slug: string; brokerKeys: string[] },
      ) => {
        const res = await (
          sb.from(table) as unknown as {
            select: (c: string) => Promise<{ data: Array<Record<string, unknown>> | null }>;
          }
        ).select("*");
        const rows = Array.isArray(res?.data) ? res.data : [];
        const match = rows.find(
          (r) =>
            r.id === id &&
            (ctx.brokerKeys.includes(String(r.broker_id ?? "")) ||
              r.broker_user_id === ctx.userId),
        );
        return match ?? null;
      },
    ),
  };
});

vi.mock("@/lib/rate-limiter", () => ({
  checkRateLimit: vi.fn(async () => true),
}));

vi.mock("@/lib/legal/publish-gate", () => ({
  assertPublishable: vi.fn(async () => ({ ok: true })),
}));

vi.mock("@/domain/magazine/send-providers", () => ({
  hasEmailProvider: vi.fn(() => true),
  hasKakaoProvider: vi.fn(() => false),
  sendEmailProvider: vi.fn(
    async (input: { to: string; subject: string; idempotencyKey?: string }) => {
      hoisted.sentEmails.push({
        to: input.to,
        subject: input.subject,
        idempotencyKey: input.idempotencyKey,
      });
      return { ok: true, messageId: `msg-${hoisted.sentEmails.length}` };
    },
  ),
  sendKakaoProvider: vi.fn(async (input: { phone: string }) => {
    hoisted.sentKakaos.push({ phone: input.phone });
    return { ok: true, messageId: null };
  }),
  createResendBatchCoalescer: vi.fn(() => null),
}));

vi.mock("@/domain/magazine/email-template", () => ({
  renderMagazineEmail: (input: {
    edition: { title: string; url: string };
    unsubscribeUrl: string;
  }) => ({
    subject: `(광고) ${input.edition.title}`,
    html: `<p>${input.edition.title}</p><a href="${input.unsubscribeUrl}">수신거부</a>`,
    text: `${input.edition.title}\n수신거부: ${input.unsubscribeUrl}`,
    hasUnsubscribeLink: input.unsubscribeUrl.length > 0,
    hasAdLabel: true,
  }),
  renderMagazineKakaoText: (input: {
    edition: { title: string };
    unsubscribeUrl: string;
  }) => ({
    text: `(광고) ${input.edition.title}\n수신거부: ${input.unsubscribeUrl}`,
    hasUnsubscribeLink: input.unsubscribeUrl.length > 0,
    hasAdLabel: true,
  }),
}));

import {
  computeNewsletterDraftRevisionKey,
  fetchLiveSendPreflight,
} from "@/app/(broker)/broker/magazine-editor/_lib/edition-dispatch";
import {
  useNewsletterPublishAndDispatch,
  type UseNewsletterPublishAndDispatchParams,
} from "@/app/(broker)/broker/magazine-editor/_hooks/useNewsletterPublishAndDispatch";
import { POST as distributePOST } from "@/app/api/broker/magazine/distribute/route";
import { distributeMagazine } from "@/domain/magazine/distribute-magazine";
import {
  enqueueMagazineDispatch,
  processMagazineDispatchQueueBatch,
} from "@/domain/magazine/distribute-queue";
import type { MagazineDbClient } from "@/domain/magazine/types";

const F05 = fixtures.scenarios.F05;
const BROKER_A_UUID = "11111111-4444-4444-8444-111111111101";
const BROKER_B_UUID = "22222222-4444-4444-8444-222222222202";
const EDITION_A_UUID = "aaaaaaaa-1111-4111-8111-111111111111";
const EDITION_B_UUID = "bbbbbbbb-2222-4222-8222-222222222222";
const SUB_1_UUID = "11111111-aaaa-4aaa-8aaa-000000000001";
const SUB_2_UUID = "11111111-aaaa-4aaa-8aaa-000000000002";
const SUB_3_UUID = "11111111-aaaa-4aaa-8aaa-000000000003";

type Row = Record<string, unknown>;

function createStatefulDb(seed: Record<string, Row[]>) {
  const tables: Record<string, Row[]> = {};
  for (const [k, v] of Object.entries(seed)) {
    tables[k] = v.map((r) => ({ ...r }));
  }
  let seq = 0;

  const db = {
    tables,
    failEditionsQuery: false,
    from(table: string) {
      const rows = (tables[table] ??= []);
      const state: {
        op: "select" | "insert" | "upsert" | "update" | "delete" | null;
        payload?: unknown;
        opts?: { onConflict?: string; ignoreDuplicates?: boolean };
        selectCols?: string;
        filters: Array<(r: Row) => boolean>;
        orderBy?: { col: string; ascending: boolean };
        limitVal?: number;
        head?: boolean;
        countMode?: boolean;
      } = { op: null, filters: [] };

      const exec = (mode: "many" | "single" | "maybe") => {
        if (table === "magazine_editions" && db.failEditionsQuery) {
          return { data: null, error: { code: "503", message: "db unavailable" }, count: null };
        }
        const match = (r: Row) => state.filters.every((fn) => fn(r));
        if (state.op === "insert" || state.op === "upsert") {
          const items = Array.isArray(state.payload)
            ? (state.payload as Row[])
            : [state.payload as Row];
          const inserted: Row[] = [];
          for (const item of items) {
            if (
              table === "magazine_dispatch_logs" &&
              item.idempotency_key &&
              rows.some((r) => r.idempotency_key === item.idempotency_key)
            ) {
              if (state.op === "upsert" && state.opts?.ignoreDuplicates) {
                continue;
              }
              return {
                data: null,
                error: { code: "23505", message: "duplicate key value" },
                count: null,
              };
            }
            const stored: Row = {
              id: item.id ?? `row-${++seq}`,
              created_at: new Date().toISOString(),
              ...item,
            };
            rows.push(stored);
            inserted.push({ ...stored });
          }
          if (mode === "single") {
            return { data: inserted[0] ?? null, error: null, count: inserted.length };
          }
          return { data: inserted, error: null, count: inserted.length };
        }
        if (state.op === "update") {
          const hit = rows.filter(match);
          for (const r of hit) Object.assign(r, state.payload as Row);
          if (mode === "maybe") return { data: hit[0] ? { ...hit[0] } : null, error: null, count: hit.length };
          return { data: hit.map((r) => ({ ...r })), error: null, count: hit.length };
        }
        if (state.op === "delete") {
          const hit = rows.filter(match);
          tables[table] = rows.filter((r) => !match(r));
          return { data: hit.map((r) => ({ ...r })), error: null, count: hit.length };
        }
        let list = rows.filter(match);
        if (state.orderBy) {
          const { col, ascending } = state.orderBy;
          list = [...list].sort((a, b) =>
            ascending
              ? String(a[col] ?? "").localeCompare(String(b[col] ?? ""))
              : String(b[col] ?? "").localeCompare(String(a[col] ?? "")),
          );
        }
        if (typeof state.limitVal === "number") {
          list = list.slice(0, state.limitVal);
        }
        if (state.head) {
          return { data: null, error: null, count: list.length };
        }
        if (mode === "single") {
          return list[0]
            ? { data: { ...list[0] }, error: null, count: 1 }
            : { data: null, error: { code: "PGRST116", message: "no rows" }, count: 0 };
        }
        if (mode === "maybe") {
          return { data: list[0] ? { ...list[0] } : null, error: null, count: list.length };
        }
        return { data: list.map((r) => ({ ...r })), error: null, count: list.length };
      };

      const q: Record<string, unknown> = {
        select(cols?: string, opts?: { count?: string; head?: boolean }) {
          if (!state.op) state.op = "select";
          state.selectCols = cols;
          state.countMode = opts?.count === "exact";
          state.head = opts?.head;
          return q;
        },
        insert(payload: unknown) {
          state.op = "insert";
          state.payload = payload;
          return q;
        },
        upsert(payload: unknown, opts?: { onConflict?: string; ignoreDuplicates?: boolean }) {
          state.op = "upsert";
          state.payload = payload;
          state.opts = opts;
          return q;
        },
        update(payload: unknown) {
          state.op = "update";
          state.payload = payload;
          return q;
        },
        delete() {
          state.op = "delete";
          return q;
        },
        eq(col: string, val: unknown) {
          state.filters.push((r) => r[col] === val);
          return q;
        },
        in(col: string, vals: unknown[]) {
          state.filters.push((r) => vals.includes(r[col]));
          return q;
        },
        gte(col: string, val: string) {
          state.filters.push(
            (r) => Date.parse(String(r[col] ?? "")) >= Date.parse(val),
          );
          return q;
        },
        lte(col: string, val: string) {
          state.filters.push(
            (r) => Date.parse(String(r[col] ?? "")) <= Date.parse(val),
          );
          return q;
        },
        lt(col: string, val: string) {
          state.filters.push(
            (r) => Date.parse(String(r[col] ?? "")) < Date.parse(val),
          );
          return q;
        },
        or(expr: string) {
          const clauses = expr.split(",").map((s) => s.trim());
          state.filters.push((r) =>
            clauses.some((c) => {
              const isNull = /^([a-zA-Z0-9_]+)\.is\.null$/.exec(c);
              if (isNull) return r[isNull[1]] == null;
              const lte = /^([a-zA-Z0-9_]+)\.lte\.(.+)$/.exec(c);
              if (lte) {
                const raw = r[lte[1]];
                return raw != null && Date.parse(String(raw)) <= Date.parse(lte[2]);
              }
              return false;
            }),
          );
          return q;
        },
        order(col: string, opts?: { ascending?: boolean }) {
          state.orderBy = { col, ascending: opts?.ascending !== false };
          return q;
        },
        range(from: number, to: number) {
          void from;
          void to;
          return q;
        },
        limit(n: number) {
          state.limitVal = n;
          return q;
        },
        single: () => Promise.resolve(exec("single")),
        maybeSingle: () => Promise.resolve(exec("maybe")),
        then: (
          resolve: (v: unknown) => unknown,
          reject?: (e: unknown) => unknown,
        ) => Promise.resolve(exec("many")).then(resolve, reject),
      };
      return q;
    },
  };
  return db;
}

function buildHookParams(
  overrides: Partial<UseNewsletterPublishAndDispatchParams> = {},
): UseNewsletterPublishAndDispatchParams {
  return {
    activeStep: "send",
    setActiveStep: vi.fn(),
    cadence: "weekly",
    autoMeta: {
      cadence: "weekly",
      year: 2026,
      month: 12,
      weekOfMonth: 3,
      dateStr: "2026-12-15",
      slug: "2026-W51",
      yearMonthLabel: "2026년 12월 3주차",
      rangeLabel: "12.14~12.20",
      issueNumber: 1,
      titleSuggestion: "주간 소식",
    } as UseNewsletterPublishAndDispatchParams["autoMeta"],
    issueDateStr: "2026-12-15",
    setIssueDateStr: vi.fn(),
    editionId: EDITION_A_UUID,
    setEditionId: vi.fn(),
    effectiveSlotSlug: "2026-W51",
    draftSlotSlugOverride: null,
    setDraftSlotSlugOverride: vi.fn(),
    editions: [],
    setEditions: vi.fn(),
    selectedSavedEdition: {
      id: EDITION_A_UUID,
      slug: "2026-W51",
      title: "주간 소식",
      status: "draft",
      updatedAt: "2026-12-15T01:00:00Z",
      publishedAt: null,
      dealCount: 1,
      hasBriefing: true,
    },
    isPublished: false,
    setIsPublished: vi.fn(),
    republishAsToday: false,
    publishedUrl: null,
    setPublishedUrl: vi.fn(),
    saveState: "saved",
    setSaveState: vi.fn(),
    setLocalStorageMode: vi.fn(),
    setLastSavedAt: vi.fn(),
    headline: "주간 소식",
    summary: "",
    briefingTitle: "브리핑",
    briefingBody: F05.bodies[0],
    regionFocus: "마포구",
    marketTemp: null,
    toneStance: "neutral",
    showMarketTempBadge: false,
    monthlyRegion: "gbd",
    monthlyPairId: "molit_bok",
    monthlyCharts: [],
    deals: [{ id: "d-A", title: "가상 강변빌딩", address: "마포구 동교동", price: "70~80억", yield: "4.2%", photoUrl: null }],
    selectedDealIds: ["d-A"],
    dealComments: { "d-A": "유지" },
    unitIssues: [
      { id: F05.articleOrder[0][0], title: "기사 1", brief: "요약 1", memoTone: "amber" },
      { id: F05.articleOrder[0][1], title: "기사 2", brief: "요약 2", memoTone: "sky" },
    ],
    preferredRegions: ["마포구"],
    preferredChannels: ["real_estate"],
    sections: [
      { id: "field_note", enabled: true },
      { id: "news_curation", enabled: true },
      { id: "featured_deals", enabled: true },
    ],
    isSectionEnabled: () => true,
    targetSegment: "all",
    sendMode: "now",
    subscriberCount: 3,
    selectedAudienceCount: 3,
    eligibleAudienceCount: 3,
    segmentCounts: { all: 3, buyer: 3, seller: 0 },
    segmentEligibleCounts: { all: 3, buyer: 3, seller: 0 },
    setSubscriberCount: vi.fn(),
    setSegmentCounts: vi.fn(),
    setSegmentEligibleCounts: vi.fn(),
    setSubscribersLoadError: vi.fn(),
    setSendDisabled: vi.fn(),
    onForceWebOnlySendMode: vi.fn(),
    autosaveStatus: "saved",
    onOpenConflictCompare: vi.fn(),
    brokerId: BROKER_A_UUID,
    brokerSlug: "broker-a",
    setBrokerSlug: vi.fn(),
    brokerName: "갑중개사",
    brokerOffice: "가상공인",
    brokerPhone: "02-000-0000",
    savingLockRef: { current: false },
    scopeUidRef: { current: BROKER_A_UUID },
    hydratedSlotKeyRef: { current: null },
    serverRegionFocusByIdRef: { current: new Map() },
    lastSyncedRegionFocusRef: { current: "마포구" },
    autosave: { syncUpdatedAt: vi.fn(), markClean: vi.fn() },
    buildEditionRegionPatchPayload: vi.fn(() => ({})),
    syncUrlParams: vi.fn(),
    handleSelectStep: vi.fn(),
    setStatusBanner: vi.fn(),
    ...overrides,
  };
}

describe("R2-G05: 뉴스 검수 뒤 원고·수신자 재확인, 실패 닫힘, 멱등성 및 예약 범위 격리", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-12-15T05:00:00.000Z")); // 14:00 KST (outside quiet hours)
    vi.clearAllMocks();
    hoisted.sentEmails = [];
    hoisted.sentKakaos = [];
    hoisted.authCtx = {
      userId: BROKER_A_UUID,
      slug: "broker-a",
      brokerKeys: ["broker-a", BROKER_A_UUID],
      displayName: "갑중개사",
    };
    vi.stubEnv("MAGAZINE_SEND_ENABLED", "true");
    vi.stubEnv("MAGAZINE_SEND_DRY_RUN", "false");
    vi.stubEnv("APP_BASE_URL", "https://www.credeal.net");
    vi.stubEnv("UNSUBSCRIBE_SECRET", "g05-test-unsub-secret-at-least-32-characters!!");
    vi.stubEnv("RESEND_API_KEY", "re_g05_test_key");
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  // =========================================================================
  // Probe AST / VM equivalence
  // =========================================================================
  it("AST/VM Probe equivalence: top-level FunctionDeclarations from edition-dispatch.ts execute cleanly in vm.runInNewContext", async () => {
    const filePath = path.resolve(
      process.cwd(),
      "src/app/(broker)/broker/magazine-editor/_lib/edition-dispatch.ts",
    );
    const src = fs.readFileSync(filePath, "utf8");
    const funcs = ts
      .createSourceFile(filePath, src, ts.ScriptTarget.Latest, true)
      .statements.filter((x) => ts.isFunctionDeclaration(x));
    const raw = funcs.map((x) => x.getText()).join("\n");
    const js = ts.transpileModule(raw, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText;

    let status = 200;
    let content: Record<string, unknown> = {};
    const ctx = {
      exports: {} as Record<string, unknown>,
      fetch: async (url: string) =>
        new Response(JSON.stringify(url.includes("editions") ? content : {}), {
          status: url.includes("editions") ? status : 200,
        }),
    };
    vm.runInNewContext(js, ctx);

    const k = ctx.exports.computeNewsletterDraftRevisionKey as typeof computeNewsletterDraftRevisionKey;
    const f = ctx.exports.fetchLiveSendPreflight as typeof fetchLiveSendPreflight;

    const base = {
      editionId: "D",
      headline: "주간 소식",
      briefingBody: F05.bodies[0],
      selectedDealIds: ["A"],
      dealComments: { A: "유지" },
      unitIssueCount: 2,
      targetSegment: "all" as const,
    };
    expect(k(base) === k({ ...base, briefingBody: F05.bodies[1] })).toBe(false);
    expect(k(base) !== k({ ...base, briefingBody: "월세 하락세" })).toBe(true);

    status = 404;
    content = {};
    const p404 = await f({
      editionId: "D",
      targetSegment: "all",
      fallbackSubscriberCount: 3,
      fallbackSegmentCounts: { all: 3, buyer: 3, seller: 0 },
      fallbackSegmentEligibleCounts: { all: 3, buyer: 3, seller: 0 },
      fallbackRuntimeStatus: { sendEnabled: true, dryRun: true, hasResendKey: true },
    });
    expect(p404.emailBlocked).toBe(true);
    expect(p404.eligibleCount).toBe(0);
    expect(p404.queryError).toBeTruthy();
  });

  // =========================================================================
  // R2-G05-01 · F05 · 변경
  // =========================================================================
  it("R2-G05-01: same-length body meaning change, article swap/replace, comment/chart/schedule/recipient change all invalidate approval key & halt dispatch", async () => {
    const baseInput = {
      editionId: F05.editions[0],
      headline: "가상 주간 소식",
      briefingBody: F05.bodies[0], // '월세 상승'
      selectedDealIds: ["d-A"],
      dealComments: { "d-A": "유지" },
      unitIssueCount: 2,
      unitIssues: [
        { id: "N1", title: "이슈 1", brief: "본문 1", source: "매경" },
        { id: "N2", title: "이슈 2", brief: "본문 2", source: "한경" },
      ],
      monthlyCharts: [{ id: "c1", title: "거래량", unit: "건", asOf: "2026-11", series: [{ label: "11월", primaryValue: 10 }] }],
      dealVersions: { "d-A": "v1" },
      activeSections: [{ id: "field_note", enabled: true }],
      sendMode: "now" as const,
      issueDate: "2026-12-15",
      targetSegment: "all" as const,
      recipientIds: F05.segments[0],
    };

    const kBase = computeNewsletterDraftRevisionKey(baseInput);
    const kBodySameLen = computeNewsletterDraftRevisionKey({
      ...baseInput,
      briefingBody: F05.bodies[1], // '월세 하락' (same length!)
    });
    const kSwapArticles = computeNewsletterDraftRevisionKey({
      ...baseInput,
      unitIssues: [baseInput.unitIssues[1], baseInput.unitIssues[0]], // N2, N1
    });
    const kReplaceArticle = computeNewsletterDraftRevisionKey({
      ...baseInput,
      unitIssues: [
        baseInput.unitIssues[0],
        { id: "N3", title: "이슈 3", brief: "본문 3", source: "이데일리" },
      ],
    });
    const kCommentChanged = computeNewsletterDraftRevisionKey({
      ...baseInput,
      dealComments: { "d-A": "변경" },
    });
    const kChartChanged = computeNewsletterDraftRevisionKey({
      ...baseInput,
      monthlyCharts: [{ id: "c1", title: "거래량", unit: "건", asOf: "2026-12", series: [{ label: "12월", primaryValue: 12 }] }],
    });
    const kDealVersionChanged = computeNewsletterDraftRevisionKey({
      ...baseInput,
      dealVersions: { "d-A": "v2" },
    });
    const kModeChanged = computeNewsletterDraftRevisionKey({
      ...baseInput,
      sendMode: "schedule_0830",
    });

    expect(new Set([
      kBase,
      kBodySameLen,
      kSwapArticles,
      kReplaceArticle,
      kCommentChanged,
      kChartChanged,
      kDealVersionChanged,
      kModeChanged,
    ]).size).toBe(8);

    // Hook integration: open confirm -> change body to '월세 하락' -> confirm halts dispatch (0 calls)
    let distributeCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url.includes("/api/magazine/editions") && method === "GET") {
          return Response.json({
            ok: true,
            subscriberCount: 3,
            segmentCounts: { all: 3, buyer: 3, seller: 0 },
            segmentEligibleCounts: { all: 3, buyer: 3, seller: 0 },
            sendRuntimeStatus: { sendEnabled: true, dryRun: false, hasResendKey: true },
            editions: [{ id: EDITION_A_UUID, updated_at: "2026-12-15T01:00:00Z", title: "주간 소식" }],
          });
        }
        if (url.includes("/api/broker/magazine/distribute")) {
          distributeCalls += 1;
          return Response.json({ ok: true, sent: 3 });
        }
        return Response.json({ ok: true });
      }),
    );

    let hookRef!: ReturnType<typeof useNewsletterPublishAndDispatch>;
    function Harness(props: { body: string }) {
      hookRef = useNewsletterPublishAndDispatch(buildHookParams({ briefingBody: props.body }));
      return null;
    }
    const { rerender } = render(<Harness body={F05.bodies[0]} />);
    await act(async () => {
      await hookRef.handleSendSelected();
    });
    const firstKey = hookRef.pendingSendConfirm?.draftRevisionKey;
    expect(firstKey).toBeTruthy();

    // Mutate body with exact same length ('월세 하락')
    rerender(<Harness body={F05.bodies[1]} />);
    await act(async () => {
      await hookRef.confirmPendingSend();
    });
    expect(distributeCalls).toBe(0);
    expect(hookRef.pendingSendConfirm?.draftRevisionKey).not.toBe(firstKey);
    expect(hookRef.pendingSendConfirm?.countChangedNotice).toContain("원고 판이 변경되어 발송을 멈췄습니다");
  });

  // =========================================================================
  // R2-G05-02 · F05 · 응답
  // =========================================================================
  it("R2-G05-02: fail-closed on 404, 200 {}, 503, timeout, missing segment; distinguishes lookup failure from confirmed ok:0", async () => {
    const cases: Array<{
      name: string;
      handler: (url: string) => Promise<Response>;
      expectError: boolean;
      expectBlocked: boolean;
      expectStatus: "ok" | "error" | "confirmed_zero";
      expectEligible: number;
    }> = [
      {
        name: "ok:3",
        handler: async () =>
          Response.json({
            subscriberCount: 3,
            segmentCounts: { all: 3, buyer: 3, seller: 0 },
            segmentEligibleCounts: { all: 3, buyer: 3, seller: 0 },
            sendRuntimeStatus: { sendEnabled: true, dryRun: false, hasResendKey: true },
          }),
        expectError: false,
        expectBlocked: false,
        expectStatus: "ok",
        expectEligible: 3,
      },
      {
        name: "404",
        handler: async (url) =>
          url.includes("editions")
            ? new Response("{}", { status: 404 })
            : Response.json({ ok: true }),
        expectError: true,
        expectBlocked: true,
        expectStatus: "error",
        expectEligible: 0,
      },
      {
        name: "200:{}",
        handler: async (url) =>
          url.includes("editions")
            ? Response.json({})
            : Response.json({ ok: true }),
        expectError: true,
        expectBlocked: true,
        expectStatus: "error",
        expectEligible: 0,
      },
      {
        name: "503",
        handler: async (url) =>
          url.includes("editions")
            ? new Response("{}", { status: 503 })
            : Response.json({ ok: true }),
        expectError: true,
        expectBlocked: true,
        expectStatus: "error",
        expectEligible: 0,
      },
      {
        name: "timeout",
        handler: () => new Promise<Response>(() => {}),
        expectError: true,
        expectBlocked: true,
        expectStatus: "error",
        expectEligible: 0,
      },
      {
        name: "missing segment",
        handler: async (url) =>
          url.includes("editions")
            ? Response.json({
                subscriberCount: 3,
                segmentEligibleCounts: { all: 3, buyer: 3, seller: null },
              })
            : Response.json({ ok: true }),
        expectError: true,
        expectBlocked: true,
        expectStatus: "error",
        expectEligible: 0,
      },
      {
        name: "ok:0",
        handler: async () =>
          Response.json({
            subscriberCount: 0,
            segmentCounts: { all: 0, buyer: 0, seller: 0 },
            segmentEligibleCounts: { all: 0, buyer: 0, seller: 0 },
            sendRuntimeStatus: { sendEnabled: true, dryRun: false, hasResendKey: true },
          }),
        expectError: false,
        expectBlocked: true,
        expectStatus: "confirmed_zero",
        expectEligible: 0,
      },
    ];

    const results: Array<{ name: string; status: string | undefined; blocked: boolean; error: string | null; eligible: number }> = [];
    for (const c of cases) {
      vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => c.handler(String(input))));
      const res = await fetchLiveSendPreflight({
        editionId: EDITION_A_UUID,
        targetSegment: "all",
        fallbackSubscriberCount: 3,
        fallbackSegmentCounts: { all: 3, buyer: 3, seller: 0 },
        fallbackSegmentEligibleCounts: { all: 3, buyer: 3, seller: 0 },
        fallbackRuntimeStatus: { sendEnabled: true, dryRun: false, hasResendKey: true },
        timeoutMs: 25,
      });
      expect(Boolean(res.queryError), `${c.name} queryError`).toBe(c.expectError);
      expect(res.emailBlocked, `${c.name} emailBlocked`).toBe(c.expectBlocked);
      expect(res.lookupStatus, `${c.name} lookupStatus`).toBe(c.expectStatus);
      expect(res.eligibleCount, `${c.name} eligibleCount`).toBe(c.expectEligible);
      results.push({
        name: c.name,
        status: res.lookupStatus,
        blocked: res.emailBlocked,
        error: res.queryError,
        eligible: res.eligibleCount,
      });
    }
    expect(results.find((r) => r.name === "404")?.status).toBe("error");
    expect(results.find((r) => r.name === "ok:0")?.status).toBe("confirmed_zero");
  });

  // =========================================================================
  // R2-G05-03 · F05 · 권한
  // =========================================================================
  it("R2-G05-03: same-count recipient swap ([갑,을,병] vs [갑,을,정]) invalidates approval, blocks revoked consent & cross-broker access", async () => {
    const kSet1 = computeNewsletterDraftRevisionKey({
      editionId: F05.editions[0],
      headline: "제목",
      briefingBody: F05.bodies[0],
      selectedDealIds: ["d-A"],
      dealComments: { "d-A": "유지" },
      unitIssueCount: 1,
      targetSegment: "all",
      recipientIds: F05.segments[0], // 갑, 을, 병
    });
    const kSet1Reordered = computeNewsletterDraftRevisionKey({
      editionId: F05.editions[0],
      headline: "제목",
      briefingBody: F05.bodies[0],
      selectedDealIds: ["d-A"],
      dealComments: { "d-A": "유지" },
      unitIssueCount: 1,
      targetSegment: "all",
      recipientIds: ["병", "갑", "을"],
    });
    const kSet2 = computeNewsletterDraftRevisionKey({
      editionId: F05.editions[0],
      headline: "제목",
      briefingBody: F05.bodies[0],
      selectedDealIds: ["d-A"],
      dealComments: { "d-A": "유지" },
      unitIssueCount: 1,
      targetSegment: "all",
      recipientIds: F05.segments[1], // 갑, 을, 정 (same count 3!)
    });
    expect(kSet1).toBe(kSet1Reordered);
    expect(kSet1).not.toBe(kSet2);

    // Hook level: 3 -> 3 recipient swap between modal open and confirm halts dispatch
    let currentRecipients = F05.segments[0];
    let distributeCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url.includes("/api/magazine/editions") && method === "GET") {
          return Response.json({
            ok: true,
            subscriberCount: 3,
            segmentCounts: { all: 3, buyer: 3, seller: 0 },
            segmentEligibleCounts: { all: 3, buyer: 3, seller: 0 },
            recipientIds: currentRecipients,
            sendRuntimeStatus: { sendEnabled: true, dryRun: false, hasResendKey: true },
            editions: [{ id: EDITION_A_UUID, updated_at: "2026-12-15T01:00:00Z", title: "주간 소식" }],
          });
        }
        if (url.includes("/api/broker/magazine/distribute")) {
          distributeCalls += 1;
          return Response.json({ ok: true, sent: 3 });
        }
        return Response.json({ ok: true });
      }),
    );

    let hookRef!: ReturnType<typeof useNewsletterPublishAndDispatch>;
    function Harness() {
      hookRef = useNewsletterPublishAndDispatch(buildHookParams());
      return null;
    }
    render(<Harness />);
    await act(async () => {
      await hookRef.handleSendSelected();
    });
    expect(hookRef.pendingSendConfirm?.eligibleCount).toBe(3);

    currentRecipients = F05.segments[1]; // swap 병 -> 정 (still 3!)
    await act(async () => {
      await hookRef.confirmPendingSend();
    });
    expect(distributeCalls).toBe(0);
    expect(hookRef.pendingSendConfirm?.countChangedNotice).toContain("수신 대상 구성이 변경되어 발송을 멈췄습니다");

    // Domain level: revoked consent gets 0 emails even if status='active'
    const db = createStatefulDb({
      broker_profiles: [{ id: "bp-a", user_id: BROKER_A_UUID, slug: "broker-a", contact_email: "a@sim.local" }],
      profiles: [{ id: BROKER_A_UUID, display_name: "갑중개사", phone: "02-000-0000" }],
      user_subscriptions: [{ id: "us-1", user_id: BROKER_A_UUID, tier: "free", status: "active" }],
      magazine_editions: [
        { id: EDITION_A_UUID, broker_id: "broker-a", broker_user_id: BROKER_A_UUID, status: "published", title: "주간 소식", content: {} },
      ],
      magazine_subscribers: [
        {
          id: SUB_1_UUID,
          broker_id: "broker-a",
          subscriber_name: "갑",
          subscriber_email: "gap@sim.local",
          channel: "email",
          status: "active",
          consent_status: "confirmed",
          confirm_status: "confirmed",
          marketing_consent_at: "2026-10-01T00:00:00Z",
          segment: "all",
        },
        {
          id: SUB_2_UUID,
          broker_id: "broker-a",
          subscriber_name: "을",
          subscriber_email: "eul@sim.local",
          channel: "email",
          status: "active",
          consent_status: "revoked",
          confirm_status: "confirmed",
          marketing_consent_at: "2026-10-01T00:00:00Z",
          segment: "all",
        },
      ],
      email_suppressions: [],
      magazine_dispatch_logs: [],
      activity_events: [],
    });

    const distRes = await distributeMagazine(
      db as unknown as MagazineDbClient,
      "broker-a",
      { id: EDITION_A_UUID, title: "주간 소식", date: "2026-12-15" },
      { now: new Date("2026-12-15T05:00:00Z"), dryRun: false },
    );
    expect(distRes.sent).toBe(1);
    expect(hoisted.sentEmails.map((e) => e.to)).toEqual(["gap@sim.local"]);

    // Cross-broker ownership rejection on distribute API
    hoisted.serviceDb = db;
    hoisted.authCtx = {
      userId: BROKER_B_UUID,
      slug: "broker-b",
      brokerKeys: ["broker-b", BROKER_B_UUID],
      displayName: "을중개사",
    };
    const crossRes = await distributePOST(
      new NextRequest("https://www.credeal.net/api/broker/magazine/distribute", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ editionId: EDITION_A_UUID, title: "주간 소식" }),
      }),
    );
    expect(crossRes.status).toBe(404);
  });

  // =========================================================================
  // R2-G05-04 · F05 · 웹 전용
  // =========================================================================
  it("R2-G05-04: web-only publish with 0 subscribers or paused send requires title, publishes 1 web link, and makes 0 email/schedule/kakao calls", async () => {
    let issuePosts = 0;
    let distributePosts = 0;
    let kakaoCalls = 0;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url.includes("/api/magazine/issues") && method === "POST") {
          issuePosts += 1;
          return Response.json({
            ok: true,
            id: EDITION_A_UUID,
            editionId: EDITION_A_UUID,
            brokerSlug: "broker-a",
            publicUrl: `https://www.credeal.net/magazine/broker-a/2026-12-15?edition=${EDITION_A_UUID}`,
          });
        }
        if (url.includes("/api/broker/magazine/distribute")) {
          distributePosts += 1;
          return Response.json({ ok: true });
        }
        return Response.json({ ok: true });
      }),
    );
    vi.stubGlobal("Kakao", {
      Share: {
        sendDefault: () => {
          kakaoCalls += 1;
        },
      },
    });

    const handleSelectStep = vi.fn();
    const setStatusBanner = vi.fn();
    let hookRef!: ReturnType<typeof useNewsletterPublishAndDispatch>;
    function Harness(props: { headline: string }) {
      hookRef = useNewsletterPublishAndDispatch(
        buildHookParams({
          editionId: null,
          headline: props.headline,
          sendMode: "web_only",
          userExplicitlyChoseWebOnly: true,
          subscriberCount: 0,
          selectedAudienceCount: 0,
          eligibleAudienceCount: 0,
          sendDisabled: true,
          handleSelectStep,
          setStatusBanner,
        }),
      );
      return null;
    }

    // 1) Missing title -> blocks publish, guides to title step
    const { rerender } = render(<Harness headline="   " />);
    await act(async () => {
      await hookRef.handlePublishWebOnly();
    });
    expect(handleSelectStep).toHaveBeenCalledWith("title", { preserveBanner: true });
    expect(setStatusBanner).toHaveBeenCalledWith(
      expect.objectContaining({ tone: "error", message: expect.stringContaining("표지 제목") }),
    );
    expect(hookRef.pendingPublishConfirm).toBeNull();
    expect(issuePosts).toBe(0);

    // 2) Valid title -> web-only confirm -> 1 web publish, 0 distribute/schedule/kakao
    rerender(<Harness headline="웹 전용 발행 호" />);
    await act(async () => {
      await hookRef.handlePublishWebOnly();
    });
    expect(hookRef.pendingPublishConfirm?.intent).toBe("publish_only");

    await act(async () => {
      await hookRef.confirmPendingPublish();
    });
    expect(issuePosts).toBe(1);
    expect(distributePosts).toBe(0);
    expect(kakaoCalls).toBe(0);
    expect(hoisted.sentEmails).toHaveLength(0);
    expect(setStatusBanner).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tone: "success",
        message: "웹에만 올렸어요. 고객에게 보낸 메일은 없습니다.",
      }),
    );
  });

  // =========================================================================
  // R2-G05-05 · F05 · 중복
  // =========================================================================
  it("R2-G05-05: double-click, lost-response retry, and concurrent requests execute at most 1 send per recipient via durable idempotency", async () => {
    const db = createStatefulDb({
      broker_profiles: [{ id: "bp-a", user_id: BROKER_A_UUID, slug: "broker-a", contact_email: "a@sim.local" }],
      profiles: [{ id: BROKER_A_UUID, display_name: "갑중개사", phone: "02-000-0000" }],
      user_subscriptions: [{ id: "us-1", user_id: BROKER_A_UUID, tier: "free", status: "active" }],
      magazine_editions: [
        { id: EDITION_A_UUID, broker_id: "broker-a", broker_user_id: BROKER_A_UUID, status: "published", title: "중복 검증 호", content: {} },
      ],
      magazine_subscribers: [
        {
          id: SUB_1_UUID,
          broker_id: "broker-a",
          subscriber_name: "갑",
          subscriber_email: "gap@sim.local",
          channel: "email",
          status: "active",
          consent_status: "confirmed",
          confirm_status: "confirmed",
          marketing_consent_at: "2026-10-01T00:00:00Z",
          segment: "all",
        },
        {
          id: SUB_2_UUID,
          broker_id: "broker-a",
          subscriber_name: "을",
          subscriber_email: "eul@sim.local",
          channel: "email",
          status: "active",
          consent_status: "confirmed",
          confirm_status: "confirmed",
          marketing_consent_at: "2026-10-01T00:00:00Z",
          segment: "all",
        },
      ],
      email_suppressions: [],
      magazine_dispatch_logs: [],
      activity_events: [],
    });
    hoisted.serviceDb = db;

    const reqBody = {
      editionId: EDITION_A_UUID,
      title: "중복 검증 호",
      date: "2026-12-15",
      target: "all",
      sync: true,
      approvalPlanKey: "plan-g05-05",
      clientRequestId: "req-g05-05-unique-1",
    };

    const makeReq = () =>
      new NextRequest("https://www.credeal.net/api/broker/magazine/distribute", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(reqBody),
      });

    // Concurrent double-tap
    const [r1, r2] = await Promise.all([distributePOST(makeReq()), distributePOST(makeReq())]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    const j1 = (await r1.json()) as Record<string, unknown>;
    const j2 = (await r2.json()) as Record<string, unknown>;
    expect(j1.sent).toBe(2);
    expect(j2.deduplicated).toBe(true);
    expect(hoisted.sentEmails).toHaveLength(2);

    // Lost-response retry with a DIFFERENT clientRequestId but SAME approvalPlanKey -> still max 1 email per recipient!
    const r3 = await distributePOST(
      new NextRequest("https://www.credeal.net/api/broker/magazine/distribute", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...reqBody,
          clientRequestId: "req-g05-05-retry-2",
        }),
      }),
    );
    expect(r3.status).toBe(200);
    // Still max 1 email per recipient (total 2)!
    expect(hoisted.sentEmails).toHaveLength(2);
    // Durable ledger recorded request
    expect(
      db.tables.activity_events.some((e) => e.event_type === "magazine_distribute_request"),
    ).toBe(true);

    // Cold-start / persisted ledger retry (new clientRequestId never seen in in-memory Map, pre-existing in activity_events)
    const coldReqId = "req-g05-05-cold-ledger";
    const coldPlanKey = "plan-g05-05-cold";
    const coldIdemKey = `${BROKER_A_UUID}:${EDITION_A_UUID}:all:now:${coldPlanKey}:${coldReqId}`;
    db.tables.activity_events.push({
      id: "ev-persisted-1",
      actor_id: BROKER_A_UUID,
      actor_role: "broker",
      event_type: "magazine_distribute_request",
      entity_type: "magazine_editions",
      created_at: new Date().toISOString(),
      metadata: {
        idempotency_key: coldIdemKey,
        status: 200,
        response: { success: true, sent: 2, persistedHit: true },
      },
    });
    const rCold = await distributePOST(
      new NextRequest("https://www.credeal.net/api/broker/magazine/distribute", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...reqBody,
          approvalPlanKey: coldPlanKey,
          clientRequestId: coldReqId,
        }),
      }),
    );
    expect(rCold.status).toBe(200);
    const jCold = (await rCold.json()) as Record<string, unknown>;
    expect(jCold.deduplicated).toBe(true);
    expect(jCold.persistedHit).toBe(true);
    expect(hoisted.sentEmails).toHaveLength(2);
  });

  // =========================================================================
  // R2-G05-06 · F05 · 예약
  // =========================================================================
  it("R2-G05-06: cancel_schedule requires editionId & isolates other editions; immediate send does not promote other editions; worker re-verifies consent & edition before sending", async () => {
    const db = createStatefulDb({
      broker_profiles: [{ id: "bp-a", user_id: BROKER_A_UUID, slug: "broker-a", contact_email: "a@sim.local" }],
      profiles: [{ id: BROKER_A_UUID, display_name: "갑중개사", phone: "02-000-0000" }],
      user_subscriptions: [{ id: "us-1", user_id: BROKER_A_UUID, tier: "free", status: "active" }],
      magazine_editions: [
        {
          id: EDITION_A_UUID,
          broker_id: "broker-a",
          broker_user_id: BROKER_A_UUID,
          status: "published",
          title: "첫 번째 호 E-A",
          updated_at: "2026-12-15T01:00:00Z",
          content: { approvalPlanKey: "plan-A" },
        },
        {
          id: EDITION_B_UUID,
          broker_id: "broker-a",
          broker_user_id: BROKER_A_UUID,
          status: "published",
          title: "두 번째 호 E-B",
          updated_at: "2026-12-15T01:00:00Z",
          content: { approvalPlanKey: "plan-B" },
        },
      ],
      magazine_subscribers: [
        {
          id: SUB_1_UUID,
          broker_id: "broker-a",
          subscriber_name: "갑",
          subscriber_email: "gap@sim.local",
          channel: "email",
          status: "active",
          consent_status: "confirmed",
          confirm_status: "confirmed",
          marketing_consent_at: "2026-10-01T00:00:00Z",
          segment: "all",
        },
        {
          id: SUB_2_UUID,
          broker_id: "broker-a",
          subscriber_name: "을",
          subscriber_email: "eul@sim.local",
          channel: "email",
          status: "active",
          consent_status: "confirmed",
          confirm_status: "confirmed",
          marketing_consent_at: "2026-10-01T00:00:00Z",
          segment: "all",
        },
      ],
      email_suppressions: [],
      magazine_dispatch_logs: [],
      activity_events: [],
    });
    hoisted.serviceDb = db;

    // 1) Schedule both E-A (S-A) and E-B (S-B)
    await enqueueMagazineDispatch(
      db as unknown as MagazineDbClient,
      "broker-a",
      {
        id: EDITION_A_UUID,
        title: "첫 번째 호 E-A",
        date: "2026-12-15",
        approvalPlanKey: "plan-A",
        batchId: F05.schedule[0],
        scheduleKey: F05.schedule[0],
      },
      { scheduledForIso: "2026-12-15T23:30:00.000Z", dryRun: false },
    );
    await enqueueMagazineDispatch(
      db as unknown as MagazineDbClient,
      "broker-a",
      {
        id: EDITION_B_UUID,
        title: "두 번째 호 E-B",
        date: "2026-12-15",
        approvalPlanKey: "plan-B",
        batchId: F05.schedule[1],
        scheduleKey: F05.schedule[1],
      },
      { scheduledForIso: "2026-12-15T23:30:00.000Z", dryRun: false },
    );
    expect(db.tables.magazine_dispatch_logs).toHaveLength(4);

    // 2) cancel_schedule WITHOUT editionId -> 400 EDITION_ID_REQUIRED, all 4 rows untouched
    const badCancel = await distributePOST(
      new NextRequest("https://www.credeal.net/api/broker/magazine/distribute", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "cancel_schedule" }),
      }),
    );
    expect(badCancel.status).toBe(400);
    expect((await badCancel.json()).error.code).toBe("EDITION_ID_REQUIRED");
    expect(db.tables.magazine_dispatch_logs).toHaveLength(4);

    // 3) cancel_schedule scoped to E-A & batch S-A -> removes ONLY E-A's 2 rows; E-B's S-B remains untouched!
    const okCancel = await distributePOST(
      new NextRequest("https://www.credeal.net/api/broker/magazine/distribute", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "cancel_schedule",
          editionId: EDITION_A_UUID,
          batchId: F05.schedule[0],
        }),
      }),
    );
    expect(okCancel.status).toBe(200);
    expect((await okCancel.json()).cancelled).toBe(2);
    expect(
      db.tables.magazine_dispatch_logs.filter((r) => r.edition_id === EDITION_A_UUID),
    ).toHaveLength(0);
    expect(
      db.tables.magazine_dispatch_logs.filter((r) => r.edition_id === EDITION_B_UUID),
    ).toHaveLength(2);

    // 4) Immediate send on E-A does NOT promote E-B's waiting S-B rows!
    const immRes = await distributePOST(
      new NextRequest("https://www.credeal.net/api/broker/magazine/distribute", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          editionId: EDITION_A_UUID,
          title: "첫 번째 호 E-A",
          date: "2026-12-15",
          async: true,
          approvalPlanKey: "plan-A",
          clientRequestId: "imm-ea-1",
        }),
      }),
    );
    expect(immRes.status).toBe(200);
    const ebRowsAfterImm = db.tables.magazine_dispatch_logs.filter(
      (r) => r.edition_id === EDITION_B_UUID,
    );
    expect(ebRowsAfterImm.every((r) => r.status === "retryable" && r.blocked_reason === "SCHEDULED_0830")).toBe(
      true,
    );

    // 5) Before E-B scheduled worker runs, SUB_2 revokes consent; SUB_1 stays consented.
    db.tables.magazine_subscribers[1].consent_status = "revoked";
    db.tables.magazine_subscribers[1].unsubscribed_at = "2026-12-15T12:00:00Z";
    // Make E-B due now and run worker only on E-B rows (remove E-A pending rows first to isolate E-B)
    db.tables.magazine_dispatch_logs = db.tables.magazine_dispatch_logs.filter(
      (r) => r.edition_id === EDITION_B_UUID,
    );
    for (const r of db.tables.magazine_dispatch_logs) {
      r.next_attempt_at = "2026-12-15T00:00:00.000Z";
    }

    await processMagazineDispatchQueueBatch(db as unknown as MagazineDbClient, {
      now: new Date("2026-12-16T00:00:00.000Z"), // 09:00 KST (outside quiet hours)
      gateDeps: { dryRun: false },
      paceMs: 0,
      rateLimitBaseDelayMs: 0,
    });
    expect(hoisted.sentEmails.map((e) => e.to)).toEqual(["gap@sim.local"]);

    // 6) Re-query failure or stale edition approval at worker dispatch time sends 0 emails
    hoisted.sentEmails = [];
    db.tables.magazine_dispatch_logs = [
      {
        id: "sched-stale-row",
        idempotency_key: "broker-a:2026-12-15:weekly:eb-stale:email",
        edition_id: EDITION_B_UUID,
        broker_id: "broker-a",
        broker_user_id: BROKER_A_UUID,
        subscriber_id: SUB_1_UUID,
        channel: "email",
        kind: "weekly",
        status: "pending_worker",
        blocked_reason: "SCHEDULED_0830",
        attempt_count: 0,
        created_at: "2026-12-15T00:00:00.000Z",
        updated_at: "2026-12-15T00:00:00.000Z",
        payload: {
          subscriberId: SUB_1_UUID,
          issueId: EDITION_B_UUID,
          brokerId: "broker-a",
          channel: "email",
          editionKey: "broker-a:2026-12-15:weekly",
          editionUrl: `https://www.credeal.net/magazine/broker-a/2026-12-15?edition=${EDITION_B_UUID}`,
          title: "두 번째 호 E-B",
          headline: "요약",
          marketTemp: "관망",
          date: "2026-12-15",
          kakaoTemplateId: "TPL",
          approvalPlanKey: "plan-B",
          scheduledForIso: "2026-12-15T23:30:00.000Z",
          requireReverify: true,
        },
      },
    ];
    // Simulate DB lookup error for edition re-verification
    db.failEditionsQuery = true;
    const workerOnDbFail = await processMagazineDispatchQueueBatch(
      db as unknown as MagazineDbClient,
      {
        now: new Date("2026-12-16T00:00:00.000Z"),
        gateDeps: { dryRun: false },
        paceMs: 0,
        rateLimitBaseDelayMs: 0,
      },
    );
    expect(workerOnDbFail.sent).toBe(0);
    expect(hoisted.sentEmails).toHaveLength(0);

    // Now DB recovers, but edition approvalPlanKey on server changed to plan-B-v2 -> still 0 emails!
    db.failEditionsQuery = false;
    db.tables.magazine_editions[1].content = { approvalPlanKey: "plan-B-v2" };
    const workerOnStale = await processMagazineDispatchQueueBatch(
      db as unknown as MagazineDbClient,
      {
        now: new Date("2026-12-16T00:00:00.000Z"),
        gateDeps: { dryRun: false },
        paceMs: 0,
        rateLimitBaseDelayMs: 0,
      },
    );
    expect(workerOnStale.sent).toBe(0);
    expect(workerOnStale.blocked).toBe(1);
    expect(hoisted.sentEmails).toHaveLength(0);
  });
});
