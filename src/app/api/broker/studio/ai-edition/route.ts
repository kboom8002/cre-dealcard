import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireBroker } from "@/lib/auth-guard";
import { enforceBrokerAiQuota, AI_SERVER_UNAVAILABLE_KO, isLLMMockNotAllowedError } from "@/lib/ai-quota-guard";
import { createServiceClient } from "@/lib/supabase/service";
import {
  normalizePreferredChannels,
  normalizePreferredRegions,
} from "@/domain/magazine/broker-preferences";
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
import { createModuleLogger } from "@/lib/logger";
import { toApiError } from "@/lib/api-error";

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
  const preferredRegions = normalizePreferredRegions(input.preferredRegions);
  const preferredChannels = normalizePreferredChannels(input.preferredChannels);
  const issueDate = input.issueDate || todayKst();
  const monthLabel =
    input.monthLabel ||
    `${Number(issueDate.slice(5, 7)) || new Date().getMonth() + 1}월`;

  const supabase = createServiceClient();

  try {
    const [recentClusters, styleProfile, cadenceDigest] = await Promise.all([
      loadBrokerRecentEventClusterIds(supabase, [auth.user.id], 3),
      loadBrokerStyleProfile(supabase, auth.user.id).catch(() => null),
      loadCadenceDigestContext({
        cadence: input.cadence,
        preferredRegions,
      }),
    ]);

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

    return NextResponse.json({
      headline: result.headline,
      briefingBody: result.briefingBody,
      unitIssues: result.unitIssues,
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
