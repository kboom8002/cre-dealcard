import { NextRequest, NextResponse } from "next/server";
import { z } from "zod/v4";
import { requireBroker } from "@/lib/auth-guard";
import { createServiceClient } from "@/lib/supabase/service";
import { assertBuildingOwner } from "@/lib/authz/assert-owner";
import {
  isPyungInBand,
  parseDealCardAreaSpec,
} from "@/lib/deal-card/area-band-reconcile";
import { formatAreaBandFromPyung } from "@/lib/deal-card/format-area-band";
import {
  computeCard4Hash,
  type Card4Data,
} from "@/lib/deal-card/card4-schema";
import {
  getQuickImRecord,
  updateQuickImCard4,
} from "@/lib/im-lite/quick-generate-store";
import {
  getWorkspaceItemByAnyId,
  upsertWorkspaceItem,
} from "@/lib/workspace/workspace-repository";
import { createModuleLogger } from "@/lib/logger";

const log = createModuleLogger("sync-area-from-im");

const SyncAreaRequestSchema = z.object({
  targetGfaSqm: z.number().positive().finite().optional(),
  targetGfaPyung: z.number().positive().finite().optional(),
  targetLandAreaPyung: z.number().positive().finite().optional(),
  source: z.enum(["register", "im_confirmed"]).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireBroker(req);
  if (auth.error || !auth.user) {
    return (
      auth.error ??
      NextResponse.json({ ok: false, error: "인증이 필요합니다." }, { status: 401 })
    );
  }
  const userId = auth.user.id;

  const { id } = await context.params;
  const dealId = String(id || "").trim();
  if (!dealId) {
    return NextResponse.json({ ok: false, error: "매물 ID가 필요합니다." }, { status: 400 });
  }

  const rawBody = await req.json().catch(() => null);
  const parsedBody = SyncAreaRequestSchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return NextResponse.json(
      { ok: false, error: "유효한 면적(평 또는 ㎡) 값이 필요합니다." },
      { status: 400 },
    );
  }

  const { targetGfaSqm, targetGfaPyung, targetLandAreaPyung } = parsedBody.data;
  if (!targetGfaPyung && !targetGfaSqm) {
    return NextResponse.json(
      { ok: false, error: "기준 연면적(targetGfaPyung 또는 targetGfaSqm)이 필요합니다." },
      { status: 400 },
    );
  }

  const gfaPyung = targetGfaPyung
    ? Number(targetGfaPyung.toFixed(1))
    : Number((targetGfaSqm! / 3.305785).toFixed(1));
  const areaBand = formatAreaBandFromPyung(gfaPyung);
  const parsedBand = parseDealCardAreaSpec(areaBand);
  if (parsedBand.kind !== "band" || !isPyungInBand(gfaPyung, parsedBand)) {
    return NextResponse.json(
      { ok: false, error: "연면적 구간 계산 중 정합성 오류가 발생했습니다." },
      { status: 500 },
    );
  }

  const supabase = createServiceClient();
  const wsItem = await getWorkspaceItemByAnyId(supabase, dealId, "dealcard", userId).catch(
    () => null,
  );

  if (wsItem) {
    if (wsItem.ownerId !== userId) {
      return NextResponse.json(
        { ok: false, error: "해당 딜카드에 대한 수정 권한이 없습니다." },
        { status: 403 },
      );
    }
    const existingPayload = (wsItem.draftPayload ?? {}) as Record<string, unknown>;
    const existingCard4 = ((existingPayload.card4 ?? existingPayload) as Partial<Card4Data>) || {};
    const prevVersion =
      typeof existingCard4.card4_version === "number" ? existingCard4.card4_version : 1;
    const nextVersion = prevVersion + 1;

    const nextCard4: Partial<Card4Data> = {
      ...existingCard4,
      area: areaBand,
      gfaPyung,
      // Protect broker-confirmed headline and building use from being overwritten during area-only sync
      ...(existingCard4.headline ? { headline: existingCard4.headline } : {}),
      ...(existingCard4.use ? { use: existingCard4.use } : {}),
      ...(typeof targetLandAreaPyung === "number" && targetLandAreaPyung > 0
        ? { landAreaPyung: Number(targetLandAreaPyung.toFixed(1)) }
        : {}),
      card4_version: nextVersion,
    };
    if (nextCard4.region && nextCard4.use && nextCard4.priceBand && Array.isArray(nextCard4.points)) {
      nextCard4.card4_hash = computeCard4Hash(nextCard4 as Card4Data);
    }

    const isPublishedOrSent =
      wsItem.status === "published" || wsItem.status === "sent";
    const nextPayload: Record<string, unknown> = {
      ...existingPayload,
      area: areaBand,
      gfaPyung,
      card4: nextCard4,
      hasUnpublishedEdits: isPublishedOrSent
        ? true
        : existingPayload.hasUnpublishedEdits,
    };

    await upsertWorkspaceItem(supabase, {
      id: wsItem.id,
      ownerId: userId,
      kind: "dealcard",
      legacyId: wsItem.legacyId ?? wsItem.id,
      buildingId: wsItem.buildingId ?? undefined,
      title: wsItem.title,
      address: wsItem.address ?? undefined,
      priceBand: wsItem.priceBand ?? undefined,
      draftPayload: nextPayload,
      version: wsItem.version + 1,
    });

    log.info(
      { dealId, ownerId: userId, areaBand, gfaPyung, source: parsedBody.data.source ?? "im_confirmed" },
      "Synced dealcard area band from confirmed IM/register GFA",
    );

    return NextResponse.json({
      ok: true,
      dealId,
      areaBand,
      gfaPyung,
      card4Version: nextVersion,
      hasUnpublishedEdits: isPublishedOrSent,
    });
  }

  // Fallback for legacy building/quick-im record ownership verification
  const ownerCheck = await assertBuildingOwner(supabase, dealId, userId);
  if (!ownerCheck.ok) {
    return ownerCheck.response;
  }

  const quickRec = await getQuickImRecord(dealId);
  if (!quickRec) {
    return NextResponse.json(
      { ok: false, error: "연결된 딜카드를 찾을 수 없습니다." },
      { status: 404 },
    );
  }

  const existingCard4 = ((quickRec as unknown as { card4?: Partial<Card4Data> }).card4 ?? {}) as Partial<Card4Data>;
  const nextVersion =
    (typeof existingCard4.card4_version === "number" ? existingCard4.card4_version : 1) + 1;
  const nextCard4: Partial<Card4Data> = {
    ...existingCard4,
    area: areaBand,
    gfaPyung,
    ...(typeof targetLandAreaPyung === "number" && targetLandAreaPyung > 0
      ? { landAreaPyung: Number(targetLandAreaPyung.toFixed(1)) }
      : {}),
    card4_version: nextVersion,
  };
  await updateQuickImCard4(dealId, nextCard4 as Card4Data);

  return NextResponse.json({
    ok: true,
    dealId,
    areaBand,
    gfaPyung,
    card4Version: nextVersion,
    hasUnpublishedEdits: true,
  });
}
