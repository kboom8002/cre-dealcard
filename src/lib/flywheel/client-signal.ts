"use client";

import type {
  FlywheelSurface,
  RevisionEditOrigin,
  RevisionFeedbackTag,
} from "./scrub-revision-diff";

export interface FlywheelClientSignalInput {
  surface: FlywheelSurface;
  entityId: string;
  slotKey: string;
  confidencePct?: number;
  reasons?: readonly string[];
  beforeText: string;
  afterText: string;
  feedbackTag?: RevisionFeedbackTag | null;
  editOrigin: RevisionEditOrigin;
  cadenceOrPosture?: string | null;
  regionKey?: string | null;
}

/**
 * 미리보기 인라인 수정 또는 '< 80% 확인 권장' 확인 신호를 비차단(Fail-Open)으로 전송한다.
 */
export function postFlywheelInlineSignal(input: FlywheelClientSignalInput): void {
  if (typeof fetch === "undefined") return;
  if (!input.entityId || !input.slotKey) return;
  void fetch("/api/broker/flywheel/ack", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      surface: input.surface,
      entityId: input.entityId,
      slotKey: input.slotKey,
      confidencePct: input.confidencePct ?? 85,
      reasons: input.reasons ? [...input.reasons] : [],
      beforeText: input.beforeText,
      afterText: input.afterText,
      feedbackTag: input.feedbackTag ?? null,
      editOrigin: input.editOrigin,
      cadenceOrPosture: input.cadenceOrPosture ?? null,
      regionKey: input.regionKey ?? null,
    }),
  }).catch(() => {
    // non-blocking telemetry
  });
}
