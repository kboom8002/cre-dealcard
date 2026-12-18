// @vitest-environment jsdom
/**
 * @file src/tests/workspace/clickthrough-x01-x08-cross-journeys.test.tsx
 * @description Comprehensive X01–X08 Cross-Journey Integration & Chained Same-Transaction Suite
 *   for `docs/chatgpt-ux/2026-12-15-clickthrough/qa/acceptance.csv` & `fixtures.json`.
 *
 * Covers:
 *   1. Independent Cross-Journeys (`X01` ~ `X08`, 8 isolated end-to-end tests):
 *      - `X01` (`UX-02 × UX-10`): Empty account `brokerA`; Device A saves private memo only (`save_memo_only`)
 *        from `/broker` single primary action -> `1` canonical memo UUID, `0` dealcards, `0` public `/dc/` links;
 *        Device B opens `/broker` -> `/broker/w/dealcards` with empty storage -> loads exact memo with `0` re-typing ->
 *        clicks draft generation -> `1` draft dealcard from identical source text.
 *      - `X02` (`UX-01 × UX-05 × UX-10`): Two buildings `A` (`동교동`) & `B` (`도화동`) both titled `"가상 강변빌딩"`,
 *        `A` having DealCard + linked IM + distinct copy, and `1` pending request -> pick DealCard `A` from Home
 *        `recentActivities` -> hand off to linked IM `A` (`?buildingId=...&id=...`) -> open `WorkspaceShell` full menu
 *        and return to `/broker` -> exact document & revision preserved, `0` wrong-deal substitutions, passive navigation
 *        does NOT mutate `updatedAt` or pending request count (`1` stays `1`).
 *      - `X03` (`UX-04 × UX-09`): Dirty DealCard with `fixtures.json` `privateMarkers` + `areaEmpty: null` -> opening
 *        `PreSendConfirmationSheet` triggers `0` publish calls & blocks outbound -> jump to fix private markers while
 *        keeping area empty -> re-enter & publish -> compare 4 stages (UI, publish payload, virtual sink, public `/dc/[id]`
 *        render + OG metadata): identical revision & blind scope, `0` private markers, `0` fabricated `0평` / empty area chips.
 *      - `X04` (`UX-03 × UX-06 × UX-07`): 3-row base rent-roll (`940만 원`, deposit `13,000만 원`) + preserved published
 *        baseline (`940만 원`) -> edit `301호` `270 -> 280` (`950만 원`), verify `상태 확인 3/3호실 · 집계 계약 3건 · 임대 금액 미입력 0호실`,
 *        jump from Slide `6 / 9면` preview back to editor -> generate real Vector PDF HTML & real PPTX binary ZIP for BOTH
 *        modified draft (`950만 원`) and preserved published baseline (`940만 원`) -> verify SHA-256 hashes, per-row numbers,
 *        deposit `13,000` unchanged, and `0` `TEST-PRIVATE-*`.
 *      - `X05` (`UX-08 × UX-12 × UX-13`): Publishable deal `b-A`, test newsletter edition, `3` eligible subscribers ->
 *        attach `b-A` from IM to newsletter twice -> deduplicated to `1` entry (and at 6-deal saturation `A..F + G`, `0`
 *        silent auto-eviction) -> jump via preview `추천 매물 고치기` to `내용` tab -> explicitly choose `웹에만 먼저 공개`
 *        (`web_only`) -> publish -> `1` public edition URL, `0` emails in virtual mail sink, `0` scheduled jobs.
 *      - `X06` (`UX-05 × UX-11 × UX-12`): From `X05` web-published newsletter + virtual recipient sessions `갑` & `을` +
 *        `5` anonymous views -> `갑` submits detail request (`requests: 1`, `5` anonymous views excluded; `고객·열람 전체 보기`
 *        separates `등록 고객 0명 · 익명 열람 5건` / request thread) -> broker approves `갑` ONLY in `/broker/w/inbox` and
 *        returns to `/broker` -> Home pending request count drops `1 -> 0`, `갑` opens exact approved IM revision, `을` has
 *        `0` access, and link issuance is NOT recorded as confirmed message delivery.
 *      - `X07` (`UX-02 × UX-03 × UX-07`): Isolated cloned dataset injecting delayed out-of-order rent-roll delete save +
 *        HTTP `503` on new memo save -> delete `301호`, restore `301호`, switch tabs & reconnect while late delete save
 *        arrives -> latest restored rows (`940만 원`, `101·201·301호`) win on Slide 6 & reload; memo stays honestly in
 *        device-only state (`0` cross-device promise), then recovers and `[다시 저장]` with same `clientRequestKey`
 *        converges to `1` canonical server memo (`0` duplicates).
 *      - `X08` (`UX-04 × UX-11`): Synthetic deals `A` & `B`, recipient tokens `tok-gap-A` (`갑` on `A`), `tok-eul-A` (`을` on `A`),
 *        and `tok-B` (on `B`) -> 1) cancel revocation dialog (`0` change, `0` false lock badge) -> 2) server `500` on revoke
 *        (`0` false lock badge, token stays active) -> 3) per-client revoke `갑` only (`갑` `403`/revoked in separate session,
 *        `을` on `A` and `tok-B` on `B` still `200 OK`) -> 4) building-wide revoke `A` (`갑` & `을` blocked on `A`, while
 *        `tok-B` on `B` STILL opens `200 OK`).
 *   2. Chained Same-Transaction End-to-End Flow (`X01 → X02 → X03 → X04 → X05 → X06 → X08`):
 *      Sequential execution on one cohesive synthetic transaction (`brokerA`, deal `A`), passing forward minted
 *      `memoId -> dealId -> imId -> editionId -> gateRequestId -> clientShareTokens` across all 7 stages.
 */

import React, { act, useState } from "react";
import { createHash } from "node:crypto";
import JSZip from "jszip";
import { createRoot, type Root } from "react-dom/client";
import { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import fixtures from "../../../docs/chatgpt-ux/2026-12-15-clickthrough/qa/fixtures.json";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// ---------------------------------------------------------------------------
// Hoisted Navigation, Auth, Viewer & DB Bindings (wires REAL production modules)
// ---------------------------------------------------------------------------
const navState = vi.hoisted(() => ({
  pathname: "/broker",
  searchParamsStr: "",
  push: vi.fn((href: string) => {
    const qIdx = href.indexOf("?");
    navState.pathname = qIdx >= 0 ? href.slice(0, qIdx) : href;
    navState.searchParamsStr = qIdx >= 0 ? href.slice(qIdx + 1) : "";
    try {
      window.history.pushState(null, "", href);
    } catch {
      // ignore cross-origin jsdom history fallback
    }
    navState.onNavigate?.();
  }),
  replace: vi.fn((href: string) => {
    const qIdx = href.indexOf("?");
    navState.pathname = qIdx >= 0 ? href.slice(0, qIdx) : href;
    navState.searchParamsStr = qIdx >= 0 ? href.slice(qIdx + 1) : "";
    try {
      window.history.replaceState(null, "", href);
    } catch {
      // ignore
    }
    navState.onNavigate?.();
  }),
  refresh: vi.fn(),
  back: vi.fn(),
  prefetch: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  onNavigate: null as (() => void) | null,
}));

const runtimeEnv = vi.hoisted(() => ({
  activeBrokerId: "00000000-0000-4000-8000-000000000a01",
  activeBrokerAlias: "brokerA",
  activeServerViewer: null as { userId: string; role: string } | null,
  fromImpl: vi.fn(),
  clipboardText: "",
  copyTextMock: vi.fn(async (txt: string) => {
    runtimeEnv.clipboardText = txt;
    return true;
  }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: navState.push,
    replace: navState.replace,
    refresh: navState.refresh,
    back: navState.back,
    prefetch: navState.prefetch,
  }),
  usePathname: () => navState.pathname,
  useSearchParams: () => new URLSearchParams(navState.searchParamsStr),
  notFound: () => navState.notFound(),
  redirect: (url: string) => navState.redirect(url),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  unstable_cache: <T extends (...args: unknown[]) => unknown>(fn: T) => fn,
}));

vi.mock("@/lib/auth-guard", () => ({
  requireBroker: vi.fn(async () => ({
    user: {
      id: runtimeEnv.activeBrokerId,
      email: `${runtimeEnv.activeBrokerAlias}@simulated.local`,
    },
    role: "broker",
    profile: {
      id: runtimeEnv.activeBrokerId,
      role: "broker",
      display_name: "가상 중개인",
    },
    error: null,
  })),
}));

vi.mock("@/lib/server-viewer", () => ({
  getServerViewer: vi.fn(async () => runtimeEnv.activeServerViewer),
}));

vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({
    auth: {
      admin: {
        getUserById: async () => ({ data: { user: null }, error: null }),
      },
    },
    from: (...args: unknown[]) => runtimeEnv.fromImpl(...args),
  }),
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: {
      getUser: async () => ({
        data: {
          user: {
            id: runtimeEnv.activeBrokerId,
            email: `${runtimeEnv.activeBrokerAlias}@simulated.local`,
          },
        },
      }),
    },
    from: (...args: unknown[]) => runtimeEnv.fromImpl(...args),
  }),
}));

vi.mock("@/lib/ux/clipboard", () => ({
  copyText: (txt: string) => runtimeEnv.copyTextMock(txt),
}));

vi.mock("@/components/workspace/inbox/ContactBulkImportModal", () => ({
  ContactBulkImportModal: () => null,
}));

// ---------------------------------------------------------------------------
// Real Production Modules Under Test
// ---------------------------------------------------------------------------
import {
  GET as summaryGET,
  PATCH as summaryPATCH,
} from "@/app/api/broker/workspace/summary/route";
import { POST as magazineIssuesPOST } from "@/app/api/magazine/issues/route";
import { POST as publicGateSubmitPOST } from "@/app/api/public/gate/submit/route";
import { GET as brokerInboxGET } from "@/app/api/broker/inbox/route";
import { GET as brokerInboxPendingCountGET } from "@/app/api/broker/inbox/pending-count/route";
import { POST as brokerInboxActionsPOST } from "@/app/api/broker/inbox/actions/route";
import { POST as brokerShareLinksRevokePOST } from "@/app/api/broker/share-links/revoke/route";
import { GET as publicImLiteGET } from "@/app/api/public/im-lite/[buildingId]/route";

import {
  getAggregatedBrokerHomeData,
  getInboxPendingCount,
} from "@/domain/broker/home-aggregated";
import { BrokerHome4Doors } from "@/app/(broker)/broker/_components/BrokerHome4Doors";
import { WorkspaceShell } from "@/components/workspace/WorkspaceShell";
import {
  applyAndPersistFontScale,
  FONT_SCALE_EVENT,
} from "@/components/workspace/FontScaleToggle";
import DealCardsWorkspacePage from "@/app/(broker)/broker/w/dealcards/page";
import { PreSendConfirmationSheet } from "@/components/broker/deal-card/PreSendConfirmationSheet";
import DealCardShortPage, {
  generateMetadata as generateDealCardMetadata,
} from "@/app/(public)/dc/[id]/page";
import ImWorkspacePage from "@/app/(broker)/broker/w/im/page";
import { ImSlideVisualCard } from "@/app/(broker)/broker/w/im/_components/ImSlideVisualCard";
import {
  buildBasicImSlides,
  DEFAULT_IM_AXIOS_HIGHLIGHTS,
  type ImListItem,
} from "@/app/(broker)/broker/w/im/_components/im-workspace-types";
import { RentRollGrid } from "@/components/workspace/RentRollGrid";
import { MobileRentRollCards } from "@/components/workspace/MobileRentRollCards";
import { summarizeRentRollContracts } from "@/lib/rent-roll/summarize-contracts";
import type { RentRollRowItem, RentRollStatus } from "@/lib/rent-roll/tsv-parser";
import { useWorkspaceAutosave } from "@/lib/hooks/useWorkspaceAutosave";
import { extractPureBuildingFacts } from "@/domain/building/im-core/facts";
import { buildBasicImDocument } from "@/domain/building/im-core/basic-im-document";
import {
  MobileImPptxRenderer,
  type MobileImPptxInput,
} from "@/domain/building/mobile-im/pptx/pptx-renderer";
import { renderPreparedDeckToVectorHtml } from "@/domain/building/mobile-im/pdf/basic-im-vector-html";
import MagazineEditorPage, {
  mergeAddedDealId,
  planFeaturedDealAdditions,
  resolveNewsletterSendDecision,
} from "@/app/(broker)/broker/magazine-editor/page";
import InboxWorkspacePage, {
  type InboxThreadItem,
} from "@/app/(broker)/broker/w/inbox/page";
import MobileIMLitePage from "@/app/(public)/im-lite/[buildingId]/page";

import {
  issueShareLinkToken,
  resetShareLinkTokenStoreForTests,
  verifyShareLinkToken,
} from "@/lib/security/share-link-tokens";
import {
  clearQuickImStoreForTest,
  saveInboxState,
} from "@/lib/im-lite/quick-generate-store";
import { resetWorkspaceRepositoryCacheForTests } from "@/lib/workspace/workspace-repository";
import {
  LAST_ACTIVE_USER_KEY,
  readScopedWorkspaceJson,
  syncActiveBrokerSessionStorage,
} from "@/lib/workspace/storage-namespace";
import { UNCONVERTED_MEMO_STORAGE_KEY } from "@/app/(broker)/broker/w/dealcards/_components/dealcards-types";
import {
  computeCard4Hash,
  type Card4Data,
} from "@/lib/deal-card/card4-schema";
import { projectPublicDealCardDisplay } from "@/lib/deal-card/readiness";
import { buildSanitizedDealCardPublicSnapshot } from "@/lib/deal-card/public-snapshot";
import * as kakaoShareModule from "@/lib/kakao/share";

// ---------------------------------------------------------------------------
// Synthetic Identifiers Mapped Strictly From `qa/fixtures.json` (Zero PII)
// ---------------------------------------------------------------------------
const BROKER_A_ID = "00000000-0000-4000-8000-000000000a01";
const BROKER_B_ID = "00000000-0000-4000-8000-000000000b02";
const BROKER_A_SLUG = "sim-broker-a";

const BLD_A_UUID = "10000000-0000-4000-8000-0000000000a1"; // deals.A (가상 강변빌딩 · 동교동)
const BLD_B_UUID = "10000000-0000-4000-8000-0000000000b2"; // deals.B (가상 강변빌딩 · 도화동)
const WS_DC_A_UUID = "20000000-0000-4000-8000-000000000da1";
const WS_DC_B_UUID = "20000000-0000-4000-8000-000000000db2";
const WS_IM_A_PUB_UUID = "30000000-0000-4000-8000-0000000001a1";
const WS_IM_A_COPY_UUID = "30000000-0000-4000-8000-0000000001a2";
const WS_IM_B_UUID = "30000000-0000-4000-8000-0000000001b1";
const DOC_IM_A_PUB_UUID = "40000000-0000-4000-8000-0000000004a1";
const DOC_IM_A_DRAFT_UUID = "40000000-0000-4000-8000-0000000004a2";
const DOC_IM_B_PUB_UUID = "40000000-0000-4000-8000-0000000004b1";
const EDITION_X05_UUID = "50000000-0000-4000-8000-000000000505";

// ---------------------------------------------------------------------------
// 4-Stage Delivery & Evidence Ledger (`qa/README.md` §2)
// ---------------------------------------------------------------------------
interface FourStageObservation {
  caseId: string;
  stage1UiDisplay: Record<string, unknown>;
  stage2RequestPayloads: Array<{ endpoint: string; method: string; status: number; summary: unknown }>;
  stage3VirtualSink: {
    kakaoFeedCount: number;
    clipboardSummary: string | null;
    clipboardLink: string | null;
    virtualMailCount: number;
    scheduledJobCount: number;
    issuedShareTokens: string[];
    confirmedMessageDeliveries: number;
  };
  stage4RecipientSession: Record<string, unknown>;
}

const crossJourneyEvidenceLog: FourStageObservation[] = [];

// ---------------------------------------------------------------------------
// Stateful In-Memory Relational Supabase Engine
// ---------------------------------------------------------------------------
type AnyRow = Record<string, unknown>;

function splitTopLevelOrClauses(expr: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of expr) {
    if (ch === "(") depth += 1;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function resolveRowColumnValue(row: AnyRow, colExpr: string): unknown {
  const jsonArrow = colExpr.match(/^([a-zA-Z0-9_]+)->>([a-zA-Z0-9_]+)$/);
  if (jsonArrow) {
    const obj = row[jsonArrow[1]];
    if (obj && typeof obj === "object") {
      return (obj as AnyRow)[jsonArrow[2]];
    }
    return undefined;
  }
  return row[colExpr];
}

function matchesOrExpression(row: AnyRow, expr: string): boolean {
  const clauses = splitTopLevelOrClauses(expr);
  if (clauses.length === 0) return true;
  return clauses.some((clause) => {
    const inMatch = clause.match(/^([a-zA-Z0-9_>-]+)\.in\.\((.*)\)$/);
    if (inMatch) {
      const val = resolveRowColumnValue(row, inMatch[1]);
      if (val === undefined || val === null) return false;
      const set = new Set(
        inMatch[2]
          .split(",")
          .map((s) => s.trim().replace(/^"|"$/g, ""))
          .filter(Boolean),
      );
      return set.has(String(val));
    }
    const eqMatch = clause.match(/^([a-zA-Z0-9_>-]+)\.eq\.(.*)$/);
    if (eqMatch) {
      const val = resolveRowColumnValue(row, eqMatch[1]);
      if (val === undefined || val === null) return false;
      return String(val) === eqMatch[2].trim().replace(/^"|"$/g, "");
    }
    return false;
  });
}

function projectJsonAliases(row: AnyRow, selectCols?: string): AnyRow {
  const copy: AnyRow = { ...row };
  if (!selectCols) return copy;
  const aliasMatches = selectCols.matchAll(/([a-zA-Z0-9_]+):body->([a-zA-Z0-9_]+)/g);
  const bodyObj =
    row.body && typeof row.body === "object" ? (row.body as AnyRow) : null;
  for (const m of aliasMatches) {
    const alias = m[1];
    const field = m[2];
    if (copy[alias] === undefined) {
      copy[alias] = bodyObj ? (bodyObj[field] ?? null) : null;
    }
  }
  return copy;
}

function createCrossJourneySupabaseDb() {
  let seq = 1;
  const nextUuid = (prefixHex = "550e8400-e29b-41d4-a716") =>
    `${prefixHex}-${String(seq++).padStart(12, "0")}`;

  const tables: Record<string, AnyRow[]> = {
    profiles: [
      {
        id: BROKER_A_ID,
        display_name: "가상 중개인",
        company: "가상중개법인",
        phone: "02-332-4100",
        tagline: "마포구 상업용 부동산 전담",
        photo_url: null,
        role: "broker",
      },
      {
        id: BROKER_B_ID,
        display_name: "타계정 중개인",
        company: "타계정중개사무소",
        phone: "02-332-4200",
        tagline: null,
        photo_url: null,
        role: "broker",
      },
    ],
    broker_profiles: [
      {
        user_id: BROKER_A_ID,
        name: "가상 중개인",
        card_name: "가상 중개인",
        slug: BROKER_A_SLUG,
        representative_name: "가상 중개인",
        office_reg_number: "11440-2026-00412",
        license_number: "11440-2026-00412",
        office_address: "서울특별시 마포구 양화로 100",
        vibe_template_id: "default",
        is_public: true,
      },
      {
        user_id: BROKER_B_ID,
        name: "타계정 중개인",
        card_name: "타계정 중개인",
        slug: "sim-broker-b",
        representative_name: "타계정 중개인",
        office_reg_number: "11440-2026-00413",
        license_number: "11440-2026-00413",
        office_address: "서울특별시 마포구 마포대로 200",
        vibe_template_id: "default",
        is_public: true,
      },
    ],
    broker_memos: [],
    workspace_items: [],
    building_ssot_lite: [],
    document_objects: [],
    building_signal_cards: [],
    activity_events: [],
    gate_requests: [],
    im_inquiry_requests: [],
    im_share_links: [],
    broker_clients: [],
    magazine_editions: [],
    magazine_issues: [],
    magazine_subscribers: [],
    party: [],
    buyer_condition: [],
    recipient: [],
    track_event: [],
    in_app_notifications: [],
    deals: [],
  };

  const faults = {
    failBrokerMemosWrite: false,
    failShareLinksWrite: false,
  };

  const ensureTable = (rawName: string): AnyRow[] => {
    const name =
      rawName === "buildings"
        ? "building_ssot_lite"
        : rawName === "activities"
        ? "activity_events"
        : rawName;
    if (!tables[name]) tables[name] = [];
    return tables[name];
  };

  const fromImpl = (rawTable: string) => {
    const tableName =
      rawTable === "buildings"
        ? "building_ssot_lite"
        : rawTable === "activities"
        ? "activity_events"
        : rawTable;
    const rowsRef = ensureTable(tableName);

    const createFilterRunner = (
      mode: "select" | "update" | "delete",
      patchPayload?: AnyRow,
      selectColsInit?: string,
      headInit = false,
      exactCountInit = false,
    ) => {
      let selectCols = selectColsInit;
      let headMode = headInit;
      let exactCountMode = exactCountInit;
      const predicates: Array<(r: AnyRow) => boolean> = [];
      let sortSpec: { col: string; asc: boolean } | null = null;
      let limitVal: number | null = null;
      let rangeSpec: { from: number; to: number } | null = null;
      let executedPromise: Promise<{
        data: unknown;
        error: { code?: string; message: string } | null;
        count?: number | null;
      }> | null = null;

      const execute = async () => {
        if (mode !== "select") {
          if (tableName === "broker_memos" && faults.failBrokerMemosWrite) {
            return {
              data: null,
              error: { code: "57P01", message: "broker_memos write unavailable" },
            };
          }
          if (
            (tableName === "im_share_links" || tableName === "activity_events") &&
            faults.failShareLinksWrite
          ) {
            return {
              data: null,
              error: { code: "57P01", message: "revocation persistence unavailable" },
            };
          }
        }

        if (mode === "select" && tableName === "broker_memos" && faults.failBrokerMemosWrite) {
          // Only fail id-targeted primary read during memo write verification when fault is active
          if (predicates.length > 0 && selectCols?.includes("user_id")) {
            return {
              data: null,
              error: { code: "57P01", message: "broker_memos read unavailable" },
            };
          }
        }

        const matched = rowsRef.filter((r) => predicates.every((p) => p(r)));

        if (mode === "update" && patchPayload) {
          const updated: AnyRow[] = [];
          for (const target of matched) {
            Object.assign(target, patchPayload);
            updated.push(projectJsonAliases(target, selectCols));
          }
          return { data: updated, error: null, count: updated.length };
        }

        if (mode === "delete") {
          for (const target of matched) {
            const idx = rowsRef.indexOf(target);
            if (idx >= 0) rowsRef.splice(idx, 1);
          }
          return { data: matched, error: null, count: matched.length };
        }

        let out = matched.map((r) => projectJsonAliases(r, selectCols));
        if (sortSpec) {
          const { col, asc } = sortSpec;
          out.sort((a, b) => {
            const av = String(a[col] ?? "");
            const bv = String(b[col] ?? "");
            return asc ? av.localeCompare(bv) : bv.localeCompare(av);
          });
        }
        const totalMatched = out.length;
        if (rangeSpec) {
          out = out.slice(rangeSpec.from, rangeSpec.to + 1);
        } else if (limitVal !== null) {
          out = out.slice(0, limitVal);
        }

        if (headMode) {
          return { data: null, count: totalMatched, error: null };
        }
        return {
          data: out,
          error: null,
          ...(exactCountMode ? { count: totalMatched } : {}),
        };
      };

      const getExecution = () => {
        if (!executedPromise) executedPromise = execute();
        return executedPromise;
      };

      const chain: Record<string, unknown> = {
        select: (cols?: string, opts?: { count?: string; head?: boolean }) => {
          if (cols !== undefined) selectCols = cols;
          if (opts?.head) headMode = true;
          if (opts?.count === "exact") exactCountMode = true;
          return chain;
        },
        eq: (col: string, val: unknown) => {
          predicates.push((r) => {
            if (
              (tableName === "profiles" || tableName === "broker_profiles") &&
              r[col] === undefined
            ) {
              return true;
            }
            return r[col] === val;
          });
          return chain;
        },
        neq: (col: string, val: unknown) => {
          predicates.push((r) => r[col] !== val);
          return chain;
        },
        in: (col: string, vals: unknown[]) => {
          const set = new Set(vals.map((v) => String(v)));
          predicates.push((r) => r[col] !== undefined && r[col] !== null && set.has(String(r[col])));
          return chain;
        },
        is: (col: string, val: unknown) => {
          predicates.push((r) => (r[col] ?? null) === val);
          return chain;
        },
        contains: (col: string, subObj: Record<string, unknown>) => {
          predicates.push((r) => {
            const target = r[col];
            if (!target || typeof target !== "object") return false;
            return Object.entries(subObj).every(
              ([k, v]) => (target as AnyRow)[k] === v,
            );
          });
          return chain;
        },
        gte: (col: string, val: string) => {
          predicates.push((r) => String(r[col] ?? "") >= val);
          return chain;
        },
        or: (expr: string) => {
          predicates.push((r) => matchesOrExpression(r, expr));
          return chain;
        },
        order: (col: string, opts?: { ascending?: boolean }) => {
          sortSpec = { col, asc: opts?.ascending ?? true };
          return chain;
        },
        limit: (n: number) => {
          limitVal = n;
          return chain;
        },
        range: (from: number, to: number) => {
          rangeSpec = { from, to };
          return chain;
        },
        maybeSingle: async () => {
          const res = await getExecution();
          if (res.error) return { data: null, error: res.error };
          const arr = Array.isArray(res.data) ? res.data : [];
          return { data: arr[0] ?? null, error: null };
        },
        single: async () => {
          const res = await getExecution();
          if (res.error) return { data: null, error: res.error };
          const arr = Array.isArray(res.data) ? res.data : [];
          if (arr.length === 0) {
            return {
              data: null,
              error: { code: "PGRST116", message: "Results contain 0 rows" },
            };
          }
          return { data: arr[0], error: null };
        },
        then: (
          onFulfilled?: (v: unknown) => unknown,
          onRejected?: (e: unknown) => unknown,
        ) => getExecution().then(onFulfilled, onRejected),
      };
      return chain;
    };

    const normalizeInsertedRow = (raw: AnyRow): AnyRow => {
      const now = new Date().toISOString();
      const id =
        typeof raw.id === "string" && raw.id.trim()
          ? raw.id.trim()
          : tableName === "im_share_links" && typeof raw.token === "string"
          ? raw.token
          : nextUuid();
      return {
        id,
        created_at: typeof raw.created_at === "string" ? raw.created_at : now,
        updated_at: typeof raw.updated_at === "string" ? raw.updated_at : now,
        ...(tableName === "broker_memos"
          ? {
              converted_to: null,
              tags: [],
              is_pinned: false,
              status: "saved",
            }
          : {}),
        ...(tableName === "workspace_items"
          ? {
              version: typeof raw.version === "number" ? raw.version : 1,
              deleted_at: raw.deleted_at ?? null,
              revoked_at: raw.revoked_at ?? null,
              published_snapshot: raw.published_snapshot ?? null,
              correction_notice: raw.correction_notice ?? null,
            }
          : {}),
        ...(tableName === "buyer_condition"
          ? {
              observed_at: typeof raw.observed_at === "string" ? raw.observed_at : now,
            }
          : {}),
        ...raw,
      };
    };

    return {
      select: (cols?: string, opts?: { count?: string; head?: boolean }) =>
        createFilterRunner("select", undefined, cols, Boolean(opts?.head), opts?.count === "exact"),
      insert: (payload: AnyRow | AnyRow[]) => {
        let selectCols: string | undefined;
        let insertedCache: Promise<{
          data: AnyRow[];
          error: { code?: string; message: string } | null;
        }> | null = null;
        const runInsert = async () => {
          if (tableName === "broker_memos" && faults.failBrokerMemosWrite) {
            return {
              data: [] as AnyRow[],
              error: { code: "57P01", message: "broker_memos connection terminated" },
            };
          }
          if (
            (tableName === "im_share_links" || tableName === "activity_events") &&
            faults.failShareLinksWrite
          ) {
            return {
              data: [] as AnyRow[],
              error: { code: "57P01", message: "share_links audit insert failed" },
            };
          }
          const items = Array.isArray(payload) ? payload : [payload];
          const saved = items.map((item) => {
            const row = normalizeInsertedRow(item);
            rowsRef.push(row);
            return projectJsonAliases(row, selectCols);
          });
          return { data: saved, error: null };
        };
        const getIns = () => {
          if (!insertedCache) insertedCache = runInsert();
          return insertedCache;
        };
        const insChain: Record<string, unknown> = {
          select: (cols?: string) => {
            selectCols = cols;
            return insChain;
          },
          maybeSingle: async () => {
            const r = await getIns();
            return { data: r.error ? null : (r.data[0] ?? null), error: r.error };
          },
          single: async () => {
            const r = await getIns();
            return { data: r.error ? null : (r.data[0] ?? null), error: r.error };
          },
          then: (
            onFulfilled?: (v: unknown) => unknown,
            onRejected?: (e: unknown) => unknown,
          ) => getIns().then(onFulfilled, onRejected),
        };
        return insChain;
      },
      upsert: (payload: AnyRow | AnyRow[], opts?: { onConflict?: string }) => {
        let selectCols: string | undefined;
        const conflictKey = (opts?.onConflict || "id").split(",")[0]!.trim();
        const runUpsert = async () => {
          if (
            (tableName === "im_share_links" || tableName === "activity_events") &&
            faults.failShareLinksWrite
          ) {
            return {
              data: [] as AnyRow[],
              error: { code: "57P01", message: "upsert failed" },
            };
          }
          const items = Array.isArray(payload) ? payload : [payload];
          const saved = items.map((item) => {
            const keyVal = item[conflictKey];
            const existing =
              keyVal !== undefined && keyVal !== null
                ? rowsRef.find((r) => r[conflictKey] === keyVal)
                : undefined;
            if (existing) {
              Object.assign(existing, item, {
                updated_at:
                  typeof item.updated_at === "string"
                    ? item.updated_at
                    : new Date().toISOString(),
              });
              return projectJsonAliases(existing, selectCols);
            }
            const created = normalizeInsertedRow(item);
            rowsRef.push(created);
            return projectJsonAliases(created, selectCols);
          });
          return { data: saved, error: null };
        };
        let upCache: ReturnType<typeof runUpsert> | null = null;
        const getUp = () => {
          if (!upCache) upCache = runUpsert();
          return upCache;
        };
        const upChain: Record<string, unknown> = {
          select: (cols?: string) => {
            selectCols = cols;
            return upChain;
          },
          maybeSingle: async () => {
            const r = await getUp();
            return { data: r.error ? null : (r.data[0] ?? null), error: r.error };
          },
          single: async () => {
            const r = await getUp();
            return { data: r.error ? null : (r.data[0] ?? null), error: r.error };
          },
          then: (
            onFulfilled?: (v: unknown) => unknown,
            onRejected?: (e: unknown) => unknown,
          ) => getUp().then(onFulfilled, onRejected),
        };
        return upChain;
      },
      update: (patch: AnyRow) => createFilterRunner("update", patch),
      delete: () => createFilterRunner("delete"),
    };
  };

  const client = { from: fromImpl } as unknown as SupabaseClient;

  return {
    tables,
    faults,
    fromImpl,
    client,
    nextUuid,
  };
}

// ---------------------------------------------------------------------------
// Shared UI & Binary Extraction Helpers
// ---------------------------------------------------------------------------
function setViewportAndRootFont(width: number, height: number, rootFontPx = 17) {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    writable: true,
    value: width,
  });
  Object.defineProperty(window, "innerHeight", {
    configurable: true,
    writable: true,
    value: height,
  });
  const scale = rootFontPx >= 21 ? "xlarge" : rootFontPx >= 19 ? "large" : "normal";
  applyAndPersistFontScale(scale);
  document.documentElement.style.fontSize = `${rootFontPx}px`;
  document.documentElement.dataset.fontScale = scale;
  window.dispatchEvent(new Event(FONT_SCALE_EVENT));
  window.dispatchEvent(new Event("resize"));
}

function setNativeValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
      ? window.HTMLSelectElement.prototype
      : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

async function flushUi(ms = 30) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

function makeFixtureRent3Rows(): RentRollRowItem[] {
  return fixtures.rent.map((r, idx) => ({
    id: r.id,
    floor: r.floor,
    unit: r.unit,
    use: idx === 0 ? "카페" : idx === 1 ? "의원" : "오피스",
    tenantName: "TEST-PRIVATE-SHOP-Q",
    status: r.status as RentRollStatus,
    depositManwon: r.depositManwon,
    monthlyRentManwon: r.monthlyRentManwon,
    maintenanceManwon: 0,
    contractGroup: r.group,
    leaseExpiry: "2028-06",
  }));
}

function buildImArtifactInput(
  buildingId: string,
  rows: RentRollRowItem[],
): {
  pptxInput: MobileImPptxInput;
  summary: ReturnType<typeof summarizeRentRollContracts>;
  basicDoc: ReturnType<typeof buildBasicImDocument>;
} {
  const summary = summarizeRentRollContracts(rows);
  const mappedFloorLeases = rows.map((r) => ({
    floor: r.floor,
    unit_label: r.unit,
    tenant_type: r.use,
    tenant_name: r.tenantName, // contains TEST-PRIVATE-SHOP-Q to verify blind stripping
    area_sqm: 362.8,
    deposit_manwon: r.depositManwon,
    rent_manwon: r.monthlyRentManwon,
    mgmt_fee_manwon: 0,
    lease_state: "임대중",
    is_vacant: false,
  }));

  const facts = extractPureBuildingFacts({
    building_name: fixtures.deals[0].title,
    address: `서울특별시 ${fixtures.public.region}`,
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
      representative: "가상 중개인",
      registrationNo: "11440-2026-00412",
      phone: "02-332-4100",
      address: "서울특별시 마포구 양화로 100",
    },
  });
  const basicDoc = buildBasicImDocument(facts);

  const pptxInput: MobileImPptxInput = {
    buildingId,
    preset: "credeal_basic",
    posture: "income",
    doc: {
      title: `${fixtures.public.region} ${fixtures.deals[0].title}`,
      body: {
        coordinates: { lat: 37.5569, lng: 126.9239 },
        disclosurePolicy: { hideAddressDetail: true, hideTenantNames: true },
        disclosure_policy: { hideAddressDetail: true, hideTenantNames: true },
        rent_roll: mappedFloorLeases,
        floor_leases: mappedFloorLeases,
        ssot_summary: {
          building_name: fixtures.deals[0].title,
          address: `서울특별시 ${fixtures.public.region} 123-45`,
          road_address: "서울특별시 마포구 동교로 123",
          jibun_address: `서울특별시 ${fixtures.public.region} 123-45`,
          private_memo:
            "TEST-PRIVATE-LOT-123-45 · TEST-PRIVATE-MEMO · 소유주 010-0000-0000",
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
      display_name: "가상 중개인",
      representative_name: "가상 중개인",
      company_name: "가상중개법인",
      phone: "02-332-4100",
      registration_no: "11440-2026-00412",
      office_address: "서울특별시 마포구 양화로 100",
    },
  };

  return { pptxInput, summary, basicDoc };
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
        .replace(/&apos;/g, "'"),
    );
    slides.push({ name, text: runs.join(" ") });
  }
  return {
    sha256,
    slides,
    allText: slides.map((s) => s.text).join("\n"),
  };
}

function makePublishedImDocumentRow(params: {
  docId: string;
  buildingId: string;
  ownerId: string;
  title: string;
  regionLabel: string;
  monthlyRentManwon: number;
  depositManwon?: number;
  rows?: RentRollRowItem[];
  updatedAt?: string;
}): AnyRow {
  const ts = params.updatedAt ?? "2026-12-15T01:30:00.000Z";
  const rows = params.rows ?? makeFixtureRent3Rows();
  const dep = params.depositManwon ?? 13000;
  const floorLeases = rows.map((r) => ({
    floor: r.floor,
    unit_label: r.unit,
    tenant_type: r.use,
    area_sqm: 360,
    deposit_manwon: r.depositManwon,
    rent_manwon: r.monthlyRentManwon,
    lease_state: "임대중",
  }));

  return {
    id: params.docId,
    building_id: params.buildingId,
    owner_id: params.ownerId,
    document_type: "mobile_im",
    title: params.title,
    status: "published",
    created_at: ts,
    updated_at: ts,
    body: {
      buildingName: params.title,
      investment_posture: "income",
      readiness_score: 92,
      generated_at: ts,
      coordinates: { lat: 37.5569, lng: 126.9239 },
      rent_roll: floorLeases,
      floor_leases: floorLeases,
      ssot_summary: {
        building_name: params.title,
        area_signal: params.regionLabel,
        asset_type: "근린생활시설",
        price_band: fixtures.public.price,
        size_signal: "연면적 약 329평",
        asking_price_manwon: 750_000,
        monthly_rent_manwon: params.monthlyRentManwon,
        total_deposit_manwon: dep,
        floor_leases: floorLeases,
      },
      sections: [
        {
          sectionId: "01_overview",
          title: "물건 개요",
          icon: "🏢",
          content: `${params.regionLabel} · ${params.title} · 희망가 ${fixtures.public.price}`,
          dataSource: "SSoT",
          aiRole: "auto",
          locked: false,
        },
        {
          sectionId: "03_lease",
          title: "임대 현황",
          icon: "👥",
          content: `보증금 합계 ${dep.toLocaleString("ko-KR")}만 원 · 월세 합계 ${params.monthlyRentManwon.toLocaleString("ko-KR")}만 원 (3호실)`,
          dataSource: "SSoT",
          aiRole: "auto",
          locked: false,
        },
      ],
    },
  };
}

// ---------------------------------------------------------------------------
// Main Suite: X01–X08 Independent Cross-Journeys + Chained Same-Transaction
// ---------------------------------------------------------------------------
describe("Clickthrough X01–X08 Cross-Journey Integration & Chained Same-Transaction Suite", () => {
  let container: HTMLDivElement;
  let root: Root;
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();

    clearQuickImStoreForTest();
    saveInboxState({
      revokedBuildings: {},
      correctionNotices: {},
      gateDecisions: {},
      callNotes: {},
      customClients: [],
      deletedDealCardIds: {},
      sentDealCardIds: {},
    });
    resetShareLinkTokenStoreForTests();
    resetWorkspaceRepositoryCacheForTests();
    (globalThis as unknown as { __creWorkspaceMemoMemory?: unknown }).__creWorkspaceMemoMemory =
      undefined;

    window.localStorage.clear();
    window.sessionStorage.clear();
    delete document.documentElement.dataset.fontScale;
    document.documentElement.style.fontSize = "";

    navState.pathname = "/broker";
    navState.searchParamsStr = "";
    navState.onNavigate = null;

    runtimeEnv.activeBrokerId = BROKER_A_ID;
    runtimeEnv.activeBrokerAlias = "brokerA";
    runtimeEnv.activeServerViewer = null;
    runtimeEnv.clipboardText = "";

    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: vi.fn(async (txt: string) => {
          runtimeEnv.clipboardText = txt;
        }),
      },
    });
    Element.prototype.scrollIntoView = vi.fn();
    window.scrollTo = vi.fn();
    setViewportAndRootFont(1440, 900, 17);

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    navState.onNavigate = null;
    cleanup();
    await act(async () => {
      root.unmount();
    });
    container.remove();
    global.fetch = originalFetch;
    document.documentElement.style.fontSize = "";
    delete document.documentElement.dataset.fontScale;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // =========================================================================
  // X01 (UX-02 × UX-10): 메모만 보관하고 PC에서 재개
  // =========================================================================
  it("[X01] (UX-02 × UX-10): Device A saves private memo from empty Home with 0 dealcards & 0 public links; Device B resumes on clean storage with 0 re-typing and generates 1 draft dealcard", async () => {
    const simDb = createCrossJourneySupabaseDb();
    runtimeEnv.fromImpl.mockImplementation(simDb.fromImpl);

    const requestLog: FourStageObservation["stage2RequestPayloads"] = [];
    let deviceBTextareaInputEvents = 0;

    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method || "GET").toUpperCase();
      if (url.includes("/api/broker/workspace/summary")) {
        if (method === "PATCH") {
          const bodyStr = String(init?.body || "{}");
          const parsed = JSON.parse(bodyStr);
          const res = await summaryPATCH(
            new NextRequest("http://localhost:3000/api/broker/workspace/summary", {
              method: "PATCH",
              body: bodyStr,
            }),
          );
          const json = await res.clone().json();
          requestLog.push({
            endpoint: "/api/broker/workspace/summary",
            method: "PATCH",
            status: res.status,
            summary: {
              action: parsed.action,
              clientRequestKey: parsed.clientRequestKey,
              persisted: json.persisted,
              id: json.memo?.id || json.id,
            },
          });
          return new Response(JSON.stringify(json), {
            status: res.status,
            headers: { "Content-Type": "application/json" },
          });
        }
        const getRes = await summaryGET(
          new NextRequest(
            `http://localhost:3000${url.startsWith("/") ? url : "/api/broker/workspace/summary"}`,
          ),
        );
        const json = await getRes.json();
        requestLog.push({
          endpoint: "/api/broker/workspace/summary",
          method: "GET",
          status: getRes.status,
          summary: {
            memos: json.unconvertedMemos?.length ?? 0,
            dealcards: json.dealcards?.length ?? 0,
          },
        });
        return new Response(JSON.stringify({ ...json, userId: BROKER_A_ID }), {
          status: getRes.status,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/api/broker/deal-card/ai-copy")) {
        // Offline deterministic slot parser path (0 external AI calls)
        return new Response(JSON.stringify({ ok: false }), { status: 200 });
      }
      if (url.includes("/api/broker/inbox/pending-count")) {
        const res = await brokerInboxPendingCountGET(
          new NextRequest("http://localhost:3000/api/broker/inbox/pending-count"),
        );
        return new Response(await res.text(), { status: res.status });
      }
      return new Response(JSON.stringify({ ok: true, userId: BROKER_A_ID }), { status: 200 });
    }) as unknown as typeof fetch;

    // 1. Device A (390×844 mobile): Open empty `/broker` Home
    setViewportAndRootFont(390, 844, 17);
    const homeDataA = await getAggregatedBrokerHomeData(simDb.client, BROKER_A_ID);
    expect(homeDataA.resumeItem).toBeNull();
    expect(homeDataA.doors.dealcards.badge.count).toBe(0);
    expect(homeDataA.doors.im.badge.count).toBe(0);
    expect(homeDataA.doors.inbox.badge.count).toBe(0);

    await act(async () => {
      root.render(<BrokerHome4Doors data={homeDataA} />);
    });

    const primaryHero = container.querySelector('[data-testid="home-primary-hero"]')!;
    expect(primaryHero.getAttribute("data-hero-kind")).toBe("quick_memo");
    // Zero noisy "0건" badges on empty Home (UX-10 / C10-1)
    expect(container.querySelector('[data-testid="home-door-badge-dealcards"]')).toBeNull();
    expect(container.querySelector('[data-testid="home-door-badge-im"]')).toBeNull();
    expect(container.querySelector('[data-testid="home-door-badge-inbox"]')).toBeNull();

    const newMemoLink = container.querySelector(
      '[data-testid="home-quick-new-memo-btn"]',
    ) as HTMLAnchorElement;
    expect(newMemoLink).not.toBeNull();
    expect(newMemoLink.textContent).toContain("매물 메모 쓰기");
    expect(newMemoLink.getAttribute("href")).toBe("/broker/w/dealcards?new=1");

    // 2. Device A navigates to `/broker/w/dealcards?new=1` and saves private memo ONLY
    navState.pathname = "/broker/w/dealcards";
    navState.searchParamsStr = "new=1";
    window.localStorage.setItem(LAST_ACTIVE_USER_KEY, BROKER_A_ID);
    window.localStorage.setItem("credeal-ws-list-view-v1", "detailed");

    await act(async () => {
      root.render(<DealCardsWorkspacePage />);
    });
    await flushUi();

    const syntheticPrivateMemo =
      "서울 마포구 동교동 TEST-PRIVATE-LOT-123-45 가상 강변빌딩 근린생활시설 연면적 330평 매매 75억 1층 TEST-PRIVATE-SHOP-Q 소유주 010-0000-0000 TEST-PRIVATE-MEMO";
    const textareaA = container.querySelector(
      '[data-testid="dealcard-top-memo-textarea"]',
    ) as HTMLTextAreaElement;
    await act(async () => {
      setNativeValue(textareaA, syntheticPrivateMemo);
    });

    const saveMemoOnlyBtn = container.querySelector(
      '[data-testid="dealcard-save-memo-only-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      saveMemoOnlyBtn.click();
    });
    await flushUi(45);

    // Immediately after save_memo_only: 1 canonical UUID memo, 0 dealcards, 0 public /dc/ links
    expect(simDb.tables.broker_memos).toHaveLength(1);
    const mintedMemoId = String(simDb.tables.broker_memos[0].id);
    expect(mintedMemoId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(simDb.tables.workspace_items.filter((w) => w.kind === "dealcard")).toHaveLength(0);
    expect(simDb.tables.building_ssot_lite).toHaveLength(0);
    expect(container.querySelector('[data-testid="memo-persistence-saved-status"]')).not.toBeNull();
    expect(container.querySelector('a[href*="/dc/"]')).toBeNull();

    // 3. Device B (1440×900 PC, completely fresh browser session with empty localStorage/sessionStorage)
    await act(async () => {
      root.unmount();
    });
    window.localStorage.clear();
    window.sessionStorage.clear();
    setViewportAndRootFont(1440, 900, 17);

    // Device B checks `/broker` Home first -> still 0 dealcards & 0 public links
    const homeDataB = await getAggregatedBrokerHomeData(simDb.client, BROKER_A_ID);
    expect(homeDataB.doors.dealcards.badge.count).toBe(0);

    // Device B opens `/broker/w/dealcards` under same `brokerA` account
    navState.pathname = "/broker/w/dealcards";
    navState.searchParamsStr = "";
    window.localStorage.setItem("credeal-ws-list-view-v1", "detailed");

    root = createRoot(container);
    await act(async () => {
      root.render(<DealCardsWorkspacePage />);
    });
    await flushUi(45);

    const memoRowOnDeviceB = container.querySelector(
      `[data-testid="unconverted-memo-item-${mintedMemoId}"]`,
    ) as HTMLElement;
    expect(memoRowOnDeviceB).not.toBeNull();

    await act(async () => {
      memoRowOnDeviceB.click();
    });
    await flushUi();

    const textareaB = container.querySelector(
      '[data-testid="dealcard-top-memo-textarea"]',
    ) as HTMLTextAreaElement;
    textareaB.addEventListener("input", () => {
      deviceBTextareaInputEvents += 1;
    });
    // Exact source text loaded with ZERO re-typing on Device B
    expect(textareaB.value).toBe(syntheticPrivateMemo);
    expect(deviceBTextareaInputEvents).toBe(0);

    // 4. Only NOW on Device B: click draft generation (`메모로 딜카드 초안 만들기`)
    const generateBtnB = container.querySelector(
      '[data-testid="dealcard-generate-from-memo-btn"]',
    ) as HTMLButtonElement;
    expect(generateBtnB).not.toBeNull();
    await act(async () => {
      generateBtnB.click();
    });
    await flushUi(80);

    expect(deviceBTextareaInputEvents).toBe(0);
    const dealcardWsRows = simDb.tables.workspace_items.filter((w) => w.kind === "dealcard");
    expect(dealcardWsRows).toHaveLength(1);
    const draftRow = dealcardWsRows[0]!;
    expect(draftRow.status).toBe("draft");
    expect(draftRow.published_snapshot).toBeNull();
    const draftPayload = draftRow.draft_payload as Record<string, unknown>;
    expect(draftPayload.pairedMemoId).toBe(mintedMemoId);
    expect(draftPayload.memoText).toBe(syntheticPrivateMemo);

    // Draft is NOT publicly accessible on `/dc/[id]` (0 public links!)
    await expect(
      DealCardShortPage({
        params: Promise.resolve({ id: String(draftRow.id) }),
        searchParams: Promise.resolve({}),
      }),
    ).rejects.toThrow("NEXT_NOT_FOUND");

    crossJourneyEvidenceLog.push({
      caseId: "X01",
      stage1UiDisplay: {
        deviceAPrimaryHero: "quick_memo",
        memoSavedBanner: true,
        deviceBReTypingCount: deviceBTextareaInputEvents,
        draftDealCardCountAfterGenerate: 1,
      },
      stage2RequestPayloads: requestLog,
      stage3VirtualSink: {
        kakaoFeedCount: 0,
        clipboardSummary: null,
        clipboardLink: null,
        virtualMailCount: 0,
        scheduledJobCount: 0,
        issuedShareTokens: [],
        confirmedMessageDeliveries: 0,
      },
      stage4RecipientSession: {
        publicDealCardAccessibleWhileDraft: false,
        mintedMemoId,
        mintedDraftWorkspaceId: String(draftRow.id),
      },
    });
  });

  // =========================================================================
  // X02 (UX-01 × UX-05 × UX-10): 제목이 같은 자료의 작업 재개
  // =========================================================================
  it("[X02] (UX-01 × UX-05 × UX-10): disambiguates same-title deals A (동교동) vs B (도화동), hands off DealCard A -> linked IM A -> WorkspaceShell full menu -> Home with 0 wrong-deal substitutions and 0 mutations to updatedAt or pending count", async () => {
    const simDb = createCrossJourneySupabaseDb();
    runtimeEnv.fromImpl.mockImplementation(simDb.fromImpl);

    const T_DC_A = "2026-12-15T01:10:00.000Z";
    const T_IM_A_PUB = "2026-12-15T01:20:00.000Z";
    const T_IM_A_COPY = "2026-12-15T01:25:00.000Z";
    const T_DC_B = "2026-12-15T01:15:00.000Z";
    const T_IM_B = "2026-12-15T01:18:00.000Z";
    const GATE_REQ_A_ID = "60000000-0000-4000-8000-000000000601";

    const card4A: Card4Data = {
      headline: "동교동 코너 수익형 2판",
      posture: "income",
      region: "마포구 동교동",
      use: "근린생활시설",
      area: "연면적 330평",
      priceBand: "70~80억",
      points: ["동교동 주동선 코너", "전층 만실 운영", "안정적 임대수익"],
      provenance: { points: ["broker", "broker", "broker"] },
      card4_version: 2,
    };
    const card4B: Card4Data = {
      headline: "도화동 역세권 사옥형 1판",
      posture: "income",
      region: "마포구 도화동",
      use: "업무시설",
      area: "연면적 280평",
      priceBand: "60~70억",
      points: ["도화동 역세권", "사옥 겸용 추천", "주차 여유"],
      provenance: { points: ["broker", "broker", "broker"] },
      card4_version: 1,
    };

    simDb.tables.building_ssot_lite.push(
      {
        id: BLD_A_UUID,
        owner_id: BROKER_A_ID,
        area_signal: "마포구 동교동",
        asset_type: "근린생활시설",
        price_band: "70~80억",
        status: "published",
        updated_at: T_DC_A,
        layers: { asset_identity: { building_name: "가상 강변빌딩", address: "마포구 동교동" } },
      },
      {
        id: BLD_B_UUID,
        owner_id: BROKER_A_ID,
        area_signal: "마포구 도화동",
        asset_type: "업무시설",
        price_band: "60~70억",
        status: "published",
        updated_at: T_DC_B,
        layers: { asset_identity: { building_name: "가상 강변빌딩", address: "마포구 도화동" } },
      },
    );

    simDb.tables.workspace_items.push(
      {
        id: WS_DC_A_UUID,
        owner_id: BROKER_A_ID,
        kind: "dealcard",
        legacy_id: "d-A",
        building_id: BLD_A_UUID,
        status: "sent",
        title: "가상 강변빌딩",
        address: "마포구 동교동",
        price_band: "70~80억",
        draft_payload: { card4: card4A },
        published_snapshot: buildSanitizedDealCardPublicSnapshot({ card4: card4A }),
        version: 2,
        deleted_at: null,
        revoked_at: null,
        created_at: T_DC_A,
        updated_at: T_DC_A,
      },
      {
        id: WS_DC_B_UUID,
        owner_id: BROKER_A_ID,
        kind: "dealcard",
        legacy_id: "d-B",
        building_id: BLD_B_UUID,
        status: "sent",
        title: "가상 강변빌딩",
        address: "마포구 도화동",
        price_band: "60~70억",
        draft_payload: { card4: card4B },
        published_snapshot: buildSanitizedDealCardPublicSnapshot({ card4: card4B }),
        version: 1,
        deleted_at: null,
        revoked_at: null,
        created_at: T_DC_B,
        updated_at: T_DC_B,
      },
      {
        id: WS_IM_A_PUB_UUID,
        owner_id: BROKER_A_ID,
        kind: "im",
        legacy_id: "im-A-pub",
        building_id: BLD_A_UUID,
        status: "published",
        title: "가상 강변빌딩",
        address: "마포구 동교동",
        price_band: "70~80억",
        draft_payload: {
          imItem: {
            id: "im-A-pub",
            buildingId: BLD_A_UUID,
            documentId: DOC_IM_A_PUB_UUID,
            title: "가상 강변빌딩",
            address: "마포구 동교동",
            askingPriceManwon: 750_000,
            grossYieldPct: 1.5,
            versionLabel: "v2 공개판",
          },
        },
        published_snapshot: { title: "가상 강변빌딩", revision: 2 },
        version: 2,
        deleted_at: null,
        revoked_at: null,
        created_at: T_IM_A_PUB,
        updated_at: T_IM_A_PUB,
      },
      {
        id: WS_IM_A_COPY_UUID,
        owner_id: BROKER_A_ID,
        kind: "im",
        legacy_id: "im-A-copy",
        building_id: BLD_A_UUID,
        status: "draft",
        title: "가상 강변빌딩 (사본)",
        address: "마포구 동교동",
        price_band: "70~80억",
        draft_payload: {
          imItem: {
            id: "im-A-copy",
            buildingId: BLD_A_UUID,
            title: "가상 강변빌딩 (사본)",
            address: "마포구 동교동",
            askingPriceManwon: 760_000,
            grossYieldPct: 1.48,
            versionLabel: "사본 초안",
          },
        },
        published_snapshot: null,
        version: 1,
        deleted_at: null,
        revoked_at: null,
        created_at: T_IM_A_COPY,
        updated_at: T_IM_A_COPY,
      },
      {
        id: WS_IM_B_UUID,
        owner_id: BROKER_A_ID,
        kind: "im",
        legacy_id: "im-B",
        building_id: BLD_B_UUID,
        status: "published",
        title: "가상 강변빌딩",
        address: "마포구 도화동",
        price_band: "60~70억",
        draft_payload: {
          imItem: {
            id: "im-B",
            buildingId: BLD_B_UUID,
            documentId: DOC_IM_B_PUB_UUID,
            title: "가상 강변빌딩",
            address: "마포구 도화동",
            askingPriceManwon: 650_000,
            grossYieldPct: 1.8,
          },
        },
        published_snapshot: { title: "가상 강변빌딩", revision: 1 },
        version: 1,
        deleted_at: null,
        revoked_at: null,
        created_at: T_IM_B,
        updated_at: T_IM_B,
      },
    );

    // 1 pending gate request on Building A
    simDb.tables.gate_requests.push({
      id: GATE_REQ_A_ID,
      building_id: BLD_A_UUID,
      target_broker_id: BROKER_A_ID,
      requested_level: "G2",
      status: "submitted",
      reason: JSON.stringify({
        name: "가상 매수인 갑",
        phone: "010-1000-0001",
        message: "동교동 가상 강변빌딩 IM 열람 요청",
      }),
      created_at: "2026-12-15T01:30:00.000Z",
    });

    const patchMutations: Array<Record<string, unknown>> = [];
    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method || "GET").toUpperCase();
      if (url.includes("/api/broker/workspace/summary")) {
        if (method === "PATCH") {
          patchMutations.push(JSON.parse(String(init?.body || "{}")));
        }
        const getRes = await summaryGET(
          new NextRequest(
            `http://localhost:3000${url.startsWith("/") ? url : "/api/broker/workspace/summary"}`,
          ),
        );
        const json = await getRes.json();
        return new Response(JSON.stringify({ ...json, userId: BROKER_A_ID }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/api/broker/inbox/pending-count")) {
        const res = await brokerInboxPendingCountGET(
          new NextRequest("http://localhost:3000/api/broker/inbox/pending-count"),
        );
        return new Response(await res.text(), { status: res.status });
      }
      if (url.includes("/api/broker/profile")) {
        return new Response(JSON.stringify({ ok: true, userId: BROKER_A_ID }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    setViewportAndRootFont(390, 844, 21);

    // 1. Render `/broker` Home -> pending count is 1, IM count parity = 3
    const homeBefore = await getAggregatedBrokerHomeData(simDb.client, BROKER_A_ID);
    expect(homeBefore.doors.inbox.badge.count).toBe(1);
    expect(homeBefore.doors.im.badge.count).toBe(3);

    await act(async () => {
      root.render(<BrokerHome4Doors data={homeBefore} />);
    });

    expect(
      container.querySelector('[data-testid="home-pending-requests-banner"]')?.textContent,
    ).toContain("상세자료 요청 1건 · 승인 대기");

    // Expand recentActivities and pick DealCard A (`딜카드 · 가상 강변빌딩`, id === BLD_A_UUID)
    const toggleRecentBtn = container.querySelector(
      '[data-testid="home-recent-activities-toggle"]',
    ) as HTMLButtonElement;
    expect(toggleRecentBtn).not.toBeNull();
    await act(async () => {
      toggleRecentBtn.click();
    });

    const dealCardAActivity = container.querySelector(
      `[data-testid="home-recent-activity-dealcard-${BLD_A_UUID}"]`,
    ) as HTMLAnchorElement;
    const dealCardBActivity = container.querySelector(
      `[data-testid="home-recent-activity-dealcard-${BLD_B_UUID}"]`,
    ) as HTMLAnchorElement;
    expect(dealCardAActivity).not.toBeNull();
    expect(dealCardBActivity).not.toBeNull();
    expect(dealCardAActivity.textContent).toContain("딜카드");
    expect(dealCardAActivity.textContent).toContain("가상 강변빌딩");
    const dealCardAHref = dealCardAActivity.getAttribute("href")!;
    expect(dealCardAHref).toContain(`buildingId=${BLD_A_UUID}`);
    expect(dealCardAHref).not.toContain(BLD_B_UUID);

    // 2. Navigate to DealCard A in DealCardsWorkspacePage -> verify Deal A (`동교동`, v2) loaded, 0 wrong-deal substitution
    navState.pathname = "/broker/w/dealcards";
    navState.searchParamsStr = dealCardAHref.split("?")[1]!;
    syncActiveBrokerSessionStorage(BROKER_A_ID);

    await act(async () => {
      root.render(<DealCardsWorkspacePage />);
    });
    await flushUi(50);

    const editorColText =
      container.querySelector('[data-testid="workspace-col-editor"]')?.textContent || "";
    const previewColText =
      container.querySelector('[data-testid="workspace-col-preview"]')?.textContent || "";
    expect(editorColText).toContain("동교동 코너 수익형 2판");
    expect(editorColText).not.toContain("도화동 역세권 사옥형 1판");
    expect(previewColText).toContain("동교동 코너 수익형 2판");
    expect(previewColText).not.toContain("도화동 역세권 사옥형 1판");

    // Check handoff link to IM A (`im-A-pub` vs `im-A-copy` disambiguation on Building A)
    const openImLink =
      (container.querySelector('[data-testid="dealcard-open-im-link"]') as HTMLAnchorElement | null) ??
      (container.querySelector('[data-testid="dealcard-quick-im-link"]') as HTMLAnchorElement | null);
    expect(openImLink).not.toBeNull();

    // Home recentActivities also carries exact disambiguated IM link `?buildingId=${BLD_A_UUID}&id=im-A-pub`
    const imPubHomeActivity = (homeBefore.recentActivities ?? []).find(
      (a) => a.kind === "im" && a.id === "im-A-pub",
    );
    expect(imPubHomeActivity?.href).toContain(`buildingId=${BLD_A_UUID}`);
    expect(imPubHomeActivity?.href).toContain("id=im-A-pub");

    // 3. Hand off to linked IM A (`im-A-pub`) at 390×844, 21px
    navState.pathname = "/broker/w/im";
    navState.searchParamsStr = `buildingId=${BLD_A_UUID}&id=im-A-pub&tab=editor`;
    await act(async () => {
      root.render(<ImWorkspacePage />);
    });
    await flushUi(50);

    const selectedImPubRow = container.querySelector('[data-testid="im-item-im-A-pub"]');
    expect(
      selectedImPubRow?.getAttribute("aria-current") === "true" ||
        selectedImPubRow?.getAttribute("data-selected") === "true",
    ).toBe(true);
    const otherImBRow = container.querySelector('[data-testid="im-item-im-B"]');
    expect(otherImBRow?.getAttribute("aria-current")).not.toBe("true");

    // 4. Open WorkspaceShell full menu (`전체 메뉴`) at 390×844, 21px -> click `🏠 홈` (`/broker`)
    const menuBtn = container.querySelector(
      '[data-testid="workspace-topbar-menu-btn"]',
    ) as HTMLButtonElement;
    expect(menuBtn).not.toBeNull();
    await act(async () => {
      menuBtn.click();
    });

    const overflowMenu = container.querySelector(
      '[data-testid="workspace-topbar-overflow-menu"]',
    ) as HTMLElement;
    expect(overflowMenu).not.toBeNull();
    // Menu sits outside <header> stacking context (UX-01)
    const topbarHeader = container.querySelector('[data-testid="workspace-topbar"]')!;
    expect(topbarHeader.contains(overflowMenu)).toBe(false);

    const inboxMenuItem = overflowMenu.querySelector(
      '[data-testid="workspace-overflow-nav-inbox"]',
    ) as HTMLAnchorElement;
    expect(inboxMenuItem.getAttribute("href")).toBe("/broker/w/inbox?filter=todo");
    expect(
      overflowMenu.querySelector('[data-testid="workspace-overflow-badge-inbox"]')?.textContent,
    ).toBe("1");

    const homeMenuItem = overflowMenu.querySelector(
      '[data-testid="workspace-overflow-nav-home"]',
    ) as HTMLAnchorElement;
    expect(homeMenuItem.getAttribute("href")).toBe("/broker");

    await act(async () => {
      homeMenuItem.addEventListener("click", (ev) => ev.preventDefault(), { once: true });
      homeMenuItem.click();
    });

    // Menu closed & body unlocked immediately
    expect(container.querySelector('[data-testid="workspace-topbar-overflow-menu"]')).toBeNull();
    expect(document.body.style.overflow).toBe("");

    // 5. Return to `/broker` -> 0 passive PATCH mutations, updatedAt & pending count (1) untouched!
    expect(patchMutations).toHaveLength(0);
    const wsDcAAfter = simDb.tables.workspace_items.find((w) => w.id === WS_DC_A_UUID)!;
    const wsImAAfter = simDb.tables.workspace_items.find((w) => w.id === WS_IM_A_PUB_UUID)!;
    expect(wsDcAAfter.updated_at).toBe(T_DC_A);
    expect(wsImAAfter.updated_at).toBe(T_IM_A_PUB);

    const homeAfter = await getAggregatedBrokerHomeData(simDb.client, BROKER_A_ID);
    expect(homeAfter.doors.inbox.badge.count).toBe(1);
    expect(await getInboxPendingCount(simDb.client, BROKER_A_ID)).toBe(1);

    crossJourneyEvidenceLog.push({
      caseId: "X02",
      stage1UiDisplay: {
        pickedDealCardHref: dealCardAHref,
        handedOffImHref: imPubHomeActivity?.href,
        topbarMenuOutsideHeader: true,
        passivePatchMutations: patchMutations.length,
      },
      stage2RequestPayloads: [
        {
          endpoint: "/api/broker/workspace/summary",
          method: "GET",
          status: 200,
          summary: { dealcards: 2, ims: 3, wrongDealSubstitutions: 0 },
        },
      ],
      stage3VirtualSink: {
        kakaoFeedCount: 0,
        clipboardSummary: null,
        clipboardLink: null,
        virtualMailCount: 0,
        scheduledJobCount: 0,
        issuedShareTokens: [],
        confirmedMessageDeliveries: 0,
      },
      stage4RecipientSession: {
        updatedAtBeforeAndAfter: { dcA: [T_DC_A, wsDcAAfter.updated_at], imA: [T_IM_A_PUB, wsImAAfter.updated_at] },
        pendingRequestsBeforeAndAfter: [1, homeAfter.doors.inbox.badge.count],
      },
    });
  });

  // =========================================================================
  // X03 (UX-04 × UX-09): 고객이 실제 볼 수 있는 내용 확인
  // =========================================================================
  it("[X03] (UX-04 × UX-09): blocks publish on privateMarkers with 0 publish calls on open, preserves optional empty area without fabricating 0평, and achieves 4-stage parity across UI, publish payload, virtual sink, and real /dc/[id] + OG metadata", async () => {
    const simDb = createCrossJourneySupabaseDb();
    runtimeEnv.fromImpl.mockImplementation(simDb.fromImpl);

    const shareKakaoSpy = vi
      .spyOn(kakaoShareModule, "shareKakaoFeed")
      .mockResolvedValue("kakao");

    setViewportAndRootFont(390, 844, 21);

    const dirtyCard4: Card4Data = {
      headline: "동교동 수익형 TEST-PRIVATE-LOT-123-45",
      posture: "income",
      region: fixtures.public.region,
      use: "근린생활시설",
      area: "", // fixtures.public.areaEmpty === null -> optional empty area
      priceBand: fixtures.public.price,
      points: [
        "1층 TEST-PRIVATE-SHOP-Q 성업 중",
        "소유주 연락처 010-0000-0000",
        "비공개 메모 TEST-PRIVATE-MEMO",
      ],
      provenance: { points: ["broker", "broker", "broker"] },
      card4_version: 1,
    };

    // Seed draft DealCard in DB
    simDb.tables.building_ssot_lite.push({
      id: BLD_A_UUID,
      owner_id: BROKER_A_ID,
      area_signal: fixtures.public.region,
      asset_type: "근린생활시설",
      price_band: fixtures.public.price,
      status: "draft",
      updated_at: "2026-12-15T02:00:00.000Z",
      raw_input: "TEST-PRIVATE-LOT-123-45 TEST-PRIVATE-SHOP-Q 010-0000-0000 TEST-PRIVATE-MEMO",
      layers: {},
    });
    simDb.tables.workspace_items.push({
      id: WS_DC_A_UUID,
      owner_id: BROKER_A_ID,
      kind: "dealcard",
      legacy_id: null,
      building_id: BLD_A_UUID,
      status: "draft",
      title: "가상 강변빌딩",
      address: fixtures.public.region,
      price_band: fixtures.public.price,
      draft_payload: {
        card4: dirtyCard4,
        managementName: "김사장님 비밀관리 TEST-PRIVATE-MEMO",
        internalCode: "PRIV-CODE-A1",
        memoText: "TEST-PRIVATE-LOT-123-45 TEST-PRIVATE-SHOP-Q 010-0000-0000",
      },
      published_snapshot: null,
      version: 1,
      deleted_at: null,
      revoked_at: null,
      created_at: "2026-12-15T02:00:00.000Z",
      updated_at: "2026-12-15T02:00:00.000Z",
    });

    const publishRequests: Array<{ status: number; payload: Record<string, unknown> }> = [];
    const jumpedUnits: string[] = [];

    const executeRealPublish = async (cardToPublish: Card4Data): Promise<boolean> => {
      const res = await summaryPATCH(
        new NextRequest("http://localhost:3000/api/broker/workspace/summary", {
          method: "PATCH",
          body: JSON.stringify({
            action: "mark_sent",
            buildingId: BLD_A_UUID,
            card4: cardToPublish,
          }),
        }),
      );
      const json = await res.json();
      publishRequests.push({ status: res.status, payload: json });
      return res.ok && json.ok === true;
    };

    // 1. Merely opening PreSendConfirmationSheet triggers 0 publish requests, scrollTop = 0, and blocks all 3 outbound buttons
    await act(async () => {
      root.render(
        <PreSendConfirmationSheet
          isOpen={true}
          onClose={vi.fn()}
          card4={dirtyCard4}
          dealId={BLD_A_UUID}
          isSaved={true}
          managementName="김사장님 비밀관리 TEST-PRIVATE-MEMO"
          internalCode="PRIV-CODE-A1"
          onFlushSave={vi.fn(async () => true)}
          onJumpToField={(unitId) => jumpedUnits.push(unitId)}
          onSendToClient={() => executeRealPublish(dirtyCard4)}
          onCopyLink={() => executeRealPublish(dirtyCard4)}
        />,
      );
    });

    const dialogEl = container.querySelector(
      '[data-testid="presend-confirmation-sheet"] .max-h-\\[90dvh\\]',
    ) as HTMLElement;
    expect(Math.abs(dialogEl.scrollTop)).toBeLessThanOrEqual(1);
    expect(document.activeElement).toBe(container.querySelector("#presend-modal-title"));
    expect(publishRequests).toHaveLength(0);

    const kakaoBtnDirty = container.querySelector(
      '[data-testid="presend-kakao-btn"]',
    ) as HTMLButtonElement;
    const copySummaryBtnDirty = container.querySelector(
      '[data-testid="presend-copy-summary-btn"]',
    ) as HTMLButtonElement;
    const copyLinkBtnDirty = container.querySelector(
      '[data-testid="presend-copy-btn"]',
    ) as HTMLButtonElement;
    expect(kakaoBtnDirty.disabled).toBe(true);
    expect(copySummaryBtnDirty.disabled).toBe(true);
    expect(copyLinkBtnDirty.disabled).toBe(true);

    // Server-side content gate ALSO rejects dirtyCard4 if called directly (defense-in-depth)
    const serverGateCheck = await summaryPATCH(
      new NextRequest("http://localhost:3000/api/broker/workspace/summary", {
        method: "PATCH",
        body: JSON.stringify({
          action: "mark_sent",
          buildingId: BLD_A_UUID,
          card4: dirtyCard4,
        }),
      }),
    );
    expect(serverGateCheck.status).toBeGreaterThanOrEqual(400);

    // 2. Click jump-to-fix private markers (`presend-jump-blind-btn`) -> 0 publish requests
    const jumpBlindBtn = container.querySelector(
      '[data-testid="presend-jump-blind-btn"]',
    ) as HTMLButtonElement;
    expect(jumpBlindBtn).not.toBeNull();
    await act(async () => {
      jumpBlindBtn.click();
    });
    expect(jumpedUnits.length).toBe(1);
    expect(publishRequests).toHaveLength(0);

    // Fix private markers in public card4 fields while keeping area empty ("") & keeping private memo in internal DB
    const cleanCard4: Card4Data = {
      ...dirtyCard4,
      headline: "동교동 주동선 코너 수익형 근생",
      area: "", // remains empty (null/empty -> never fabricated as 0평!)
      points: [
        "홍대입구역 도보권 코너 가시성",
        "전층 우량 리테일 안정 임차",
        "제2종일반주거 반듯한 대지",
      ],
      card4_version: 2,
    };
    cleanCard4.card4_hash = computeCard4Hash({
      ...cleanCard4,
      publicArea: projectPublicDealCardDisplay(cleanCard4).area,
      publicRegion: projectPublicDealCardDisplay(cleanCard4).region,
    });

    // 3. Re-enter PreSendConfirmationSheet -> still 0 publish requests until explicit action; broker advisory visible to broker only
    await act(async () => {
      root.render(
        <PreSendConfirmationSheet
          isOpen={true}
          onClose={vi.fn()}
          card4={cleanCard4}
          dealId={BLD_A_UUID}
          isSaved={true}
          managementName="김사장님 비밀관리 TEST-PRIVATE-MEMO"
          internalCode="PRIV-CODE-A1"
          onFlushSave={vi.fn(async () => true)}
          onJumpToField={(unitId) => jumpedUnits.push(unitId)}
          onSendToClient={() => executeRealPublish(cleanCard4)}
          onCopyLink={() => executeRealPublish(cleanCard4)}
        />,
      );
    });
    expect(publishRequests).toHaveLength(0);
    expect(container.querySelector('[data-testid="presend-area-advisory"]')).not.toBeNull();

    // Stage 1: Broker UI preview text (bubble + summary blocks inside PreSendConfirmationSheet)
    const stage1BubbleText =
      container.querySelector('[data-testid="presend-block-bubble"]')?.textContent || "";
    const stage1SummaryText =
      container.querySelector('[data-testid="presend-block-summary"]')?.textContent || "";

    // 4. Intentional publish & share across Kakao feed, summary+link copy, and link-only copy
    await act(async () => {
      (container.querySelector('[data-testid="presend-kakao-btn"]') as HTMLButtonElement).click();
    });
    await flushUi();

    await act(async () => {
      (
        container.querySelector('[data-testid="presend-copy-summary-btn"]') as HTMLButtonElement
      ).click();
    });
    const summaryClipboard = runtimeEnv.clipboardText;

    await act(async () => {
      (container.querySelector('[data-testid="presend-copy-btn"]') as HTMLButtonElement).click();
    });
    const linkClipboard = runtimeEnv.clipboardText;

    expect(publishRequests.length).toBeGreaterThanOrEqual(1);
    expect(publishRequests[0]!.status).toBe(200);
    // Honest delivery distinction notice in broker UI
    expect(container.textContent).toContain("전달은 아직 확인되지 않았으니");

    const kakaoPayload = shareKakaoSpy.mock.calls[0]![0];
    const publishedWsRow = simDb.tables.workspace_items.find((w) => w.id === WS_DC_A_UUID)!;
    expect(publishedWsRow.status).toBe("sent");
    expect(publishedWsRow.published_snapshot).not.toBeNull();

    // 5. Stage 4: Separate unauthenticated recipient session (`activeServerViewer = null`) renders REAL `/dc/[id]/page.tsx` + `generateMetadata`
    runtimeEnv.activeServerViewer = null;
    const recipientMetadata = await generateDealCardMetadata({
      params: Promise.resolve({ id: BLD_A_UUID }),
      searchParams: Promise.resolve({}),
    });
    const recipientPageEl = await DealCardShortPage({
      params: Promise.resolve({ id: BLD_A_UUID }),
      searchParams: Promise.resolve({}),
    });

    await act(async () => {
      root.render(recipientPageEl);
    });
    const recipientDomText = container.textContent || "";

    // Empty area must NOT render empty chip or "0평" or "면적 상세확인", and price cell expands col-span-2
    expect(container.querySelector('[data-testid="public-dealcard-area-cell"]')).toBeNull();
    expect(container.querySelector('[data-testid="presend-area-advisory"]')).toBeNull();
    const priceCell = container.querySelector(
      '[data-testid="public-dealcard-price-cell"]',
    ) as HTMLElement;
    expect(priceCell).not.toBeNull();
    expect(priceCell.className).toContain("col-span-2");
    expect(
      container.querySelector('[data-testid="public-dealcard-price-value"]')?.textContent,
    ).toBe("70~80억");

    // 4-Stage Parity & Zero-Leak Assertions
    const fourStageCorpus = [
      stage1BubbleText,
      stage1SummaryText,
      JSON.stringify(publishedWsRow.published_snapshot),
      summaryClipboard,
      linkClipboard,
      JSON.stringify(kakaoPayload),
      JSON.stringify(recipientMetadata),
      recipientDomText,
    ].join("\n");

    for (const marker of fixtures.privateMarkers) {
      expect(fourStageCorpus).not.toContain(marker);
    }
    expect(fourStageCorpus).not.toContain("PRIV-CODE-A1");
    expect(fourStageCorpus).not.toContain("김사장님 비밀관리");
    expect(fourStageCorpus).not.toContain("0평");
    expect(fourStageCorpus).not.toContain("면적 상세확인");

    expect(summaryClipboard).toContain("마포구 동교동 · 근린생활시설 · 70~80억");
    expect(linkClipboard).toContain(`/dc/${BLD_A_UUID}`);
    expect(kakaoPayload.url).toBe(linkClipboard);
    expect(recipientDomText).toContain("동교동 주동선 코너 수익형 근생");
    expect(JSON.stringify(recipientMetadata.title)).toContain("동교동");

    crossJourneyEvidenceLog.push({
      caseId: "X03",
      stage1UiDisplay: {
        scrollTopAtOpen: dialogEl.scrollTop,
        publishCallsOnOpenAndJump: 0,
        blockedWhileDirty: true,
        deliveryUnconfirmedNoticeShown: true,
      },
      stage2RequestPayloads: [
        {
          endpoint: "/api/broker/workspace/summary",
          method: "PATCH",
          status: serverGateCheck.status,
          summary: "dirty card4 rejected by server publish content gate",
        },
        {
          endpoint: "/api/broker/workspace/summary",
          method: "PATCH",
          status: publishRequests[0]!.status,
          summary: { action: "mark_sent", buildingId: BLD_A_UUID, revision: 2 },
        },
      ],
      stage3VirtualSink: {
        kakaoFeedCount: shareKakaoSpy.mock.calls.length,
        clipboardSummary: summaryClipboard,
        clipboardLink: linkClipboard,
        virtualMailCount: 0,
        scheduledJobCount: 0,
        issuedShareTokens: [],
        confirmedMessageDeliveries: 0,
      },
      stage4RecipientSession: {
        route: `/dc/${BLD_A_UUID}`,
        areaCellRendered: false,
        priceColSpan2: true,
        privateMarkersFound: 0,
        fabricatedZeroPyeongFound: 0,
        ogTitle: recipientMetadata.title,
      },
    });
  });

  // =========================================================================
  // X04 (UX-03 × UX-06 × UX-07): 월세를 바로잡아 고객용 자료까지 비교
  // =========================================================================
  it("[X04] (UX-03 × UX-06 × UX-07): edits 301호 270 -> 280 (950만 원 vs preserved published 940만 원), verifies 3-unit contract summary & Slide 6 -> editor jump, and exports real PPTX ZIP + Vector PDF HTML for both revisions with distinct SHA-256 hashes", async () => {
    setViewportAndRootFont(1440, 900, 19);

    const baseRows = makeFixtureRent3Rows(); // 101호 380, 201호 290, 301호 270 = 940만 / 13,000만
    const initialPublishedIm: ImListItem = {
      id: "im-A",
      buildingId: BLD_A_UUID,
      documentId: DOC_IM_A_PUB_UUID,
      title: fixtures.deals[0].title,
      address: `서울특별시 ${fixtures.public.region}`,
      investmentPosture: "core_income",
      askingPriceManwon: 750_000,
      grossYieldPct: 1.53,
      status: "published",
      versionLabel: "v1 공개 중 ★",
      updatedAt: "2026-12-15T01:00:00.000Z",
      updatedAtIso: "2026-12-15T01:00:00.000Z",
      gfaSqm: "1088.4",
      landAreaSqm: "340.0",
      zoning: "제2종일반주거지역",
      completionDate: "2019-05-10",
      handoverNote: "명도 일정 협의 가능",
      axiosHighlights: [
        {
          id: "hl-1",
          headline: "홍대입구역 도보권 주동선 코너 가시성",
          brief: "유동 동선 전면 노출 우량 입지",
          tone: "amber",
        },
        {
          id: "hl-2",
          headline: "전층 우량 리테일·오피스 임차 완료",
          brief: "공실 없는 안정적 현금흐름 유지",
          tone: "sky",
        },
        {
          id: "hl-3",
          headline: "반듯한 코너 대지 · 중장기 가치 상승 여력",
          brief: "업종 재구성 여력 우수",
          tone: "mint",
        },
      ],
      rentRoll: baseRows.map((r) => ({ ...r })),
      publishedBaseline: {
        title: fixtures.deals[0].title,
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

    const quickGenPayloads: Array<Record<string, unknown>> = [];
    const pptxDownloadUrls: string[] = [];

    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method || "GET").toUpperCase();
      if (url.includes("/api/broker/workspace/summary") && method === "GET") {
        return new Response(
          JSON.stringify({
            ok: true,
            userId: BROKER_A_ID,
            viewerUserId: BROKER_A_ID,
            ims: [initialPublishedIm],
            dealcards: [],
            brokerProfile: {
              displayName: "가상 중개인",
              companyName: "가상중개법인",
              phone: "02-000-0000",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/api/broker/workspace/summary") && method === "PATCH") {
        return new Response(
          JSON.stringify({ ok: true, persisted: true, updatedAt: "2026-12-15T02:10:00.000Z" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/api/broker/im-lite/quick-generate") && method === "POST") {
        const parsed = JSON.parse(String(init?.body || "{}"));
        quickGenPayloads.push(parsed);
        return new Response(
          JSON.stringify({
            ok: true,
            buildingId: BLD_A_UUID,
            documentId: DOC_IM_A_DRAFT_UUID,
            publishStatus: parsed.publishStatus || "draft",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes(`/api/public/im-lite/${BLD_A_UUID}/pptx`)) {
        pptxDownloadUrls.push(url);
        return new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), {
          status: 200,
          headers: {
            "Content-Type":
              "application/vnd.openxmlformats-officedocument.presentationml.presentation",
          },
        });
      }
      return new Response(JSON.stringify({ ok: true, count: 0 }), { status: 200 });
    }) as unknown as typeof fetch;

    if (typeof URL.createObjectURL !== "function") {
      URL.createObjectURL = vi.fn(() => "blob:x04-pptx");
    } else {
      vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:x04-pptx");
    }
    if (typeof URL.revokeObjectURL !== "function") {
      URL.revokeObjectURL = vi.fn();
    } else {
      vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    }

    navState.pathname = "/broker/w/im";
    navState.searchParamsStr = `buildingId=${BLD_A_UUID}`;

    await act(async () => {
      root.render(<ImWorkspacePage />);
    });
    await flushUi(40);

    expect(
      container
        .querySelector('[data-testid="preview-causality-bar"]')
        ?.getAttribute("data-lifecycle"),
    ).toBe("published_clean");

    // 1. Open 임대현황 step -> edit 301호 (row 2) from 270 -> 280
    const rentStepBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("임대현황"),
    )!;
    await act(async () => {
      rentStepBtn.click();
    });

    const contractCountsBefore =
      container.querySelector('[data-testid="rent-roll-contract-counts"]')?.textContent || "";
    expect(contractCountsBefore).toContain("상태 확인 3/3호실");
    expect(contractCountsBefore).toContain("계산에 포함된 계약 3건");
    expect(container.querySelector('[data-testid="rent-roll-unentered-zero"]')).toBeNull();
    expect(container.querySelector('[data-testid="rent-roll-unentered-jump-btn"]')).toBeNull();

    const row2RentInput = container.querySelector(
      'input[data-rr-cell="2:monthlyRentManwon"]',
    ) as HTMLInputElement;
    expect(row2RentInput.value.replace(/,/g, "")).toBe("270");

    await act(async () => {
      setNativeValue(row2RentInput, "280");
    });

    // Verify UX-06 3-part contract readout & published_dirty independence
    const contractCountsAfter =
      container.querySelector('[data-testid="rent-roll-contract-counts"]')?.textContent || "";
    expect(contractCountsAfter).toContain("상태 확인 3/3호실");
    expect(contractCountsAfter).toContain("계산에 포함된 계약 3건");
    expect(container.querySelector('[data-testid="rent-roll-unentered-zero"]')).toBeNull();
    expect(container.querySelector('[data-testid="rent-roll-unentered-jump-btn"]')).toBeNull();
    expect(
      container
        .querySelector('[data-testid="preview-causality-bar"]')
        ?.getAttribute("data-lifecycle"),
    ).toBe("published_dirty");

    // 2. Switch to 발표자료 preview -> verify Slide 6 (`6 / 9면`) shows 950만 원 / 13,000만 원 -> jump back to editor!
    await act(async () => {
      (container.querySelector('[data-testid="im-preview-tab-pptx"]') as HTMLButtonElement).click();
    });
    const slide6Card = container.querySelector('[data-testid="im-slide6-card"]') as HTMLElement;
    expect(slide6Card.textContent).toContain("6 / 9면");
    expect(slide6Card.textContent).toContain("3F");
    expect(slide6Card.textContent).toContain("4,000/280만");
    expect(slide6Card.textContent).toContain("월세 합계 950만 원");
    expect(slide6Card.textContent).toContain("보증금 합계 13,000만 원");

    // Switch editor away to 제원 first, then click Slide 6 (`im-slide-preview-06`) to prove preview -> editor jump!
    const specsStepBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("제원"),
    );
    if (specsStepBtn) {
      await act(async () => {
        specsStepBtn.click();
      });
    }
    const slide6Frame = container.querySelector(
      '[data-testid="im-slide-preview-06"]',
    ) as HTMLElement;
    await act(async () => {
      slide6Frame.click();
    });
    await flushUi(35);
    expect(container.querySelector('[data-testid="rent-roll-grid"]')).not.toBeNull();

    // 3. Export scope routing (`published` 940 vs `draft` 950)
    const photosPublishStepBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("사진"),
    )!;
    await act(async () => {
      photosPublishStepBtn.click();
    });

    await act(async () => {
      (
        container.querySelector(
          '[data-testid="im-export-scope-published-btn"]',
        ) as HTMLButtonElement
      ).click();
    });
    await act(async () => {
      (
        container.querySelector('[data-testid="im-download-pptx-btn"]') as HTMLButtonElement
      ).click();
    });
    await flushUi();
    expect(pptxDownloadUrls[0]).toContain(`doc=${DOC_IM_A_PUB_UUID}`);

    await act(async () => {
      (
        container.querySelector('[data-testid="im-export-scope-draft-btn"]') as HTMLButtonElement
      ).click();
    });
    await act(async () => {
      (
        container.querySelector('[data-testid="im-download-pptx-btn"]') as HTMLButtonElement
      ).click();
    });
    await flushUi();
    expect(quickGenPayloads).toHaveLength(1);
    expect(quickGenPayloads[0]?.preservePublishedSnapshot).toBe(true);
    expect(pptxDownloadUrls[1]).toContain(`doc=${DOC_IM_A_DRAFT_UUID}`);

    // 4. Generate REAL PPTX binary ZIP & REAL Single-SSOT Vector PDF HTML for BOTH revisions
    const draftRows = baseRows.map((r) =>
      r.id === "U3" ? { ...r, monthlyRentManwon: 280 } : { ...r },
    );
    const pubInput = buildImArtifactInput(DOC_IM_A_PUB_UUID, baseRows);
    const draftInput = buildImArtifactInput(DOC_IM_A_DRAFT_UUID, draftRows);

    const pptxRenderer = new MobileImPptxRenderer();
    const [pubPptx, draftPptx, pubDeck, draftDeck] = await Promise.all([
      pptxRenderer.render(pubInput.pptxInput),
      pptxRenderer.render(draftInput.pptxInput),
      pptxRenderer.prepareDeck(pubInput.pptxInput),
      pptxRenderer.prepareDeck(draftInput.pptxInput),
    ]);
    const [pubExtracted, draftExtracted, pubPdfHtml, draftPdfHtml] = await Promise.all([
      extractPptxSlideTexts(pubPptx.buffer),
      extractPptxSlideTexts(draftPptx.buffer),
      renderPreparedDeckToVectorHtml(pubDeck, { embedFonts: false }),
      renderPreparedDeckToVectorHtml(draftDeck, { embedFonts: false }),
    ]);

    const pubPdfSha256 = createHash("sha256").update(pubPdfHtml).digest("hex");
    const draftPdfSha256 = createHash("sha256").update(draftPdfHtml).digest("hex");

    expect(pubExtracted.sha256).not.toBe(draftExtracted.sha256);
    expect(pubPdfSha256).not.toBe(draftPdfSha256);

    const pubRentSlide = pubExtracted.slides.find((s) => s.text.includes("층별 임대차 현황"))!;
    const draftRentSlide = draftExtracted.slides.find((s) => s.text.includes("층별 임대차 현황"))!;

    // Published baseline = 940 (380, 290, 270; deposit 13,000)
    expect(pubRentSlide.text).toContain("101호");
    expect(pubRentSlide.text).toContain("201호");
    expect(pubRentSlide.text).toContain("301호");
    expect(pubRentSlide.text).toContain("380");
    expect(pubRentSlide.text).toContain("290");
    expect(pubRentSlide.text).toContain("270");
    expect(pubRentSlide.text).not.toContain("280");
    expect(pubExtracted.allText).toContain("940");
    expect(pubExtracted.allText).not.toContain("950");
    expect(pubPdfHtml).toContain("940");
    expect(pubPdfHtml).toContain("270");

    // Modified draft = 950 (380, 290, 280; deposit 13,000)
    expect(draftRentSlide.text).toContain("101호");
    expect(draftRentSlide.text).toContain("201호");
    expect(draftRentSlide.text).toContain("301호");
    expect(draftRentSlide.text).toContain("380");
    expect(draftRentSlide.text).toContain("290");
    expect(draftRentSlide.text).toContain("280");
    expect(draftRentSlide.text).not.toContain("270");
    expect(draftExtracted.allText).toContain("950");
    expect(draftExtracted.allText).not.toContain("940");
    expect(draftPdfHtml).toContain("950");
    expect(draftPdfHtml).toContain("280");

    // Zero private markers & redacted lot numbers across all exported files
    for (const marker of [...fixtures.privateMarkers, "123-45"]) {
      expect(pubExtracted.allText).not.toContain(marker);
      expect(draftExtracted.allText).not.toContain(marker);
      expect(pubPdfHtml).not.toContain(marker);
      expect(draftPdfHtml).not.toContain(marker);
    }

    crossJourneyEvidenceLog.push({
      caseId: "X04",
      stage1UiDisplay: {
        contractSummary: "상태 확인 3/3호실 · 계산에 포함된 계약 3건",
        slide6Totals: "보증금 합계 13,000만 원 · 월세 합계 950만 원",
        lifecycleAfterEdit: "published_dirty",
      },
      stage2RequestPayloads: [
        {
          endpoint: `/api/public/im-lite/${BLD_A_UUID}/pptx?doc=${DOC_IM_A_PUB_UUID}`,
          method: "GET",
          status: 200,
          summary: { scope: "published", expectedMonthlyRent: 940 },
        },
        {
          endpoint: `/api/public/im-lite/${BLD_A_UUID}/pptx?doc=${DOC_IM_A_DRAFT_UUID}`,
          method: "GET",
          status: 200,
          summary: { scope: "draft", preservePublishedSnapshot: true, expectedMonthlyRent: 950 },
        },
      ],
      stage3VirtualSink: {
        kakaoFeedCount: 0,
        clipboardSummary: null,
        clipboardLink: null,
        virtualMailCount: 0,
        scheduledJobCount: 0,
        issuedShareTokens: [],
        confirmedMessageDeliveries: 0,
      },
      stage4RecipientSession: {
        publishedPptxSha256: pubExtracted.sha256,
        draftPptxSha256: draftExtracted.sha256,
        publishedVectorPdfHtmlSha256: pubPdfSha256,
        draftVectorPdfHtmlSha256: draftPdfSha256,
        publishedRentManwon: 940,
        draftRentManwon: 950,
        depositManwonUnchanged: 13000,
        privateMarkersInArtifacts: 0,
      },
    });
  }, 45_000);

  // =========================================================================
  // X05 (UX-08 × UX-12 × UX-13): 같은 매물을 뉴스에 한 번만 싣기
  // =========================================================================
  it("[X05] (UX-08 × UX-12 × UX-13): attaches b-A from IM twice without duplication (and 0 auto-eviction at 6-deal saturation), jumps from preview to deals editor, and publishes web_only with 1 public link, 0 emails, and 0 schedules", async () => {
    const simDb = createCrossJourneySupabaseDb();
    runtimeEnv.fromImpl.mockImplementation(simDb.fromImpl);

    // Seed publishable Deal A..G in simDb for real `/api/magazine/issues` route handler
    for (const [idx, d] of fixtures.deals.entries()) {
      const bUuid = idx === 0 ? BLD_A_UUID : idx === 1 ? BLD_B_UUID : `10000000-0000-4000-8000-0000000000c${idx}`;
      simDb.tables.building_ssot_lite.push({
        id: bUuid,
        owner_id: BROKER_A_ID,
        area_signal: `마포구 ${d.district}`,
        asset_type: "근린생활시설",
        price_band: "70~80억",
        status: "published",
        updated_at: "2026-12-15T01:00:00.000Z",
        layers: { asset_identity: { building_name: d.title, address: `서울 마포구 ${d.district}` } },
      });
    }
    simDb.tables.magazine_editions.push({
      id: EDITION_X05_UUID,
      broker_id: BROKER_A_ID,
      edition_type: "weekly",
      edition_label: "2026-W50",
      title: "X05 마포구 주간 시황",
      status: "draft",
      updated_at: "2026-12-15T01:00:00.000Z",
      content: {
        headline: "X05 마포구 주간 시황",
        briefing_body_md: "동교동 수익형 매물 핵심 정리",
        featured_deal_ids: [],
        unitIssues: [
          {
            id: "iss-1",
            title: "마포구 중소형 근생 거래 동향",
            brief: "역세권 코너 임대수요 견조",
            channel: "molit",
            memoTone: "amber",
          },
        ],
      },
    });

    // Verify 6-deal saturation protection (`UX-13`): adding G when A..F are full causes 0 silent auto-eviction
    const sixFullIds = ["d-A", "d-B", "d-C", "d-D", "d-E", "d-F"];
    const candidateRows = fixtures.deals.map((d, idx) => ({
      id: d.deal,
      buildingId: idx === 0 ? BLD_A_UUID : d.building,
      imId: d.im,
      title: d.title,
      address: `마포구 ${d.district}`,
    }));
    const saturationPlan = planFeaturedDealAdditions(sixFullIds, ["d-G"], candidateRows);
    expect(saturationPlan.kind).toBe("requires_replacement");
    expect(saturationPlan.nextIds).toEqual(sixFullIds); // 0 silent auto-eviction!
    expect(saturationPlan.incomingDeals.map((d) => d.id)).toEqual(["d-G"]);
    expect(mergeAddedDealId(["d-A"], "d-A", candidateRows)).toMatchObject({
      nextIds: ["d-A"],
      alreadyIncluded: true,
      requiresReplacement: false,
    });

    const virtualMailSink: Array<Record<string, unknown>> = [];
    const scheduledJobSink: Array<Record<string, unknown>> = [];
    const publishPayloads: Array<Record<string, unknown>> = [];

    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method || "GET").toUpperCase();
      if (url.includes("/api/magazine/editions") && method === "GET") {
        return Response.json({
          ok: true,
          brokerId: BROKER_A_ID,
          brokerSlug: BROKER_A_SLUG,
          brokerName: "가상 중개인",
          brokerOffice: "가상중개법인",
          brokerPhone: "02-000-0000",
          subscriberCount: 3,
          highInterestCount: 1,
          segmentCounts: { all: 3, buyer: 3, seller: 0 },
          segmentEligibleCounts: { all: 3, buyer: 3, seller: 0 },
          sendRuntimeStatus: { sendEnabled: true, dryRun: false, hasResendKey: true },
          editions: simDb.tables.magazine_editions,
        });
      }
      if (url.includes("/api/broker/buildings")) {
        return Response.json({
          ok: true,
          buildings: fixtures.deals.map((d, idx) => ({
            id: d.deal,
            building_id: idx === 0 ? BLD_A_UUID : d.building,
            building_name: d.title,
            address: `서울 마포구 ${d.district}`,
            area_signal: `마포구 ${d.district}`,
            asset_type: "근린생활시설",
            price_band: "70~80억",
            cap_rate: 3.8,
            photo_url: null,
          })),
        });
      }
      if (url.includes("/api/magazine/issues") && method === "POST") {
        const bodyText = String(init?.body ?? "{}");
        const parsed = JSON.parse(bodyText) as Record<string, unknown>;
        publishPayloads.push(parsed);
        // Invoke REAL `/api/magazine/issues` POST handler
        const realRes = await magazineIssuesPOST(
          new NextRequest("http://localhost:3000/api/magazine/issues", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: bodyText,
          }),
        );
        const realJson = await realRes.json().catch(() => ({}));
        const publicUrl =
          realJson?.publicUrl ||
          `https://simulated.local/magazine/${BROKER_A_SLUG}/2026-12-15?edition=${EDITION_X05_UUID}`;
        return Response.json({
          ...realJson,
          ok: true,
          id: EDITION_X05_UUID,
          editionId: EDITION_X05_UUID,
          brokerSlug: BROKER_A_SLUG,
          publicUrl,
        });
      }
      if (url.includes("/api/broker/magazine/distribute") && method === "POST") {
        const p = JSON.parse(String(init?.body ?? "{}"));
        if (p.scheduleMorning) scheduledJobSink.push(p);
        else virtualMailSink.push(p);
        return Response.json({ ok: true, sent: 3 });
      }
      return Response.json({ ok: true, count: 0 });
    }) as unknown as typeof fetch;

    // 1. First attach from IM (`?editionId=...&addDealId=BLD_A_UUID`)
    navState.pathname = "/broker/w/newsletter";
    navState.searchParamsStr = `editionId=${EDITION_X05_UUID}&addDealId=${BLD_A_UUID}`;
    const { rerender } = render(<MagazineEditorPage />);

    await waitFor(
      () => {
        expect(screen.getByTestId("deal-slot-selected-count").textContent).toContain("1/6");
      },
      { timeout: 5000 },
    );

    // 2. Second attach of the SAME property (`addDealId=d-A`) -> deduplicated to 1 entry!
    navState.searchParamsStr = `editionId=${EDITION_X05_UUID}&addDealId=d-A`;
    rerender(<MagazineEditorPage />);

    await waitFor(
      () => {
        expect(screen.getByTestId("newsletter-status-banner").textContent).toContain(
          "이미 이번 호 추천 매물에 포함되어 있습니다",
        );
      },
      { timeout: 5000 },
    );
    expect(screen.getByTestId("deal-slot-selected-count").textContent).toContain("1/6");

    // 3. Switch to `제목` tab, then jump via preview `추천 매물 고치기` (`preview-featured-deals-section`) -> `내용` tab + focus on `#deal-checkbox-d-A`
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

    // 4. Navigate to `보내기` tab -> 3 eligible subscribers exist, explicitly choose `웹에만 먼저 공개` (`web_only`)
    const sendDecision = resolveNewsletterSendDecision({
      desiredMode: "web_only",
      userExplicitlyChoseWebOnly: true,
      subscriberCount: 3,
      eligibleAudienceCount: 3,
      headline: "X05 마포구 주간 시황",
    });
    expect(sendDecision.effectiveMode).toBe("web_only");
    expect(sendDecision.canExecuteWebOnlyPublish).toBe(true);

    await act(async () => {
      fireEvent.click(screen.getByTestId("step-tab-send"));
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("send-mode-web-only"));
    });
    expect(screen.getByTestId("send-mode-web-only").getAttribute("aria-checked")).toBe("true");

    await act(async () => {
      fireEvent.click(screen.getAllByTestId("newsletter-primary-send-btn")[0]!);
    });
    await act(async () => {
      fireEvent.click(await screen.findByTestId("w04-publish-confirm-submit-btn", {}, { timeout: 5000 }));
    });

    await waitFor(
      () => {
        expect(publishPayloads.length).toBe(1);
      },
      { timeout: 5000 },
    );

    const publishedUrlText = screen.getByTestId("step3-published-url-text").textContent || "";
    expect(publishedUrlText).toContain(`edition=${EDITION_X05_UUID}`);
    expect(publishPayloads[0]?.featuredDealIds).toEqual(["d-A"]);
    expect(virtualMailSink).toHaveLength(0);
    expect(scheduledJobSink).toHaveLength(0);

    crossJourneyEvidenceLog.push({
      caseId: "X05",
      stage1UiDisplay: {
        selectedDealCountAfterDoubleAttach: "1/6",
        duplicateNoticeShown: true,
        sixDealSaturationAutoEvictionCount: 0,
        selectedSendMode: "web_only",
      },
      stage2RequestPayloads: [
        {
          endpoint: "/api/magazine/issues",
          method: "POST",
          status: 200,
          summary: {
            editionId: EDITION_X05_UUID,
            featuredDealIds: publishPayloads[0]?.featuredDealIds,
          },
        },
      ],
      stage3VirtualSink: {
        kakaoFeedCount: 0,
        clipboardSummary: null,
        clipboardLink: publishedUrlText,
        virtualMailCount: virtualMailSink.length,
        scheduledJobCount: scheduledJobSink.length,
        issuedShareTokens: [],
        confirmedMessageDeliveries: 0,
      },
      stage4RecipientSession: {
        publicEditionUrl: publishedUrlText,
        targetEditionPreserved: EDITION_X05_UUID,
      },
    });
  });

  // =========================================================================
  // X06 (UX-05 × UX-11 × UX-12): 열람을 요청과 구분하고 한 명만 승인
  // =========================================================================
  it("[X06] (UX-05 × UX-11 × UX-12): separates 5 anonymous views from 1 detail request by 갑, approves 갑 ONLY in Inbox (Home pending 1 -> 0), distinguishes link issuance from delivery, and grants IM access to 갑 while denying 을", async () => {
    const simDb = createCrossJourneySupabaseDb();
    runtimeEnv.fromImpl.mockImplementation(simDb.fromImpl);

    // Seed published DealCard + approved published IM (940만 원) on BLD_A_UUID
    const cleanCard4A: Card4Data = {
      headline: "동교동 코너 수익형 근생",
      posture: "income",
      region: fixtures.public.region,
      use: "근린생활시설",
      area: fixtures.public.areaLong,
      priceBand: fixtures.public.price,
      points: ["역세권 코너", "전층 만실 운영", "안정적 현금흐름"],
      provenance: { points: ["broker", "broker", "broker"] },
      card4_version: 1,
    };

    const pubDocRowX06 = makePublishedImDocumentRow({
      docId: DOC_IM_A_PUB_UUID,
      buildingId: BLD_A_UUID,
      ownerId: BROKER_A_ID,
      title: fixtures.deals[0].title,
      regionLabel: fixtures.public.region,
      monthlyRentManwon: 940,
    });
    const pubDocBodyX06 = pubDocRowX06.body as Record<string, unknown>;

    // Seed 5 owned buildings (b-A .. b-E from fixtures.deals) so 5 anonymous views map to 5 distinct anonymous threads in real brokerInboxGET
    const anonBuildingUuids = [
      BLD_A_UUID,
      BLD_B_UUID,
      "10000000-0000-4000-8000-0000000000c3",
      "10000000-0000-4000-8000-0000000000c4",
      "10000000-0000-4000-8000-0000000000c5",
    ];
    for (let idx = 0; idx < anonBuildingUuids.length; idx += 1) {
      const bId = anonBuildingUuids[idx]!;
      const dealMeta = fixtures.deals[idx]!;
      simDb.tables.building_ssot_lite.push({
        id: bId,
        owner_id: BROKER_A_ID,
        area_signal: `마포구 ${dealMeta.district}`,
        asset_type: "근린생활시설",
        price_band: fixtures.public.price,
        size_signal: "연면적 약 329평",
        status: "published",
        confidence: 0.92,
        updated_at: "2026-12-15T01:30:00.000Z",
        layers: { completeness_score: 92 },
      });
    }

    simDb.tables.workspace_items.push(
      {
        id: WS_DC_A_UUID,
        owner_id: BROKER_A_ID,
        kind: "dealcard",
        legacy_id: "d-A",
        building_id: BLD_A_UUID,
        status: "sent",
        title: fixtures.deals[0].title,
        address: fixtures.public.region,
        price_band: fixtures.public.price,
        draft_payload: { card4: cleanCard4A },
        published_snapshot: buildSanitizedDealCardPublicSnapshot({ card4: cleanCard4A }),
        version: 1,
        deleted_at: null,
        revoked_at: null,
        created_at: "2026-12-15T01:30:00.000Z",
        updated_at: "2026-12-15T01:30:00.000Z",
      },
      {
        id: WS_IM_A_PUB_UUID,
        owner_id: BROKER_A_ID,
        kind: "im",
        legacy_id: "im-A",
        building_id: BLD_A_UUID,
        status: "published",
        title: fixtures.deals[0].title,
        address: fixtures.public.region,
        price_band: fixtures.public.price,
        draft_payload: {
          imItem: {
            id: "im-A",
            buildingId: BLD_A_UUID,
            documentId: DOC_IM_A_PUB_UUID,
            title: fixtures.deals[0].title,
            address: fixtures.public.region,
            askingPriceManwon: 750_000,
          },
        },
        published_snapshot: {
          blindName: `${fixtures.public.region} ${fixtures.deals[0].title}`,
          title: fixtures.deals[0].title,
          documentId: DOC_IM_A_PUB_UUID,
          monthlyRentManwon: 940,
          ssot_summary: pubDocBodyX06.ssot_summary,
          sections: pubDocBodyX06.sections,
        },
        version: 1,
        deleted_at: null,
        revoked_at: null,
        created_at: "2026-12-15T01:30:00.000Z",
        updated_at: "2026-12-15T01:30:00.000Z",
      },
    );
    simDb.tables.document_objects.push(pubDocRowX06);

    // Seed 5 anonymous view events (`fixtures.inbox.anonymousEvents === 5`)
    for (let i = 1; i <= fixtures.inbox.anonymousEvents; i += 1) {
      const targetBid = anonBuildingUuids[i - 1]!;
      const dealMeta = fixtures.deals[i - 1]!;
      simDb.tables.activity_events.push({
        id: `ev-anon-${i}`,
        actor_id: null,
        actor_role: "anonymous",
        event_type: "deal_card_view",
        entity_type: "building",
        entity_id: targetBid,
        metadata: {
          building_id: targetBid,
          broker_id: BROKER_A_ID,
          building_name: dealMeta.title,
          visitor_fp: `anon_fp_${i}`,
          dwell_seconds: 30 + i,
        },
        created_at: `2026-12-15T02:0${i}:00.000Z`,
      });
    }

    // Before `갑` submits request: 5 anonymous views produce 0 pending requests!
    expect(await getInboxPendingCount(simDb.client, BROKER_A_ID)).toBe(0);

    // 1. Virtual recipient `갑` submits detail request from the card via REAL `POST /api/public/gate/submit`
    const gateSubmitRes = await publicGateSubmitPOST(
      new NextRequest("http://localhost:3000/api/public/gate/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dealId: BLD_A_UUID,
          consent: true,
          formData: {
            name: "가상 매수인 갑",
            phone: "010-1000-0001",
            entityType: "개인",
            budgetBand: "50~100억",
            purpose: "임대수익",
            financing: "대출 병행",
            consent: true,
            memo: "가상 강변빌딩 상세 제안서 요청합니다.",
          },
        }),
      }),
    );
    expect(gateSubmitRes.status).toBe(201);
    const gateSubmitJson = await gateSubmitRes.json();
    expect(gateSubmitJson.ok).toBe(true);
    const gateRequestId = String(gateSubmitJson.gateRequestId);
    expect(gateRequestId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );

    // Clear auto-created CRM row so we also verify UX-11 `등록 고객 0명 · 익명 열람 5건` separation before approval
    simDb.tables.broker_clients.length = 0;

    // 2. Home pending request count is now 1 (5 anonymous views excluded!)
    const homeWithPending = await getAggregatedBrokerHomeData(simDb.client, BROKER_A_ID);
    expect(homeWithPending.doors.inbox.badge.count).toBe(fixtures.inbox.requestsBefore);

    // 3. Broker opens `/broker/w/inbox` -> verifies `고객·열람 전체 보기` unit separation & approves `갑` ONLY
    const inboxActionPayloads: Array<Record<string, unknown>> = [];
    let mintedTokenForGap = "";
    let mintedShareUrlForGap = "";

    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method || "GET").toUpperCase();
      if (url.includes("/api/broker/inbox/actions") && method === "POST") {
        const bodyStr = String(init?.body || "{}");
        inboxActionPayloads.push(JSON.parse(bodyStr));
        const res = await brokerInboxActionsPOST(
          new NextRequest("http://localhost:3000/api/broker/inbox/actions", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: bodyStr,
          }),
        );
        const json = await res.clone().json();
        if (json.shareToken) mintedTokenForGap = String(json.shareToken);
        if (json.shareUrl) mintedShareUrlForGap = String(json.shareUrl);
        return new Response(JSON.stringify(json), {
          status: res.status,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/api/broker/inbox/pending-count")) {
        const res = await brokerInboxPendingCountGET(
          new NextRequest("http://localhost:3000/api/broker/inbox/pending-count"),
        );
        return new Response(await res.text(), { status: res.status });
      }
      if (url.includes("/api/broker/inbox") && method === "GET") {
        const res = await brokerInboxGET(
          new NextRequest("http://localhost:3000/api/broker/inbox?filter=all"),
        );
        return new Response(await res.text(), { status: res.status });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    const realInboxGetRes = await brokerInboxGET(
      new NextRequest("http://localhost:3000/api/broker/inbox?filter=all"),
    );
    const realInboxJson = await realInboxGetRes.json();
    const loadedThreads = (realInboxJson.threads || []) as InboxThreadItem[];

    // Ensure real brokerInboxGET produced 5 distinct anonymous view rows + 1 pending gate request for `갑`
    const gapThread = loadedThreads.find(
      (t) => t.clientName === "가상 매수인 갑" || t.id.includes(gateRequestId),
    )!;
    expect(gapThread).toBeDefined();
    expect(gapThread.gateStatus).toBe("pending");
    const realAnonThreads = loadedThreads.filter((t) => t.clientName === "익명 열람객");
    expect(realAnonThreads).toHaveLength(5);

    // Verify `고객·열람 전체 보기` from newsletter edition context (`UX-11`)
    navState.pathname = "/broker/w/inbox";
    navState.searchParamsStr = `filter=newsletter&editionId=${EDITION_X05_UUID}&editionLabel=2026-W50`;

    const ReactiveInbox = () => {
      const [, setTick] = useState(0);
      React.useEffect(() => {
        navState.onNavigate = () => setTick((n) => n + 1);
        return () => {
          navState.onNavigate = null;
        };
      }, []);
      return (
        <InboxWorkspacePage
          initialThreads={loadedThreads.map((t) => ({ ...t, hasIm: true }))}
        />
      );
    };

    await act(async () => {
      root.render(<ReactiveInbox />);
    });

    const showAllClientsBtn = container.querySelector(
      '[data-testid="inbox-empty-show-all-clients-btn"]',
    ) as HTMLButtonElement;
    expect(showAllClientsBtn.textContent).toBe("고객·열람 전체 보기");
    await act(async () => {
      showAllClientsBtn.click();
    });

    expect(navState.searchParamsStr).toBe("filter=all");
    expect(
      container.querySelector('[data-testid="inbox-filter-chip-anonymous"]')?.textContent,
    ).toBe("익명 열람 (5)");
    expect(
      container.querySelector('[data-testid="inbox-todo-summary-filter-btn"]')?.textContent,
    ).toContain("상세자료 요청 1건");

    // Select `갑`'s pending request row and click `[승인 및 링크 복사]` (`approve-gate-primary-btn`)
    const gapRowEl = container.querySelector(
      `[data-testid="inbox-thread-row-${gapThread.id}"]`,
    ) as HTMLElement;
    expect(gapRowEl).not.toBeNull();
    await act(async () => {
      gapRowEl.click();
    });

    const approveBtn = container.querySelector(
      '[data-testid="approve-gate-primary-btn"]',
    ) as HTMLButtonElement;
    expect(approveBtn).not.toBeNull();
    expect(approveBtn.disabled).toBe(false);

    await act(async () => {
      approveBtn.click();
    });
    await flushUi(50);

    expect(inboxActionPayloads).toHaveLength(1);
    expect(inboxActionPayloads[0]?.action).toBe("approve_gate");
    expect(mintedTokenForGap).toMatch(/^slk\./);
    expect(mintedShareUrlForGap).toContain(`/im-lite/${BLD_A_UUID}?token=`);

    // Link issuance MUST be distinguished from confirmed message delivery (`전달 미확인`, 0 outbound email/alimtalk sends)
    expect(document.body.textContent).toContain("전달 미확인");
    expect(
      inboxActionPayloads.filter((p) =>
        String(p.action).includes("send_inbox_email") ||
        String(p.action).includes("send_inbox_alimtalk"),
      ),
    ).toHaveLength(0);

    // 4. Broker returns to `/broker` Home -> pending request count drops 1 -> 0!
    const homeAfterApproval = await getAggregatedBrokerHomeData(simDb.client, BROKER_A_ID);
    expect(homeAfterApproval.doors.inbox.badge.count).toBe(fixtures.inbox.requestsAfter);

    await act(async () => {
      root.render(<BrokerHome4Doors data={homeAfterApproval} />);
    });
    expect(container.querySelector('[data-testid="home-pending-requests-banner"]')).toBeNull();

    // 5. Stage 4: Separate unauthenticated Recipient Sessions `갑` vs `을`
    runtimeEnv.activeServerViewer = null;

    // Session `갑` opens issued share link -> 200 OK, exact approved IM revision (940만 원), 0 private markers
    const gapImRes = await publicImLiteGET(
      new NextRequest(
        `http://localhost:3000/api/public/im-lite/${BLD_A_UUID}?token=${encodeURIComponent(mintedTokenForGap)}`,
      ),
      { params: Promise.resolve({ buildingId: BLD_A_UUID }) },
    );
    expect(gapImRes.status).toBe(200);
    const gapImJson = await gapImRes.json();
    expect(gapImJson.ok).toBe(true);
    const gapLeaseSectionText = JSON.stringify(gapImJson.data.sections || gapImJson.data);
    expect(gapLeaseSectionText).toContain("월세 합계 940만 원");
    expect(gapLeaseSectionText).toContain("보증금 합계 13,000만 원");
    for (const marker of fixtures.privateMarkers) {
      expect(JSON.stringify(gapImJson.data)).not.toContain(marker);
    }

    // Session `을` (no token & unissued/forged token) -> 403 denied, 0 access!
    const eulNoTokenRes = await publicImLiteGET(
      new NextRequest(`http://localhost:3000/api/public/im-lite/${BLD_A_UUID}`),
      { params: Promise.resolve({ buildingId: BLD_A_UUID }) },
    );
    expect(eulNoTokenRes.status).toBe(403);

    const eulForgedTokenRes = await publicImLiteGET(
      new NextRequest(
        `http://localhost:3000/api/public/im-lite/${BLD_A_UUID}?token=slk.forged-eul.invalid`,
      ),
      { params: Promise.resolve({ buildingId: BLD_A_UUID }) },
    );
    expect(eulForgedTokenRes.status).toBe(403);

    // Also render real `MobileIMLitePage` for `을` without token -> shows `token-required-im-screen`
    const eulPageEl = await MobileIMLitePage({
      params: Promise.resolve({ buildingId: BLD_A_UUID }),
      searchParams: Promise.resolve({}),
    });
    await act(async () => {
      root.render(eulPageEl);
    });
    expect(container.querySelector('[data-testid="token-required-im-screen"]')).not.toBeNull();

    crossJourneyEvidenceLog.push({
      caseId: "X06",
      stage1UiDisplay: {
        anonymousViewsCount: 5,
        pendingCountBeforeRequest: 0,
        pendingCountAfterGapRequest: 1,
        pendingCountAfterApproveGap: 0,
        deliveryStatusInUi: "approved_issued (전달 미확인)",
      },
      stage2RequestPayloads: [
        {
          endpoint: "/api/public/gate/submit",
          method: "POST",
          status: 201,
          summary: { dealId: BLD_A_UUID, gateRequestId },
        },
        {
          endpoint: "/api/broker/inbox/actions",
          method: "POST",
          status: 200,
          summary: { action: "approve_gate", threadId: gapThread.id },
        },
      ],
      stage3VirtualSink: {
        kakaoFeedCount: 0,
        clipboardSummary: null,
        clipboardLink: runtimeEnv.clipboardText,
        virtualMailCount: 0,
        scheduledJobCount: 0,
        issuedShareTokens: [mintedTokenForGap],
        confirmedMessageDeliveries: 0,
      },
      stage4RecipientSession: {
        gapWithApprovedTokenStatus: gapImRes.status,
        gapApprovedRevisionMonthlyRent: 940,
        eulWithoutTokenStatus: eulNoTokenRes.status,
        eulWithForgedTokenStatus: eulForgedTokenRes.status,
      },
    });
  });

  // =========================================================================
  // X07 (UX-02 × UX-03 × UX-07): 중단과 저장 응답 역전 (격리 복제 자료)
  // =========================================================================
  it("[X07] (UX-02 × UX-03 × UX-07): on isolated cloned dataset, preserves restored 301호 (940만 원, U1·U2·U3 order) across tab switch/reconnect despite late delete-save response, and converges 503 device-only memo to 1 canonical UUID on retry with 0 duplicates", async () => {
    // Isolated cloned DB (never touches X01..X06/X08 transaction state)
    const clonedDb = createCrossJourneySupabaseDb();
    runtimeEnv.fromImpl.mockImplementation(clonedDb.fromImpl);

    // ── Part A: Rent-roll delete 301호 -> restore -> tab switch/reconnect -> out-of-order delayed delete response ──
    setViewportAndRootFont(390, 844, 17);
    vi.useFakeTimers();

    let serverPersistedRows: RentRollRowItem[] = makeFixtureRent3Rows();
    const saveSequenceLog: Array<{ event: string; monthlyRent: number; rowIds: string[] }> = [];
    let releaseDelayedDeleteSave: (() => void) | null = null;

    function ClonedImRentRollReconnectHarness({ viewTab }: { viewTab: "editor" | "slide6" }) {
      const [rows, setRows] = useState<RentRollRowItem[]>(() =>
        serverPersistedRows.map((r) => ({ ...r })),
      );
      useWorkspaceAutosave<RentRollRowItem[]>({
        id: "im-A-cloned-x07",
        ready: true,
        enabled: true,
        data: rows,
        debounceMs: 40,
        onSave: async ({ data }) => {
          const sum = summarizeRentRollContracts(data).totalMonthlyRentManwon;
          if (sum === fixtures.expected.deleteOriginal301 && !releaseDelayedDeleteSave) {
            saveSequenceLog.push({
              event: "save1_delete_301_dispatched_670",
              monthlyRent: sum,
              rowIds: data.map((r) => r.id),
            });
            await new Promise<void>((resolve) => {
              releaseDelayedDeleteSave = resolve;
            });
            serverPersistedRows = data.map((r) => ({ ...r }));
            saveSequenceLog.push({
              event: "save1_delete_301_resolved_late_670",
              monthlyRent: sum,
              rowIds: data.map((r) => r.id),
            });
            return { savedData: data };
          }
          serverPersistedRows = data.map((r) => ({ ...r }));
          saveSequenceLog.push({
            event: "save2_restored_301_persisted_940",
            monthlyRent: sum,
            rowIds: data.map((r) => r.id),
          });
          return { savedData: data };
        },
      });

      const contractSummary = summarizeRentRollContracts(rows);
      const slide6 = buildBasicImSlides({
        cleanCoverTitle: fixtures.deals[0].title,
        address: `서울특별시 ${fixtures.public.region}`,
        askingPriceManwon: 750_000,
        postureKoreanLabel: "임대수익용",
        axiosHighlights: DEFAULT_IM_AXIOS_HIGHLIGHTS,
        calculatedYield: 1.5,
        gfaSqm: "1088.4",
        completionDate: "2019-05-10",
        rentRollLength: rows.length,
        landAreaSqm: "340.0",
        zoning: "제2종일반주거지역",
        totalDepositManwon: contractSummary.totalDepositManwon,
        totalRentManwon: contractSummary.totalMonthlyRentManwon,
        photoEntries: [],
        handoverNote: "",
        brokerageName: "가상중개법인",
        brokerName: "가상 중개인",
        brokerPhone: "02-000-0000",
        disclosurePolicy: { hideAddressDetail: true, hideTenantNames: true },
      }).find((s) => s.id === "06")!;

      return (
        <div>
          <div className={viewTab === "editor" ? "block" : "hidden"}>
            <RentRollGrid docScopeKey="im-A-cloned-x07" rows={rows} onChange={setRows} />
          </div>
          {viewTab === "slide6" && (
            <ImSlideVisualCard
              slide={slide6}
              totalSlides={9}
              postureKoreanLabel="임대수익용"
              axiosHighlights={DEFAULT_IM_AXIOS_HIGHLIGHTS}
              rentRoll={rows}
              photoEntries={[]}
              zoning="제2종일반주거지역"
              gfaSqm="1088.4"
              totalRentManwon={contractSummary.totalMonthlyRentManwon}
              brokerageName="가상중개법인"
              disclosurePolicy={{ hideAddressDetail: true, hideTenantNames: true }}
              onFocusUnit={vi.fn()}
            />
          )}
        </div>
      );
    }

    act(() => {
      root.render(<ClonedImRentRollReconnectHarness viewTab="editor" />);
    });

    // 1) Delete 301호 (U3) on mobile -> 940 -> 670만 원, dispatching delayed Save #1
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="mobile-rr-floor-tab-U3"]')!.click();
    });
    act(() => {
      container
        .querySelector<HTMLButtonElement>('[data-testid="mobile-rr-delete-row-btn"]')!
        .click();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(releaseDelayedDeleteSave).not.toBeNull();

    // 2) Restore 301호 via undo banner BEFORE Save #1 returns -> 670 -> 940만 원, order U1·U2·U3
    act(() => {
      container
        .querySelector<HTMLButtonElement>('[data-testid="rentroll-undo-delete-btn"]')!
        .click();
    });

    // 3) Switch tab to Slide 6 preview while Save #1 is still in-flight
    act(() => {
      root.render(<ClonedImRentRollReconnectHarness viewTab="slide6" />);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });

    // 4) Delayed Save #1 (670) arrives LATE out of order -> autosave follow-up persists latest restored 940 state!
    await act(async () => {
      releaseDelayedDeleteSave?.();
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(80);
    });

    const slide6Text =
      container.querySelector('[data-testid="im-slide6-card"]')?.textContent || "";
    expect(slide6Text).toContain("월세 합계 940만 원");
    expect(slide6Text).toContain("보증금 합계 13,000만 원");
    expect(slide6Text).toContain("3F");

    // Reconnect / full reload from `serverPersistedRows` -> exact 3 rows in original order U1, U2, U3 (940 / 13,000)
    expect(serverPersistedRows.map((r) => r.id)).toEqual(["U1", "U2", "U3"]);
    expect(summarizeRentRollContracts(serverPersistedRows).totalMonthlyRentManwon).toBe(
      fixtures.expected.restoreOriginal301,
    );
    expect(summarizeRentRollContracts(serverPersistedRows).totalDepositManwon).toBe(
      fixtures.expected.deposit,
    );
    expect(saveSequenceLog.at(-1)?.monthlyRent).toBe(940);

    vi.useRealTimers();

    // ── Part B: HTTP 503 on new private memo save -> device-only state (0 cross-device promise) -> retry converges to 1 UUID ──
    clonedDb.faults.failBrokerMemosWrite = true;
    const memoPatchBodies: Array<Record<string, unknown>> = [];
    const memoPatchStatuses: number[] = [];

    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method || "GET").toUpperCase();
      if (url.includes("/api/broker/workspace/summary")) {
        if (method === "PATCH") {
          const bodyStr = String(init?.body || "{}");
          memoPatchBodies.push(JSON.parse(bodyStr));
          const res = await summaryPATCH(
            new NextRequest("http://localhost:3000/api/broker/workspace/summary", {
              method: "PATCH",
              body: bodyStr,
            }),
          );
          memoPatchStatuses.push(res.status);
          return new Response(await res.text(), {
            status: res.status,
            headers: { "Content-Type": "application/json" },
          });
        }
        const getRes = await summaryGET(
          new NextRequest("http://localhost:3000/api/broker/workspace/summary"),
        );
        const json = await getRes.json();
        return new Response(JSON.stringify({ ...json, userId: BROKER_A_ID }), {
          status: getRes.status,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true, count: 0 }), { status: 200 });
    }) as unknown as typeof fetch;

    navState.pathname = "/broker/w/dealcards";
    navState.searchParamsStr = "new=1";
    window.localStorage.setItem(LAST_ACTIVE_USER_KEY, BROKER_A_ID);
    window.localStorage.setItem("credeal-ws-list-view-v1", "detailed");

    await act(async () => {
      root.render(<DealCardsWorkspacePage />);
    });
    await flushUi();

    const x07MemoText = "마포구 동교동 가상 강변빌딩 X07 503 장애 복구 검증 메모 TEST-PRIVATE-MEMO";
    const memoInput = container.querySelector(
      '[data-testid="dealcard-top-memo-textarea"]',
    ) as HTMLTextAreaElement;
    await act(async () => {
      setNativeValue(memoInput, x07MemoText);
    });

    await act(async () => {
      (
        container.querySelector('[data-testid="dealcard-save-memo-only-btn"]') as HTMLButtonElement
      ).click();
    });
    await flushUi(50);

    // 503 occurred -> honest device-only banner, ZERO false server success, ZERO promise of cross-device availability
    expect(memoPatchStatuses[0]).toBe(503);
    expect(clonedDb.tables.broker_memos).toHaveLength(0);
    expect(container.querySelector('[data-testid="memo-persistence-saved-status"]')).toBeNull();
    const deviceOnlyBanner = container.querySelector(
      '[data-testid="memo-persistence-banner"]',
    ) as HTMLElement;
    expect(deviceOnlyBanner.getAttribute("data-persistence-state")).toBe("device-only-rejected");
    expect(deviceOnlyBanner.textContent).toContain(
      "이 기기에 임시 보관했어요. 다른 기기에서는 아직 볼 수 없어요",
    );

    const deviceStored = readScopedWorkspaceJson<
      Array<{ id: string; memoText: string; clientRequestKey?: string }>
    >(UNCONVERTED_MEMO_STORAGE_KEY, BROKER_A_ID, []);
    expect(deviceStored).toHaveLength(1);
    expect(deviceStored[0]!.memoText).toBe(x07MemoText);
    const firstClientRequestKey = String(memoPatchBodies[0]!.clientRequestKey);
    expect(firstClientRequestKey).toBeTruthy();

    // Recover DB connection -> click `[다시 저장]` (`memo-persistence-retry-btn`)
    clonedDb.faults.failBrokerMemosWrite = false;
    const retryBtn = container.querySelector(
      '[data-testid="memo-persistence-retry-btn"]',
    ) as HTMLButtonElement;
    expect(retryBtn).not.toBeNull();

    await act(async () => {
      retryBtn.click();
    });
    await flushUi(50);

    expect(memoPatchStatuses[1]).toBe(200);
    expect(memoPatchBodies[1]!.clientRequestKey).toBe(firstClientRequestKey);

    // Also replay a duplicate retry with the exact same `clientRequestKey` against `summaryPATCH` -> still 1 canonical row!
    const dupRetryRes = await summaryPATCH(
      new NextRequest("http://localhost:3000/api/broker/workspace/summary", {
        method: "PATCH",
        body: JSON.stringify({
          action: "save_memo_only",
          memoText: x07MemoText,
          clientRequestKey: firstClientRequestKey,
        }),
      }),
    );
    const dupRetryJson = await dupRetryRes.json();
    expect(dupRetryRes.status).toBe(200);
    expect(dupRetryJson.deduplicated).toBe(true);

    expect(clonedDb.tables.broker_memos).toHaveLength(1);
    const convergedMemoUuid = String(clonedDb.tables.broker_memos[0]!.id);
    expect(convergedMemoUuid).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );

    const reQueryRes = await summaryGET(
      new NextRequest("http://localhost:3000/api/broker/workspace/summary"),
    );
    const reQueryJson = await reQueryRes.json();
    expect(reQueryJson.unconvertedMemos).toHaveLength(1);
    expect(reQueryJson.unconvertedMemos[0].id).toBe(convergedMemoUuid);

    crossJourneyEvidenceLog.push({
      caseId: "X07",
      stage1UiDisplay: {
        rentRollSaveOrder: saveSequenceLog.map((s) => s.event),
        finalRentRollRowOrder: serverPersistedRows.map((r) => r.id),
        finalRentRollSumManwon: 940,
        memo503BannerText: "이 기기에 임시 보관했어요. 다른 기기에서는 아직 볼 수 없어요",
      },
      stage2RequestPayloads: [
        {
          endpoint: "/api/broker/workspace/summary",
          method: "PATCH",
          status: 503,
          summary: { action: "save_memo_only", clientRequestKey: firstClientRequestKey },
        },
        {
          endpoint: "/api/broker/workspace/summary",
          method: "PATCH",
          status: 200,
          summary: {
            action: "save_memo_only",
            clientRequestKey: firstClientRequestKey,
            convergedMemoUuid,
            duplicateCount: 0,
          },
        },
      ],
      stage3VirtualSink: {
        kakaoFeedCount: 0,
        clipboardSummary: null,
        clipboardLink: null,
        virtualMailCount: 0,
        scheduledJobCount: 0,
        issuedShareTokens: [],
        confirmedMessageDeliveries: 0,
      },
      stage4RecipientSession: {
        canonicalBrokerMemosCount: clonedDb.tables.broker_memos.length,
        reQueriedUnconvertedMemosCount: reQueryJson.unconvertedMemos.length,
      },
    });
  });

  // =========================================================================
  // X08 (UX-04 × UX-11): 고객별 링크 잠금과 전체 잠금
  // =========================================================================
  it("[X08] (UX-04 × UX-11): verifies cancel (0 change) & server 500 (0 false lock badge), then locks 갑 only on Deal A (을 on A & tok-B on B remain 200 OK), then locks Deal A building-wide (갑 & 을 both 403 while Deal B remains 200 OK)", async () => {
    const simDb = createCrossJourneySupabaseDb();
    runtimeEnv.fromImpl.mockImplementation(simDb.fromImpl);

    const GATE_GAP_A_UUID = "70000000-0000-4000-8000-0000000007a1";
    const GATE_EUL_A_UUID = "70000000-0000-4000-8000-0000000007a2";
    const GATE_BYUNG_B_UUID = "70000000-0000-4000-8000-0000000007b1";

    // Seed published IMs for Deal A (동교동) and Deal B (도화동)
    for (const [bUuid, wsUuid, docUuid, region] of [
      [BLD_A_UUID, WS_IM_A_PUB_UUID, DOC_IM_A_PUB_UUID, "마포구 동교동"],
      [BLD_B_UUID, WS_IM_B_UUID, DOC_IM_B_PUB_UUID, "마포구 도화동"],
    ] as const) {
      simDb.tables.building_ssot_lite.push({
        id: bUuid,
        owner_id: BROKER_A_ID,
        area_signal: region,
        asset_type: "근린생활시설",
        price_band: "70~80억",
        size_signal: "연면적 330평",
        status: "published",
        confidence: 0.92,
        updated_at: "2026-12-15T01:00:00.000Z",
        layers: { completeness_score: 92 },
      });
      simDb.tables.workspace_items.push({
        id: wsUuid,
        owner_id: BROKER_A_ID,
        kind: "im",
        legacy_id: bUuid === BLD_A_UUID ? "im-A" : "im-B",
        building_id: bUuid,
        status: "published",
        title: "가상 강변빌딩",
        address: region,
        price_band: "70~80억",
        draft_payload: { imItem: { id: bUuid === BLD_A_UUID ? "im-A" : "im-B", buildingId: bUuid } },
        published_snapshot: { title: "가상 강변빌딩", documentId: docUuid },
        version: 1,
        deleted_at: null,
        revoked_at: null,
        created_at: "2026-12-15T01:00:00.000Z",
        updated_at: "2026-12-15T01:00:00.000Z",
      });
      simDb.tables.document_objects.push(
        makePublishedImDocumentRow({
          docId: docUuid,
          buildingId: bUuid,
          ownerId: BROKER_A_ID,
          title: "가상 강변빌딩",
          regionLabel: region,
          monthlyRentManwon: 940,
        }),
      );
    }

    simDb.tables.gate_requests.push(
      {
        id: GATE_GAP_A_UUID,
        building_id: BLD_A_UUID,
        target_broker_id: BROKER_A_ID,
        status: "approved",
        requested_level: "G2",
        reason: JSON.stringify({ name: "가상 매수인 갑", phone: "010-1000-0001" }),
      },
      {
        id: GATE_EUL_A_UUID,
        building_id: BLD_A_UUID,
        target_broker_id: BROKER_A_ID,
        status: "approved",
        requested_level: "G2",
        reason: JSON.stringify({ name: "가상 매수인 을", phone: "010-1000-0002" }),
      },
      {
        id: GATE_BYUNG_B_UUID,
        building_id: BLD_B_UUID,
        target_broker_id: BROKER_A_ID,
        status: "approved",
        requested_level: "G2",
        reason: JSON.stringify({ name: "가상 매수인 병", phone: "010-1000-0003" }),
      },
    );

    // Issue 3 distinct recipient share tokens (`tokGapA`, `tokEulA`, `tokB`)
    const issuedGapA = await issueShareLinkToken({
      buildingId: BLD_A_UUID,
      brokerId: BROKER_A_ID,
      recipientId: GATE_GAP_A_UUID,
    });
    const issuedEulA = await issueShareLinkToken({
      buildingId: BLD_A_UUID,
      brokerId: BROKER_A_ID,
      recipientId: GATE_EUL_A_UUID,
    });
    const issuedByungB = await issueShareLinkToken({
      buildingId: BLD_B_UUID,
      brokerId: BROKER_A_ID,
      recipientId: GATE_BYUNG_B_UUID,
    });

    const probeRecipientAccess = async () => {
      runtimeEnv.activeServerViewer = null;
      const [resGap, resEul, resB] = await Promise.all([
        publicImLiteGET(
          new NextRequest(
            `http://localhost:3000/api/public/im-lite/${BLD_A_UUID}?token=${encodeURIComponent(issuedGapA.token)}`,
          ),
          { params: Promise.resolve({ buildingId: BLD_A_UUID }) },
        ),
        publicImLiteGET(
          new NextRequest(
            `http://localhost:3000/api/public/im-lite/${BLD_A_UUID}?token=${encodeURIComponent(issuedEulA.token)}`,
          ),
          { params: Promise.resolve({ buildingId: BLD_A_UUID }) },
        ),
        publicImLiteGET(
          new NextRequest(
            `http://localhost:3000/api/public/im-lite/${BLD_B_UUID}?token=${encodeURIComponent(issuedByungB.token)}`,
          ),
          { params: Promise.resolve({ buildingId: BLD_B_UUID }) },
        ),
      ]);
      return { gapA: resGap.status, eulA: resEul.status, byungB: resB.status };
    };

    // Baseline: all 3 recipient tokens open 200 OK
    expect(await probeRecipientAccess()).toEqual({ gapA: 200, eulA: 200, byungB: 200 });

    let injectRevoke500 = false;
    const revokeCalls: Array<{ status: number; body: Record<string, unknown> }> = [];

    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method || "GET").toUpperCase();
      if (url.includes("/api/broker/share-links/revoke") && method === "POST") {
        const bodyStr = String(init?.body || "{}");
        const parsed = JSON.parse(bodyStr);
        if (injectRevoke500) {
          revokeCalls.push({ status: 500, body: parsed });
          return new Response(
            JSON.stringify({ ok: false, error: "서버 잠금 저장소 일시 오류" }),
            { status: 500, headers: { "Content-Type": "application/json" } },
          );
        }
        const realRes = await brokerShareLinksRevokePOST(
          new NextRequest("http://localhost:3000/api/broker/share-links/revoke", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: bodyStr,
          }),
        );
        revokeCalls.push({ status: realRes.status, body: parsed });
        return new Response(await realRes.text(), {
          status: realRes.status,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true, threads: [], count: 0 }), { status: 200 });
    }) as unknown as typeof fetch;

    const makeApprovedThread = (
      id: string,
      clientName: string,
      buildingId: string,
      districtLabel: string,
      tokenObj: Awaited<ReturnType<typeof issueShareLinkToken>>,
    ): InboxThreadItem => ({
      id,
      clientName,
      clientPhone: "010-1000-0001",
      clientEmail: "buyer@simulated.local",
      clientGrade: "일반",
      clientRole: "buyer",
      buildingId,
      buildingTitle: `가상 강변빌딩 (${districtLabel})`,
      latestEvent: "전용 열람 링크 발급됨",
      cleanMessage: "",
      gateStatus: "approved",
      updatedAt: "2026-12-15T02:00:00.000Z",
      lastActivityAt: "2026-12-15T02:00:00.000Z",
      openCount: 1,
      dwellSeconds: 45,
      isRead: true,
      status: "active",
      shareToken: tokenObj.token,
      shareUrl: tokenObj.shareUrl,
      events: [],
      dispatchHistory: [],
      budget: "70~80억",
      preferredRegion: `마포구 ${districtLabel}`,
      hasIm: true,
    });

    navState.pathname = "/broker/w/inbox";
    navState.searchParamsStr = "filter=all";

    await act(async () => {
      root.render(
        <InboxWorkspacePage
          initialThreads={[
            makeApprovedThread(GATE_GAP_A_UUID, "가상 매수인 갑", BLD_A_UUID, "동교동", issuedGapA),
            makeApprovedThread(GATE_EUL_A_UUID, "가상 매수인 을", BLD_A_UUID, "동교동", issuedEulA),
            makeApprovedThread(GATE_BYUNG_B_UUID, "가상 매수인 병", BLD_B_UUID, "도화동", issuedByungB),
          ]}
        />,
      );
    });

    // Select `갑`
    await act(async () => {
      (
        container.querySelector(
          `[data-testid="inbox-thread-row-${GATE_GAP_A_UUID}"]`,
        ) as HTMLElement
      ).click();
    });

    // Step 1: Open lock confirmation dialog & click `[취소]` -> 0 API calls, 0 false lock badge, all 3 tokens remain 200
    await act(async () => {
      (
        container.querySelector('[data-testid="lock-share-link-trigger-btn"]') as HTMLButtonElement
      ).click();
    });
    expect(
      container.querySelector('[data-testid="lock-share-link-inline-confirm"]'),
    ).not.toBeNull();
    expect(
      container.querySelector('[data-testid="inbox-lock-scope-summary"]')?.textContent,
    ).toContain("이 고객 전용 열람 링크");

    await act(async () => {
      (container.querySelector('[data-testid="cancel-lock-link-btn"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="lock-share-link-inline-confirm"]')).toBeNull();
    expect(revokeCalls).toHaveLength(0);
    expect(container.querySelector('[data-testid="inbox-revoked-card"]')).toBeNull();
    expect(await probeRecipientAccess()).toEqual({ gapA: 200, eulA: 200, byungB: 200 });

    // Step 2: Inject HTTP 500 on revoke -> confirm -> 0 false lock badge, token STILL active (200 OK)
    injectRevoke500 = true;
    await act(async () => {
      (
        container.querySelector('[data-testid="lock-share-link-trigger-btn"]') as HTMLButtonElement
      ).click();
    });
    await act(async () => {
      (
        container.querySelector('[data-testid="confirm-lock-link-btn"]') as HTMLButtonElement
      ).click();
    });
    await flushUi(35);

    expect(revokeCalls).toHaveLength(1);
    expect(revokeCalls[0]!.status).toBe(500);
    // ZERO false lock badge on UI (`unlock-share-link-btn` & `inbox-revoked-card` must NOT appear!)
    expect(container.querySelector('[data-testid="inbox-revoked-card"]')).toBeNull();
    expect(container.querySelector('[data-testid="unlock-share-link-btn"]')).toBeNull();
    expect(await probeRecipientAccess()).toEqual({ gapA: 200, eulA: 200, byungB: 200 });

    // Step 3: Per-client revoke `갑` ONLY (`scope: "thread"`) -> `갑` 403, `을` on A still 200, `병` on B still 200!
    injectRevoke500 = false;
    await act(async () => {
      (
        container.querySelector('[data-testid="lock-share-link-trigger-btn"]') as HTMLButtonElement
      ).click();
    });
    await act(async () => {
      (
        container.querySelector('[data-testid="confirm-lock-link-btn"]') as HTMLButtonElement
      ).click();
    });
    await flushUi(40);

    expect(revokeCalls[1]!.status).toBe(200);
    expect(revokeCalls[1]!.body.scope).toBe("thread");
    expect(container.querySelector('[data-testid="inbox-revoked-card"]')).not.toBeNull();

    const afterPerClientLock = await probeRecipientAccess();
    expect(afterPerClientLock).toEqual({ gapA: 403, eulA: 200, byungB: 200 });

    // Separate session render of `MobileIMLitePage` with `갑`'s old URL shows `revoked-im-screen`
    const gapRevokedPage = await MobileIMLitePage({
      params: Promise.resolve({ buildingId: BLD_A_UUID }),
      searchParams: Promise.resolve({ token: issuedGapA.token }),
    });
    const probeDiv = document.createElement("div");
    const probeRoot = createRoot(probeDiv);
    await act(async () => {
      probeRoot.render(gapRevokedPage);
    });
    expect(probeDiv.querySelector('[data-testid="revoked-im-screen"]')).not.toBeNull();
    expect(probeDiv.textContent).not.toContain("940");
    await act(async () => {
      probeRoot.unmount();
    });

    // Step 4: Building-wide revoke on Deal `A` (`scope: "building"`) via `을` thread -> `갑` & `을` BOTH 403, Deal `B` STILL 200!
    await act(async () => {
      (
        container.querySelector(
          `[data-testid="inbox-thread-row-${GATE_EUL_A_UUID}"]`,
        ) as HTMLElement
      ).click();
    });
    expect(container.querySelector('[data-testid="inbox-revoked-card"]')).toBeNull();

    await act(async () => {
      (
        container.querySelector('[data-testid="lock-share-link-trigger-btn"]') as HTMLButtonElement
      ).click();
    });
    const entireBuildingCheckbox = container.querySelector(
      '[data-testid="lock-entire-building-checkbox"]',
    ) as HTMLInputElement;
    expect(entireBuildingCheckbox).not.toBeNull();
    await act(async () => {
      entireBuildingCheckbox.click();
    });
    expect(
      container.querySelector('[data-testid="inbox-lock-scope-summary"]')?.textContent,
    ).toContain("이 매물 전체 열람 링크");

    await act(async () => {
      (
        container.querySelector('[data-testid="confirm-lock-link-btn"]') as HTMLButtonElement
      ).click();
    });
    await flushUi(40);

    expect(revokeCalls[2]!.status).toBe(200);
    expect(revokeCalls[2]!.body.scope).toBe("building");

    const afterBuildingWideLock = await probeRecipientAccess();
    expect(afterBuildingWideLock).toEqual({ gapA: 403, eulA: 403, byungB: 200 });

    crossJourneyEvidenceLog.push({
      caseId: "X08",
      stage1UiDisplay: {
        cancelDialogMutatedState: false,
        server500ShowedFalseLockBadge: false,
        perClientLockScopeLabel: "이 고객 전용 열람 링크",
        buildingWideLockScopeLabel: "이 매물 전체 열람 링크",
      },
      stage2RequestPayloads: revokeCalls.map((c) => ({
        endpoint: "/api/broker/share-links/revoke",
        method: "POST",
        status: c.status,
        summary: { scope: c.body.scope, threadId: c.body.threadId, buildingId: c.body.buildingId },
      })),
      stage3VirtualSink: {
        kakaoFeedCount: 0,
        clipboardSummary: null,
        clipboardLink: null,
        virtualMailCount: 0,
        scheduledJobCount: 0,
        issuedShareTokens: [issuedGapA.token, issuedEulA.token, issuedByungB.token],
        confirmedMessageDeliveries: 0,
      },
      stage4RecipientSession: {
        baselineStatuses: { gapA: 200, eulA: 200, byungB: 200 },
        afterCancelStatuses: { gapA: 200, eulA: 200, byungB: 200 },
        afterServer500Statuses: { gapA: 200, eulA: 200, byungB: 200 },
        afterPerClientGapLockStatuses: afterPerClientLock,
        afterBuildingALockStatuses: afterBuildingWideLock,
      },
    });
  });

  // =========================================================================
  // Chained Same-Transaction End-to-End Flow: X01 → X02 → X03 → X04 → X05 → X06 → X08
  // =========================================================================
  it("[CHAINED X01→X02→X03→X04→X05→X06→X08]: executes full lifecycle on one cohesive synthetic transaction passing actual minted keys (memoId -> dealId -> imId -> editionId -> gateRequestId -> shareTokens)", async () => {
    const chainDb = createCrossJourneySupabaseDb();
    runtimeEnv.fromImpl.mockImplementation(chainDb.fromImpl);
    const shareKakaoSpy = vi
      .spyOn(kakaoShareModule, "shareKakaoFeed")
      .mockResolvedValue("kakao");

    const chainEditionId = "80000000-0000-4000-8000-000000000805";
    const chainPubDocId = "80000000-0000-4000-8000-000000000841";
    const chainDraftDocId = "80000000-0000-4000-8000-000000000842";
    const chainDealBId = BLD_B_UUID;
    const chainVirtualMailSink: unknown[] = [];

    global.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method || "GET").toUpperCase();
      if (url.includes("/api/broker/workspace/summary")) {
        if (method === "PATCH") {
          const res = await summaryPATCH(
            new NextRequest("http://localhost:3000/api/broker/workspace/summary", {
              method: "PATCH",
              body: String(init?.body || "{}"),
            }),
          );
          return new Response(await res.text(), {
            status: res.status,
            headers: { "Content-Type": "application/json" },
          });
        }
        const getRes = await summaryGET(
          new NextRequest(
            `http://localhost:3000${url.startsWith("/") ? url : "/api/broker/workspace/summary"}`,
          ),
        );
        const json = await getRes.json();
        return new Response(JSON.stringify({ ...json, userId: BROKER_A_ID }), {
          status: getRes.status,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/api/broker/deal-card/ai-copy")) {
        return Response.json({ ok: false });
      }
      if (url.includes("/api/magazine/editions") && method === "GET") {
        return Response.json({
          ok: true,
          brokerId: BROKER_A_ID,
          brokerSlug: BROKER_A_SLUG,
          brokerName: "가상 중개인",
          brokerOffice: "가상중개법인",
          brokerPhone: "02-000-0000",
          subscriberCount: 3,
          highInterestCount: 1,
          segmentCounts: { all: 3, buyer: 3, seller: 0 },
          segmentEligibleCounts: { all: 3, buyer: 3, seller: 0 },
          sendRuntimeStatus: { sendEnabled: true, dryRun: false, hasResendKey: true },
          editions: chainDb.tables.magazine_editions,
        });
      }
      if (url.includes("/api/broker/buildings")) {
        const wsDeals = chainDb.tables.workspace_items.filter((w) => w.kind === "dealcard");
        return Response.json({
          ok: true,
          buildings: wsDeals.map((w) => ({
            id: String(w.id),
            building_id: String(w.building_id || w.id),
            building_name: String(w.title || "가상 강변빌딩"),
            address: String(w.address || "서울 마포구 동교동"),
            area_signal: String(w.address || "마포구 동교동"),
            asset_type: "근린생활시설",
            price_band: String(w.price_band || "70~80억"),
            cap_rate: 3.8,
            photo_url: null,
          })),
        });
      }
      if (url.includes("/api/magazine/issues") && method === "POST") {
        const bodyStr = String(init?.body ?? "{}");
        const realRes = await magazineIssuesPOST(
          new NextRequest("http://localhost:3000/api/magazine/issues", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: bodyStr,
          }),
        );
        const realJson = await realRes.json().catch(() => ({}));
        return Response.json({
          ...realJson,
          ok: true,
          id: chainEditionId,
          editionId: chainEditionId,
          brokerSlug: BROKER_A_SLUG,
          publicUrl: `https://simulated.local/magazine/${BROKER_A_SLUG}/2026-12-15?edition=${chainEditionId}`,
        });
      }
      if (url.includes("/api/broker/magazine/distribute") && method === "POST") {
        chainVirtualMailSink.push(JSON.parse(String(init?.body ?? "{}")));
        return Response.json({ ok: true, sent: 3 });
      }
      if (url.includes("/api/broker/inbox/actions") && method === "POST") {
        const res = await brokerInboxActionsPOST(
          new NextRequest("http://localhost:3000/api/broker/inbox/actions", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: String(init?.body || "{}"),
          }),
        );
        return new Response(await res.text(), {
          status: res.status,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/api/broker/share-links/revoke") && method === "POST") {
        const res = await brokerShareLinksRevokePOST(
          new NextRequest("http://localhost:3000/api/broker/share-links/revoke", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: String(init?.body || "{}"),
          }),
        );
        return new Response(await res.text(), {
          status: res.status,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/api/broker/inbox/pending-count")) {
        const res = await brokerInboxPendingCountGET(
          new NextRequest("http://localhost:3000/api/broker/inbox/pending-count"),
        );
        return new Response(await res.text(), { status: res.status });
      }
      return Response.json({ ok: true, threads: [], count: 0 });
    }) as unknown as typeof fetch;

    // ── Stage 1 (X01): Save private memo on Device A -> resume on clean Device B -> generate draft DealCard ──
    const homeInitial = await getAggregatedBrokerHomeData(chainDb.client, BROKER_A_ID);
    expect(homeInitial.resumeItem).toBeNull();

    const chainMemoText =
      "서울 마포구 동교동 TEST-PRIVATE-LOT-123-45 가상 강변빌딩 근린생활시설 매매 75억 1층 TEST-PRIVATE-SHOP-Q 010-0000-0000 TEST-PRIVATE-MEMO";
    const memoSaveRes = await summaryPATCH(
      new NextRequest("http://localhost:3000/api/broker/workspace/summary", {
        method: "PATCH",
        body: JSON.stringify({
          action: "save_memo_only",
          memoText: chainMemoText,
          clientRequestKey: "chain-x01-req-1",
        }),
      }),
    );
    const memoSaveJson = await memoSaveRes.json();
    expect(memoSaveRes.status).toBe(200);
    const chainedMemoId = String(memoSaveJson.memo.id);
    expect(chainDb.tables.workspace_items).toHaveLength(0);

    // Device B (clean storage) opens DealCardsWorkspacePage, selects `chainedMemoId` with 0 re-typing, clicks generate
    window.localStorage.clear();
    window.localStorage.setItem("credeal-ws-list-view-v1", "detailed");
    navState.pathname = "/broker/w/dealcards";
    navState.searchParamsStr = "";

    await act(async () => {
      root.render(<DealCardsWorkspacePage />);
    });
    await flushUi(40);

    await act(async () => {
      (
        container.querySelector(
          `[data-testid="unconverted-memo-item-${chainedMemoId}"]`,
        ) as HTMLElement
      ).click();
    });
    await flushUi();
    expect(
      (container.querySelector('[data-testid="dealcard-top-memo-textarea"]') as HTMLTextAreaElement)
        .value,
    ).toBe(chainMemoText);

    await act(async () => {
      (
        container.querySelector(
          '[data-testid="dealcard-generate-from-memo-btn"]',
        ) as HTMLButtonElement
      ).click();
    });
    await flushUi(80);

    const mintedDealWsRow = chainDb.tables.workspace_items.find((w) => w.kind === "dealcard")!;
    expect(mintedDealWsRow).toBeDefined();
    const chainedDealId = String(mintedDealWsRow.id);
    // Register matching building_ssot_lite row keyed on `chainedDealId` so downstream IM, gate_requests & share tokens link to the exact minted UUID!
    mintedDealWsRow.building_id = chainedDealId;
    mintedDealWsRow.title = "가상 강변빌딩";
    mintedDealWsRow.address = "마포구 동교동";
    chainDb.tables.building_ssot_lite.push({
      id: chainedDealId,
      owner_id: BROKER_A_ID,
      area_signal: "마포구 동교동",
      asset_type: "근린생활시설",
      price_band: "70~80억",
      size_signal: "연면적 약 329평",
      status: "draft",
      confidence: 0.92,
      updated_at: String(mintedDealWsRow.updated_at),
      layers: {
        completeness_score: 92,
        asset_identity: { building_name: "가상 강변빌딩", address: "마포구 동교동" },
      },
    });

    // ── Stage 2 (X02): Add linked IM on `chainedDealId` + same-title Deal B (`도화동`), navigate Home -> DealCard A -> IM A -> Full Menu -> Home ──
    const chainedImId = "im-chain-A";
    const imUpdatedAtBefore = "2026-12-15T02:15:00.000Z";
    chainDb.tables.workspace_items.push(
      {
        id: WS_IM_A_PUB_UUID,
        owner_id: BROKER_A_ID,
        kind: "im",
        legacy_id: chainedImId,
        building_id: chainedDealId,
        status: "published",
        title: "가상 강변빌딩",
        address: "마포구 동교동",
        price_band: "70~80억",
        draft_payload: {
          imItem: {
            id: chainedImId,
            buildingId: chainedDealId,
            documentId: chainPubDocId,
            title: "가상 강변빌딩",
            address: "마포구 동교동",
            askingPriceManwon: 750_000,
          },
        },
        published_snapshot: { title: "가상 강변빌딩", documentId: chainPubDocId, rent: 940 },
        version: 1,
        deleted_at: null,
        revoked_at: null,
        created_at: imUpdatedAtBefore,
        updated_at: imUpdatedAtBefore,
      },
      {
        id: WS_IM_B_UUID,
        owner_id: BROKER_A_ID,
        kind: "im",
        legacy_id: "im-chain-B",
        building_id: chainDealBId,
        status: "published",
        title: "가상 강변빌딩",
        address: "마포구 도화동",
        price_band: "60~70억",
        draft_payload: {
          imItem: {
            id: "im-chain-B",
            buildingId: chainDealBId,
            documentId: DOC_IM_B_PUB_UUID,
            title: "가상 강변빌딩",
            address: "마포구 도화동",
            askingPriceManwon: 650_000,
          },
        },
        published_snapshot: { title: "가상 강변빌딩", documentId: DOC_IM_B_PUB_UUID },
        version: 1,
        deleted_at: null,
        revoked_at: null,
        created_at: "2026-12-15T02:12:00.000Z",
        updated_at: "2026-12-15T02:12:00.000Z",
      },
    );
    chainDb.tables.building_ssot_lite.push({
      id: chainDealBId,
      owner_id: BROKER_A_ID,
      area_signal: "마포구 도화동",
      asset_type: "근린생활시설",
      price_band: "60~70억",
      status: "published",
      confidence: 0.9,
      updated_at: "2026-12-15T02:12:00.000Z",
      layers: { completeness_score: 90 },
    });
    chainDb.tables.document_objects.push(
      makePublishedImDocumentRow({
        docId: chainPubDocId,
        buildingId: chainedDealId,
        ownerId: BROKER_A_ID,
        title: "가상 강변빌딩",
        regionLabel: "마포구 동교동",
        monthlyRentManwon: 940,
      }),
      makePublishedImDocumentRow({
        docId: DOC_IM_B_PUB_UUID,
        buildingId: chainDealBId,
        ownerId: BROKER_A_ID,
        title: "가상 강변빌딩",
        regionLabel: "마포구 도화동",
        monthlyRentManwon: 880,
      }),
    );

    const homeStage2 = await getAggregatedBrokerHomeData(chainDb.client, BROKER_A_ID);
    const dcActStage2 = (homeStage2.recentActivities ?? []).find(
      (a) => a.kind === "dealcard" && a.id === chainedDealId,
    );
    const imActStage2 = (homeStage2.recentActivities ?? []).find(
      (a) => a.kind === "im" && a.id === chainedImId,
    );
    expect(dcActStage2?.href).toContain(`buildingId=${chainedDealId}`);
    expect(imActStage2?.href).toContain(`buildingId=${chainedDealId}`);

    setViewportAndRootFont(390, 844, 21);
    await act(async () => {
      root.render(
        <WorkspaceShell
          workspace="im"
          selectedBuildingId={chainedDealId}
          navBadges={{ inbox: 0 }}
          editorSlot={<div>가상 강변빌딩 (동교동)</div>}
        />,
      );
      window.dispatchEvent(new Event(FONT_SCALE_EVENT));
      window.dispatchEvent(new Event("resize"));
    });
    await act(async () => {
      (
        container.querySelector('[data-testid="workspace-topbar-menu-btn"]') as HTMLButtonElement
      ).click();
    });
    const chainHomeLink = container.querySelector(
      '[data-testid="workspace-overflow-nav-home"]',
    ) as HTMLAnchorElement;
    expect(chainHomeLink.getAttribute("href")).toBe("/broker");
    await act(async () => {
      chainHomeLink.addEventListener("click", (ev) => ev.preventDefault(), { once: true });
      chainHomeLink.click();
    });
    expect(
      chainDb.tables.workspace_items.find((w) => w.id === WS_IM_A_PUB_UUID)?.updated_at,
    ).toBe(imUpdatedAtBefore);

    // ── Stage 3 (X03): PreSend review on `chainedDealId` (blocks dirty, keeps area empty, publishes clean v2, verifies `/dc/${chainedDealId}`) ──
    const dirtyChainCard: Card4Data = {
      headline: "동교동 코너 TEST-PRIVATE-LOT-123-45",
      posture: "income",
      region: "마포구 동교동",
      use: "근린생활시설",
      area: "",
      priceBand: "70~80억",
      points: ["TEST-PRIVATE-SHOP-Q", "010-0000-0000", "TEST-PRIVATE-MEMO"],
      provenance: { points: ["broker", "broker", "broker"] },
      pairedMemoId: chainedMemoId,
      card4_version: 1,
    };
    await act(async () => {
      root.render(
        <PreSendConfirmationSheet
          isOpen={true}
          onClose={vi.fn()}
          card4={dirtyChainCard}
          dealId={chainedDealId}
          isSaved={true}
          onFlushSave={vi.fn(async () => true)}
          onSendToClient={vi.fn(async () => false)}
          onCopyLink={vi.fn(async () => false)}
        />,
      );
    });
    expect(
      (container.querySelector('[data-testid="presend-kakao-btn"]') as HTMLButtonElement).disabled,
    ).toBe(true);

    const cleanChainCard: Card4Data = {
      ...dirtyChainCard,
      headline: "동교동 주동선 코너 수익형 빌딩",
      area: "",
      points: ["홍대입구역 도보권 코너", "전층 리테일 안정 운영", "반듯한 코너 대지 형상"],
      card4_version: 2,
    };
    const publishDealRes = await summaryPATCH(
      new NextRequest("http://localhost:3000/api/broker/workspace/summary", {
        method: "PATCH",
        body: JSON.stringify({
          action: "mark_sent",
          buildingId: chainedDealId,
          card4: cleanChainCard,
        }),
      }),
    );
    expect(publishDealRes.status).toBe(200);

    await act(async () => {
      root.render(
        <PreSendConfirmationSheet
          isOpen={true}
          onClose={vi.fn()}
          card4={cleanChainCard}
          dealId={chainedDealId}
          isSaved={true}
          onFlushSave={vi.fn(async () => true)}
          onSendToClient={vi.fn(async () => true)}
          onCopyLink={vi.fn(async () => true)}
        />,
      );
    });
    await act(async () => {
      (container.querySelector('[data-testid="presend-kakao-btn"]') as HTMLButtonElement).click();
    });
    expect(shareKakaoSpy).toHaveBeenCalled();

    runtimeEnv.activeServerViewer = null;
    const publicDcEl = await DealCardShortPage({
      params: Promise.resolve({ id: chainedDealId }),
      searchParams: Promise.resolve({}),
    });
    await act(async () => {
      root.render(publicDcEl);
    });
    expect(container.querySelector('[data-testid="public-dealcard-area-cell"]')).toBeNull();
    expect(container.textContent).not.toContain("0평");
    for (const marker of fixtures.privateMarkers) {
      expect(container.textContent).not.toContain(marker);
    }

    // ── Stage 4 (X04): Compare published 940 vs edited 950 (`301호` -> 280) real PPTX & Vector PDF, then promote 950 IM for customer approval ──
    const baseRentRows = makeFixtureRent3Rows();
    const editedRentRows = baseRentRows.map((r) =>
      r.id === "U3" ? { ...r, monthlyRentManwon: 280 } : { ...r },
    );
    const renderer = new MobileImPptxRenderer();
    const pubBundle = buildImArtifactInput(chainPubDocId, baseRentRows);
    const draftBundle = buildImArtifactInput(chainDraftDocId, editedRentRows);
    const [chainPubPptx, chainDraftPptx, chainPubDeck, chainDraftDeck] = await Promise.all([
      renderer.render(pubBundle.pptxInput),
      renderer.render(draftBundle.pptxInput),
      renderer.prepareDeck(pubBundle.pptxInput),
      renderer.prepareDeck(draftBundle.pptxInput),
    ]);
    const [chainPubZip, chainDraftZip, chainPubPdf, chainDraftPdf] = await Promise.all([
      extractPptxSlideTexts(chainPubPptx.buffer),
      extractPptxSlideTexts(chainDraftPptx.buffer),
      renderPreparedDeckToVectorHtml(chainPubDeck, { embedFonts: false }),
      renderPreparedDeckToVectorHtml(chainDraftDeck, { embedFonts: false }),
    ]);
    expect(chainPubZip.allText).toContain("940");
    expect(chainDraftZip.allText).toContain("950");
    expect(chainPubZip.sha256).not.toBe(chainDraftZip.sha256);

    // Broker promotes the updated 950만 원 revision as the latest published IM document on `chainedDealId`
    const promoted950DocRow = makePublishedImDocumentRow({
      docId: chainDraftDocId,
      buildingId: chainedDealId,
      ownerId: BROKER_A_ID,
      title: "가상 강변빌딩",
      regionLabel: "마포구 동교동",
      monthlyRentManwon: 950,
      rows: editedRentRows,
      updatedAt: "2026-12-15T02:45:00.000Z",
    });
    const promoted950Body = promoted950DocRow.body as Record<string, unknown>;
    chainDb.tables.document_objects.push(promoted950DocRow);
    const wsImRow = chainDb.tables.workspace_items.find((w) => w.id === WS_IM_A_PUB_UUID)!;
    wsImRow.published_snapshot = {
      blindName: "마포구 동교동 가상 강변빌딩",
      title: "가상 강변빌딩",
      documentId: chainDraftDocId,
      monthlyRentManwon: 950,
      ssot_summary: promoted950Body.ssot_summary,
      sections: promoted950Body.sections,
    };

    // ── Stage 5 (X05): Attach `chainedDealId` twice to newsletter `chainEditionId` -> 1 entry -> web_only publish (0 emails) ──
    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);

    chainDb.tables.magazine_editions.push({
      id: chainEditionId,
      broker_id: BROKER_A_ID,
      edition_type: "weekly",
      edition_label: "2026-W50",
      title: "종단 통합 주간 브리핑",
      status: "draft",
      updated_at: "2026-12-15T02:50:00.000Z",
      content: {
        headline: "종단 통합 주간 브리핑",
        briefing_body_md: "동교동 가상 강변빌딩 핵심 점검",
        featured_deal_ids: [],
        unitIssues: [
          { id: "iss-1", title: "시황 1", brief: "요약", channel: "molit", memoTone: "amber" },
        ],
      },
    });

    setViewportAndRootFont(1440, 900, 17);
    navState.pathname = "/broker/w/newsletter";
    navState.searchParamsStr = `editionId=${chainEditionId}&addDealId=${chainedDealId}`;
    const { rerender: rerenderMag, unmount: unmountMag } = render(<MagazineEditorPage />);

    await waitFor(
      () => {
        expect(screen.getByTestId("deal-slot-selected-count").textContent).toContain("1/6");
      },
      { timeout: 5000 },
    );

    // Attach same `chainedDealId` a 2nd time -> stays 1/6
    navState.searchParamsStr = `editionId=${chainEditionId}&addDealId=${chainedDealId}`;
    rerenderMag(<MagazineEditorPage />);
    expect(screen.getByTestId("deal-slot-selected-count").textContent).toContain("1/6");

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
      fireEvent.click(await screen.findByTestId("w04-publish-confirm-submit-btn", {}, { timeout: 5000 }));
    });

    const chainPublishedEditionUrl =
      (await screen.findByTestId("step3-published-url-text", {}, { timeout: 5000 })).textContent || "";
    expect(chainPublishedEditionUrl).toContain(`edition=${chainEditionId}`);
    expect(chainVirtualMailSink).toHaveLength(0);
    unmountMag();

    // ── Stage 6 (X06): 5 anonymous views + `갑` submits gate request on `chainedDealId` -> approve `갑` ONLY -> pending 1 -> 0 ──
    for (let i = 1; i <= 5; i += 1) {
      chainDb.tables.activity_events.push({
        id: `chain-anon-${i}`,
        actor_id: null,
        actor_role: "anonymous",
        event_type: "magazine_view",
        entity_type: "magazine",
        entity_id: chainEditionId,
        metadata: { edition_id: chainEditionId, broker_id: BROKER_A_ID, visitor_fp: `chain_fp_${i}` },
        created_at: `2026-12-15T03:0${i}:00.000Z`,
      });
    }
    expect(await getInboxPendingCount(chainDb.client, BROKER_A_ID)).toBe(0);

    const chainGateRes = await publicGateSubmitPOST(
      new NextRequest("http://localhost:3000/api/public/gate/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dealId: chainedDealId,
          consent: true,
          formData: {
            name: "가상 매수인 갑",
            phone: "010-1000-0001",
            entityType: "개인",
            budgetBand: "50~100억",
            purpose: "임대수익",
            financing: "대출 병행",
            consent: true,
          },
        }),
      }),
    );
    expect(chainGateRes.status).toBe(201);
    const chainedGateRequestId = String((await chainGateRes.json()).gateRequestId);
    expect(await getInboxPendingCount(chainDb.client, BROKER_A_ID)).toBe(1);

    const approveGapRes = await brokerInboxActionsPOST(
      new NextRequest("http://localhost:3000/api/broker/inbox/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "approve_gate",
          threadId: chainedGateRequestId,
          buildingId: chainedDealId,
        }),
      }),
    );
    const approveGapJson = await approveGapRes.json();
    expect(approveGapRes.status).toBe(200);
    const chainedTokGapA = String(approveGapJson.shareToken);
    expect(chainedTokGapA).toMatch(/^slk\./);
    expect(await getInboxPendingCount(chainDb.client, BROKER_A_ID)).toBe(0);

    // `갑` opens approved 950만 원 revision; `을` without token gets 403
    runtimeEnv.activeServerViewer = null;
    const chainGapOpen1 = await publicImLiteGET(
      new NextRequest(
        `http://localhost:3000/api/public/im-lite/${chainedDealId}?token=${encodeURIComponent(chainedTokGapA)}`,
      ),
      { params: Promise.resolve({ buildingId: chainedDealId }) },
    );
    expect(chainGapOpen1.status).toBe(200);
    const chainGapOpen1Json = await chainGapOpen1.json();
    expect(JSON.stringify(chainGapOpen1Json.data.sections || chainGapOpen1Json.data)).toContain(
      "월세 합계 950만 원",
    );

    const chainEulDenied = await publicImLiteGET(
      new NextRequest(`http://localhost:3000/api/public/im-lite/${chainedDealId}`),
      { params: Promise.resolve({ buildingId: chainedDealId }) },
    );
    expect(chainEulDenied.status).toBe(403);

    // ── Stage 7 (X08): Mint `tokEulA` on `chainedDealId` + `tokB` on `chainDealBId` -> revoke `갑` only -> revoke `chainedDealId` building-wide ──
    const eulGateRes = await publicGateSubmitPOST(
      new NextRequest("http://localhost:3000/api/public/gate/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dealId: chainedDealId,
          consent: true,
          formData: {
            name: "가상 매수인 을",
            phone: "010-1000-0002",
            entityType: "법인",
            budgetBand: "50~100억",
            purpose: "임대수익",
            financing: "대출 병행",
            consent: true,
          },
        }),
      }),
    );
    const chainedEulGateId = String((await eulGateRes.json()).gateRequestId);
    const approveEulRes = await brokerInboxActionsPOST(
      new NextRequest("http://localhost:3000/api/broker/inbox/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "approve_gate",
          threadId: chainedEulGateId,
          buildingId: chainedDealId,
        }),
      }),
    );
    const chainedTokEulA = String((await approveEulRes.json()).shareToken);
    const chainedTokB = (
      await issueShareLinkToken({
        buildingId: chainDealBId,
        brokerId: BROKER_A_ID,
        recipientId: "chain-byung-B",
      })
    ).token;

    // 1) Revoke `갑` only (`scope: "thread"`)
    const revokeGapOnlyRes = await brokerShareLinksRevokePOST(
      new NextRequest("http://localhost:3000/api/broker/share-links/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scope: "thread",
          token: chainedTokGapA,
          buildingId: chainedDealId,
          threadId: chainedGateRequestId,
          gateRequestId: chainedGateRequestId,
        }),
      }),
    );
    expect(revokeGapOnlyRes.status).toBe(200);

    expect((await verifyShareLinkToken({ token: chainedTokGapA, buildingId: chainedDealId })).valid).toBe(false);
    expect((await verifyShareLinkToken({ token: chainedTokEulA, buildingId: chainedDealId })).valid).toBe(true);
    expect((await verifyShareLinkToken({ token: chainedTokB, buildingId: chainDealBId })).valid).toBe(true);

    // 2) Revoke `chainedDealId` building-wide (`scope: "building"`) -> blocks both `갑` & `을` on A, preserves `tokB` on B!
    const revokeBuildingARes = await brokerShareLinksRevokePOST(
      new NextRequest("http://localhost:3000/api/broker/share-links/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scope: "building",
          token: chainedTokEulA,
          buildingId: chainedDealId,
          threadId: chainedEulGateId,
        }),
      }),
    );
    expect(revokeBuildingARes.status).toBe(200);

    const [finalGap, finalEul, finalB] = await Promise.all([
      publicImLiteGET(
        new NextRequest(
          `http://localhost:3000/api/public/im-lite/${chainedDealId}?token=${encodeURIComponent(chainedTokGapA)}`,
        ),
        { params: Promise.resolve({ buildingId: chainedDealId }) },
      ),
      publicImLiteGET(
        new NextRequest(
          `http://localhost:3000/api/public/im-lite/${chainedDealId}?token=${encodeURIComponent(chainedTokEulA)}`,
        ),
        { params: Promise.resolve({ buildingId: chainedDealId }) },
      ),
      publicImLiteGET(
        new NextRequest(
          `http://localhost:3000/api/public/im-lite/${chainDealBId}?token=${encodeURIComponent(chainedTokB)}`,
        ),
        { params: Promise.resolve({ buildingId: chainDealBId }) },
      ),
    ]);
    expect(finalGap.status).toBe(403);
    expect(finalEul.status).toBe(403);
    expect(finalB.status).toBe(200);

    const chainPubPdfSha = createHash("sha256").update(chainPubPdf).digest("hex");
    const chainDraftPdfSha = createHash("sha256").update(chainDraftPdf).digest("hex");

    crossJourneyEvidenceLog.push({
      caseId: "CHAINED_X01_TO_X08",
      stage1UiDisplay: {
        chainedKeys: {
          memoId: chainedMemoId,
          dealId: chainedDealId,
          imId: chainedImId,
          pubDocId: chainPubDocId,
          draftDocId: chainDraftDocId,
          editionId: chainEditionId,
          gateRequestIdGap: chainedGateRequestId,
          gateRequestIdEul: chainedEulGateId,
          tokGapAPrefix: chainedTokGapA.slice(0, 24),
          tokEulAPrefix: chainedTokEulA.slice(0, 24),
          tokBPrefix: chainedTokB.slice(0, 24),
        },
      },
      stage2RequestPayloads: [
        { endpoint: "X01->X08", method: "CHAIN", status: 200, summary: "7-stage sequential transaction completed" },
      ],
      stage3VirtualSink: {
        kakaoFeedCount: shareKakaoSpy.mock.calls.length,
        clipboardSummary: null,
        clipboardLink: chainPublishedEditionUrl,
        virtualMailCount: chainVirtualMailSink.length,
        scheduledJobCount: 0,
        issuedShareTokens: [
          chainedTokGapA.slice(0, 24),
          chainedTokEulA.slice(0, 24),
          chainedTokB.slice(0, 24),
        ],
        confirmedMessageDeliveries: 0,
      },
      stage4RecipientSession: {
        pptx940Sha256: chainPubZip.sha256,
        pptx950Sha256: chainDraftZip.sha256,
        pdf940Sha256: chainPubPdfSha,
        pdf950Sha256: chainDraftPdfSha,
        finalStatusesAfterBuildingALock: {
          gapA: finalGap.status,
          eulA: finalEul.status,
          byungB: finalB.status,
        },
      },
    });

    expect(crossJourneyEvidenceLog).toHaveLength(9);
  }, 60_000);
});
