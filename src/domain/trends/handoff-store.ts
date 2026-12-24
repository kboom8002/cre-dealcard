/**
 * @file src/domain/trends/handoff-store.ts
 * @description CREDEAL R2.2 시장동향 북마크, 단기 복귀 contextId, 멱등/충돌 인계 원장.
 *
 * - URL에 원고·PII·복귀 임의 URL을 노출하지 않고 서버에 단기 `contextId`를 보관한다.
 * - DB 테이블(`broker_trend_bookmarks`, `broker_trend_handoffs`)이 있으면 영속화하고,
 *   테스트·로컬 마이그레이션 미적용 환경에서는 브로커별 인메모리 저장소로 안전하게 폴백한다.
 * - 동일 `requestId` + 동일 payload 재시도 -> 멱등 반환(`IDEMPOTENT_REPLAY`).
 * - 동일 `requestId` + 상이 payload 또는 stale `analysisRevision` / `expectedDraftVersion` -> 409 충돌.
 */

import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sha256Hex } from "@/domain/magazine/r22-contracts";
import { buildEightTrendAnalyses, loadTrendDatasetsFromSupabase, resolveSupportedTrendRegion } from "./analysis-engine";
import type {
  TrendAnalysisDetail,
  TrendApplyResult,
  TrendContextRecord,
  TrendHandoff,
} from "./types";

const MAX_CONTEXTS = 500;
const MAX_HANDOFF_LEDGER = 1000;

interface HandoffLedgerEntry {
  requestId: string;
  brokerUserId: string;
  payloadHash: string;
  result: TrendApplyResult;
  createdAt: string;
}

const gStore = globalThis as unknown as {
  __credealTrendBookmarks?: Map<string, Set<string>>;
  __credealTrendContexts?: Map<string, TrendContextRecord>;
  __credealTrendLedger?: Map<string, HandoffLedgerEntry>;
};

function getBookmarkMap(): Map<string, Set<string>> {
  if (!gStore.__credealTrendBookmarks) {
    gStore.__credealTrendBookmarks = new Map();
  }
  return gStore.__credealTrendBookmarks;
}

function getContextMap(): Map<string, TrendContextRecord> {
  if (!gStore.__credealTrendContexts) {
    gStore.__credealTrendContexts = new Map();
  }
  return gStore.__credealTrendContexts;
}

function getLedgerMap(): Map<string, HandoffLedgerEntry> {
  if (!gStore.__credealTrendLedger) {
    gStore.__credealTrendLedger = new Map();
  }
  return gStore.__credealTrendLedger;
}

export function __resetTrendStoresForTests(): void {
  getBookmarkMap().clear();
  getContextMap().clear();
  getLedgerMap().clear();
}

export async function listBrokerTrendBookmarks(
  supabase: SupabaseClient | null,
  brokerUserId: string,
): Promise<Set<string>> {
  const mem = new Set(getBookmarkMap().get(brokerUserId) ?? []);
  if (!supabase) return mem;
  try {
    const { data, error } = await supabase
      .from("broker_trend_bookmarks")
      .select("analysis_id")
      .eq("broker_user_id", brokerUserId)
      .limit(200);
    if (!error && Array.isArray(data)) {
      for (const row of data) {
        const id = (row as { analysis_id?: unknown }).analysis_id;
        if (typeof id === "string" && id.trim()) mem.add(id.trim());
      }
    }
  } catch {
    // table may not exist locally
  }
  return mem;
}

export async function setBrokerTrendBookmark(
  supabase: SupabaseClient | null,
  brokerUserId: string,
  analysisId: string,
  bookmarked: boolean,
): Promise<{ ok: true; bookmarked: boolean; analysisId: string }> {
  let set = getBookmarkMap().get(brokerUserId);
  if (!set) {
    set = new Set();
    getBookmarkMap().set(brokerUserId, set);
  }
  if (bookmarked) set.add(analysisId);
  else set.delete(analysisId);

  if (supabase) {
    try {
      if (bookmarked) {
        await supabase
          .from("broker_trend_bookmarks")
          .upsert(
            { broker_user_id: brokerUserId, analysis_id: analysisId },
            { onConflict: "broker_user_id,analysis_id" },
          );
      } else {
        await supabase
          .from("broker_trend_bookmarks")
          .delete()
          .eq("broker_user_id", brokerUserId)
          .eq("analysis_id", analysisId);
      }
    } catch {
      // ignore missing table locally
    }
  }
  return { ok: true, bookmarked, analysisId };
}

export function createTrendContextRecord(
  input: Omit<TrendContextRecord, "contextId" | "createdAt" | "expiresAt" | "consumedAt">,
): TrendContextRecord {
  const map = getContextMap();
  if (map.size >= MAX_CONTEXTS) {
    const oldest = map.keys().next().value;
    if (oldest) map.delete(oldest);
  }
  const contextId = `tctx_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const now = Date.now();
  const rec: TrendContextRecord = {
    ...input,
    contextId,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 2 * 60 * 60 * 1000).toISOString(),
    consumedAt: null,
  };
  map.set(contextId, rec);
  return rec;
}

export function getTrendContextForBroker(
  contextId: string,
  brokerUserId: string,
): { ok: true; context: TrendContextRecord } | { ok: false; status: 403 | 404 | 410; message: string } {
  const rec = getContextMap().get(contextId);
  if (!rec) {
    return {
      ok: false,
      status: 404,
      message: "복귀할 작업 정보를 찾을 수 없습니다. 대상 목록에서 다시 선택해 주세요.",
    };
  }
  if (rec.brokerUserId !== brokerUserId) {
    return {
      ok: false,
      status: 403,
      message: "다른 계정의 시장동향 인계 정보에는 접근할 수 없습니다.",
    };
  }
  if (Date.parse(rec.expiresAt) <= Date.now()) {
    return {
      ok: false,
      status: 410,
      message: "작업 복귀 정보가 만료되었습니다. 대상 목록에서 다시 열어 주세요.",
    };
  }
  return { ok: true, context: rec };
}

export function markTrendContextConsumed(contextId: string, brokerUserId: string): void {
  const rec = getContextMap().get(contextId);
  if (rec && rec.brokerUserId === brokerUserId && !rec.consumedAt) {
    rec.consumedAt = new Date().toISOString();
  }
}

function parseAnalysisIdParts(analysisId: string): {
  regionKey: string;
  topicKey: string;
  population: "whole_ge5" | "whole_30_500";
} {
  const parts = String(analysisId ?? "").split(":");
  return {
    regionKey: parts[1] || "gbd",
    topicKey: parts[2] || "tx_concentration",
    population: parts[3] === "whole_30_500" ? "whole_30_500" : "whole_ge5",
  };
}

export async function applyTrendHandoffWithValidation(params: {
  supabase: SupabaseClient | null;
  brokerUserId: string;
  handoff: TrendHandoff;
  latestAnalysisOverride?: TrendAnalysisDetail;
  editionStatusLookup?: { status: string; draftVersion: number } | null;
}): Promise<TrendApplyResult> {
  const { supabase, brokerUserId, handoff } = params;

  const ledger = getLedgerMap();
  const ledgerKey = `${brokerUserId}:${handoff.requestId}`;
  const payloadHash = sha256Hex(
    JSON.stringify({
      analysisId: handoff.analysisId,
      analysisRevision: handoff.analysisRevision,
      destination: handoff.destination,
      mode: handoff.mode,
      population: handoff.population ?? "whole_ge5",
      excludeLargest: Boolean(handoff.excludeLargest),
      ...(handoff.destination === "magazine"
        ? {
            editionId: handoff.editionId,
            stableSlotId: handoff.stableSlotId,
            role: handoff.role,
          }
        : {}),
    }),
  );

  // 1. 멱등성 & 동일 키 충돌 검사
  const existingLedger = ledger.get(ledgerKey);
  if (existingLedger) {
    if (existingLedger.payloadHash === payloadHash) {
      return {
        ...existingLedger.result,
        code: "IDEMPOTENT_REPLAY",
        message: "이미 반영된 요청입니다(중복 적용 방지).",
      };
    }
    return {
      ok: false,
      status: 409,
      code: "REQUEST_ID_MISMATCH",
      message: "같은 요청 식별자로 다른 내용이 전달되어 적용을 보류했습니다.",
      requestId: handoff.requestId,
    };
  }

  // 2. 복귀 contextId 소유권 검사(명시된 경우)
  let ctxBeforeText: string | null = null;
  if (handoff.contextId && !handoff.contextId.startsWith("direct:")) {
    const ctxCheck = getTrendContextForBroker(handoff.contextId, brokerUserId);
    if (!ctxCheck.ok && ctxCheck.status === 403) {
      return {
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        message: ctxCheck.message,
        requestId: handoff.requestId,
      };
    }
    if (ctxCheck.ok) {
      ctxBeforeText = ctxCheck.context.beforeText ?? null;
    }
  }

  // 3. 분석 정본 재조회 및 판본(revision) 대조
  const parsedId = parseAnalysisIdParts(handoff.analysisId);
  const regionCheck = resolveSupportedTrendRegion(parsedId.regionKey);
  if (!regionCheck.ok) {
    return {
      ok: false,
      status: 422,
      code: "WITHHELD_ANALYSIS",
      message: `지원하지 않는 권역(${parsedId.regionKey})입니다.`,
      requestId: handoff.requestId,
    };
  }

  let detail: TrendAnalysisDetail | undefined = params.latestAnalysisOverride;
  if (!detail) {
    let ds: Awaited<ReturnType<typeof loadTrendDatasetsFromSupabase>> | null = null;
    if (supabase) {
      ds = await loadTrendDatasetsFromSupabase(supabase, regionCheck.regionKey);
    }
    const list = buildEightTrendAnalyses({
      regionKey: regionCheck.regionKey,
      population: handoff.population ?? parsedId.population,
      excludeLargest: Boolean(handoff.excludeLargest),
      transactionsOverride: ds?.hasLiveTx ? ds.transactions : undefined,
      macroRows: ds?.macroRows,
      rentalRows: ds?.rentalRows,
      seoulRentalRows: ds?.seoulRentalRows,
      ronePoints: ds?.ronePoints,
      storyCount: ds?.storyCount,
      windowMode: ds ? "settled_30d" : "calendar_month",
      syntheticFallbackAllowed: !ds,
    });
    detail = list.find((item) => item.analysisId === handoff.analysisId) ?? list[0];
  }

  if (!detail) {
    return {
      ok: false,
      status: 422,
      code: "WITHHELD_ANALYSIS",
      message: "해당 시장 분석 자료를 확인할 수 없습니다.",
      requestId: handoff.requestId,
    };
  }

  // 표본 부족/지연/권원 미확인 시 적용 차단
  if (detail.state === "withheld" || detail.availabilityState === "withheld" || detail.availabilityState === "delayed") {
    return {
      ok: false,
      status: 422,
      code: "WITHHELD_ANALYSIS",
      message: "표본 부족 또는 수집 지연 상태인 분석은 업무 문서에 적용할 수 없습니다.",
      requestId: handoff.requestId,
    };
  }

  // 공식 정정 등으로 분석 판본이 바뀐 경우 409 대조 화면 유도
  if (detail.revision !== handoff.analysisRevision) {
    return {
      ok: false,
      status: 409,
      code: "REVISION_CONFLICT",
      message: "공식 자료 정정으로 분석 판이 변경되었습니다. 새 수치와 기존 문구를 대조해 주세요.",
      requestId: handoff.requestId,
      conflictDetail: {
        expectedRevision: handoff.analysisRevision,
        latestRevision: detail.revision,
        latestHeadline: detail.headline,
        beforeText: ctxBeforeText,
        candidateText:
          handoff.destination === "magazine"
            ? detail.previews.magazine[handoff.role].brief
            : detail.headline,
      },
    };
  }

  // 4. 대상 에디션 상태/동시 편집 검사 (뉴스레터)
  if (handoff.destination === "magazine") {
    let edStatus = params.editionStatusLookup ?? null;
    if (!edStatus && supabase && handoff.editionId && !handoff.editionId.startsWith("draft-")) {
      try {
        const { data: edRow } = await supabase
          .from("magazine_editions")
          .select("id, broker_user_id, broker_id, status, content")
          .eq("id", handoff.editionId)
          .maybeSingle();
        if (edRow) {
          const rec = edRow as Record<string, unknown>;
          if (rec.broker_user_id && rec.broker_user_id !== brokerUserId) {
            return {
              ok: false,
              status: 403,
              code: "FORBIDDEN",
              message: "다른 중개사의 뉴스레터 초안에는 적용할 수 없습니다.",
              requestId: handoff.requestId,
            };
          }
          const cObj =
            rec.content && typeof rec.content === "object" && !Array.isArray(rec.content)
              ? (rec.content as Record<string, unknown>)
              : null;
          edStatus = {
            status: String(rec.status ?? "draft"),
            draftVersion: typeof cObj?.draftVersion === "number" ? cObj.draftVersion : 1,
          };
        }
      } catch {
        // fallback cleanly
      }
    }

    if (edStatus?.status === "published") {
      return {
        ok: false,
        status: 409,
        code: "PUBLISHED_READ_ONLY",
        message: "이미 발행된 뉴스레터는 직접 덮어쓸 수 없습니다. 새 초안으로 복사한 뒤 반영해 주세요.",
        requestId: handoff.requestId,
      };
    }

    if (edStatus && edStatus.draftVersion !== handoff.expectedDraftVersion) {
      return {
        ok: false,
        status: 409,
        code: "REVISION_CONFLICT",
        message: "다른 탭 또는 기기에서 초안이 먼저 수정되었습니다. 최신 원고와 비교해 주세요.",
        requestId: handoff.requestId,
        conflictDetail: {
          expectedRevision: handoff.expectedDraftVersion,
          latestRevision: edStatus.draftVersion,
          latestHeadline: detail.headline,
          beforeText: ctxBeforeText,
          candidateText: detail.previews.magazine[handoff.role].brief,
        },
      };
    }

    const cadence = handoff.cadence ?? "weekly";
    if (!detail.previews.magazine.eligibleCadences.includes(cadence)) {
      return {
        ok: false,
        status: 422,
        code: "INELIGIBLE_CADENCE",
        message:
          detail.previews.magazine.ineligibleReasons[cadence] ??
          "선택한 발행 주기에는 이 분석을 적용할 수 없습니다.",
        requestId: handoff.requestId,
      };
    }
  }

  // 5. 목적지별 비파괴 초안 payload 조립
  let appliedContent: NonNullable<TrendApplyResult["appliedContent"]>;
  if (handoff.destination === "magazine") {
    const copy = detail.previews.magazine[handoff.role];
    appliedContent = {
      title: copy.title,
      body: copy.brief,
      factLine: copy.factLine,
      actionLine: copy.actionLine,
      beforeText: ctxBeforeText,
      scopeLine: `${detail.regionLabel} · ${detail.periodLabel}`,
      requiresApprovalReset: true,
    };
  } else if (handoff.destination === "im") {
    appliedContent = {
      title: detail.previews.im.marketNoteTitle,
      body: detail.previews.im.marketNoteBody,
      beforeText: ctxBeforeText,
      scopeLine: detail.previews.im.scopeLine,
    };
  } else if (handoff.destination === "dealcards") {
    appliedContent = {
      title: detail.previews.dealcards.privateChecklistTitle,
      body: detail.previews.dealcards.privateChecklistMemo,
      beforeText: ctxBeforeText,
      scopeLine: `${detail.regionLabel} · 고객 비공개 점검 메모`,
      privateOnly: true,
    };
  } else {
    const role = handoff.role ?? "buyer";
    appliedContent = {
      title: `${detail.regionLabel} 시장 상황 안내 초안`,
      body: detail.previews.inbox[role],
      beforeText: ctxBeforeText,
      scopeLine: "상담 답변 초안 전용(자동 발송 안 함)",
      draftOnly: true,
    };
  }

  const result: TrendApplyResult = {
    ok: true,
    status: 200,
    code: "APPLIED",
    message:
      handoff.destination === "magazine"
        ? "선택한 카드 1건의 검토 문안을 초안에 반영했습니다."
        : handoff.destination === "im"
          ? "제안서(IM) 시장 참고 문구 초안에 반영했습니다."
          : handoff.destination === "dealcards"
            ? "딜카드 내부 점검 메모(고객 비공개)에 저장했습니다."
            : "고객 소통 상담 답변 초안으로 가져왔습니다(발송 대기).",
    requestId: handoff.requestId,
    appliedRevision: detail.revision,
    appliedTarget: handoff.destination,
    appliedContent,
  };

  if (ledger.size >= MAX_HANDOFF_LEDGER) {
    const oldest = ledger.keys().next().value;
    if (oldest) ledger.delete(oldest);
  }
  ledger.set(ledgerKey, {
    requestId: handoff.requestId,
    brokerUserId,
    payloadHash,
    result,
    createdAt: new Date().toISOString(),
  });

  if (supabase) {
    try {
      await supabase.from("broker_trend_handoffs").upsert(
        {
          request_id: handoff.requestId,
          broker_user_id: brokerUserId,
          analysis_id: handoff.analysisId,
          analysis_revision: handoff.analysisRevision,
          destination: handoff.destination,
          mode: handoff.mode,
          target_id: handoff.destination === "magazine" ? handoff.editionId : null,
          context_id: handoff.contextId,
          payload_hash: payloadHash,
          status: "applied",
          result_snapshot: result,
        },
        { onConflict: "broker_user_id,request_id" },
      );
    } catch {
      // ignore missing table locally
    }
  }

  return result;
}
