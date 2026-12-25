/**
 * scripts/qa/newsletter-golden-rehearsal-g1.ts
 *
 * 상용화 UAT 사전 리허설 G1(스테이징 DB 조립 · 미검증 조합 정책 · 승인 계약 검증).
 * - 외부 발송 0건(outboundCustomerMessagesSent = 0)으로 읽기 전용 검증을 수행한다.
 * - 실행: $env:NODE_PATH="c:\Users\User\cre-dealcard\node_modules"; npx tsx --tsconfig tsconfig.json -r dotenv/config scripts/qa/newsletter-golden-rehearsal-g1.ts dotenv_config_path=.env.local
 */
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { createClient } from "@supabase/supabase-js";
import { evaluateNewEditionApprovalContract } from "@/domain/magazine/r22-contracts";
import {
  listVerifiedEnsembleCombos,
  loadVerifiedIssueAtoms,
  loadVerifiedMasterEnsemble,
} from "@/domain/magazine/v10-ensemble-repository";
import { rankAlternativeEnsembleCombos } from "@/domain/magazine/v10-alternative-combos";
import { assembleBrokerEditionFromEnsemble } from "@/domain/magazine/v10-realtime-assembler";
import {
  toPreferredRegionLabelsForV10Key,
  type V10AudienceRole,
  type V10EnsembleCadence,
  type V10EnsembleRegionKey,
  type V10ToneStance,
} from "@/domain/magazine/v10-ensemble-types";

const PERIODS: Readonly<Record<"daily" | "weekly" | "monthly", string>> = {
  daily: "2026-12-18",
  weekly: "W51-2026",
  monthly: "2026-11",
};

const WAVE1_REGIONS: readonly V10EnsembleRegionKey[] = [
  "gbd",
  "bundang",
  "mapo",
  "ybd",
  "seoul_all",
];
const WAVE2_REGIONS: readonly V10EnsembleRegionKey[] = ["songpa", "seongsu", "cbd"];
const ALL_REGIONS: readonly V10EnsembleRegionKey[] = [...WAVE1_REGIONS, ...WAVE2_REGIONS];

function percentile(sorted: readonly number[], pct: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((pct / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(3));
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local");
  }
  const supabase = createClient(url, key);
  const build = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
  const outDir = path.join(process.cwd(), "docs/credeal-phase1-r22-results/2026-12-18-golden-rehearsal-g1");
  fs.mkdirSync(outDir, { recursive: true });

  // G1-A: Live DB 권역별 verified 분포 확인
  const coverageByRegion: Record<string, { daily: number; weekly: number; monthly: number; total: number }> = {};
  for (const r of ALL_REGIONS) {
    coverageByRegion[r] = { daily: 0, weekly: 0, monthly: 0, total: 0 };
  }
  const verifiedComboKeys = new Set<string>();
  for (const cad of ["daily", "weekly", "monthly"] as const) {
    const { data, error } = await supabase
      .from("newsletter_master_ensembles")
      .select("region_key, audience_role, tone_stance")
      .eq("cadence", cad)
      .eq("period_key", PERIODS[cad])
      .eq("quality_status", "verified");
    if (error) throw new Error(`DB query error (${cad}): ${error.message}`);
    const seen = new Set<string>();
    for (const row of (data ?? []) as Array<Record<string, unknown>>) {
      const rk = String(row.region_key ?? "");
      if (!coverageByRegion[rk]) continue;
      const k = `${rk}|${row.audience_role}|${row.tone_stance}`;
      if (seen.has(k)) continue;
      seen.add(k);
      verifiedComboKeys.add(`${cad}|${k}`);
      coverageByRegion[rk][cad] += 1;
      coverageByRegion[rk].total += 1;
    }
  }

  const wave1Verified = WAVE1_REGIONS.reduce((s, r) => s + coverageByRegion[r].total, 0);
  const wave1Total = WAVE1_REGIONS.length * 18;
  const wave1CheckPass =
    coverageByRegion.gbd.total === 18 &&
    coverageByRegion.bundang.total === 18 &&
    coverageByRegion.mapo.total === 18 &&
    coverageByRegion.ybd.total === 18 &&
    coverageByRegion.seoul_all.total >= 16;

  // G1-B: Wave 1 검증본 + 원자 로드 후 100회 조립 지연 및 LLM 호출 0회 검증 (V-NL-13)
  const atomPoolByCadence = {
    daily: await loadVerifiedIssueAtoms(supabase, { cadence: "daily", periodKey: PERIODS.daily, limit: 36 }),
    weekly: await loadVerifiedIssueAtoms(supabase, { cadence: "weekly", periodKey: PERIODS.weekly, limit: 36 }),
    monthly: await loadVerifiedIssueAtoms(supabase, { cadence: "monthly", periodKey: PERIODS.monthly, limit: 36 }),
  };

  const wave1Samples: Array<{
    cadence: "daily" | "weekly" | "monthly";
    regionKey: V10EnsembleRegionKey;
    role: V10AudienceRole;
    stance: V10ToneStance;
  }> = [
    { cadence: "daily", regionKey: "gbd", role: "buyer", stance: "positive" },
    { cadence: "daily", regionKey: "bundang", role: "owner", stance: "positive" },
    { cadence: "daily", regionKey: "mapo", role: "buyer", stance: "neutral" },
    { cadence: "weekly", regionKey: "ybd", role: "owner", stance: "neutral" },
    { cadence: "weekly", regionKey: "seoul_all", role: "buyer", stance: "positive" },
    { cadence: "monthly", regionKey: "gbd", role: "buyer", stance: "negative" },
    { cadence: "monthly", regionKey: "ybd", role: "owner", stance: "neutral" },
    { cadence: "monthly", regionKey: "bundang", role: "owner", stance: "positive" },
  ];

  const loadedFixtures = [];
  for (const s of wave1Samples) {
    const ens = await loadVerifiedMasterEnsemble(supabase, {
      cadence: s.cadence,
      regionKey: s.regionKey,
      audienceRole: s.role,
      toneStance: s.stance,
      preferredPeriodKey: PERIODS[s.cadence],
      strictPeriod: true,
      strictRegion: true,
    });
    if (!ens) {
      throw new Error(`Wave 1 sample ensemble missing in DB: ${JSON.stringify(s)}`);
    }
    loadedFixtures.push({ spec: s, ens });
  }

  const latenciesMs: number[] = [];
  let maxLlmCalls = 0;
  let approvalPassCount = 0;
  const voices = ["calm_advisor", "field_broker", "yield_focused"] as const;
  for (let i = 0; i < 100; i += 1) {
    const fx = loadedFixtures[i % loadedFixtures.length];
    const t0 = performance.now();
    const assembled = assembleBrokerEditionFromEnsemble({
      ensemble: fx.ens,
      atomPool: atomPoolByCadence[fx.spec.cadence],
      preferredRegions: [...toPreferredRegionLabelsForV10Key(fx.spec.regionKey)],
      preferredChannels: ["real_estate", "commercial_trend", "economy_finance", "tax_wealth"],
      voicePreset: voices[i % voices.length],
      isXlarge: i % 5 === 0,
    });
    const dt = performance.now() - t0;
    latenciesMs.push(dt);
    maxLlmCalls = Math.max(maxLlmCalls, assembled.meta.llmCalls);
    if (i < loadedFixtures.length) {
      const rev = evaluateNewEditionApprovalContract({
        cadence: fx.spec.cadence,
        headline: assembled.headline,
        briefingLines: assembled.briefingBody.split(/\r?\n/).map((l) => l.replace(/^[•\s]+/, "").trim()).filter(Boolean),
        unitIssues: assembled.unitIssues.map((u) => ({ id: u.id, channel: u.channel, memoTone: u.memoTone, title: u.title, brief: u.brief })),
        monthlyCharts: assembled.monthlyCharts,
        isXlarge: i % 5 === 0,
        expectedRegionKey: fx.spec.regionKey,
        actualRegionKey: fx.ens.regionKey,
        expectedPeriodKey: PERIODS[fx.spec.cadence],
        actualPeriodKey: fx.ens.periodKey,
      });
      if (rev.readyForApproval) approvalPassCount += 1;
    }
  }
  const sortedLat = [...latenciesMs].sort((a, b) => a - b);
  const p50Ms = percentile(sortedLat, 50);
  const p95Ms = percentile(sortedLat, 95);
  const maxMs = percentile(sortedLat, 100);

  // G1-C: 미검증 조합 정책(옵션 3) 실DB 검증 (V-NL-08 / GR-07) — 실DB 미존재 조합 동적 탐색
  const uncoveredTests: Array<{
    cadence: "daily" | "weekly" | "monthly";
    regionKey: V10EnsembleRegionKey;
    role: V10AudienceRole;
    stance: V10ToneStance;
    periodKey: string;
    expectedSameRegionCount: number;
  }> = [];
  for (const cadence of ["daily", "weekly", "monthly"] as const) {
    for (const regionKey of ALL_REGIONS) {
      for (const role of ["buyer", "owner"] as const) {
        for (const stance of ["positive", "neutral", "negative"] as const) {
          if (!verifiedComboKeys.has(`${cadence}|${regionKey}|${role}|${stance}`)) {
            uncoveredTests.push({
              cadence,
              regionKey,
              role,
              stance,
              periodKey: PERIODS[cadence],
              expectedSameRegionCount: coverageByRegion[regionKey][cadence],
            });
          }
          if (uncoveredTests.length >= 4) break;
        }
        if (uncoveredTests.length >= 4) break;
      }
      if (uncoveredTests.length >= 4) break;
    }
    if (uncoveredTests.length >= 4) break;
  }
  if (uncoveredTests.length === 0) {
    uncoveredTests.push({
      cadence: "daily",
      regionKey: "gbd",
      role: "buyer",
      stance: "positive",
      periodKey: "2099-12-31",
      expectedSameRegionCount: 0,
    });
  }
  const option3Results = [];
  let option3AllValid = true;
  for (const uc of uncoveredTests) {
    const strictEns = await loadVerifiedMasterEnsemble(supabase, {
      cadence: uc.cadence,
      regionKey: uc.regionKey,
      audienceRole: uc.role,
      toneStance: uc.stance,
      preferredPeriodKey: uc.periodKey,
      strictPeriod: true,
      strictRegion: true,
    });
    const avail = await listVerifiedEnsembleCombos(supabase, {
      cadence: uc.cadence,
      regionKey: uc.regionKey,
      periodKey: uc.periodKey,
    });
    const alts = rankAlternativeEnsembleCombos({ audienceRole: uc.role, toneStance: uc.stance }, avail);
    const valid =
      strictEns === null &&
      avail.length === uc.expectedSameRegionCount &&
      alts.every((a) => !(a.audienceRole === uc.role && a.toneStance === uc.stance));
    if (!valid) option3AllValid = false;
    option3Results.push({
      requested: `${uc.cadence}/${uc.regionKey}/${uc.role}/${uc.stance}@${uc.periodKey}`,
      strictEnsembleNull: strictEns === null,
      availableSameRegionSamePeriodCount: avail.length,
      suggestedAlternatives: alts.map((a) => a.label),
      valid,
    });
  }

  // G1-D: 다른 권역·다른 기간 오염 시 승인 계약이 차단하는지 확인 (V-NL-06 / V-NL-08)
  const fx0 = loadedFixtures[0];
  const asm0 = assembleBrokerEditionFromEnsemble({
    ensemble: fx0.ens,
    atomPool: atomPoolByCadence.daily,
    preferredRegions: ["강남·서초"],
    preferredChannels: ["real_estate", "economy_finance", "commercial_trend"],
  });
  const regionMismatch = evaluateNewEditionApprovalContract({
    cadence: "daily",
    headline: asm0.headline,
    briefingLines: asm0.briefingBody.split(/\r?\n/).map((l) => l.replace(/^[•\s]+/, "").trim()).filter(Boolean),
    unitIssues: asm0.unitIssues.map((u) => ({ id: u.id, channel: u.channel, memoTone: u.memoTone, title: u.title, brief: u.brief })),
    expectedRegionKey: "songpa",
    actualRegionKey: fx0.ens.regionKey,
  });
  const periodMismatch = evaluateNewEditionApprovalContract({
    cadence: "daily",
    headline: asm0.headline,
    briefingLines: asm0.briefingBody.split(/\r?\n/).map((l) => l.replace(/^[•\s]+/, "").trim()).filter(Boolean),
    unitIssues: asm0.unitIssues.map((u) => ({ id: u.id, channel: u.channel, memoTone: u.memoTone, title: u.title, brief: u.brief })),
    expectedPeriodKey: "2026-12-19",
    actualPeriodKey: fx0.ens.periodKey,
  });
  const mismatchBlocksPass = !regionMismatch.readyForApproval && !periodMismatch.readyForApproval;

  const autoPass = wave1CheckPass && p95Ms < 1000 && maxLlmCalls === 0 && approvalPassCount === loadedFixtures.length && option3AllValid && mismatchBlocksPass;
  const record = {
    project: "CRE-DealCard newsletter",
    stage: "G1 스테이징 DB 조립 · 옵션3 · 승인 계약 (모의/실수신함 대기 항목은 HOLD)",
    runId: `g1-${new Date().toISOString().replace(/[:.]/g, "-")}`,
    build,
    periods: PERIODS,
    outboundCustomerMessagesSent: 0,
    overall: autoPass ? "HOLD" : "FAIL",
    holdReasons: autoPass
      ? [
          "실제 시험 수신함(Gmail·네이버·Outlook·iOS) 도착·예약·취소·수신거부 실측 (1차 Closed UAT 스테이징 권한 필요)",
          "중개인 1인 + 테스터 1인 무힌트 과업 실측 (G2/1차 Closed UAT)",
        ]
      : ["자동 리허설 항목 중 실패 존재"],
    g1aCoverage: {
      wave1Verified,
      wave1Total,
      wave1RatePct: Number(((wave1Verified / wave1Total) * 100).toFixed(1)),
      wave1CheckPass,
      byRegion: coverageByRegion,
    },
    g1bAssemblyBenchmark: {
      iterations: 100,
      p50Ms,
      p95Ms,
      maxMs,
      maxLlmCalls,
      approvalPassCount,
      sampleCount: loadedFixtures.length,
    },
    g1cOption3Policy: {
      allValid: option3AllValid,
      cases: option3Results,
    },
    g1dMismatchBlocks: {
      regionMismatchBlocked: !regionMismatch.readyForApproval,
      periodMismatchBlocked: !periodMismatch.readyForApproval,
      pass: mismatchBlocksPass,
    },
  };

  fs.writeFileSync(path.join(outDir, "g1-run-record.json"), JSON.stringify(record, null, 2), "utf8");
  console.log(JSON.stringify({
    overall: record.overall,
    build,
    wave1Verified: `${wave1Verified}/${wave1Total} (${record.g1aCoverage.wave1RatePct}%)`,
    benchmark: record.g1bAssemblyBenchmark,
    option3AllValid,
    mismatchBlocksPass,
    outboundCustomerMessagesSent: 0,
  }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
