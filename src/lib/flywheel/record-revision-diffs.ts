/**
 * src/lib/flywheel/record-revision-diffs.ts
 *
 * Fail-open persistence adapter writing PII-scrubbed (AI Before -> Broker After) slot diffs
 * and < 80% confidence verification signals into `public.ai_revision_diffs`.
 * - 테이블 미적용/모의 DB 환경에서도 본 저장·발행 트랜잭션을 절대 차단하지 않는다(Fail-Open).
 */

import { CONFIDENCE_ATTENTION_THRESHOLD_PCT } from "@/domain/editorial/grounding-confidence";
import {
  classifyRevisionEditKind,
  computeNormalizedEditDistance,
  scrubRevisionTextForFlywheel,
  type AiBaselineSnapshot,
  type ExtractedSlotValue,
  type FlywheelSurface,
  type RevisionEditKind,
  type RevisionEditOrigin,
  type RevisionFeedbackTag,
} from "./scrub-revision-diff";

export interface RevisionDiffRowPayload {
  broker_user_id: string;
  surface: FlywheelSurface;
  entity_id: string;
  slot_key: string;
  cadence_or_posture: string | null;
  region_key: string | null;
  confidence_pct: number;
  confidence_reasons: string[];
  edit_kind: RevisionEditKind;
  feedback_tag: RevisionFeedbackTag | null;
  before_text_scrubbed: string;
  after_text_scrubbed: string;
  char_delta: number;
  edit_distance_ratio: number;
  edit_origin: RevisionEditOrigin;
  prompt_or_engine_version: string | null;
  updated_at: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 기준선(_aiBaseline)과 현재 슬롯 목록을 비교하여 적재할 비식별 Diff 행 목록을 순수 계산한다.
 */
export function buildRevisionDiffPayloads(params: {
  brokerUserId: string;
  surface: FlywheelSurface;
  entityId: string;
  baseline: AiBaselineSnapshot | null | undefined;
  currentSlots: readonly ExtractedSlotValue[];
  editOrigin: RevisionEditOrigin;
  cadenceOrPosture?: string | null;
  regionKey?: string | null;
  extraPrivateTokens?: readonly string[];
  nowIso?: string;
}): RevisionDiffRowPayload[] {
  const {
    brokerUserId,
    surface,
    entityId,
    baseline,
    currentSlots,
    editOrigin,
    extraPrivateTokens = [],
  } = params;
  if (!UUID_RE.test(brokerUserId) || !entityId || !baseline?.slots) return [];

  const nowIso = params.nowIso ?? new Date().toISOString();
  const rows: RevisionDiffRowPayload[] = [];
  const currentMap = new Map(currentSlots.map((s) => [s.slotKey, s]));

  for (const [slotKey, baseSlot] of Object.entries(baseline.slots)) {
    const curSlot = currentMap.get(slotKey);
    const beforeRaw = baseSlot.text ?? "";
    const afterRaw = curSlot?.text ?? "";
    if (!beforeRaw.trim()) continue;

    const beforeScrubbed = scrubRevisionTextForFlywheel(beforeRaw, extraPrivateTokens);
    const afterScrubbed = scrubRevisionTextForFlywheel(afterRaw, extraPrivateTokens);
    const editKind = classifyRevisionEditKind(beforeScrubbed, afterScrubbed, slotKey);

    // 무수정 슬롯은 '< 80% 주의 대상이 최종 공개(publish) 또는 확인(confidence_ack)된 경우'에만 기록해 보정 분모를 확보
    if (editKind === "verified_without_edit") {
      const isLowConfidenceVerification =
        baseSlot.confidencePct < CONFIDENCE_ATTENTION_THRESHOLD_PCT &&
        (editOrigin === "publish" || editOrigin === "confidence_ack");
      if (!isLowConfidenceVerification) continue;
    }

    const { charDelta, editDistanceRatio } = computeNormalizedEditDistance(
      beforeScrubbed,
      afterScrubbed,
    );

    rows.push({
      broker_user_id: brokerUserId,
      surface,
      entity_id: entityId,
      slot_key: slotKey,
      cadence_or_posture:
        params.cadenceOrPosture ?? baseline.cadenceOrPosture ?? null,
      region_key: params.regionKey ?? baseline.regionKey ?? null,
      confidence_pct: Math.max(0, Math.min(100, Math.round(baseSlot.confidencePct))),
      confidence_reasons: baseSlot.reasons ?? [],
      edit_kind: editKind,
      feedback_tag: null,
      before_text_scrubbed: beforeScrubbed.slice(0, 4000),
      after_text_scrubbed: afterScrubbed.slice(0, 4000),
      char_delta: charDelta,
      edit_distance_ratio: editDistanceRatio,
      edit_origin: editOrigin,
      prompt_or_engine_version: baseline.engineVersion ?? "cre-v11.5",
      updated_at: nowIso,
    });
  }

  return rows;
}

interface MinimalSupabaseTable {
  upsert?: (
    values: RevisionDiffRowPayload[] | RevisionDiffRowPayload,
    opts?: { onConflict?: string },
  ) => PromiseLike<{ error?: unknown }>;
}

interface MinimalSupabaseClient {
  from?: (table: string) => MinimalSupabaseTable;
}

/**
 * 계산된 Diff 행을 `public.ai_revision_diffs`에 비차단(Fail-Open) 적재한다.
 */
export async function persistRevisionDiffRowsFailOpen(
  supabase: unknown,
  rows: readonly RevisionDiffRowPayload[],
): Promise<{ persisted: number }> {
  if (!rows || rows.length === 0) return { persisted: 0 };
  const db = supabase as MinimalSupabaseClient | null | undefined;
  if (!db || typeof db.from !== "function") return { persisted: 0 };

  try {
    const tbl = db.from("ai_revision_diffs");
    if (!tbl || typeof tbl.upsert !== "function") return { persisted: 0 };
    const res = await tbl.upsert([...rows], {
      onConflict: "broker_user_id,surface,entity_id,slot_key,edit_origin",
    });
    if (res?.error) {
      return { persisted: 0 };
    }
    return { persisted: rows.length };
  } catch {
    return { persisted: 0 };
  }
}
