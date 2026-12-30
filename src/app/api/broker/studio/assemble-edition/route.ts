import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireBroker } from "@/lib/auth-guard";
import { createServiceClient } from "@/lib/supabase/service";
import { isV10EnsembleAssembleEnabled } from "@/lib/magazine/send-flags";
import { normalizePreferredChannels, normalizePreferredRegions } from "@/domain/magazine/broker-preferences";
import {
  listVerifiedEnsembleCombos,
  loadVerifiedIssueAtoms,
  loadVerifiedMasterEnsemble,
} from "@/domain/magazine/v10-ensemble-repository";
import { rankAlternativeEnsembleCombos } from "@/domain/magazine/v10-alternative-combos";
import {
  assembleBrokerEditionFromEnsemble,
  customizeSingleSlotWithSlotFreeze,
  isV115MasterEnsemble,
} from "@/domain/magazine/v10-realtime-assembler";
import {
  normalizeV10Cadence,
  normalizeV10EnsembleRegionKey,
  resolvePeriodKeyForCadence,
  type V10EnsembleRegionKey,
} from "@/domain/magazine/v10-ensemble-types";
import { createModuleLogger } from "@/lib/logger";
import { toApiError } from "@/lib/api-error";
import { evaluateNewEditionApprovalContract } from "@/domain/magazine/r22-contracts";
import { loadPendingBridgeDealsForBroker } from "@/domain/magazine/im-to-magazine-bridge";
import { finalizeNewsletterDealCommentSSOT } from "@/domain/magazine/deal-bridge-composer";
import { loadBrokerStyleProfile } from "@/domain/magazine/broker-style-memory";
import { loadBrokerRecentEventClusterIds } from "@/domain/magazine/newsroom-engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const log = createModuleLogger("api-studio-assemble-edition");

export const assembleEditionRequestSchema = z.object({
  cadence: z.enum(["daily", "weekly", "monthly", "special"]).optional().default("weekly"),
  regionFocus: z.string().trim().max(120).optional(),
  preferredRegions: z.array(z.string().trim().max(40)).max(8).optional(),
  preferredChannels: z.array(z.string().trim().max(40)).max(5).optional(),
  audienceRole: z.enum(["buyer", "owner"]).optional().default("buyer"),
  toneStance: z.enum(["positive", "neutral", "negative"]).optional().default("positive"),
  voicePreset: z
    .enum(["calm_advisor", "field_broker", "yield_focused"])
    .optional()
    .default("calm_advisor"),
  isXlarge: z.boolean().optional().default(false),
  deals: z
    .array(
      z.object({
        id: z.string().max(100),
        title: z.string().max(200).optional(),
        region: z.string().max(80).optional(),
        address: z.string().max(160).optional(),
        gfaPyung: z.number().optional(),
        isCaGatedPrimeAsset: z.boolean().optional(),
        isDevSite: z.boolean().optional(),
        hasSelfParking: z.boolean().optional(),
        hasCreditEvidence: z.boolean().optional(),
        comment: z.string().max(600).optional(),
        sourceContext: z.string().max(800).optional(),
      }),
    )
    .max(5)
    .optional(),
  autoAttachPendingDeals: z.boolean().optional().default(false),
  customSlotEdit: z
    .object({
      slotId: z.string().trim().max(64),
      brokerInstruction: z.string().trim().min(2).max(240),
    })
    .optional(),
});

/**
 * POST /api/broker/studio/assemble-edition
 * v10 Layer C: 사전 검증('verified') 공용 앙상블 + 이슈 원자를 1초 미만(LLM 0회)으로 실시간 조립한다.
 * DB에 아직 verified 앙상블이 없으면 `{ ok: true, assembled: false }`를 반환해 기존 경로로 무중단 폴백한다.
 */
export async function POST(req: NextRequest) {
  const auth = await requireBroker(req);
  if (auth.error) return auth.error;

  if (!isV10EnsembleAssembleEnabled()) {
    return NextResponse.json({
      ok: true,
      assembled: false,
      reason: "V10_ENSEMBLE_DISABLED",
    });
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

  const parsed = assembleEditionRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "BAD_REQUEST",
          message: parsed.error.issues[0]?.message ?? "요청 항목이 올바르지 않습니다.",
        },
      },
      { status: 400 },
    );
  }

  try {
    const startedAt = Date.now();
    const input = parsed.data;
    const cadence = normalizeV10Cadence(input.cadence);
    const preferredRegions = normalizePreferredRegions([
      ...(input.preferredRegions ?? []),
      ...(input.regionFocus ? [input.regionFocus] : []),
    ]);
    const preferredChannels = normalizePreferredChannels(input.preferredChannels);
    const regionKey = normalizeV10EnsembleRegionKey(preferredRegions, input.regionFocus);
    const preferredPeriodKey = resolvePeriodKeyForCadence(cadence);

    const supabase = createServiceClient();
    const ensemble = await loadVerifiedMasterEnsemble(supabase, {
      cadence,
      regionKey,
      audienceRole: input.audienceRole,
      toneStance: input.toneStance,
      preferredPeriodKey,
      strictPeriod: true,
      // 미검증 조합 정책(옵션 3): 다른 권역(서울 공통 포함)·다른 기간 검증본으로 채우지 않는다.
      strictRegion: true,
    });

    if (!ensemble) {
      const available = await listVerifiedEnsembleCombos(supabase, {
        cadence,
        regionKey,
        periodKey: preferredPeriodKey,
      });
      const alternatives = rankAlternativeEnsembleCombos(
        { audienceRole: input.audienceRole, toneStance: input.toneStance },
        available,
      );
      return NextResponse.json({
        ok: true,
        assembled: false,
        reason: "NO_VERIFIED_ENSEMBLE",
        regionKey,
        cadence,
        periodKey: preferredPeriodKey,
        requested: { audienceRole: input.audienceRole, toneStance: input.toneStance },
        alternatives,
      });
    }

    const secondaryRegionKey =
      preferredRegions.length >= 2 && cadence !== "daily"
        ? normalizeV10EnsembleRegionKey(preferredRegions.slice(1))
        : null;
    const shouldLoadSecondary =
      Boolean(
        secondaryRegionKey &&
          secondaryRegionKey !== regionKey &&
          secondaryRegionKey !== "west_gyeonggi",
      );

    const isV115 = isV115MasterEnsemble(ensemble);
    // F-14: Trigger supplementation whenever < 3 cards so quarantining a weak single-outlet card
    // into outlinkHeadlines never strands a weekly/monthly edition at 1 card & 1 bullet.
    const isThinEdition =
      isV115 && (ensemble.unitIssuesSnapshot?.length ?? 0) < 3;
    const supplementalRegionKeys: V10EnsembleRegionKey[] = [];
    if (isThinEdition) {
      const seenRegs = new Set<V10EnsembleRegionKey>([regionKey, "west_gyeonggi"]);
      if (cadence !== "daily") {
        for (let i = 1; i < preferredRegions.length && supplementalRegionKeys.length < 3; i += 1) {
          const rk = normalizeV10EnsembleRegionKey([preferredRegions[i]]);
          if (rk && !seenRegs.has(rk) && rk !== secondaryRegionKey) {
            seenRegs.add(rk);
            supplementalRegionKeys.push(rk);
          }
        }
        for (const fallbackRk of ["seoul_all", "gbd", "mapo", "cbd"] as const) {
          if (supplementalRegionKeys.length >= 3) break;
          if (!seenRegs.has(fallbackRk) && fallbackRk !== secondaryRegionKey) {
            seenRegs.add(fallbackRk);
            supplementalRegionKeys.push(fallbackRk);
          }
        }
      } else if (!seenRegs.has("seoul_all")) {
        // Constitution §6: 일간 1기사 미만 권역은 타 자치구가 아닌 서울공통(seoul_all) 검증본으로만 정직 보충
        supplementalRegionKeys.push("seoul_all");
      }
    }

    const [atomPool, secondaryEnsemble, supplementalEnsembles, pendingDeals, styleProfile, recentEventClusterIds] = await Promise.all([
      isV115
        ? Promise.resolve([])
        : loadVerifiedIssueAtoms(supabase, {
            cadence,
            periodKey: ensemble.periodKey,
            limit: 60,
            strictPeriod: true,
          }),
      shouldLoadSecondary && secondaryRegionKey
        ? loadVerifiedMasterEnsemble(supabase, {
            cadence,
            regionKey: secondaryRegionKey,
            audienceRole: input.audienceRole,
            toneStance: input.toneStance,
            preferredPeriodKey: ensemble.periodKey,
            strictPeriod: true,
            strictRegion: true,
          }).catch(() => null)
        : Promise.resolve(null),
      supplementalRegionKeys.length > 0
        ? Promise.all(
            supplementalRegionKeys.map((rk) =>
              loadVerifiedMasterEnsemble(supabase, {
                cadence,
                regionKey: rk,
                audienceRole: input.audienceRole,
                toneStance: input.toneStance,
                preferredPeriodKey: ensemble.periodKey,
                strictPeriod: true,
                strictRegion: true,
              }).catch(() => null),
            ),
          )
        : Promise.resolve([]),
      input.audienceRole !== "owner" && (!input.deals || input.deals.length === 0)
        ? loadPendingBridgeDealsForBroker(supabase, {
            userId: auth.user?.id ?? null,
            audienceRole: input.audienceRole,
            maxDeals: 2,
          })
        : Promise.resolve([]),
      auth.user?.id
        ? loadBrokerStyleProfile(supabase, auth.user.id).catch(() => null)
        : Promise.resolve(null),
      auth.user?.id
        ? loadBrokerRecentEventClusterIds(supabase, [auth.user.id], 3).catch(() => [])
        : Promise.resolve([]),
    ]);

    const supplementalUnitIssuesSnapshots = supplementalEnsembles
      .flatMap((e) => (e && Array.isArray(e.unitIssuesSnapshot) ? e.unitIssuesSnapshot : []))
      .filter((u) => Boolean(u?.v115));

    const effectiveDeals =
      input.audienceRole === "owner"
        ? []
        : input.deals && input.deals.length > 0
          ? input.deals
          : input.autoAttachPendingDeals
            ? pendingDeals
            : [];

    let assembled = assembleBrokerEditionFromEnsemble({
      ensemble,
      atomPool,
      preferredRegions,
      preferredChannels,
      voicePreset: input.voicePreset,
      deals: effectiveDeals,
      isXlarge: input.isXlarge,
      secondaryGroundingContext: secondaryEnsemble?.groundingContext,
      secondaryUnitIssuesSnapshot: secondaryEnsemble?.unitIssuesSnapshot,
      ...(supplementalUnitIssuesSnapshots.length > 0
        ? { supplementalUnitIssuesSnapshots }
        : {}),
      styleProfile,
      recentEventClusterIds,
    });

    const suggestedDeals =
      input.audienceRole === "owner"
        ? []
        : pendingDeals.map((d) => ({
            ...d,
            suggestedComment: finalizeNewsletterDealCommentSSOT(
              String(d.comment ?? "").trim() || `${d.region ?? d.address ?? "서울 주요권역"} ${d.title ?? "빌딩"}입니다.`,
              {
                region: d.region ?? d.address ?? undefined,
                gfaPyung: d.gfaPyung ?? undefined,
                isCaGatedPrimeAsset: d.isCaGatedPrimeAsset,
                isDevSite: d.isDevSite,
                hasSelfParking: d.hasSelfParking,
                hasCreditEvidence: d.hasCreditEvidence,
                audienceRole: input.audienceRole,
                sourceContext: d.sourceContext ?? undefined,
              },
            ),
          }));

    let customSlotApplied = false;
    if (input.customSlotEdit) {
      const slotRes = await customizeSingleSlotWithSlotFreeze({
        assembled,
        slotId: input.customSlotEdit.slotId,
        brokerInstruction: input.customSlotEdit.brokerInstruction,
        groundingContext: ensemble.groundingContext,
        isXlarge: input.isXlarge,
      });
      assembled = slotRes.edition;
      customSlotApplied = slotRes.applied;
    }

    const reviewResult = evaluateNewEditionApprovalContract({
      cadence,
      headline: assembled.headline,
      briefingLines: assembled.briefingBody
        .split(/\r?\n/)
        .map((l) => l.replace(/^[•\-\s]+/, "").trim())
        .filter(Boolean),
      unitIssues: assembled.unitIssues.map((u) => ({
        id: u.id,
        channel: u.channel,
        memoTone: u.memoTone,
        title: u.title,
        brief: u.brief,
      })),
      monthlyCharts: assembled.monthlyCharts,
      isXlarge: input.isXlarge,
      expectedRegionKey: regionKey,
      actualRegionKey: ensemble.regionKey,
      expectedPeriodKey: preferredPeriodKey,
      actualPeriodKey: ensemble.periodKey,
    });

    const totalLatencyMs = Math.max(1, Date.now() - startedAt);
    assembled.meta.latencyMs = totalLatencyMs;

    log.info("[studio/assemble-edition] Assembled", {
      cadence,
      regionKey,
      ensembleRegion: ensemble.regionKey,
      audienceRole: input.audienceRole,
      toneStance: input.toneStance,
      voicePreset: input.voicePreset,
      llmCalls: assembled.meta.llmCalls,
      totalLatencyMs,
    });

    return NextResponse.json({
      ok: true,
      assembled: true,
      edition: assembled,
      suggestedDeals,
      customSlotApplied,
      reviewResult,
    });
  } catch (err) {
    return toApiError(err);
  }
}
