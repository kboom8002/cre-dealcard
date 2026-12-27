import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireBroker } from "@/lib/auth-guard";
import { createServiceClient } from "@/lib/supabase/service";
import {
  classifyRevisionEditKind,
  computeNormalizedEditDistance,
  scrubRevisionTextForFlywheel,
} from "@/lib/flywheel/scrub-revision-diff";
import {
  persistRevisionDiffRowsFailOpen,
  type RevisionDiffRowPayload,
} from "@/lib/flywheel/record-revision-diffs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const AckRequestSchema = z.object({
  surface: z.enum(["newsletter", "dealcard", "im"]),
  entityId: z.string().trim().min(1).max(128),
  slotKey: z.string().trim().min(1).max(128),
  confidencePct: z.number().int().min(0).max(100).default(75),
  reasons: z.array(z.string().trim().max(64)).max(8).default([]),
  beforeText: z.string().max(4000),
  afterText: z.string().max(4000),
  feedbackTag: z.enum(["fact_mismatch", "awkward_tone", "good_as_is"]).nullable().optional(),
  editOrigin: z
    .enum(["inline_preview", "form_save", "publish", "confidence_ack"])
    .default("confidence_ack"),
  cadenceOrPosture: z.string().trim().max(40).nullable().optional(),
  regionKey: z.string().trim().max(64).nullable().optional(),
});

/**
 * POST /api/broker/flywheel/ack
 * 우측 미리보기 인라인 수정 또는 '< 80% 확인 권장' 슬롯의 [확인함] / 1탭 사유 태그를 비식별 적재한다.
 */
export async function POST(req: NextRequest) {
  const auth = await requireBroker(req);
  if (auth.error || !auth.user) {
    return (
      auth.error ??
      NextResponse.json(
        { ok: false, error: { code: "UNAUTHORIZED", message: "로그인이 필요합니다." } },
        { status: 401 },
      )
    );
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: { code: "BAD_REQUEST", message: "요청 형식이 올바르지 않습니다." } },
      { status: 400 },
    );
  }

  const parsed = AckRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: { code: "BAD_REQUEST", message: "입력값을 확인해 주세요." } },
      { status: 400 },
    );
  }

  const d = parsed.data;
  const beforeScrubbed = scrubRevisionTextForFlywheel(d.beforeText);
  const afterScrubbed = scrubRevisionTextForFlywheel(d.afterText);
  const editKind = classifyRevisionEditKind(beforeScrubbed, afterScrubbed, d.slotKey);
  const { charDelta, editDistanceRatio } = computeNormalizedEditDistance(
    beforeScrubbed,
    afterScrubbed,
  );

  const row: RevisionDiffRowPayload = {
    broker_user_id: auth.user.id,
    surface: d.surface,
    entity_id: d.entityId,
    slot_key: d.slotKey,
    cadence_or_posture: d.cadenceOrPosture ?? null,
    region_key: d.regionKey ?? null,
    confidence_pct: d.confidencePct,
    confidence_reasons: d.reasons,
    edit_kind: editKind,
    feedback_tag: d.feedbackTag ?? null,
    before_text_scrubbed: beforeScrubbed,
    after_text_scrubbed: afterScrubbed,
    char_delta: charDelta,
    edit_distance_ratio: editDistanceRatio,
    edit_origin: d.editOrigin,
    prompt_or_engine_version: "cre-v11.5",
    updated_at: new Date().toISOString(),
  };

  const supabase = createServiceClient();
  const res = await persistRevisionDiffRowsFailOpen(supabase, [row]);
  return NextResponse.json({ ok: true, persisted: res.persisted });
}
