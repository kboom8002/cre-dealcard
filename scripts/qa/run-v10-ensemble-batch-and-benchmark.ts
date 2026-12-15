/**
 * @file scripts/qa/run-v10-ensemble-batch-and-benchmark.ts
 * @description 운영 Supabase 실데이터 기반으로 v10 Layer A/B 배치(daily/weekly/monthly × seoul_all/gbd/seongsu)를 워밍하고,
 *              8개 중개인 커스터마이즈 프로필에 대해 DB 왕복 포함 1초 미만(<1000ms) 실시간 조립 성능을 실측 검증한다.
 */

import { createServiceClient } from "@/lib/supabase/service";
import { runV10EnsembleBatchPipeline } from "@/domain/magazine/v10-ensemble-batch";
import {
  loadVerifiedIssueAtoms,
  loadVerifiedMasterEnsemble,
} from "@/domain/magazine/v10-ensemble-repository";
import { assembleBrokerEditionFromEnsemble } from "@/domain/magazine/v10-realtime-assembler";
import {
  normalizeV10EnsembleRegionKey,
  resolvePeriodKeyForCadence,
  type V10AudienceRole,
  type V10EnsembleCadence,
  type V10ToneStance,
  type V10VoicePreset,
} from "@/domain/magazine/v10-ensemble-types";

async function main() {
  const supabase = createServiceClient();
  const cadences: readonly V10EnsembleCadence[] = ["daily", "weekly", "monthly"];

  console.log("=== [1/2] v10 Layer A+B 실DB 사전 배치 워밍 시작 ===");
  for (const cadence of cadences) {
    const res = await runV10EnsembleBatchPipeline(supabase, {
      cadence,
      regionKeys: ["gbd", "seongsu", "seoul_all"],
      maxAtoms: 12,
    });
    console.log(
      `[BATCH ${cadence}] period=${res.periodKey} atomsVerified=${res.atomsVerified} atomsRejected=${res.atomsRejected} ensemblesVerified=${res.ensemblesVerified} ensemblesRejected=${res.ensemblesRejected} tokens=${res.totalTokens} durationMs=${res.durationMs}`,
    );
    if (res.warnings.length > 0) {
      console.log(`  warnings (${res.warnings.length}): ${res.warnings.slice(0, 5).join(" | ")}`);
    }
  }

  console.log("\n=== [2/2] 8개 중개인 프로필 DB 조회 + Layer C 1초 실시간 조합 벤치마크 ===");
  const profiles: Array<{
    name: string;
    cadence: V10EnsembleCadence;
    preferredRegions: string[];
    preferredChannels: Array<
      "real_estate" | "economy_finance" | "tax_wealth" | "commercial_trend" | "culture_lifestyle"
    >;
    audienceRole: V10AudienceRole;
    toneStance: V10ToneStance;
    voicePreset: V10VoicePreset;
  }> = [
    {
      name: "P1-GBD-매수자-긍정-차분형",
      cadence: "daily",
      preferredRegions: ["강남·서초"],
      preferredChannels: ["real_estate", "economy_finance", "tax_wealth"],
      audienceRole: "buyer",
      toneStance: "positive",
      voicePreset: "calm_advisor",
    },
    {
      name: "P2-성수-건물주-부정-현장형",
      cadence: "daily",
      preferredRegions: ["성수·왕십리"],
      preferredChannels: ["commercial_trend", "economy_finance", "tax_wealth"],
      audienceRole: "owner",
      toneStance: "negative",
      voicePreset: "field_broker",
    },
    {
      name: "P3-여의도폴백-매수자-중립-수익형",
      cadence: "weekly",
      preferredRegions: ["여의도·영등포·당산"],
      preferredChannels: ["real_estate", "economy_finance", "tax_wealth", "commercial_trend"],
      audienceRole: "buyer",
      toneStance: "neutral",
      voicePreset: "yield_focused",
    },
    {
      name: "P4-성수-건물주-긍정-현장형",
      cadence: "weekly",
      preferredRegions: ["성수·왕십리"],
      preferredChannels: ["commercial_trend", "real_estate", "economy_finance", "tax_wealth"],
      audienceRole: "owner",
      toneStance: "positive",
      voicePreset: "field_broker",
    },
    {
      name: "P5-GBD-매수자-중립-차분형",
      cadence: "monthly",
      preferredRegions: ["강남·서초"],
      preferredChannels: ["real_estate", "economy_finance", "tax_wealth", "commercial_trend"],
      audienceRole: "buyer",
      toneStance: "neutral",
      voicePreset: "calm_advisor",
    },
    {
      name: "P6-성수-건물주-부정-수익형",
      cadence: "monthly",
      preferredRegions: ["성수·왕십리"],
      preferredChannels: ["commercial_trend", "economy_finance", "tax_wealth", "real_estate"],
      audienceRole: "owner",
      toneStance: "negative",
      voicePreset: "yield_focused",
    },
    {
      name: "P7-GBD+마포혼합-매수자-부정-차분형",
      cadence: "weekly",
      preferredRegions: ["강남·서초", "마포·홍대·합정"],
      preferredChannels: ["tax_wealth", "economy_finance", "real_estate", "culture_lifestyle"],
      audienceRole: "buyer",
      toneStance: "negative",
      voicePreset: "calm_advisor",
    },
    {
      name: "P8-분당폴백-건물주-중립-현장형",
      cadence: "monthly",
      preferredRegions: ["분당·판교·용인"],
      preferredChannels: ["real_estate", "economy_finance", "tax_wealth", "commercial_trend"],
      audienceRole: "owner",
      toneStance: "neutral",
      voicePreset: "field_broker",
    },
  ];

  let allUnder1s = true;
  let allS0Zero = true;
  for (const p of profiles) {
    const t0 = Date.now();
    const regionKey = normalizeV10EnsembleRegionKey(p.preferredRegions);
    const ensemble = await loadVerifiedMasterEnsemble(supabase, {
      cadence: p.cadence,
      regionKey,
      audienceRole: p.audienceRole,
      toneStance: p.toneStance,
      preferredPeriodKey: resolvePeriodKeyForCadence(p.cadence),
    });
    if (!ensemble) {
      console.log(`[BENCH ${p.name}] NO_VERIFIED_ENSEMBLE (region=${regionKey})`);
      allUnder1s = false;
      continue;
    }
    const atoms = await loadVerifiedIssueAtoms(supabase, {
      cadence: p.cadence,
      periodKey: ensemble.periodKey,
      limit: 30,
    });
    const assembled = assembleBrokerEditionFromEnsemble({
      ensemble,
      atomPool: atoms,
      preferredRegions: p.preferredRegions,
      preferredChannels: p.preferredChannels,
      voicePreset: p.voicePreset,
    });
    const totalDbAndAssembleMs = Date.now() - t0;
    if (totalDbAndAssembleMs >= 1000) allUnder1s = false;
    if (assembled.meta.s0Violations > 0) allS0Zero = false;

    console.log(
      `[BENCH ${p.name}] totalMs=${totalDbAndAssembleMs}ms (mem=${assembled.meta.latencyMs}ms) llmCalls=${assembled.meta.llmCalls} S0=${assembled.meta.s0Violations} issues=${assembled.unitIssues.length} usedFallback=${assembled.meta.fallbackToDefaultIssues} servedRegion=${ensemble.regionKey} | headline="${assembled.headline}"`,
    );
  }

  console.log(`\nSUMMARY: ALL_UNDER_1000MS=${allUnder1s} ALL_S0_ZERO=${allS0Zero}`);
  if (!allUnder1s || !allS0Zero) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("BENCHMARK_FATAL:", err);
  process.exit(1);
});
