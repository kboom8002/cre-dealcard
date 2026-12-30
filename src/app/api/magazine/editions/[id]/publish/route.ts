import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod/v4";
import { createServiceClient } from "@/lib/supabase/service";
import { requireBrokerContext, assertOwnsRow, notFoundResponse, jsonError } from "@/lib/magazine/authz";
import { resolveBroker } from "@/lib/magazine/resolve-broker";
import { toKstDate, todayKst } from "@/lib/magazine/kst";
import { GENERIC_ERROR_MESSAGE } from "@/lib/magazine/user-message";
import {
  buildNewsletterZeroContentByodDiff,
  normalizeContentForPublish,
  needsQualityReview,
} from "@/lib/magazine/edition-save";
import { refreshBrokerStyleProfileNonBlocking } from "@/domain/magazine/broker-style-memory";
import {
  evaluateUnifiedPublishGate,
  projectPublicEditionContent,
} from "@/domain/magazine/publish-rights-gate";
import { sanitizeBrokerPhone } from "@/lib/magazine/public-page-data";
import { isUuid } from "@/lib/magazine/slug";
import { kindOfEditionType } from "@/lib/magazine/edition-draft";
import { parseEditionContentDraft } from "@/domain/magazine/edition-content.schema";
import { assertPublishable } from "@/lib/legal/publish-gate";
import { getCanonicalSiteUrl } from "@/lib/site-url";
import { createModuleLogger } from "@/lib/logger";
import { evaluateDealCardPublishContent } from "@/lib/deal-card/publish-content-gate";
import { verifyLinkedImAreaForPublish } from "@/lib/deal-card/area-band-reconcile";
import type { Card4Data } from "@/lib/deal-card/card4-schema";
import { getWorkspaceItemByAnyId, type WorkspaceItemRecord } from "@/lib/workspace/workspace-repository";
import { getQuickImRecord } from "@/lib/im-lite/quick-generate-store";
import { mergeLiveBrokerIntoEditionContent } from "@/lib/magazine/sync-draft-broker-profile";
import {
  buildAiBaselineSnapshot,
  extractNewsletterSlots,
  type AiBaselineSnapshot,
} from "@/lib/flywheel/scrub-revision-diff";
import {
  buildRevisionDiffPayloads,
  persistRevisionDiffRowsFailOpen,
} from "@/lib/flywheel/record-revision-diffs";

const CANARY_TOKEN_RE = /\b(?:TEST-PRIVATE|QA-PRIVATE|QA-SECRET|QA-HIDDEN|QA-EXIF)-[A-Z0-9-]+\b/gi;

function collectCanaryTokens(value: unknown, out: Set<string>, depth = 0): void {
  if (depth > 6 || value === null || value === undefined) return;
  if (typeof value === "string") {
    const matches = value.match(CANARY_TOKEN_RE);
    if (matches) {
      for (const m of matches) out.add(m.toUpperCase());
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value) collectCanaryTokens(entry, out, depth + 1);
    return;
  }
  if (typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k === "memoText" || k === "managementName" || k === "internalCode" || k === "exactAddress" || k === "pnu" || k === "personas") {
        continue;
      }
      collectCanaryTokens(v, out, depth + 1);
    }
  }
}

function findFailedPhotoReason(sources: Array<Record<string, unknown> | null | undefined>): string | null {
  for (const src of sources) {
    if (!src || typeof src !== "object") continue;
    if (src.photoUploadFailed === true || src.uploadFailed === true) {
      return "첨부 매물의 사진 업로드가 완료되지 않았습니다.";
    }
    for (const key of ["photos", "photo_urls", "photoItems"] as const) {
      const list = src[key];
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (typeof item === "string") {
          if (/^(?:blob:|data:)/i.test(item.trim())) {
            return "첨부 매물에 임시 사진 주소가 남아 있어 발행할 수 없습니다.";
          }
          continue;
        }
        if (item && typeof item === "object") {
          const rec = item as Record<string, unknown>;
          const st = typeof rec.status === "string" ? rec.status.toLowerCase() : "";
          if (
            rec.uploadFailed === true ||
            rec.failed === true ||
            st === "failed" ||
            st === "error" ||
            st === "uploading" ||
            st === "pending"
          ) {
            return "첨부 매물의 사진 업로드가 실패했거나 완료되지 않았습니다.";
          }
          const url = typeof rec.url === "string" ? rec.url.trim() : typeof rec.src === "string" ? rec.src.trim() : "";
          if (/^(?:blob:|data:)/i.test(url)) {
            return "첨부 매물에 임시 사진 주소가 남아 있어 발행할 수 없습니다.";
          }
        }
      }
    }
  }
  return null;
}

function extractAttachedDealIds(
  edition: EditionRow,
  payloadColumns: Record<string, unknown>,
  normalizedContent: Record<string, unknown>,
): string[] {
  const ordered: string[] = [];
  const seen = new Set<string>();
  const pushId = (raw: unknown) => {
    if (typeof raw !== "string") return;
    const id = raw.trim();
    if (!id || seen.has(id)) return;
    seen.add(id);
    ordered.push(id);
  };

  for (const list of [
    payloadColumns.featured_deal_ids,
    normalizedContent.featured_deal_ids,
    edition.featured_deal_ids,
  ]) {
    if (Array.isArray(list)) {
      for (const item of list) pushId(item);
    }
  }
  for (const list of [normalizedContent.featured_deals, normalizedContent.dealHighlights]) {
    if (Array.isArray(list)) {
      for (const item of list) {
        if (item && typeof item === "object") {
          const rec = item as Record<string, unknown>;
          pushId(rec.id ?? rec.dealId);
        }
      }
    }
  }
  return ordered;
}

const log = createModuleLogger("api-magazine-editions-publish");

function isMissingRpcError(err: { code?: unknown; message?: unknown } | null | undefined): boolean {
  if (!err) return true;
  const code = String(err.code || "");
  const msg = String(err.message || "");
  return (
    code === "PGRST202" ||
    code === "42883" ||
    code === "PGRST205" ||
    code === "42P01" ||
    /could not find the function|function .* does not exist/i.test(msg)
  );
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** 발행 시점에 함께 반영할 최신 폼 값 (저장 + 발행을 한 번에: 정정 발행은 PATCH 로 본문을 바꿀 수 없으므로 필수) */
const PayloadSchema = z.object({
  title: z.string().max(300).optional(),
  market_temp: z.string().max(30).nullable().optional(),
  cover_keywords: z.array(z.string().max(60)).max(20).optional(),
  cover_image_url: z.string().max(2000).nullable().optional(),
  field_note: z.record(z.string(), z.unknown()).nullable().optional(),
  theme_title: z.string().max(300).nullable().optional(),
  theme_body_md: z.string().max(30000).nullable().optional(),
  featured_deal_ids: z.array(z.string().max(100)).max(100).optional(),
  theme_color: z.string().max(30).nullable().optional(),
  target_segments: z.array(z.enum(["all", "buyer", "seller"])).max(3).optional(),
  content: z.record(z.string(), z.unknown()).optional(),
});

const BodySchema = z.object({
  /** 이미 발행된 호수를 정정 발행한다 (published_at 유지, 공개 행만 갱신) */
  correction: z.boolean().optional(),
  /** 품질 게이트 불합격 콘텐츠를 사람이 검토했음을 확인 */
  acknowledgeQualityGate: z.boolean().optional(),
  /** 초회 발행 시 명시적 발행일 (KST YYYY-MM-DD) */
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  expectedUpdatedAt: z.string().optional(),
  expectedVersion: z.number().optional(),
  attachmentRevisions: z
    .record(z.string(), z.object({ version: z.number().optional(), docHash: z.string().optional() }))
    .optional(),
  payload: PayloadSchema.optional(),
});


interface EditionRow {
  id: string;
  broker_id: string;
  edition_type: string | null;
  edition_label: string | null;
  status: string | null;
  published_at: string | null;
  theme_color: string | null;
  content: unknown;
  [column: string]: unknown;
}

/**
 * POST /api/magazine/editions/[id]/publish
 * 발행의 단일 진입점(원자적 순서):
 *  1) 소유권(타인/없음 404)  2) 콘텐츠 정규화 + EditionContentV1 검증(실패 422)
 *  3) 품질 게이트 불합격이면 확인 필요(409 QUALITY_GATE_REVIEW)
 *  4) magazine_editions 를 published 로 잠그고  5) 공개 행 magazine_issues 를 기록한다.
 *  5)가 실패하면 4)를 되돌려 "발행됨인데 공개 안 됨" 상태를 남기지 않는다.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const { ctx, error: authError } = await requireBrokerContext(request, { requireSlug: true });
    if (authError || !ctx || !ctx.slug) return authError ?? jsonError("UNAUTHORIZED", "로그인이 필요합니다.", 401);

    let raw: unknown = {};
    try {
      const text = await request.text();
      raw = text ? JSON.parse(text) : {};
    } catch {
      return jsonError("INVALID_JSON", "요청 형식이 올바르지 않습니다.", 400);
    }
    const parsed = BodySchema.safeParse(raw ?? {});
    if (!parsed.success) return jsonError("INVALID_INPUT", "입력값을 확인해 주세요.", 400);
    const correction = parsed.data.correction === true;
    const acknowledged = parsed.data.acknowledgeQualityGate === true;

    const supabase = createServiceClient();
    const edition = await assertOwnsRow<EditionRow>(supabase, "magazine_editions", id, ctx, { select: "*" });
    if (!edition) return notFoundResponse();

    // 폼 payload: content 는 느슨한 초안 검증, 나머지는 허용 컬럼만 (타 키 무시)
    const { content: payloadContent, ...rawPayloadColumns } = parsed.data.payload ?? {};
    const payloadColumns = {
      ...rawPayloadColumns,
      ...(Array.isArray(rawPayloadColumns.featured_deal_ids)
        ? {
            featured_deal_ids: rawPayloadColumns.featured_deal_ids.filter((dealId) =>
              isUuid(dealId)
            ),
          }
        : {}),
    };
    if (payloadContent !== undefined) {
      const draft = parseEditionContentDraft(payloadContent);
      if (!draft.ok) {
        return jsonError("INVALID_CONTENT", `콘텐츠 형식이 올바르지 않습니다: ${draft.issues[0]}`, 400);
      }
    }

    const alreadyPublished = edition.status === "published";
    if (alreadyPublished && !correction) {
      return jsonError("ALREADY_PUBLISHED", "이미 발행된 호수입니다. 수정하려면 정정 발행을 이용해 주세요.", 409);
    }
    if (!alreadyPublished && correction) {
      return jsonError("INVALID_INPUT", "발행 전 호수는 정정 발행 대상이 아닙니다.", 400);
    }

    if (
      parsed.data.expectedUpdatedAt &&
      typeof edition.updated_at === "string" &&
      edition.updated_at !== parsed.data.expectedUpdatedAt
    ) {
      return NextResponse.json(
        {
          ok: false,
          gateOutcome: "판 충돌",
          editTargetPath: `/broker/magazine-editor?edition=${encodeURIComponent(id)}`,
          error: {
            code: "VERSION_CONFLICT",
            message: "다른 화면에서 호수가 먼저 수정되었습니다. 최신 내용을 불러온 뒤 다시 발행해 주세요.",
          },
        },
        { status: 409 },
      );
    }

    // 브로커 신원은 항상 서버(프로필)에서 — 클라이언트 값 불신
    const broker = await resolveBroker(supabase, ctx.slug);
    if (!broker) return jsonError("BROKER_NOT_FOUND", "브로커 프로필을 찾을 수 없습니다.", 404);
    let phone = "";
    const { data: prof, error: profErr } = await supabase
      .from("profiles")
      .select("phone")
      .eq("id", ctx.userId)
      .maybeSingle();
    if (profErr) log.warn("profile phone lookup failed", { error: profErr.message });
    else if (prof && typeof (prof as { phone?: unknown }).phone === "string") {
      phone = sanitizeBrokerPhone((prof as { phone: string }).phone);
    }

    const statutoryGate = await assertPublishable({
      supabase,
      userId: ctx.userId,
      kind: "magazine",
      brokerMetaOverride: {
        company: broker.company,
        phone,
        display_name: broker.displayName ?? ctx.displayName,
      },
    });
    if (!statutoryGate.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: { code: statutoryGate.code, message: statutoryGate.message },
          missingFields: statutoryGate.missingFields,
          missingLabels: statutoryGate.missingLabels,
        },
        { status: 422 },
      );
    }

    const nowIso = new Date().toISOString();
    // 정정 발행은 명시적 issueDate 또는 기존 콘텐츠의 issueDate, 그 외 최초 발행일(KST)의 공개 행을 갱신한다
    const existingContentIssueDate =
      edition.content &&
      typeof edition.content === "object" &&
      !Array.isArray(edition.content) &&
      typeof (edition.content as { issueDate?: unknown }).issueDate === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test((edition.content as { issueDate: string }).issueDate)
        ? (edition.content as { issueDate: string }).issueDate
        : null;
    const editionTypeRaw = typeof edition.edition_type === "string" ? edition.edition_type.trim() : "";
    const isRollingCadence = editionTypeRaw === "monthly" || editionTypeRaw === "weekly" || !editionTypeRaw;
    // A6-04: 정정 발행은 명시적 issueDate 또는 기존 발행일을 유지하고,
    // 월간/주간 미발행 초안의 최초 발행 시에는 오래된 초안 issueDate를 무시하고 오늘(KST)로 고정한다.
    const issueDate = correction
      ? parsed.data.issueDate ??
        existingContentIssueDate ??
        (edition.published_at ? toKstDate(new Date(edition.published_at)) : todayKst())
      : isRollingCadence
        ? todayKst()
        : parsed.data.issueDate ?? todayKst();

    const rawContentSource = payloadContent !== undefined ? payloadContent : edition.content;
    const contentForNormalize =
      rawContentSource &&
      typeof rawContentSource === "object" &&
      !Array.isArray(rawContentSource) &&
      (rawContentSource as Record<string, unknown>).format === "simple" &&
      !(rawContentSource as Record<string, unknown>).field_note &&
      (payloadColumns.field_note ?? edition.field_note)
        ? {
            ...(rawContentSource as Record<string, unknown>),
            field_note: payloadColumns.field_note ?? edition.field_note,
          }
        : rawContentSource;

    const normalized = normalizeContentForPublish({
      content: contentForNormalize,
      broker: {
        name: broker.displayName ?? ctx.displayName ?? "",
        slug: ctx.slug,
        company: broker.company ?? "",
        phone,
        photoUrl: broker.photoUrl,
        tagline: broker.tagline ?? "",
        specialtyRegions: broker.specialtyRegions,
        specialtyAssets: broker.specialtyAssets,
      },
      kind: kindOfEditionType(edition.edition_type ?? "weekly"),
      issueDate,
      weekLabel: edition.edition_label ?? undefined,
      nowIso,
      themeColor: typeof payloadColumns.theme_color === "string" ? payloadColumns.theme_color : edition.theme_color,
    });
    if (!normalized.ok) {
      return NextResponse.json(
        {
          ok: false,
          gateOutcome: "수정 필요",
          editTargetPath: `/broker/magazine-editor?edition=${encodeURIComponent(id)}`,
          error: { code: normalized.code, message: normalized.issues[0] ?? "발행할 수 없는 콘텐츠입니다." },
          issues: normalized.issues,
        },
        { status: 422 },
      );
    }

    const rightsGate = evaluateUnifiedPublishGate({
      content: normalized.content,
      cadence: typeof edition.edition_type === "string" ? edition.edition_type : null,
      surface: "public_web",
      isCorrection: correction,
    });
    if (!rightsGate.passed && rightsGate.httpStatus === 422) {
      return NextResponse.json(
        {
          ok: false,
          gateOutcome: "수정 필요",
          editTargetPath: `/broker/magazine-editor?edition=${encodeURIComponent(id)}`,
          error: {
            code: rightsGate.code ?? "CONTENT_POLICY_BLOCKED",
            message: rightsGate.hardBlocks[0] ?? "발행 권원·정책 기준을 충족하지 못했습니다.",
          },
          issues: rightsGate.hardBlocks,
          remediationHints: rightsGate.remediationHints,
        },
        { status: 422 },
      );
    }
    if (!rightsGate.passed && rightsGate.httpStatus === 409 && rightsGate.toneAckRequired) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "TONE_ACK_REQUIRED",
            message: rightsGate.reviewWarnings[0] ?? "톤 서명 확인(tone.ack)이 필요합니다.",
          },
          issues: rightsGate.reviewWarnings,
        },
        { status: 409 },
      );
    }

    if (
      (needsQualityReview(normalized.content, edition.status) ||
        rightsGate.reviewWarnings.length > 0) &&
      !acknowledged
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: {
            code: "QUALITY_GATE_REVIEW",
            message:
              rightsGate.reviewWarnings[0] ??
              "자동 품질 점검을 통과하지 못한 콘텐츠입니다. 내용을 확인한 뒤 확인 체크 후 발행해 주세요.",
          },
          issues: rightsGate.reviewWarnings,
        },
        { status: 409 },
      );
    }

    // R4-05: Scan edition body for canary tokens before publishing
    const editionCanaries = new Set<string>();
    collectCanaryTokens(normalized.content, editionCanaries);
    collectCanaryTokens(payloadColumns, editionCanaries);
    if (editionCanaries.size > 0) {
      const markers = Array.from(editionCanaries);
      return NextResponse.json(
        {
          ok: false,
          gateOutcome: "수정 필요",
          editTargetPath: `/broker/magazine-editor?edition=${encodeURIComponent(id)}`,
          error: {
            code: "BLIND_VIOLATION",
            message: `비공개 식별 표식(${markers.join(", ")})이 포함되어 뉴스레터를 발행할 수 없습니다.`,
          },
          markers,
        },
        { status: 422 },
      );
    }

    // R4-05: Verify & pin every attached dealcard listing before publishing edition
    const attachedDealIds = extractAttachedDealIds(edition, payloadColumns, normalized.content);
    const pinnedAttachments: Array<{
      slotIndex: number;
      dealId: string;
      buildingId: string;
      version: number;
      docHash: string | null;
      pinnedAt: string;
    }> = [];

    for (let slotIndex = 0; slotIndex < attachedDealIds.length; slotIndex++) {
      const dealId = attachedDealIds[slotIndex];
      let wsItem: WorkspaceItemRecord | null = null;
      try {
        wsItem = await getWorkspaceItemByAnyId(
          supabase as unknown as Parameters<typeof getWorkspaceItemByAnyId>[0],
          dealId,
          "dealcard",
        );
      } catch {
        return NextResponse.json(
          {
            ok: false,
            gateOutcome: "재확인 대기",
            slotIndex,
            dealId,
            editTargetPath: `/broker/magazine-editor?edition=${encodeURIComponent(id)}&slot=${slotIndex}`,
            error: {
              code: "ATTACHMENT_LOOKUP_FAILED",
              message: `${slotIndex + 1}번 추천 매물 상태를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.`,
            },
          },
          { status: 503 },
        );
      }

      if (!wsItem || wsItem.deletedAt || wsItem.status === "archived") {
        return NextResponse.json(
          {
            ok: false,
            gateOutcome: "수정 필요",
            slotIndex,
            dealId,
            editTargetPath: `/broker/magazine-editor?edition=${encodeURIComponent(id)}&slot=${slotIndex}`,
            error: {
              code: "ATTACHMENT_NOT_FOUND",
              message: `${slotIndex + 1}번 추천 매물이 삭제되었거나 유효하지 않습니다. 다른 매물로 교체해 주세요.`,
            },
          },
          { status: 422 },
        );
      }

      const expectedAtt = parsed.data.attachmentRevisions?.[dealId];
      if (
        expectedAtt &&
        ((typeof expectedAtt.version === "number" && expectedAtt.version !== wsItem.version) ||
          (expectedAtt.docHash && wsItem.docHash && expectedAtt.docHash !== wsItem.docHash))
      ) {
        return NextResponse.json(
          {
            ok: false,
            gateOutcome: "판 충돌",
            slotIndex,
            dealId,
            editTargetPath: `/broker/w/dealcards/${encodeURIComponent(dealId)}?focus=dc-unit-headline`,
            error: {
              code: "VERSION_CONFLICT",
              message: `${slotIndex + 1}번 추천 매물이 최근 수정되어 재확인이 필요합니다.`,
            },
          },
          { status: 409 },
        );
      }

      const draftCard4 = (wsItem.draftPayload as Record<string, unknown> | null)?.card4 as
        | Partial<Card4Data>
        | undefined;
      const snapCard4 = (wsItem.publishedSnapshot as Record<string, unknown> | null)?.card4 as
        | Partial<Card4Data>
        | undefined;
      const card4ToVerify = draftCard4 || snapCard4;

      const failedPhoto = findFailedPhotoReason([
        wsItem.draftPayload as Record<string, unknown> | null,
        card4ToVerify as Record<string, unknown> | null,
      ]);
      if (failedPhoto) {
        return NextResponse.json(
          {
            ok: false,
            gateOutcome: "수정 필요",
            slotIndex,
            dealId,
            editTargetPath: `/broker/w/dealcards/${encodeURIComponent(dealId)}?focus=dc-unit-photos`,
            error: { code: "PHOTO_UPLOAD_FAILED", message: `${slotIndex + 1}번 추천 매물: ${failedPhoto}` },
          },
          { status: 422 },
        );
      }

      const slotCanaries = new Set<string>();
      collectCanaryTokens(card4ToVerify, slotCanaries);
      if (slotCanaries.size > 0) {
        const markers = Array.from(slotCanaries);
        return NextResponse.json(
          {
            ok: false,
            gateOutcome: "수정 필요",
            slotIndex,
            dealId,
            editTargetPath: `/broker/w/dealcards/${encodeURIComponent(dealId)}?focus=dc-unit-points`,
            error: {
              code: "BLIND_VIOLATION",
              message: `${slotIndex + 1}번 추천 매물에 비공개 식별 표식(${markers.join(", ")})이 포함되어 있습니다.`,
            },
          },
          { status: 422 },
        );
      }

      const slotContentGate = evaluateDealCardPublishContent(
        card4ToVerify as Parameters<typeof evaluateDealCardPublishContent>[0],
      );
      if (!slotContentGate.ok) {
        return NextResponse.json(
          {
            ok: false,
            gateOutcome: "수정 필요",
            slotIndex,
            dealId,
            editTargetPath: `/broker/w/dealcards/${encodeURIComponent(dealId)}?focus=dc-unit-points`,
            error: {
              code: slotContentGate.code,
              message: `${slotIndex + 1}번 추천 매물 확인 필요: ${slotContentGate.error}`,
            },
          },
          { status: slotContentGate.status },
        );
      }

      const targetBldId = wsItem.buildingId || wsItem.id;
      const areaGate = await verifyLinkedImAreaForPublish({
        supabase: supabase as unknown as Parameters<typeof verifyLinkedImAreaForPublish>[0]["supabase"],
        userId: ctx.userId,
        isAdmin: false,
        buildingId: targetBldId,
        card4: card4ToVerify ?? null,
        wsItem,
        quickImRecord: getQuickImRecord(targetBldId) || getQuickImRecord(dealId),
      });
      if (!areaGate.ok) {
        return NextResponse.json(
          {
            ok: false,
            gateOutcome: areaGate.code === "AREA_VERIFICATION_PENDING" ? "재확인 대기" : "수정 필요",
            slotIndex,
            dealId,
            editTargetPath: `/broker/w/dealcards/${encodeURIComponent(dealId)}?focus=dc-unit-area`,
            error: {
              code: areaGate.code,
              message: `${slotIndex + 1}번 추천 매물 면적 불일치: ${areaGate.error}`,
            },
            areaResult: areaGate.areaResult,
          },
          { status: areaGate.status },
        );
      }

      pinnedAttachments.push({
        slotIndex,
        dealId,
        buildingId: targetBldId,
        version: wsItem.version,
        docHash: wsItem.docHash ?? null,
        pinnedAt: nowIso,
      });
    }

    const resolvedPublishedAt =
      typeof edition.published_at === "string" && edition.published_at
        ? edition.published_at
        : nowIso;
    const contentWithStatutoryBroker =
      mergeLiveBrokerIntoEditionContent("draft", normalized.content as Record<string, unknown>, {
        name: broker.displayName ?? ctx.displayName,
        company: statutoryGate.statutory.company || broker.company,
        phone: statutoryGate.statutory.phone || phone,
        officeAddress: statutoryGate.statutory.officeAddress,
        officeRegNumber: statutoryGate.statutory.officeRegNumber,
        representativeName: statutoryGate.statutory.representativeName,
        photoUrl: broker.photoUrl,
        tagline: broker.tagline,
      }) ?? (normalized.content as Record<string, unknown>);

    const existingOutlinks =
      edition.content && typeof edition.content === "object" && !Array.isArray(edition.content)
        ? (edition.content as Record<string, unknown>).outlinkHeadlines
        : undefined;
    const contentOutlinks =
      Array.isArray((contentWithStatutoryBroker as Record<string, unknown>).outlinkHeadlines) &&
      ((contentWithStatutoryBroker as Record<string, unknown>).outlinkHeadlines as unknown[]).length > 0
        ? (contentWithStatutoryBroker as Record<string, unknown>).outlinkHeadlines
        : Array.isArray(existingOutlinks) && existingOutlinks.length > 0
          ? existingOutlinks
          : undefined;

    const content: Record<string, unknown> = {
      ...contentWithStatutoryBroker,
      ...(contentOutlinks ? { outlinkHeadlines: contentOutlinks } : {}),
      id: edition.id,
      ...(edition.edition_type ? { edition_type: edition.edition_type } : {}),
      ...(edition.edition_label ? { edition_label: edition.edition_label } : {}),
      ...(pinnedAttachments.length > 0 ? { pinned_attachments: pinnedAttachments } : {}),
      issueDate,
      published_at: resolvedPublishedAt,
    };
    const publicContent = projectPublicEditionContent(content);

    const editionUpdate: Record<string, unknown> = {
      ...payloadColumns,
      status: "published",
      content,
      updated_at: nowIso,
      ...(isUuid(ctx.userId) ? { broker_user_id: ctx.userId } : {}),
    };
    if (
      content.format === "simple" &&
      typeof editionUpdate.title !== "string" &&
      !edition.title &&
      typeof content.headline === "string" &&
      content.headline.trim().length > 0
    ) {
      editionUpdate.title = content.headline;
    }
    if (!alreadyPublished) editionUpdate.published_at = nowIso;

    const resolvedTitle =
      typeof editionUpdate.title === "string"
        ? editionUpdate.title
        : typeof edition.title === "string"
        ? edition.title
        : typeof content.headline === "string"
        ? content.headline
        : "";
    const resolvedSubtitle =
      typeof content.subheadline === "string"
        ? content.subheadline
        : typeof edition.edition_label === "string"
        ? edition.edition_label
        : null;
    const resolvedSummary =
      typeof content.briefing === "string"
        ? content.briefing
        : typeof content.lead === "string"
        ? content.lead
        : null;

    let updated: Record<string, unknown> | null = null;
    let handledViaRpc = false;

    if (typeof (supabase as { rpc?: unknown }).rpc === "function") {
      const rpcRes = await supabase.rpc("rpc_publish_magazine_edition", {
        p_edition_id: edition.id,
        p_broker_id: ctx.slug,
        p_broker_user_id: isUuid(ctx.userId) ? ctx.userId : null,
        p_issue_date: issueDate,
        p_title: resolvedTitle,
        p_subtitle: resolvedSubtitle,
        p_summary: resolvedSummary,
        p_blocks: publicContent,
        p_published_at: resolvedPublishedAt,
        p_edition_patch: Object.keys(payloadColumns).length > 0 ? payloadColumns : null,
      });

      if (rpcRes && !rpcRes.error && rpcRes.data && typeof rpcRes.data === "object") {
        const rpcObj = rpcRes.data as Record<string, unknown>;
        if (rpcObj.ok === true) {
          updated =
            rpcObj.edition && typeof rpcObj.edition === "object"
              ? (rpcObj.edition as Record<string, unknown>)
              : rpcObj;
          handledViaRpc = true;
        }
      } else if (rpcRes?.error && !isMissingRpcError(rpcRes.error)) {
        log.error("[publish] rpc_publish_magazine_edition failed", rpcRes.error.message);
        return jsonError("PUBLISH_FAILED", "발행 처리에 실패했습니다. 잠시 후 다시 시도해 주세요.", 500);
      }
    }

    if (!handledViaRpc) {
      let updateQuery = supabase
        .from("magazine_editions")
        .update(editionUpdate)
        .eq("id", edition.id)
        .in("broker_id", ctx.brokerKeys);
      if (typeof edition.updated_at === "string" && edition.updated_at) {
        updateQuery = updateQuery.eq("updated_at", edition.updated_at);
      }
      let { data: seqUpdated, error: upErr } = await updateQuery.select().maybeSingle();
      if (
        upErr &&
        ((upErr as { code?: string }).code === "42703" || (upErr as { code?: string }).code === "PGRST204") &&
        "broker_user_id" in editionUpdate
      ) {
        const { broker_user_id: _omitted, ...fallbackEditionUpdate } = editionUpdate;
        let retryQuery = supabase
          .from("magazine_editions")
          .update(fallbackEditionUpdate)
          .eq("id", edition.id)
          .in("broker_id", ctx.brokerKeys);
        if (typeof edition.updated_at === "string" && edition.updated_at) {
          retryQuery = retryQuery.eq("updated_at", edition.updated_at);
        }
        const retryRes = await retryQuery.select().maybeSingle();
        seqUpdated = retryRes.data;
        upErr = retryRes.error;
      }
      if (upErr || !seqUpdated) {
        log.error("[publish] edition update failed", upErr?.message ?? "no row");
        return jsonError("PUBLISH_FAILED", "발행 처리에 실패했습니다. 잠시 후 다시 시도해 주세요.", 500);
      }
      updated = seqUpdated as Record<string, unknown>;

      let { error: issueErr } = await supabase
        .from("magazine_issues")
        .upsert(
          { broker_id: ctx.slug, issue_date: issueDate, content: publicContent, updated_at: nowIso },
          { onConflict: "broker_id,issue_date" },
        );
      if (
        issueErr &&
        ((issueErr as { code?: string }).code === "42703" || (issueErr as { code?: string }).code === "PGRST204")
      ) {
        const retryIssue = await supabase
          .from("magazine_issues")
          .upsert({ broker_id: ctx.slug, issue_date: issueDate, content: publicContent }, { onConflict: "broker_id,issue_date" });
        issueErr = retryIssue.error;
      }
      if (issueErr) {
        log.error("[publish] magazine_issues upsert failed", issueErr.message);
        // 되돌리기: 공개되지 않은 채 '발행됨'으로 남지 않게 한다
        const revert: Record<string, unknown> = {
          status: edition.status ?? "draft",
          published_at: edition.published_at,
          content: edition.content,
          updated_at: new Date().toISOString(),
        };
        for (const key of Object.keys(payloadColumns)) revert[key] = edition[key] ?? null;
        const { error: revertErr } = await supabase
          .from("magazine_editions")
          .update(revert)
          .eq("id", edition.id)
          .in("broker_id", ctx.brokerKeys);
        if (revertErr) log.error("[publish] revert failed", revertErr.message);
        return jsonError("PUBLISH_FAILED", "발행 처리에 실패했습니다. 잠시 후 다시 시도해 주세요.", 500);
      }
    }

    if (!correction) {
      await supabase
        .from("activity_events")
        .insert({
          actor_id: ctx.userId,
          entity_type: "magazine",
          entity_id: edition.id,
          event_type: "magazine_published",
          metadata: { issue_date: issueDate, slug: ctx.slug, broker_id: ctx.userId },
        })
        .then(() => undefined, () => undefined);

      if (payloadContent !== undefined && edition.content && typeof edition.content === "object") {
        const byodDiff = buildNewsletterZeroContentByodDiff(edition.content, content);
        if (byodDiff.evaluatedFields.length > 0) {
          await supabase
            .from("activity_events")
            .insert({
              actor_id: ctx.userId,
              entity_type: "magazine",
              entity_id: edition.id,
              event_type: "qa_byod_anonymized_diff",
              metadata: {
                sessionId: `nl-pub-${edition.id}`,
                surface: "newsletter",
                evaluatedFields: byodDiff.evaluatedFields,
                editedFields: byodDiff.editedFields,
                fields: byodDiff.fields,
              },
            })
            .then(() => undefined, () => undefined);
        }
        void refreshBrokerStyleProfileNonBlocking(supabase, ctx.userId, ctx.brokerKeys, {
          baselineContent: edition.content,
          publishedContent: content,
        });
      }

      // Phase 1 Flywheel: 발행 확정 시 AI 초안 기준선(_aiBaseline) 대비 슬롯별 Before->After 및 <80% 확인 신호 적재
      const existingContentRec =
        edition.content && typeof edition.content === "object" && !Array.isArray(edition.content)
          ? (edition.content as Record<string, unknown>)
          : null;
      const resolvedBaseline: AiBaselineSnapshot | null =
        (existingContentRec?._aiBaseline as AiBaselineSnapshot | undefined) ??
        (existingContentRec
          ? buildAiBaselineSnapshot(
              extractNewsletterSlots(existingContentRec, String(edition.title ?? "")),
              { cadenceOrPosture: String(edition.edition_type ?? "weekly") },
            )
          : null);
      if (resolvedBaseline && content && typeof content === "object") {
        const finalSlots = extractNewsletterSlots(
          content as Record<string, unknown>,
          String(payloadColumns.title ?? edition.title ?? ""),
        );
        const publishDiffRows = buildRevisionDiffPayloads({
          brokerUserId: ctx.userId,
          surface: "newsletter",
          entityId: edition.id,
          baseline: resolvedBaseline,
          currentSlots: finalSlots,
          editOrigin: "publish",
          cadenceOrPosture: String(edition.edition_type ?? "weekly"),
        });
        if (publishDiffRows.length > 0) {
          void persistRevisionDiffRowsFailOpen(supabase, publishDiffRows);
        }
      }
    }

    const origin = request.nextUrl?.origin || getCanonicalSiteUrl();
    const segList = Array.isArray(payloadColumns.target_segments) ? payloadColumns.target_segments : [];
    const targetParam = segList[0] && segList[0] !== "all" ? `&target=${encodeURIComponent(segList[0])}` : "";
    const publicUrl = `${origin}/magazine/${encodeURIComponent(ctx.slug)}/${encodeURIComponent(issueDate)}?edition=${encodeURIComponent(edition.id)}${targetParam}`;

    return NextResponse.json({
      ok: true,
      gateOutcome: "허용",
      pinnedAttachments,
      edition: updated,
      issueDate,
      correction,
      publicUrl,
      url: publicUrl,
    });
  } catch (err: unknown) {
    log.error("[api/magazine/editions/publish]", err instanceof Error ? err.stack ?? err.message : String(err));
    return jsonError("INTERNAL_ERROR", GENERIC_ERROR_MESSAGE, 500);
  }
}
