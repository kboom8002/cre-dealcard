import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireBroker } from "@/lib/auth-guard";
import { enforceBrokerAiQuota, AI_SERVER_UNAVAILABLE_KO, isLLMMockNotAllowedError } from "@/lib/ai-quota-guard";
import { createServiceClient } from "@/lib/supabase/service";
import {
  DEFAULT_PREFERRED_REGIONS,
  inferPreferredRegionsFromOfficeAddress,
  normalizePreferredChannels,
  normalizePreferredRegions,
} from "@/domain/magazine/broker-preferences";
import { CHANNEL_FIXED_TONE } from "@/domain/magazine/issue-clustering";
import { loadBrokerStyleProfile } from "@/domain/magazine/broker-style-memory";
import {
  loadCadenceDigestContext,
  loadStratifiedExternalNewsPool,
} from "@/lib/magazine/external-news-service";
import {
  loadBrokerRecentEventClusterIds,
  runUnifiedNewsroomEdition,
} from "@/domain/magazine/newsroom-engine";
import { todayKst } from "@/lib/magazine/kst";
import { isV10EnsembleAssembleEnabled } from "@/lib/magazine/send-flags";
import {
  listVerifiedEnsembleCombos,
  loadVerifiedIssueAtoms,
  loadVerifiedMasterEnsemble,
} from "@/domain/magazine/v10-ensemble-repository";
import { rankAlternativeEnsembleCombos } from "@/domain/magazine/v10-alternative-combos";
import {
  assembleBrokerEditionFromEnsemble,
  isV115MasterEnsemble,
} from "@/domain/magazine/v10-realtime-assembler";
import {
  normalizeV10Cadence,
  normalizeV10EnsembleRegionKey,
  resolvePeriodKeyForCadence,
} from "@/domain/magazine/v10-ensemble-types";
import { evaluateNewEditionApprovalContract } from "@/domain/magazine/r22-contracts";
import { createModuleLogger } from "@/lib/logger";
import { toApiError } from "@/lib/api-error";
import { loadPendingBridgeDealsForBroker } from "@/domain/magazine/im-to-magazine-bridge";
import { finalizeNewsletterDealCommentSSOT } from "@/domain/magazine/deal-bridge-composer";

export const maxDuration = 120;

const log = createModuleLogger("route");

const aiEditionRequestSchema = z.object({
  cadence: z.enum(["daily", "weekly", "monthly", "special"]).optional().default("weekly"),
  monthLabel: z.string().max(40).optional(),
  issueDate: z.string().max(20).optional(),
  preferredRegions: z.array(z.string().max(60)).max(12).optional(),
  preferredChannels: z.array(z.string().max(40)).max(10).optional(),
  audienceRole: z.enum(["buyer", "owner"]).optional().default("buyer"),
  toneStance: z.enum(["positive", "neutral", "negative"]).optional(),
  voicePreset: z.enum(["calm_advisor", "field_broker", "yield_focused"]).optional(),
  monthlyStatsSummary: z.string().max(1500).optional(),
  isLowSampleMonthlyTx: z.boolean().optional(),
  isXlarge: z.boolean().optional(),
  usedHeadlines: z.array(z.string().max(100)).max(12).optional(),
  excludeEventClusterIds: z.array(z.string().max(80)).max(60).optional(),
});

export function sanitizeAssembledNewsletterOutput<
  T extends {
    id?: string;
    channel?: string;
    memoTone?: string;
    title?: string;
    brief?: string;
    comment?: string;
    oneLineInsight?: string;
  },
>(input: {
  headline: string;
  unitIssues: T[];
  preferredRegions: readonly string[];
}): { headline: string; unitIssues: T[] } {
  const prefersSejong = input.preferredRegions.some((r) => String(r || "").includes("세종"));
  const cleanedIssues: T[] = [];
  for (const raw of input.unitIssues || []) {
    const text = [raw.title, raw.brief, raw.comment, raw.oneLineInsight]
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .join(" ");
    if (!prefersSejong && /세종(?:시|특별자치시)?\s*(?:한솔동|나성동|어진동|보람동|도담동|상가|공실)?/.test(text) && /세종/.test(text)) {
      if (input.unitIssues.length > 3 || cleanedIssues.length >= 3) {
        continue;
      }
    }
    let nextChannel = raw.channel;
    let nextTone = raw.memoTone;
    if (
      nextChannel === "culture_lifestyle" &&
      /(?:공실률|중대형\s*상가|소규모\s*상가|빈\s*상가|임대료|상권|빌딩)/.test(text) &&
      !/(?:전시|미술|갤러리|공연|카페|건축상|문화|디자인|라이프)/.test(text)
    ) {
      nextChannel = "commercial_trend";
      nextTone = CHANNEL_FIXED_TONE.commercial_trend || nextTone;
    } else if (
      nextChannel === "tax_wealth" &&
      !/(?:세금|세부담|과세|절세|상속|증여|취득세|종부세|재산세|보유세|양도세|세율|세법|감정평가)/.test(text) &&
      /(?:전액\s*현금|현금\s*매입|차입|통건물|빌딩\s*매입|거래|매각|금리)/.test(text)
    ) {
      nextChannel = "real_estate";
      nextTone = CHANNEL_FIXED_TONE.real_estate || nextTone;
    }
    cleanedIssues.push(
      nextChannel !== raw.channel || nextTone !== raw.memoTone
        ? { ...raw, channel: nextChannel, memoTone: nextTone }
        : raw,
    );
  }
  const finalIssues = cleanedIssues.length > 0 ? cleanedIssues : input.unitIssues;

  let nextHeadline = String(input.headline || "").trim();
  if (Array.from(nextHeadline).length > 28 && /\s+vs\s+/i.test(nextHeadline)) {
    const leadPart = nextHeadline.split(/\s+vs\s+/i)[0]?.trim() || "";
    if (Array.from(leadPart).length >= 10 && !/(?:및|와|과|의|에|로|을|를|vs)$/i.test(leadPart)) {
      nextHeadline = leadPart;
    }
  }

  return { headline: nextHeadline, unitIssues: finalIssues };
}

/**
 * POST /api/broker/studio/ai-edition
 *
 * 원클릭 단일 통합 뉴스룸 생성 엔드포인트 (S-C1):
 * 기존 2단계(ai-news-cluster + ai-draft, 호당 5~18회 LLM 호출)를 대체할 수 있는
 * 단일 Holistic Desk + EventDossier + Fail-Closed 저작권 + L0 14규칙 + 최대 1회 Pinpoint 교정 엔진.
 */
export async function POST(req: NextRequest) {
  const auth = await requireBroker(req);
  if (auth.error || !auth.user) {
    return auth.error ?? NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }

  const quotaErr = await enforceBrokerAiQuota(req, auth.user.id, "studio_ai_edition");
  if (quotaErr) return quotaErr;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ error: "잘못된 요청 형식입니다." }, { status: 400 });
  }

  const parsed = aiEditionRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "요청 파라미터를 확인해 주세요.", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const input = parsed.data;
  const requestedRegionsRaw = Array.isArray(input.preferredRegions)
    ? input.preferredRegions.map((s) => String(s || "").trim()).filter(Boolean)
    : [];
  const isGenericDefaultRegions =
    requestedRegionsRaw.length === 0 ||
    (requestedRegionsRaw.length === DEFAULT_PREFERRED_REGIONS.length &&
      DEFAULT_PREFERRED_REGIONS.every((r) => requestedRegionsRaw.includes(r)));
  let preferredRegions = normalizePreferredRegions(input.preferredRegions);
  const preferredChannels = normalizePreferredChannels(input.preferredChannels);
  const issueDate = input.issueDate || todayKst();
  const monthLabel =
    input.monthLabel ||
    `${Number(issueDate.slice(5, 7)) || new Date().getMonth() + 1}월`;

  const supabase = createServiceClient();

  try {
    if (isGenericDefaultRegions) {
      const { data: bpRow } = await supabase
        .from("broker_profiles")
        .select("office_address")
        .eq("user_id", auth.user.id)
        .maybeSingle();
      const inferred = inferPreferredRegionsFromOfficeAddress(
        (bpRow as { office_address?: string | null } | null)?.office_address,
      );
      if (inferred && inferred.length > 0) {
        preferredRegions = normalizePreferredRegions(inferred);
      }
    }
    const [recentClusters, styleProfile, cadenceDigest] = await Promise.all([
      loadBrokerRecentEventClusterIds(supabase, [auth.user.id], 3),
      loadBrokerStyleProfile(supabase, auth.user.id).catch(() => null),
      loadCadenceDigestContext({
        cadence: input.cadence,
        preferredRegions,
      }),
    ]);

    const effectiveToneStance =
      input.toneStance ??
      (styleProfile?.preferredToneStance === "positive" ||
      styleProfile?.preferredToneStance === "neutral" ||
      styleProfile?.preferredToneStance === "negative"
        ? styleProfile.preferredToneStance
        : "neutral");
    const effectiveVoicePreset =
      input.voicePreset ??
      (styleProfile?.preferredVoicePreset === "calm_advisor" ||
      styleProfile?.preferredVoicePreset === "field_broker" ||
      styleProfile?.preferredVoicePreset === "yield_focused"
        ? styleProfile.preferredVoicePreset
        : "calm_advisor");

    // v10 Layer C: 사전 검증('verified') 공용 마스터 앙상블 우선 조합 (LLM 0회, <1초)
    if (isV10EnsembleAssembleEnabled()) {
      const v10Cadence = normalizeV10Cadence(input.cadence);
      const regionKey = normalizeV10EnsembleRegionKey(preferredRegions);
      const preferredPeriodKey = resolvePeriodKeyForCadence(v10Cadence);
      const ensemble = await loadVerifiedMasterEnsemble(supabase, {
        cadence: v10Cadence,
        regionKey,
        audienceRole: input.audienceRole,
        toneStance: effectiveToneStance,
        preferredPeriodKey,
        strictPeriod: true,
        strictRegion: true,
      });
      if (!ensemble) {
        const available = await listVerifiedEnsembleCombos(supabase, {
          cadence: v10Cadence,
          regionKey,
          periodKey: preferredPeriodKey,
        });
        const alternatives = rankAlternativeEnsembleCombos(
          { audienceRole: input.audienceRole, toneStance: effectiveToneStance },
          available,
        );
        return NextResponse.json({
          ok: true,
          assembled: false,
          reason: "NO_VERIFIED_ENSEMBLE",
          regionKey,
          cadence: v10Cadence,
          periodKey: preferredPeriodKey,
          requested: { audienceRole: input.audienceRole, toneStance: effectiveToneStance },
          alternatives,
        });
      }
      const secondaryRegionKey =
        preferredRegions.length >= 2 && v10Cadence !== "daily"
          ? normalizeV10EnsembleRegionKey(preferredRegions.slice(1))
          : null;
      const shouldLoadSecondary = Boolean(
        secondaryRegionKey &&
          secondaryRegionKey !== regionKey &&
          secondaryRegionKey !== "west_gyeonggi",
      );
      const isV115 = isV115MasterEnsemble(ensemble);
      const [atomPool, secondaryEnsemble, pendingDeals] = await Promise.all([
        isV115
          ? Promise.resolve([])
          : loadVerifiedIssueAtoms(supabase, {
              cadence: v10Cadence,
              periodKey: ensemble.periodKey,
              limit: 60,
              strictPeriod: true,
            }),
        shouldLoadSecondary && secondaryRegionKey
          ? loadVerifiedMasterEnsemble(supabase, {
              cadence: v10Cadence,
              regionKey: secondaryRegionKey,
              audienceRole: input.audienceRole,
              toneStance: effectiveToneStance,
              preferredPeriodKey: ensemble.periodKey,
              strictPeriod: true,
              strictRegion: true,
            }).catch(() => null)
          : Promise.resolve(null),
        input.audienceRole !== "owner"
          ? loadPendingBridgeDealsForBroker(supabase, {
              userId: auth.user.id,
              audienceRole: input.audienceRole,
              maxDeals: 2,
            })
          : Promise.resolve([]),
      ]);
      const assembled = assembleBrokerEditionFromEnsemble({
        ensemble,
        atomPool,
        preferredRegions,
        preferredChannels,
        voicePreset: effectiveVoicePreset,
        isXlarge: input.isXlarge,
        secondaryGroundingContext: secondaryEnsemble?.groundingContext,
        secondaryUnitIssuesSnapshot: secondaryEnsemble?.unitIssuesSnapshot,
        styleProfile,
        recentEventClusterIds: Array.from(
          new Set([...(input.excludeEventClusterIds ?? []), ...recentClusters]),
        ),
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
      const sanitizedV10 = sanitizeAssembledNewsletterOutput({
        headline: assembled.headline,
        unitIssues: assembled.unitIssues,
        preferredRegions,
      });
      const reviewResult = evaluateNewEditionApprovalContract({
        cadence: v10Cadence,
        headline: sanitizedV10.headline,
        briefingLines: assembled.briefingBody
          .split(/\r?\n/)
          .map((l) => l.replace(/^[•\-\s]+/, "").trim())
          .filter(Boolean),
        unitIssues: sanitizedV10.unitIssues.map((u) => ({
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
      return NextResponse.json({
        ok: true,
        assembled: true,
        resolvedIssueDate: /^\d{4}-\d{2}-\d{2}$/.test(ensemble.periodKey)
          ? ensemble.periodKey
          : todayKst(),
        appliedPreferredRegions: preferredRegions,
        headline: sanitizedV10.headline,
        alternativeHeadlines: assembled.alternativeHeadlines,
        briefingBody: assembled.briefingBody,
        unitIssues: sanitizedV10.unitIssues,
        monthlyCharts: assembled.monthlyCharts,
        suggestedDeals,
        l0P0Count: 0,
        l0ViolationCount: 0,
        verbatimCleanedCount: 0,
        usedHolisticDesk: false,
        model: "v10-master-ensemble",
        tokens: 0,
        isMock: false,
        v10Meta: assembled.meta,
        reviewResult,
      });
    }

    const excludeEventClusterIds = Array.from(
      new Set([...(input.excludeEventClusterIds ?? []), ...recentClusters]),
    );

    const sourcePool = await loadStratifiedExternalNewsPool({
      cadence: input.cadence,
      preferredRegions,
      preferredChannels,
      excludeEventClusterIds,
      includePublicDataStories: true,
      audienceRole: input.audienceRole,
      limit: 60,
    });

    const styleGuidelines =
      styleProfile?.avoidPhrases && styleProfile.avoidPhrases.length > 0
        ? `회피 문구(사용 금지): ${styleProfile.avoidPhrases.join(", ")}`
        : undefined;

    // 주기 격리: 월간호가 아니면 월간 차트 요약을 차단
    const safeMonthlyChartSummary =
      input.cadence === "monthly" ? input.monthlyStatsSummary : undefined;

    const result = await runUnifiedNewsroomEdition({
      cadence: input.cadence,
      monthLabel,
      issueDate,
      audienceRole: input.audienceRole,
      toneStance: effectiveToneStance,
      voicePreset: effectiveVoicePreset,
      preferredRegions,
      preferredChannels,
      sourcePool,
      excludeEventClusterIds,
      monthlyChartSummary: safeMonthlyChartSummary,
      isLowSampleMonthlyTx: input.cadence === "monthly" ? input.isLowSampleMonthlyTx : false,
      cadenceDigestSummary: cadenceDigest.summaryLines.join("\n") || undefined,
      brokerStyleGuidelines: styleGuidelines,
      usedHeadlines: input.usedHeadlines,
      isXlarge: input.isXlarge,
    });

    const sanitizedUnified = sanitizeAssembledNewsletterOutput({
      headline: result.headline,
      unitIssues: result.unitIssues,
      preferredRegions,
    });
    return NextResponse.json({
      resolvedIssueDate: issueDate,
      appliedPreferredRegions: preferredRegions,
      headline: sanitizedUnified.headline,
      briefingBody: result.briefingBody,
      unitIssues: sanitizedUnified.unitIssues,
      l0P0Count: result.l0P0Count,
      l0ViolationCount: result.l0Violations.length,
      verbatimCleanedCount: result.verbatimCleanedCount,
      usedHolisticDesk: result.usedHolisticDesk,
      model: result.model,
      tokens: result.tokens,
      isMock: result.isMock,
    });
  } catch (err) {
    if (isLLMMockNotAllowedError(err)) {
      return NextResponse.json({ error: AI_SERVER_UNAVAILABLE_KO }, { status: 503 });
    }
    log.error("[api/broker/studio/ai-edition] Unified generation failed:", err);
    return toApiError(err);
  }
}
