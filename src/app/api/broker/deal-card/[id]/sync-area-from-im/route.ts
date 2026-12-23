import { NextRequest, NextResponse } from "next/server";
import { z } from "zod/v4";
import { requireBroker } from "@/lib/auth-guard";
import { createServiceClient } from "@/lib/supabase/service";
import { assertBuildingOwner } from "@/lib/authz/assert-owner";
import {
  isPyungInBand,
  parseDealCardAreaSpec,
} from "@/lib/deal-card/area-band-reconcile";
import {
  formatAreaBandFromPyung,
  formatPrefixedAreaBandFromPyung,
} from "@/lib/deal-card/format-area-band";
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
  targetLandAreaSqm: z.number().positive().finite().optional(),
  targetLandAreaPyung: z.number().positive().finite().optional(),
  source: z.enum(["register", "im_confirmed"]).optional(),
});

function resolveLandOrGfaSync(
  existingCard4: Partial<Card4Data>,
  params: {
    targetGfaSqm?: number;
    targetGfaPyung?: number;
    targetLandAreaSqm?: number;
    targetLandAreaPyung?: number;
  },
):
  | {
      ok: true;
      areaKind: "land" | "gfa";
      areaBand: string;
      gfaPyung?: number;
      landAreaPyung?: number;
    }
  | { ok: false; status: number; error: string } {
  const existingRawArea = String(existingCard4.area || "").trim();
  const isLandCard =
    /(?:토지|대지)/.test(existingRawArea) ||
    (existingCard4.posture === "value_add" && !/(?:연면적|건평)/.test(existingRawArea));

  const gfaPyung = params.targetGfaPyung
    ? Number(params.targetGfaPyung.toFixed(1))
    : params.targetGfaSqm
      ? Number((params.targetGfaSqm / 3.305785).toFixed(1))
      : undefined;
  const landAreaPyung = params.targetLandAreaPyung
    ? Number(params.targetLandAreaPyung.toFixed(1))
    : params.targetLandAreaSqm
      ? Number((params.targetLandAreaSqm / 3.305785).toFixed(1))
      : undefined;

  if (isLandCard && landAreaPyung && landAreaPyung > 0) {
    const areaBand = formatPrefixedAreaBandFromPyung(landAreaPyung, "land");
    const parsedBand = parseDealCardAreaSpec(areaBand);
    if (parsedBand.kind !== "band" || !isPyungInBand(landAreaPyung, parsedBand)) {
      return { ok: false, status: 500, error: "대지면적 구간 계산 중 정합성 오류가 발생했습니다." };
    }
    return { ok: true, areaKind: "land", areaBand, landAreaPyung, gfaPyung };
  }

  if (gfaPyung && gfaPyung > 0) {
    const areaBand = formatAreaBandFromPyung(gfaPyung);
    const parsedBand = parseDealCardAreaSpec(areaBand);
    if (parsedBand.kind !== "band" || !isPyungInBand(gfaPyung, parsedBand)) {
      return { ok: false, status: 500, error: "연면적 구간 계산 중 정합성 오류가 발생했습니다." };
    }
    return { ok: true, areaKind: "gfa", areaBand, gfaPyung, landAreaPyung };
  }

  if (landAreaPyung && landAreaPyung > 0) {
    const areaBand = formatPrefixedAreaBandFromPyung(landAreaPyung, "land");
    const parsedBand = parseDealCardAreaSpec(areaBand);
    if (parsedBand.kind !== "band" || !isPyungInBand(landAreaPyung, parsedBand)) {
      return { ok: false, status: 500, error: "대지면적 구간 계산 중 정합성 오류가 발생했습니다." };
    }
    return { ok: true, areaKind: "land", areaBand, landAreaPyung, gfaPyung };
  }

  return {
    ok: false,
    status: 400,
    error: "기준 면적(targetGfaPyung/targetGfaSqm 또는 targetLandAreaPyung/targetLandAreaSqm)이 필요합니다.",
  };
}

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

  const { targetGfaSqm, targetGfaPyung, targetLandAreaSqm, targetLandAreaPyung } = parsedBody.data;
  if (!targetGfaPyung && !targetGfaSqm && !targetLandAreaPyung && !targetLandAreaSqm) {
    return NextResponse.json(
      { ok: false, error: "기준 면적(targetGfaPyung/Sqm 또는 targetLandAreaPyung/Sqm)이 필요합니다." },
      { status: 400 },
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
    const syncRes = resolveLandOrGfaSync(existingCard4, {
      targetGfaSqm,
      targetGfaPyung,
      targetLandAreaSqm,
      targetLandAreaPyung,
    });
    if (!syncRes.ok) {
      return NextResponse.json({ ok: false, error: syncRes.error }, { status: syncRes.status });
    }
    const { areaKind, areaBand, gfaPyung, landAreaPyung } = syncRes;
    const prevVersion =
      typeof existingCard4.card4_version === "number" ? existingCard4.card4_version : 1;
    const nextVersion = prevVersion + 1;

    const nextCard4: Partial<Card4Data> = {
      ...existingCard4,
      area: areaBand,
      ...(typeof gfaPyung === "number" && gfaPyung > 0 ? { gfaPyung } : {}),
      // Protect broker-confirmed headline and building use from being overwritten during area-only sync
      ...(existingCard4.headline ? { headline: existingCard4.headline } : {}),
      ...(existingCard4.use ? { use: existingCard4.use } : {}),
      ...(typeof landAreaPyung === "number" && landAreaPyung > 0
        ? { landAreaPyung }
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
      ...(typeof gfaPyung === "number" && gfaPyung > 0 ? { gfaPyung } : {}),
      ...(typeof landAreaPyung === "number" && landAreaPyung > 0 ? { landAreaPyung } : {}),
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
      { dealId, ownerId: userId, areaKind, areaBand, gfaPyung, landAreaPyung, source: parsedBody.data.source ?? "im_confirmed" },
      "Synced dealcard area band from confirmed IM/register",
    );

    return NextResponse.json({
      ok: true,
      dealId,
      areaKind,
      areaBand,
      gfaPyung,
      landAreaPyung,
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
  const syncRes = resolveLandOrGfaSync(existingCard4, {
    targetGfaSqm,
    targetGfaPyung,
    targetLandAreaSqm,
    targetLandAreaPyung,
  });
  if (!syncRes.ok) {
    return NextResponse.json({ ok: false, error: syncRes.error }, { status: syncRes.status });
  }
  const { areaKind, areaBand, gfaPyung, landAreaPyung } = syncRes;
  const nextVersion =
    (typeof existingCard4.card4_version === "number" ? existingCard4.card4_version : 1) + 1;
  const nextCard4: Partial<Card4Data> = {
    ...existingCard4,
    area: areaBand,
    ...(typeof gfaPyung === "number" && gfaPyung > 0 ? { gfaPyung } : {}),
    ...(typeof landAreaPyung === "number" && landAreaPyung > 0 ? { landAreaPyung } : {}),
    card4_version: nextVersion,
  };
  await updateQuickImCard4(dealId, nextCard4 as Card4Data);

  return NextResponse.json({
    ok: true,
    dealId,
    areaKind,
    areaBand,
    gfaPyung,
    landAreaPyung,
    card4Version: nextVersion,
    hasUnpublishedEdits: true,
  });
}
