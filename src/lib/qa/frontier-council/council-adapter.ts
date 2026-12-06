/**
 * @file src/lib/qa/frontier-council/council-adapter.ts
 * @description Stage 2 — 8th Signal Adapter bridging `CompactCouncilVerdict` into `self-evolving-loop.ts`.
 *   1) Existing human agenda match (`surfaceKey` + `axis`): upgrades `signalSource` to `'hybrid'`, adds `+1.15` P-Score,
 *      merges anchored selectors into `contractInterfaces`, preserves human Tier & RootCause.
 *   2) Single-session human pin match (`pinCount >= 1` + `hybridSatisfiesCoLocation`): creates `EVO-COUNCIL-HYB-*`
 *      treating independent LLM quorum + human pin as 2 co-located sources.
 *   3) Standalone LLM Council (`signalSource = 'llm_council'`): caps P-Score `<= 3.49 < P0_immediate`,
 *      locks `CONTRACT_CHOICE` to `copyOnlyScope = true` + `DEFERRED_BACKLOG` (protecting the 3 active Tier 1 slots!),
 *      and escalates `SPEC_DEFICIT` / shared blast-radius / fact-conflict items to `TIER_2_SPEC_DISCOVERY` (`valueSpecChain = null`).
 */

import { P_SCORE_SSOT, isSharedBlastRadiusFile } from '../p-score-ssot';
import type {
  EvolutionAgendaItem,
  HitlArbiterDecisionRecord,
  HitlDecisionOptionPair,
  HitlDecisionStatus,
  RootCauseGateInput,
  RootCauseGateOutput,
  ValueSpecWorkPacket,
} from '../self-evolving-loop';
import { scrubTelemetryString } from '../telemetry-scrubber';
import type { HumanCouncilSignalMap } from './human-signals';
import {
  applyHybridBoostToExistingPScore,
  computeCouncilOnlyPScore,
  computeHybridPinPScore,
} from './p-score-council';
import { inferCouncilCandidateFiles } from './surface-key';
import type {
  CompactCouncilVerdict,
  CouncilAgendaEvidence,
  CouncilConsensusCluster,
  CouncilLoopSummary,
} from './types';

export type ResolveAgendaGovernanceFn = (paramsItem: {
  agendaId: string;
  gate: RootCauseGateOutput;
  baseChain: ValueSpecWorkPacket;
  hitlOptions?: HitlDecisionOptionPair;
  specDiscoveryBriefKo?: string;
}) => {
  status: HitlDecisionStatus;
  readyForExecution: boolean;
  appliedDecision: HitlArbiterDecisionRecord | null;
  valueSpecChain: ValueSpecWorkPacket | null;
};

export interface BuildCouncilAgendasParams {
  verdict: CompactCouncilVerdict | null;
  humanSignals: HumanCouncilSignalMap;
  existingAgendas: EvolutionAgendaItem[];
  classifyRootCauseGate: (input: RootCauseGateInput) => RootCauseGateOutput;
  resolveAgendaGovernance: ResolveAgendaGovernanceFn;
  paretoPassed: boolean;
}

export interface BuildCouncilAgendasOutput {
  newAgendas: EvolutionAgendaItem[];
  mutatedAgendaIds: string[];
  summary: CouncilLoopSummary | null;
}

function buildEvidenceFromCluster(
  cluster: CouncilConsensusCluster,
  verdict: CompactCouncilVerdict,
): CouncilAgendaEvidence {
  return {
    clusterId: cluster.clusterId,
    surfaceKey: cluster.surfaceKey,
    agreeingProviders: [...cluster.agreeingProviders],
    eligibleCriticsCount: cluster.eligibleCriticsCount,
    builderExcluded: verdict.builderExcluded,
    weightedScore: cluster.weightedScore,
    anchoredSelectors: cluster.anchoredSelectors.slice(0, 6),
    spanQuotes: cluster.spanQuotes.slice(0, 4),
    suggestedFixes: cluster.providerNotes.map((n) => ({
      provider: n.provider,
      suggestedFixKo: n.suggestedFixKo,
    })),
  };
}

function resolveFailingTestTargetForCluster(cluster: CouncilConsensusCluster): string {
  if (cluster.surfaceKind === 'im_slide') {
    return cluster.targetAxisId === 'C1_provenance_honesty'
      ? 'src/tests/golden/fact-oracle.test.ts'
      : 'src/domain/building/mobile-im/__tests__/l4-output-assertions-d34.test.ts';
  }
  if (cluster.surfaceKind === 'newsletter') {
    return 'src/tests/golden/newsletter-rca-immunization.test.ts';
  }
  if (cluster.targetAxisId === 'C3_safe_domain_fit') {
    return 'src/tests/e2e/p0-pii-persona-scrub.test.ts';
  }
  return 'src/tests/qa/frontier-council-loop.test.ts';
}

function buildHitlOptionsFromCluster(cluster: CouncilConsensusCluster): HitlDecisionOptionPair {
  const firstNote = cluster.providerNotes[0];
  const secondNote = cluster.providerNotes[1] || firstNote;
  const fixA = scrubTelemetryString(firstNote?.suggestedFixKo || cluster.titleKo, 140);
  const fixB = scrubTelemetryString(
    secondNote && secondNote !== firstNote
      ? secondNote.suggestedFixKo
      : `${cluster.surfaceKey} 현행 레이아웃 유지 + 보조 안내 라벨만 최소 보강`,
    140,
  );
  return {
    questionKo: `[3대 프론티어 교차확증] ${cluster.surfaceKey} 화면의 "${scrubTelemetryString(cluster.titleKo, 80)}" 계약 선택지를 결정해 주세요.`,
    optionALabel: `안건 A · ${firstNote?.provider ?? 'council'} 제안 채택 (${fixA.slice(0, 48)})`,
    optionAGuarantee: `${cluster.surfaceKey} 경계에서 ${fixA} 기준이 일관되게 렌더링된다.`,
    optionBLabel: `안건 B · 대안/최소 카피 보강 (${fixB.slice(0, 48)})`,
    optionBGuarantee: `${cluster.surfaceKey} 경계에서 기존 동작을 유지하며 ${fixB} 안내만 병기된다.`,
  };
}

export function buildCouncilAgendas(
  params: BuildCouncilAgendasParams,
): BuildCouncilAgendasOutput {
  const { verdict } = params;
  if (!verdict) {
    return { newAgendas: [], mutatedAgendaIds: [], summary: null };
  }

  const policy = P_SCORE_SSOT.frontierCouncil;
  const newAgendas: EvolutionAgendaItem[] = [];
  const mutatedAgendaIds: string[] = [];

  let hybridUpgradedExistingCount = 0;
  let hybridNewPinAgendaCount = 0;
  let councilOnlyAgendaCount = 0;

  for (const cluster of verdict.consensusClusters.slice(0, policy.maxClustersPerVerdict)) {
    const evidence = buildEvidenceFromCluster(cluster, verdict);
    const providersTag = cluster.agreeingProviders.join('+');

    // 1) Corroborates an already-promoted human agenda on `(surfaceKey, axis)`
    const matchedExisting = params.existingAgendas.find(
      (a) => a.surfaceKey === cluster.surfaceKey && a.axis === cluster.targetAxisId,
    );

    if (matchedExisting) {
      if ((matchedExisting.signalSource ?? 'human') === 'human') {
        matchedExisting.signalSource = 'hybrid';
        matchedExisting.pScore = applyHybridBoostToExistingPScore(matchedExisting.pScore, policy);
        hybridUpgradedExistingCount += 1;
      }
      matchedExisting.councilEvidence = evidence;
      matchedExisting.evidenceSummaryKo = `${matchedExisting.evidenceSummaryKo} · [⚡ 3대 프론티어 교차확증(${providersTag})]`;
      if (matchedExisting.valueSpecChain) {
        const mergedInterfaces = new Set(matchedExisting.valueSpecChain.contractInterfaces);
        for (const anchor of evidence.anchoredSelectors) {
          const clean = scrubTelemetryString(anchor, 80);
          if (clean) mergedInterfaces.add(`anchor:${clean}`);
        }
        matchedExisting.valueSpecChain = {
          ...matchedExisting.valueSpecChain,
          contractInterfaces: [...mergedInterfaces],
        };
      }
      mutatedAgendaIds.push(matchedExisting.agendaId);
      continue;
    }

    const candidate = inferCouncilCandidateFiles(cluster.surfaceKey, cluster.targetAxisId);
    const sharedBlast = isSharedBlastRadiusFile(candidate.files);
    const rawCheckText = `${cluster.titleKo} ${cluster.providerNotes.map((n) => `${n.summaryKo} ${n.suggestedFixKo}`).join(' ')}`;

    // Determine 3-way gate respecting cluster.rootCause, unknownSurface, factConflict, and blast radius
    let gate: RootCauseGateOutput;
    if (
      cluster.rootCause === 'SPEC_DEFICIT' ||
      cluster.factConflictDetected ||
      candidate.unknownSurface
    ) {
      gate = {
        rootCauseCategory: 'SPEC_DEFICIT',
        governanceTier: 'TIER_2_SPEC_DISCOVERY',
        track: 'TRACK_C_TIER2_SPEC_DISCOVERY',
        autoSpecAllowed: false,
        sharedBlastRadius: sharedBlast,
      };
    } else if (cluster.rootCause === 'IMPL_DEFECT') {
      gate = params.classifyRootCauseGate({
        sourceKind: 'ppgt_issue',
        targetFiles: candidate.files,
        paretoNonDegraded: params.paretoPassed,
        rawSignalText: rawCheckText,
      });
    } else {
      gate = params.classifyRootCauseGate({
        sourceKind: 'council_verdict',
        targetFiles: candidate.files,
        paretoNonDegraded: params.paretoPassed,
        rawSignalText: rawCheckText,
      });
    }

    const bucketKey = `${cluster.surfaceKey}::${cluster.targetAxisId}`;
    const humanPinBucket = params.humanSignals.get(bucketKey);
    const isPinCorroborated =
      policy.hybridSatisfiesCoLocation &&
      Boolean(humanPinBucket && humanPinBucket.pinCount >= 1 && humanPinBucket.distinctSessionKeys.size >= 1);

    const shortId = cluster.clusterId.replace(/^COUNCIL-/, '');
    const agendaId = (
      isPinCorroborated ? `EVO-COUNCIL-HYB-${shortId}` : `EVO-COUNCIL-${shortId}`
    ).slice(0, 78);

    const copyOnlyScope = !isPinCorroborated && gate.rootCauseCategory === 'CONTRACT_CHOICE';
    const cleanTitle = scrubTelemetryString(cluster.titleKo, 120);
    const primaryFix = scrubTelemetryString(
      cluster.providerNotes[0]?.suggestedFixKo || cluster.titleKo,
      160,
    );

    const contractInterfaces = [
      ...candidate.files,
      ...evidence.anchoredSelectors
        .map((a) => scrubTelemetryString(a, 64))
        .filter(Boolean)
        .map((a) => `anchor:${a}`),
    ];

    const baseChain: ValueSpecWorkPacket = {
      guaranteeSentence: `${cluster.surfaceKey} 경계에서 "${cleanTitle}" 결손 없이 ${primaryFix} 계약이 일관되게 보장된다.${copyOnlyScope ? ' [변경 범위 잠금: 마이크로카피·배지 한정]' : ''}`,
      scenarios: {
        normal: `${cluster.surfaceKey} 표준 뷰포트 및 산출물 렌더링 시 접지 스팬·수치 일관성 100% 유지`,
        boundary: `모바일 390px·특대 글꼴·다필지/비임대 혼합 경계에서도 레이아웃 넘침·오표기 0건`,
        recovery: `재열람 및 오프라인 재렌더(rerender) 후에도 동일 해시·단언 통과`,
      },
      contractInterfaces,
      failingTestTarget: resolveFailingTestTargetForCluster(cluster),
      goldenGates: ['npm run preflight', 'npm run golden:fast', 'npx tsc --noEmit'],
      immunizeTarget: cluster.clusterId,
    };

    const hitlOptions =
      gate.governanceTier === 'TIER_1_ONE_TAP' ? buildHitlOptionsFromCluster(cluster) : undefined;

    const specDiscoveryBriefKo =
      gate.governanceTier === 'TIER_2_SPEC_DISCOVERY'
        ? cluster.factConflictDetected
          ? `수치·사실 상충(Rule 74 정답 키 약화 금지) 감지 — 마스터 기획자의 원본 대장 대조 및 정책 결정이 필요합니다.`
          : sharedBlast
            ? `공통 파급 파일(${candidate.files.join(', ')}) 접촉 건이므로 Tier 0/1 자동 수선을 차단하고 Tier 2로 격상했습니다.`
            : `기획 결손(SPEC_DEFICIT) 또는 미매핑 표면 건으로 마스터 방향 승인이 선행되어야 합니다.`
        : undefined;

    const resolved = params.resolveAgendaGovernance({
      agendaId,
      gate,
      baseChain,
      hitlOptions,
      specDiscoveryBriefKo,
    });

    if (isPinCorroborated && humanPinBucket) {
      const humanSessions = humanPinBucket.distinctSessionKeys.size;
      const pScore = computeHybridPinPScore(humanSessions, policy);
      hybridNewPinAgendaCount += 1;

      newAgendas.push({
        agendaId,
        surfaceKey: cluster.surfaceKey,
        signalSource: 'hybrid',
        copyOnlyScope: false,
        councilEvidence: evidence,
        rootCauseCategory: gate.rootCauseCategory,
        governanceTier: gate.governanceTier,
        track: gate.track,
        status: resolved.status,
        autoSpecAllowed: gate.autoSpecAllowed,
        sharedBlastRadius: gate.sharedBlastRadius,
        paretoNonDegraded: params.paretoPassed,
        readyForExecution: resolved.readyForExecution,
        axis: cluster.targetAxisId,
        pScore,
        coLocatedSessions: humanSessions + 1,
        calibrationResidual: null,
        calibrationBlindspot: false,
        titleKo: `⚡ [Hybrid 교차확증] ${cleanTitle}`,
        evidenceSummaryKo: `현장 핀 제보(${humanSessions}세션) + 3대 프론티어 웹앱 합의(${providersTag}, 가중 ${cluster.weightedScore}) 독립 2원 교차 일치`,
        specDiscoveryBriefKo: specDiscoveryBriefKo || null,
        targetFiles: candidate.files,
        affectedPersonas: cluster.affectedPersonas,
        hitlOptions,
        appliedDecision: resolved.appliedDecision,
        valueSpecChain: resolved.valueSpecChain,
      });
    } else {
      // Standalone LLM Council (`CC-04`: capped <= 3.49, CONTRACT_CHOICE deferred out of active Tier 1 slots!)
      const pScore = computeCouncilOnlyPScore(
        {
          criticalVotes: cluster.criticalVotes,
          majorVotes: cluster.majorVotes,
          agreeingCount: cluster.agreeingProviders.length,
          eligibleCriticsCount: cluster.eligibleCriticsCount,
          weightedScore: cluster.weightedScore,
        },
        policy,
      );

      let finalStatus = resolved.status;
      let finalReady = resolved.readyForExecution;
      if (
        gate.governanceTier === 'TIER_1_ONE_TAP' &&
        !resolved.appliedDecision &&
        finalStatus === 'AWAITING_HITL_DECISION'
      ) {
        // Protect the 3 active human Tier 1 slots!
        finalStatus = 'DEFERRED_BACKLOG';
        finalReady = false;
      }

      councilOnlyAgendaCount += 1;
      newAgendas.push({
        agendaId,
        surfaceKey: cluster.surfaceKey,
        signalSource: 'llm_council',
        copyOnlyScope,
        councilEvidence: evidence,
        rootCauseCategory: gate.rootCauseCategory,
        governanceTier: gate.governanceTier,
        track: gate.track,
        status: finalStatus,
        autoSpecAllowed: gate.autoSpecAllowed,
        sharedBlastRadius: gate.sharedBlastRadius,
        paretoNonDegraded: params.paretoPassed,
        readyForExecution: finalReady,
        axis: cluster.targetAxisId,
        pScore,
        coLocatedSessions: 0,
        calibrationResidual: null,
        calibrationBlindspot: false,
        titleKo: `🤖 [3대 위원회 합의] ${cleanTitle}`,
        evidenceSummaryKo: `프론티어 웹앱 합의(${providersTag}, 가중 ${cluster.weightedScore}, 권위상한 ×${policy.councilAuthorityCap} 적용)`,
        specDiscoveryBriefKo: specDiscoveryBriefKo || null,
        targetFiles: candidate.files,
        affectedPersonas: cluster.affectedPersonas,
        hitlOptions,
        appliedDecision: resolved.appliedDecision,
        valueSpecChain: resolved.valueSpecChain,
      });
    }
  }

  return {
    newAgendas,
    mutatedAgendaIds,
    summary: {
      attached: true,
      verdictId: verdict.verdictId,
      committedAt: verdict.committedAt,
      policySha256: verdict.policySha256,
      weightsSha256: verdict.weightsSha256,
      builderExcluded: verdict.builderExcluded,
      eligibleCriticsCount: verdict.eligibleCriticsCount,
      consensusClusterCount: verdict.consensusClusters.length,
      minorityCount: verdict.minorityCount,
      hybridUpgradedExistingCount,
      hybridNewPinAgendaCount,
      councilOnlyAgendaCount,
      rejectedUnanchoredTotal: verdict.rejectedUnanchored,
      rejectedNumericTotal: verdict.rejectedNumeric,
      disqualifiedProviders: [...verdict.disqualifiedProviders],
    },
  };
}
