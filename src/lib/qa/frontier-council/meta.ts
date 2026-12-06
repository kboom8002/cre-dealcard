/**
 * @file src/lib/qa/frontier-council/meta.ts
 * @description Stage 3 Human-Truth Meta-Calibration & `$0` Immunity Stub Distiller (`council-meta`).
 *   1) Evaluates each non-disqualified provider across 8 CRE ground-truth sources (`Precision`, `Recall`, `F1`, `soloValidHits`).
 *   2) Applies Small-N cell lock (`n < 5` -> `PRIOR_LOCKED`) AND global Small-N regime (`truth < 20` -> `PROPOSE_ONLY`)
 *      with bounded damped EMA (`alpha = 0.20`, `[0.50, 1.50]`).
 *   3) Generates surface/axis-routed deterministic `$0` immunity pair stubs (`IMMUNITY_PAIR_*`).
 */

import { UX_PPGT_AXES, type UxPpgtAxisId } from '../broker-ux-ppgt-loop';
import { canonicalizeJson, computeDeterministicSha256Hex } from '../p-score-ssot';
import type { QaFlywheelActivityEvent } from '../redpen-flywheel-analyzer';
import { collectHumanCouncilSignals } from './human-signals';
import {
  FRONTIER_COUNCIL_WEIGHTS,
  type CompactCouncilVerdict,
  type CouncilConsensusCluster,
  type FrontierCouncilReport,
  type FrontierCouncilWeightsSpecV1,
} from './types';
import { FRONTIER_PROVIDERS, type FrontierProvider } from './vocab';

export interface GroundTruthIssue {
  id: string;
  surfaceKey: string;
  targetAxisId: UxPpgtAxisId;
  sourceKind:
    | 'human_pin'
    | 'step_fail'
    | 'ops_anomaly'
    | 'flywheel'
    | 'visual_diff'
    | 'fact_oracle'
    | 'verified_audit_261204'
    | 'hitl_approved';
  labelKo: string;
}

export const VERIFIED_AUDIT_261204_TRUTH: readonly GroundTruthIssue[] = [
  {
    id: 'AUDIT-261204-PPTX-02',
    surfaceKey: 'im:income:A02',
    targetAxisId: 'C2_artifact_shareability',
    sourceKind: 'verified_audit_261204',
    labelKo: '천단위 쉼표 수치 하이라이트 분리 보존 (PPTX-02)',
  },
  {
    id: 'AUDIT-261204-PPTX-03',
    surfaceKey: 'im:income:A06',
    targetAxisId: 'U2_visual_ergonomics',
    sourceKind: 'verified_audit_261204',
    labelKo: '도보권 지도 오버레이 Sharp CJK SVG 깨짐 방지 (PPTX-03)',
  },
  {
    id: 'AUDIT-261204-PPTX-04',
    surfaceKey: 'im:income:A06',
    targetAxisId: 'C1_provenance_honesty',
    sourceKind: 'verified_audit_261204',
    labelKo: '1km 이내 도보 역세권 및 상권 POI 정합성 (PPTX-04)',
  },
  {
    id: 'AUDIT-261204-UX-03',
    surfaceKey: '/broker/w/im',
    targetAxisId: 'U3_flow_resilience',
    sourceKind: 'verified_audit_261204',
    labelKo: '자동저장 keepalive 용량 상한 및 포커스 폭주 방어 (UX-03·05)',
  },
  {
    id: 'AUDIT-261204-UX-01',
    surfaceKey: 'nl:monthly:briefing',
    targetAxisId: 'C2_artifact_shareability',
    sourceKind: 'verified_audit_261204',
    labelKo: '검수 키트 목차 동기화 및 정본 미러 일관성 (UX-01)',
  },
  {
    id: 'AUDIT-261204-ERR-53FE',
    surfaceKey: '/im-lite/[seed]',
    targetAxisId: 'U3_flow_resilience',
    sourceKind: 'verified_audit_261204',
    labelKo: '공개 IM 사진 URL 루프백·외부 호스트 안전 정규화 (ERR-53FE)',
  },
] as const;

export function buildCouncilTruthSet(params: {
  events?: readonly QaFlywheelActivityEvent[];
  cohort?: string;
  visualChangedSurfaceKeys?: readonly string[];
  factOracleFailSurfaceKeys?: readonly string[];
  includeVerifiedAudit261204?: boolean;
  extraTruth?: readonly GroundTruthIssue[];
}): GroundTruthIssue[] {
  const out: GroundTruthIssue[] = [];
  const seenKeys = new Set<string>();
  const rejectedAgendaIds = new Set<string>();
  const approvedAgendaIds = new Set<string>();

  const pushUnique = (item: GroundTruthIssue) => {
    const key = `${item.surfaceKey}::${item.targetAxisId}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    out.push(item);
  };

  const events = params.events ?? [];
  for (const ev of events) {
    if (ev?.event_type === 'qa_hitl_arbiter_decision' && ev.metadata && typeof ev.metadata === 'object') {
      const m = ev.metadata as Record<string, unknown>;
      const aid = typeof m.agendaId === 'string' ? m.agendaId : '';
      if (m.choice === 'HOLD_DEFERRED') rejectedAgendaIds.add(aid);
      else if (m.choice === 'APPROVED_OPTION_A' || m.choice === 'APPROVED_OPTION_B') {
        approvedAgendaIds.add(aid);
      }
    }
  }

  const signalMap = collectHumanCouncilSignals(events, { cohort: params.cohort });
  for (const bucket of signalMap.values()) {
    if (bucket.pinCount > 0) {
      pushUnique({
        id: `PIN-${bucket.surfaceKey}-${bucket.axis}`,
        surfaceKey: bucket.surfaceKey,
        targetAxisId: bucket.axis,
        sourceKind: 'human_pin',
        labelKo: bucket.sampleNotes[0] || `${bucket.surfaceKey} 현장 핀 제보`,
      });
    } else if (bucket.stepFailCount >= 2 && bucket.distinctSessionKeys.size >= 2) {
      pushUnique({
        id: `STEP-${bucket.surfaceKey}-${bucket.axis}`,
        surfaceKey: bucket.surfaceKey,
        targetAxisId: bucket.axis,
        sourceKind: 'step_fail',
        labelKo: `${bucket.surfaceKey} 다세션 단계 실패`,
      });
    } else if (bucket.opsErrorSessions >= 2) {
      pushUnique({
        id: `OPS-${bucket.surfaceKey}-${bucket.axis}`,
        surfaceKey: bucket.surfaceKey,
        targetAxisId: bucket.axis,
        sourceKind: 'ops_anomaly',
        labelKo: `${bucket.surfaceKey} 반복 런타임 오류`,
      });
    } else if (bucket.flywheelPromoted) {
      pushUnique({
        id: `FLY-${bucket.surfaceKey}-${bucket.axis}`,
        surfaceKey: bucket.surfaceKey,
        targetAxisId: bucket.axis,
        sourceKind: 'flywheel',
        labelKo: `${bucket.surfaceKey} 반복 교정 플라이휠`,
      });
    }
  }

  for (const sk of params.visualChangedSurfaceKeys ?? []) {
    pushUnique({
      id: `VIS-${sk}`,
      surfaceKey: sk,
      targetAxisId: 'C2_artifact_shareability',
      sourceKind: 'visual_diff',
      labelKo: `${sk} 미승인 시각 회귀(CHANGED)`,
    });
  }
  for (const sk of params.factOracleFailSurfaceKeys ?? []) {
    pushUnique({
      id: `FACT-${sk}`,
      surfaceKey: sk,
      targetAxisId: 'C1_provenance_honesty',
      sourceKind: 'fact_oracle',
      labelKo: `${sk} 오라클 제품 결함 FAIL`,
    });
  }

  // Approved council HITL decisions count as verified truth (unless later held)
  for (const ev of events) {
    if (ev?.event_type === 'qa_council_verdict' && ev.metadata && typeof ev.metadata === 'object') {
      const v = ev.metadata as Partial<CompactCouncilVerdict>;
      for (const c of v.consensusClusters ?? []) {
        const councilAid = `EVO-COUNCIL-${c.clusterId.replace(/^COUNCIL-/, '')}`.slice(0, 78);
        if (approvedAgendaIds.has(councilAid) && !rejectedAgendaIds.has(councilAid)) {
          pushUnique({
            id: `HITL-${c.clusterId}`,
            surfaceKey: c.surfaceKey,
            targetAxisId: c.targetAxisId,
            sourceKind: 'hitl_approved',
            labelKo: c.titleKo,
          });
        }
      }
    }
  }

  if (params.includeVerifiedAudit261204 !== false) {
    for (const t of VERIFIED_AUDIT_261204_TRUTH) {
      pushUnique(t);
    }
  }

  for (const t of params.extraTruth ?? []) {
    pushUnique(t);
  }

  return out;
}

export interface ProviderAxisMetaMetric {
  provider: FrontierProvider;
  axisId: UxPpgtAxisId;
  predictedCount: number;
  matchedCount: number;
  soloValidHits: number;
  precision: number | null;
  humanRecall: number | null;
  f1Score: number | null;
}

export interface ProviderSummaryMetric {
  provider: FrontierProvider;
  totalPredicted: number;
  matchedTruePositives: number;
  soloValidHits: number;
  precision: number | null;
  humanRecall: number | null;
  f1Score: number | null;
}

export interface CouncilMetaEvaluation {
  generatedAtIso: string;
  groundTruthCount: number;
  truthKeys: string[];
  byProvider: Record<FrontierProvider, ProviderSummaryMetric>;
  byProviderAxis: ProviderAxisMetaMetric[];
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function computeF1(p: number | null, r: number | null): number | null {
  if (p === null || r === null) return null;
  if (p + r === 0) return 0;
  return round3((2 * p * r) / (p + r));
}

export function evaluateCouncilAgainstHumanTruth(input: {
  reports?: readonly FrontierCouncilReport[];
  verdicts?: readonly CompactCouncilVerdict[];
  truth: readonly GroundTruthIssue[];
  nowIso?: string;
}): CouncilMetaEvaluation {
  const generatedAtIso = input.nowIso ?? new Date().toISOString();
  const truthSet = new Set<string>();
  const truthByAxis = new Map<UxPpgtAxisId, Set<string>>();
  for (const ax of UX_PPGT_AXES) truthByAxis.set(ax, new Set());

  for (const t of input.truth) {
    const key = `${t.surfaceKey}::${t.targetAxisId}`;
    truthSet.add(key);
    truthByAxis.get(t.targetAxisId)?.add(key);
  }

  // Collect grounded `surfaceKey::axis` predictions per non-disqualified provider
  const predsByProv = new Map<FrontierProvider, Set<string>>();
  for (const p of FRONTIER_PROVIDERS) predsByProv.set(p, new Set());

  for (const rep of input.reports ?? []) {
    for (const prov of FRONTIER_PROVIDERS) {
      const st = rep.providers[prov];
      if (!st || !st.parseOk || st.role === 'sycophantic_disqualified') {
        continue; // Disqualified models strictly excluded (`CC-03`)
      }
      const pSet = predsByProv.get(prov)!;
      // Derive surfaceKey from report clusters or finding normalization
      for (const c of [...rep.consensusClusters, ...rep.minorityObservations]) {
        if (c.agreeingProviders.includes(prov)) {
          pSet.add(`${c.surfaceKey}::${c.targetAxisId}`);
        }
      }
      // Also include builder_advisory or critic grounded findings via provider status
      for (const f of st.groundedFindings) {
        // Reconstruct surfaceKey via matching cluster or direct key
        const sk =
          f.surfaceKind === 'im_slide' && f.artifactRef?.posture && f.artifactRef?.archetype
            ? `im:${f.artifactRef.posture}:${f.artifactRef.archetype}`
            : f.surfaceKind === 'newsletter' && f.artifactRef?.edition && f.artifactRef?.section
              ? `nl:${f.artifactRef.edition}:${f.artifactRef.section}`
              : f.routePath
                ? f.routePath.startsWith('/dc/')
                  ? '/dc/[seed]'
                  : f.routePath.startsWith('/im-lite/')
                    ? '/im-lite/[seed]'
                    : f.routePath.split('#')[0]
                : null;
        if (sk) pSet.add(`${sk}::${f.targetAxisId}`);
      }
    }
  }

  for (const v of input.verdicts ?? []) {
    const disq = new Set(v.disqualifiedProviders ?? []);
    if (v.providerGroundedPairs) {
      for (const prov of FRONTIER_PROVIDERS) {
        if (disq.has(prov)) continue;
        for (const pair of v.providerGroundedPairs[prov] ?? []) {
          predsByProv.get(prov)!.add(pair);
        }
      }
    } else {
      for (const c of v.consensusClusters ?? []) {
        for (const prov of c.agreeingProviders) {
          if (!disq.has(prov)) {
            predsByProv.get(prov)!.add(`${c.surfaceKey}::${c.targetAxisId}`);
          }
        }
      }
    }
  }

  // Count how many providers hit each truth key to detect soloValidHits
  const hitProvidersByKey = new Map<string, FrontierProvider[]>();
  for (const key of truthSet) {
    const hitters = FRONTIER_PROVIDERS.filter((p) => predsByProv.get(p)!.has(key));
    hitProvidersByKey.set(key, hitters);
  }

  const byProvider = {} as Record<FrontierProvider, ProviderSummaryMetric>;
  const byProviderAxis: ProviderAxisMetaMetric[] = [];

  for (const prov of FRONTIER_PROVIDERS) {
    const pSet = predsByProv.get(prov)!;
    const matchedKeys = [...pSet].filter((k) => truthSet.has(k));
    const soloKeys = matchedKeys.filter((k) => (hitProvidersByKey.get(k)?.length ?? 0) === 1);

    const precision = pSet.size > 0 ? round3(matchedKeys.length / pSet.size) : null;
    const humanRecall = truthSet.size > 0 ? round3(matchedKeys.length / truthSet.size) : null;

    byProvider[prov] = {
      provider: prov,
      totalPredicted: pSet.size,
      matchedTruePositives: matchedKeys.length,
      soloValidHits: soloKeys.length,
      precision,
      humanRecall,
      f1Score: computeF1(precision, humanRecall),
    };

    for (const ax of UX_PPGT_AXES) {
      const axPreds = [...pSet].filter((k) => k.endsWith(`::${ax}`));
      const axTruth = truthByAxis.get(ax)!;
      const axMatched = axPreds.filter((k) => axTruth.has(k));
      const axSolo = axMatched.filter((k) => (hitProvidersByKey.get(k)?.length ?? 0) === 1);

      const axP = axPreds.length > 0 ? round3(axMatched.length / axPreds.length) : null;
      const axR = axTruth.size > 0 ? round3(axMatched.length / axTruth.size) : null;

      byProviderAxis.push({
        provider: prov,
        axisId: ax,
        predictedCount: axPreds.length,
        matchedCount: axMatched.length,
        soloValidHits: axSolo.length,
        precision: axP,
        humanRecall: axR,
        f1Score: computeF1(axP, axR),
      });
    }
  }

  return {
    generatedAtIso,
    groundTruthCount: truthSet.size,
    truthKeys: [...truthSet],
    byProvider,
    byProviderAxis,
  };
}

export interface WeightUpdateResult {
  mode: 'PROPOSE_ONLY' | 'APPLICABLE';
  nextSpec: FrontierCouncilWeightsSpecV1;
  changedCells: Array<{
    provider: FrontierProvider;
    axisId: UxPpgtAxisId;
    before: number;
    after: number;
    matchedCount: number;
    f1Score: number;
  }>;
  priorLockedCells: number;
  summaryMd: string;
}

export function updateCouncilWeightsBounded(
  currentSpec: FrontierCouncilWeightsSpecV1 = FRONTIER_COUNCIL_WEIGHTS,
  evaluation: CouncilMetaEvaluation,
  rationaleNote = 'Stage 3 bounded EMA calibration',
): WeightUpdateResult {
  const { minWeight, maxWeight, emaAlpha, minMatchedObservations, globalMinMatchedTruth } =
    currentSpec.bounds;

  const mode: 'PROPOSE_ONLY' | 'APPLICABLE' =
    evaluation.groundTruthCount >= globalMinMatchedTruth ? 'APPLICABLE' : 'PROPOSE_ONLY';

  const nextActive = JSON.parse(
    JSON.stringify(currentSpec.activeWeights),
  ) as FrontierCouncilWeightsSpecV1['activeWeights'];
  const changedCells: WeightUpdateResult['changedCells'] = [];
  let priorLockedCells = 0;

  for (const cell of evaluation.byProviderAxis) {
    if (cell.matchedCount < minMatchedObservations || cell.f1Score === null) {
      priorLockedCells += 1;
      continue;
    }
    const cur = currentSpec.activeWeights[cell.provider][cell.axisId];
    const target = minWeight + cell.f1Score * (maxWeight - minWeight);
    const blended = (1 - emaAlpha) * cur + emaAlpha * target;
    const clamped = round2(Math.min(maxWeight, Math.max(minWeight, blended)));
    if (clamped !== cur) {
      nextActive[cell.provider][cell.axisId] = clamped;
      changedCells.push({
        provider: cell.provider,
        axisId: cell.axisId,
        before: cur,
        after: clamped,
        matchedCount: cell.matchedCount,
        f1Score: cell.f1Score,
      });
    }
  }

  const prevSha = computeDeterministicSha256Hex(canonicalizeJson(currentSpec));
  const totalMatched = FRONTIER_PROVIDERS.reduce(
    (s, p) => s + evaluation.byProvider[p].matchedTruePositives,
    0,
  );

  const nextLog =
    changedCells.length > 0
      ? [
          ...currentSpec.calibrationLog,
          {
            updatedAtIso: evaluation.generatedAtIso,
            previousSha256: prevSha,
            matchedObservations: totalMatched,
            rationaleNote,
          },
        ]
      : [...currentSpec.calibrationLog];

  const nextSpec: FrontierCouncilWeightsSpecV1 = {
    ...currentSpec,
    priorWeights: JSON.parse(JSON.stringify(currentSpec.priorWeights)),
    activeWeights: nextActive,
    calibrationLog: nextLog,
  };

  const mdLines = [
    `## Stage 3 메타 보정 요약 (${mode === 'PROPOSE_ONLY' ? `PROPOSE_ONLY · 진실 ${evaluation.groundTruthCount}/${globalMinMatchedTruth}건 미만` : 'APPLICABLE'})`,
    '',
    `| 모델 | Grounded 예측 | 인간 진실 일치 | 단독 발굴 | Precision | Human Recall | F1 |`,
    `|:---|---:|---:|---:|---:|---:|---:|`,
    ...FRONTIER_PROVIDERS.map((p) => {
      const m = evaluation.byProvider[p];
      return `| ${p} | ${m.totalPredicted} | ${m.matchedTruePositives} | ${m.soloValidHits} | ${m.precision ?? '-'} | ${m.humanRecall ?? '-'} | ${m.f1Score ?? '-'} |`;
    }),
    '',
    `- 소표본 잠금 셀(\`PRIOR_LOCKED\`, n < ${minMatchedObservations}): \`${priorLockedCells} / 18\``,
    `- 보정 제안 셀: \`${changedCells.length}\`건`,
  ];

  return {
    mode,
    nextSpec,
    changedCells,
    priorLockedCells,
    summaryMd: mdLines.join('\n'),
  };
}

export function buildCouncilImmunityStub(cluster: CouncilConsensusCluster): string {
  const safeId = cluster.clusterId.replace(/[^A-Za-z0-9_]/g, '_');
  const anchor = (cluster.anchoredSelectors[0] || 'surface-anchor').replace(/'/g, "\\'");
  const quote = (cluster.spanQuotes[0] || cluster.titleKo.slice(0, 28)).replace(/'/g, "\\'");

  let targetSuiteComment = 'src/lib/qa/broker-ux-ppgt-loop.ts (R1_V21 프로브 쌍)';
  if (cluster.surfaceKind === 'im_slide') {
    targetSuiteComment =
      cluster.targetAxisId === 'C1_provenance_honesty'
        ? 'src/tests/golden/fact-oracle.test.ts (가상 픽스처 한정 · Rule 74 정답 키 약화 금지)'
        : 'src/domain/building/mobile-im/__tests__/l4-output-assertions-d34.test.ts (슬라이드 단언 쌍)';
  } else if (cluster.surfaceKind === 'newsletter') {
    targetSuiteComment = 'src/tests/golden/newsletter-rca-immunization.test.ts (뉴스레터 회귀 쌍)';
  } else if (cluster.targetAxisId === 'C3_safe_domain_fit') {
    targetSuiteComment = 'src/tests/e2e/p0-pii-persona-scrub.test.ts (블라인드 needle 방어 쌍)';
  } else if (cluster.targetAxisId === 'C1_provenance_honesty') {
    targetSuiteComment = 'src/lib/qa/ux-writing-and-content-oracle.ts (금지·회피 어휘 쌍)';
  }

  const negPatch =
    cluster.targetAxisId === 'U2_visual_ergonomics'
      ? `horizontalOverflowPx: 24, clippedButtonsCount: 1`
      : cluster.targetAxisId === 'U3_flow_resilience'
        ? `hasClearReturnOrNavPath: false, consoleErrorCount: 1`
        : cluster.targetAxisId === 'C3_safe_domain_fit'
          ? `boundaryViolationCount: 1, safetyReassuranceVisible: false`
          : `poisonTokenCount: 1, hasHonestProvenanceOrSaveSignal: false`;

  return [
    `// [$0 영구 면역 증류 스텁] ${cluster.clusterId} — ${cluster.titleKo}`,
    `// 표면: ${cluster.surfaceKey} | 축: ${cluster.targetAxisId} | 근본원인: ${cluster.rootCause}`,
    `// 권장 박제 스위트: ${targetSuiteComment}`,
    `export const IMMUNITY_PAIR_${safeId} = {`,
    `  surfaceKey: '${cluster.surfaceKey}',`,
    `  anchor: '${anchor}',`,
    `  positive: {`,
    `    expectedSpan: '${quote}',`,
    `    horizontalOverflowPx: 0,`,
    `    clippedButtonsCount: 0,`,
    `    boundaryViolationCount: 0,`,
    `    poisonTokenCount: 0,`,
    `    hasClearReturnOrNavPath: true,`,
    `    safetyReassuranceVisible: true,`,
    `    hasHonestProvenanceOrSaveSignal: true,`,
    `  },`,
    `  negative: {`,
    `    regressedAnchor: '${anchor}',`,
    `    ${negPatch},`,
    `  },`,
    `} as const;`,
  ].join('\n');
}
