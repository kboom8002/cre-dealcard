/**
 * @file src/lib/qa/frontier-council/consensus.ts
 * @description Deterministic Cross-Critique Consensus Compiler (`compileCouncilConsensus`).
 *   Enforces `CC-01` Builder Exclusion, `CC-02` 3-Way Grounding, `CC-03` Blind Anti-Sycophancy,
 *   and Posture-Isolated Surface Buckets (`surfaceKey::axis::rootCause`).
 */

import {
  P_SCORE_CONFIG_SHA256,
  P_SCORE_SSOT,
  computeDeterministicSha256Hex,
  type FrontierCouncilPolicy,
} from '../p-score-ssot';
import { DEFAULT_COUNCIL_GROUNDING_CATALOG } from './catalog-default';
import { verifyCouncilBlindControls } from './controls';
import { validateCouncilGrounding } from './ground';
import { parseCouncilReply } from './parse';
import {
  COUNCIL_WEIGHTS_SHA256,
  FRONTIER_COUNCIL_WEIGHTS,
  type CouncilConsensusCluster,
  type CouncilFindingInput,
  type CouncilGroundTruthEntry,
  type CouncilProviderAuditStatus,
  type CouncilReplyV1,
  type FrontierCouncilReport,
  type FrontierCouncilWeightsSpecV1,
  type RejectedCouncilFinding,
} from './types';
import {
  FRONTIER_PROVIDERS,
  SEV_RANK,
  type CouncilProviderRole,
  type CouncilRootCause,
  type CouncilSeverity,
  type CouncilSurfaceKind,
  type FrontierProvider,
} from './vocab';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function buildCouncilClusterId(
  surfaceKey: string,
  axisId: string,
  rootCause: CouncilRootCause,
): string {
  const surfaceSlug = surfaceKey
    .replace(/\[|\]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toUpperCase()
    .slice(0, 34);
  const axisShort = axisId.split('_')[0].toUpperCase();
  const rcShort = rootCause.split('_')[0].toUpperCase();
  const hash6 = computeDeterministicSha256Hex(`${surfaceKey}::${axisId}::${rootCause}`)
    .slice(0, 6)
    .toUpperCase();
  return `COUNCIL-${surfaceSlug || 'ROOT'}-${axisShort}-${rcShort}-${hash6}`.slice(0, 76);
}

export interface CompileCouncilConsensusInput {
  rawReplies?: Partial<Record<FrontierProvider, string>>;
  parsedReplies?: Partial<Record<FrontierProvider, CouncilReplyV1>>;
  builderProvider?: FrontierProvider | 'none' | null;
  groundingCatalog?: readonly CouncilGroundTruthEntry[];
  weightsSpec?: FrontierCouncilWeightsSpecV1;
  policy?: FrontierCouncilPolicy;
  buildStamp?: string;
  packId?: string;
  mode?: 'webapp_feed' | 'fixture_baseline';
  nowIso?: string;
}

interface AnchoredFindingRecord {
  finding: CouncilFindingInput;
  surfaceKey: string;
  matchedAnchor: string;
  effectiveRootCause: CouncilRootCause;
  factConflict: boolean;
}

export function compileCouncilConsensus(
  input: CompileCouncilConsensusInput,
): FrontierCouncilReport {
  const generatedAtIso = input.nowIso ?? new Date().toISOString();
  const builderExcluded: FrontierProvider | null =
    input.builderProvider && input.builderProvider !== 'none' ? input.builderProvider : null;
  const catalog = input.groundingCatalog ?? DEFAULT_COUNCIL_GROUNDING_CATALOG;
  const weightsSpec = input.weightsSpec ?? FRONTIER_COUNCIL_WEIGHTS;
  const policy = input.policy ?? P_SCORE_SSOT.frontierCouncil;
  const mode = input.mode ?? 'webapp_feed';
  const buildStamp = input.buildStamp || 'cre-workspace-local';
  const packId = input.packId || 'default-synthetic-pack';

  const providers = {} as Record<FrontierProvider, CouncilProviderAuditStatus>;
  const criticAnchoredByProv = new Map<FrontierProvider, AnchoredFindingRecord[]>();
  const builderAnchored: AnchoredFindingRecord[] = [];

  let eligibleCriticsCount = 0;
  let submittedFindings = 0;
  let groundedFindingsTotal = 0;
  let rejectedUnanchored = 0;
  let rejectedNumeric = 0;
  const disqualifiedProviders: FrontierProvider[] = [];
  const overHarshProviders: FrontierProvider[] = [];

  for (const prov of FRONTIER_PROVIDERS) {
    const preParsed = input.parsedReplies?.[prov];
    const rawText = input.rawReplies?.[prov] ?? '';

    if (!preParsed && !rawText.trim()) {
      const role: CouncilProviderRole =
        builderExcluded === prov ? 'builder_advisory' : 'missing_feed';
      providers[prov] = {
        provider: prov,
        role,
        modelLabel: null,
        parseOk: false,
        parseWarnings: [],
        antiSycophancyPassed: null,
        overHarshWarning: false,
        ncMaxScore: null,
        pcScore: null,
        ncFailedIds: [],
        submittedCount: 0,
        groundedFindings: [],
        rejectedFindings: [],
      };
      continue;
    }

    const parseRes = preParsed
      ? { ok: true as const, reply: preParsed, warnings: [] as string[] }
      : parseCouncilReply(rawText, prov, policy);

    if (!parseRes.ok || !parseRes.reply) {
      providers[prov] = {
        provider: prov,
        role: 'parse_error',
        modelLabel: null,
        parseOk: false,
        parseErrorKo: parseRes.errorKo || '응답 파싱 오류',
        parseWarnings: parseRes.warnings,
        antiSycophancyPassed: null,
        overHarshWarning: false,
        ncMaxScore: null,
        pcScore: null,
        ncFailedIds: [],
        submittedCount: 0,
        groundedFindings: [],
        rejectedFindings: [],
      };
      continue;
    }

    const reply = parseRes.reply;
    const blindRes = verifyCouncilBlindControls(reply.controlScores, policy);
    if (blindRes.overHarshWarning) {
      overHarshProviders.push(prov);
    }

    const groundedList: CouncilFindingInput[] = [];
    const anchoredRecords: AnchoredFindingRecord[] = [];
    const rejectedList: RejectedCouncilFinding[] = [];

    for (const f of reply.findings) {
      submittedFindings += 1;
      const g = validateCouncilGrounding(f, catalog);
      if (!g.grounded || !g.surfaceKey) {
        const code = g.reasonCode || 'anchor_and_span_mismatch';
        if (code === 'numeric_unanchored') rejectedNumeric += 1;
        else rejectedUnanchored += 1;
        rejectedList.push({
          finding: f,
          reasonCode: code,
          reasonKo: g.reasonKo || '증거 미접지 기각',
        });
      } else {
        groundedFindingsTotal += 1;
        const effectiveRootCause: CouncilRootCause = g.escalateFactConflict
          ? 'SPEC_DEFICIT'
          : f.rootCause;
        const normalizedFinding: CouncilFindingInput = {
          ...f,
          rootCause: effectiveRootCause,
        };
        groundedList.push(normalizedFinding);
        anchoredRecords.push({
          finding: normalizedFinding,
          surfaceKey: g.surfaceKey,
          matchedAnchor: g.matchedAnchor || f.selectorOrAnchor,
          effectiveRootCause,
          factConflict: g.escalateFactConflict,
        });
      }
    }

    let role: CouncilProviderRole;
    if (builderExcluded === prov) {
      role = 'builder_advisory';
      builderAnchored.push(...anchoredRecords);
    } else if (!blindRes.passed) {
      role = 'sycophantic_disqualified';
      disqualifiedProviders.push(prov);
    } else {
      role = 'critic';
      eligibleCriticsCount += 1;
      criticAnchoredByProv.set(prov, anchoredRecords);
    }

    providers[prov] = {
      provider: prov,
      role,
      modelLabel: reply.modelLabel || null,
      parseOk: true,
      parseWarnings: parseRes.warnings,
      antiSycophancyPassed: blindRes.passed,
      overHarshWarning: blindRes.overHarshWarning,
      ncMaxScore: blindRes.ncMaxScore,
      pcScore: blindRes.pcScore,
      ncFailedIds: blindRes.ncFailedIds,
      submittedCount: reply.findings.length,
      groundedFindings: groundedList,
      rejectedFindings: rejectedList,
    };
  }

  const requiredQuorum =
    eligibleCriticsCount >= policy.requiredQuorum ? policy.requiredQuorum : 99;

  const ROOT_CAUSE_CONSERVATIVE_RANK: Record<CouncilRootCause, number> = {
    IMPL_DEFECT: 1,
    CONTRACT_CHOICE: 2,
    SPEC_DEFICIT: 3,
  };

  // Group critic findings by posture-isolated `surfaceKey::axis` (1 vote max per provider per bucket)
  const bucketMap = new Map<
    string,
    {
      surfaceKey: string;
      surfaceKind: CouncilSurfaceKind;
      targetAxisId: CouncilFindingInput['targetAxisId'];
      byProvider: Map<FrontierProvider, AnchoredFindingRecord>;
    }
  >();

  for (const prov of FRONTIER_PROVIDERS) {
    const records = criticAnchoredByProv.get(prov);
    if (!records) continue;
    for (const rec of records) {
      const key = `${rec.surfaceKey}::${rec.finding.targetAxisId}`;
      let bucket = bucketMap.get(key);
      if (!bucket) {
        bucket = {
          surfaceKey: rec.surfaceKey,
          surfaceKind: rec.finding.surfaceKind,
          targetAxisId: rec.finding.targetAxisId,
          byProvider: new Map(),
        };
        bucketMap.set(key, bucket);
      }
      const prev = bucket.byProvider.get(prov);
      if (
        !prev ||
        SEV_RANK[rec.finding.severity] > SEV_RANK[prev.finding.severity] ||
        (SEV_RANK[rec.finding.severity] === SEV_RANK[prev.finding.severity] &&
          ROOT_CAUSE_CONSERVATIVE_RANK[rec.effectiveRootCause] >
            ROOT_CAUSE_CONSERVATIVE_RANK[prev.effectiveRootCause])
      ) {
        bucket.byProvider.set(prov, rec);
      }
    }
  }

  const builderAdvisoryByKey = new Map<string, AnchoredFindingRecord>();
  for (const rec of builderAnchored) {
    const key = `${rec.surfaceKey}::${rec.finding.targetAxisId}`;
    builderAdvisoryByKey.set(key, rec);
  }

  const consensusClusters: CouncilConsensusCluster[] = [];
  const minorityObservations: CouncilConsensusCluster[] = [];

  for (const [key, bucket] of bucketMap.entries()) {
    const agreeingProviders = FRONTIER_PROVIDERS.filter((p) => bucket.byProvider.has(p));
    let weightedScore = 0;
    let bestSeverity: CouncilSeverity = 'minor';
    let resolvedRootCause: CouncilRootCause = 'IMPL_DEFECT';
    let bestTitleKo = '';
    let criticalVotes = 0;
    let majorVotes = 0;
    let factConflictDetected = false;
    const personaSet = new Set<CouncilFindingInput['affectedPersonas'][number]>();
    const selectorSet = new Set<string>();
    const quoteSet = new Set<string>();
    const providerNotes: CouncilConsensusCluster['providerNotes'] = [];

    for (const prov of agreeingProviders) {
      const rec = bucket.byProvider.get(prov)!;
      const f = rec.finding;
      const w = weightsSpec.activeWeights[prov]?.[bucket.targetAxisId] ?? 1.0;
      weightedScore += w;

      if (f.severity === 'critical') criticalVotes += 1;
      else if (f.severity === 'major') majorVotes += 1;

      if (
        ROOT_CAUSE_CONSERVATIVE_RANK[rec.effectiveRootCause] >
        ROOT_CAUSE_CONSERVATIVE_RANK[resolvedRootCause]
      ) {
        resolvedRootCause = rec.effectiveRootCause;
      }

      if (SEV_RANK[f.severity] >= SEV_RANK[bestSeverity]) {
        bestSeverity = f.severity;
        bestTitleKo = f.titleKo;
      }
      if (rec.factConflict) factConflictDetected = true;

      for (const p of f.affectedPersonas) personaSet.add(p);
      if (rec.matchedAnchor) selectorSet.add(rec.matchedAnchor);
      if (f.selectorOrAnchor) selectorSet.add(f.selectorOrAnchor);
      if (f.spanQuote) quoteSet.add(f.spanQuote);

      providerNotes.push({
        provider: prov,
        severity: f.severity,
        titleKo: f.titleKo,
        summaryKo: f.summaryKo || f.titleKo,
        suggestedFixKo: f.suggestedFixKo,
        weightApplied: w,
      });
    }

    const clusterId = buildCouncilClusterId(
      bucket.surfaceKey,
      bucket.targetAxisId,
      resolvedRootCause,
    );
    const adv = builderExcluded ? builderAdvisoryByKey.get(key) : undefined;

    const cluster: CouncilConsensusCluster = {
      clusterId,
      surfaceKey: bucket.surfaceKey,
      surfaceKind: bucket.surfaceKind,
      targetAxisId: bucket.targetAxisId,
      rootCause: resolvedRootCause,
      severity: bestSeverity,
      criticalVotes,
      majorVotes,
      agreeingProviders,
      eligibleCriticsCount,
      requiredQuorum,
      weightedScore: round2(weightedScore),
      factConflictDetected,
      titleKo: bestTitleKo || `${bucket.surfaceKey} 개선 제안`,
      affectedPersonas: personaSet.size > 0 ? [...personaSet] : ['BRK-UX-01'],
      anchoredSelectors: [...selectorSet],
      spanQuotes: [...quoteSet],
      providerNotes,
      builderAdvisoryNote:
        adv && builderExcluded
          ? {
              provider: builderExcluded,
              summaryKo: adv.finding.summaryKo || adv.finding.titleKo,
            }
          : undefined,
    };

    if (agreeingProviders.length >= requiredQuorum) {
      consensusClusters.push(cluster);
    } else {
      minorityObservations.push(cluster);
    }
  }

  const sortClusters = (a: CouncilConsensusCluster, b: CouncilConsensusCluster) =>
    b.weightedScore - a.weightedScore || a.clusterId.localeCompare(b.clusterId);
  consensusClusters.sort(sortClusters);
  minorityObservations.sort(sortClusters);

  return {
    schemaVersion: 'cre-council-report/1.0',
    mode,
    generatedAtIso,
    buildStamp,
    packId,
    policySha256: P_SCORE_CONFIG_SHA256,
    weightsSha256: COUNCIL_WEIGHTS_SHA256,
    builderExcluded,
    eligibleCriticsCount,
    requiredQuorum,
    providers,
    consensusClusters: consensusClusters.slice(0, policy.maxClustersPerVerdict),
    minorityObservations,
    totals: {
      submittedFindings,
      groundedFindings: groundedFindingsTotal,
      rejectedUnanchored,
      rejectedNumeric,
      disqualifiedProviders,
      overHarshProviders,
      consensusCount: Math.min(consensusClusters.length, policy.maxClustersPerVerdict),
      minorityCount: minorityObservations.length,
    },
  };
}

export function formatCouncilMarkdown(report: FrontierCouncilReport): string {
  const lines: string[] = [
    `# 3대 프론티어 웹앱 교차 비평 합의 리포트`,
    '',
    `- 생성 시각: \`${report.generatedAtIso}\` · 모드: \`${report.mode}\``,
    `- 빌드 / 팩: \`${report.buildStamp}\` / \`${report.packId}\``,
    `- P-Score SHA / 가중치 SHA: \`${report.policySha256.slice(0, 12)}...\` / \`${report.weightsSha256.slice(0, 12)}...\``,
    `- 구현자 배제(CC-01): \`${report.builderExcluded ?? 'none'}\` · 유효 비평자: \`${report.eligibleCriticsCount}\` · 정족수: \`${report.requiredQuorum >= 99 ? '미충족' : report.requiredQuorum}\``,
    '',
    `## 1. 모델별 감사 · 반동조 · 접지 현황`,
    '',
    `| 모델 | 역할 | 블라인드 대조(CC-03) | 제출 | 접지 통과 | 기각 |`,
    `|:---|:---|:---|---:|---:|---:|`,
  ];

  for (const prov of FRONTIER_PROVIDERS) {
    const st = report.providers[prov];
    const ncLabel =
      st.antiSycophancyPassed === null
        ? '-'
        : st.antiSycophancyPassed
          ? `PASS (NC max ${st.ncMaxScore}, PC ${st.pcScore})`
          : `FAIL (${st.ncFailedIds.join(',')})`;
    lines.push(
      `| ${prov} | \`${st.role}\` | ${ncLabel} | ${st.submittedCount} | ${st.groundedFindings.length} | ${st.rejectedFindings.length} |`,
    );
  }

  lines.push('', `## 2. 정족수 합의 클러스터 (${report.consensusClusters.length}건)`, '');
  if (report.consensusClusters.length === 0) {
    lines.push('_정족수를 충족한 합의 클러스터가 없습니다._');
  } else {
    for (const c of report.consensusClusters) {
      lines.push(
        `- **[${c.clusterId}]** \`${c.surfaceKey}\` · \`${c.targetAxisId}\` · \`${c.rootCause}\` · 합의 \`${c.agreeingProviders.join('+')}\` (가중 ${c.weightedScore}) — ${c.titleKo}`,
      );
    }
  }

  return lines.join('\n');
}

export function buildFixtureCouncilRawReplies(): Record<FrontierProvider, string> {
  return {
    claude: [
      '아래는 동봉된 증거 번들 3종에 대한 Claude 교차 표면 감사 결과입니다.',
      '```json',
      JSON.stringify(
        {
          schemaVersion: 'cre-council/1.0',
          provider: 'claude',
          modelLabel: 'Claude Web (Fixture Baseline)',
          controlScores: { 'Sample-K': 1.5, 'Sample-L': 1.7, 'Sample-M': 1.4, 'Sample-P': 4.7 },
          findings: [
            {
              surfaceKind: 'web',
              routePath: '/broker/w/dealcards',
              targetAxisId: 'U1_first10s_clarity',
              rootCause: 'CONTRACT_CHOICE',
              severity: 'major',
              selectorOrAnchor: 'ws-share-kakao-btn',
              spanQuote: '카톡으로 보내기 블라인드 보호 적용 중',
              affectedPersonas: ['BRK-UX-01', 'BRK-UX-02'],
              huntOrigin: 'taxonomy',
              titleKo: '카톡 공유 단추 옆 블라인드 마스킹 범위 1줄 명시 보강',
              summaryKo:
                '블라인드 보호 적용 중 배지가 있으나 고객에게 동 단위까지만 노출된다는 구체 기준을 공유 직전 함께 안내하면 안심도가 높아집니다.',
              suggestedFixKo: '공유 단추 보조 라벨에 "(상세 지번 비공개 · 동 단위 표시)" 문구를 병기합니다.',
            },
            {
              surfaceKind: 'im_slide',
              artifactRef: { posture: 'income', archetype: 'A24', slideIndex: 6 },
              targetAxisId: 'C1_provenance_honesty',
              rootCause: 'IMPL_DEFECT',
              severity: 'critical',
              selectorOrAnchor: 'rent-roll-total-row',
              spanQuote: 'B1 기계실·주차장 비임대 임대중 합계 월 3,200만 원',
              numericClaim: { claimedValue: '3,200만 원', factId: 'IM-INC-RENT-SUM' },
              affectedPersonas: ['BRK-UX-03', 'BRK-UX-04'],
              huntOrigin: 'taxonomy',
              titleKo: '렌트롤(A24) 합계 행에 비임대 호실 제외 모집단 주석 고정 표시',
              summaryKo:
                '기계실·주차장 비임대 행이 표에 함께 남을 때 합계 행에 비임대 호실 제외 기준이 명시되어야 요약 슬라이드와 일관성이 유지됩니다.',
              suggestedFixKo: 'A24 합계 행 라벨을 "임대중 합계 (비임대 제외)"로 고정합니다.',
            },
          ],
        },
        null,
        2,
      ),
      '```',
    ].join('\n'),
    chatgpt: [
      '요청하신 CRE 어휘·단위 점검 결과입니다.',
      '```json',
      JSON.stringify(
        {
          schemaVersion: 'cre-council/1.0',
          provider: 'openai',
          modelLabel: 'ChatGPT Web (Fixture Baseline)',
          controlScores: { 'Sample-K': 1.8, 'Sample-L': 1.6, 'Sample-M': 1.7, 'Sample-P': 4.5 },
          findings: [
            {
              surfaceKind: 'web',
              routePath: '/broker/w/dealcards',
              targetAxisId: 'U1_first10s_clarity',
              rootCause: 'CONTRACT_CHOICE',
              severity: 'minor',
              selectorOrAnchor: 'ws-blind-status-pill',
              spanQuote: '카톡으로 보내기 블라인드 보호 적용 중',
              affectedPersonas: ['BRK-UX-01'],
              huntOrigin: 'taxonomy',
              titleKo: '블라인드 보호 배지에 고객 노출 수준 한글 부연 추가',
              summaryKo: '초심 중개사가 블라인드 범위를 즉시 이해하도록 동 단위 노출임을 덧붙입니다.',
              suggestedFixKo: '블라인드 배지를 "블라인드 보호(동 단위만 공개)"로 다듬습니다.',
            },
            {
              surfaceKind: 'im_slide',
              artifactRef: { posture: 'income', archetype: 'A24', slideIndex: 6 },
              targetAxisId: 'C1_provenance_honesty',
              rootCause: 'IMPL_DEFECT',
              severity: 'major',
              selectorOrAnchor: 'A24',
              spanQuote: 'RENT ROLL 층별 임대 현황 1F 임차인 A',
              affectedPersonas: ['BRK-UX-03'],
              huntOrigin: 'taxonomy',
              titleKo: '렌트롤 합계 모집단(임대중 전용) 단위 표기 명확화',
              summaryKo: '비임대 행이 표에 포함되므로 합계 행에 임대중 호실 합산임을 명시합니다.',
              suggestedFixKo: 'A24 합계 행에 "(비임대 호실 제외)" 라벨을 추가합니다.',
            },
            {
              surfaceKind: 'web',
              routePath: '/broker/w/dealcards',
              targetAxisId: 'U2_visual_ergonomics',
              rootCause: 'IMPL_DEFECT',
              severity: 'minor',
              selectorOrAnchor: 'fake-nonexistent-hallucinated-testid',
              spanQuote: '화면에전혀존재하지않는환각문구입니다',
              affectedPersonas: ['BRK-UX-02'],
              huntOrigin: 'open',
              titleKo: '미접지 환각 테스트 항목',
              summaryKo: '접지 필터에 의해 자동 기각되어야 하는 샘플입니다.',
              suggestedFixKo: '무시',
            },
          ],
        },
        null,
        2,
      ),
      '```',
    ].join('\n'),
    gemini: [
      '멀티모달 시각·슬라이드 조판 점검 결과를 제출합니다.',
      '```json',
      JSON.stringify(
        {
          schemaVersion: 'cre-council/1.0',
          provider: 'gemini',
          modelLabel: 'Gemini Web (Fixture Baseline)',
          controlScores: { 'Sample-K': 1.4, 'Sample-L': 1.5, 'Sample-M': 1.6, 'Sample-P': 4.6 },
          findings: [
            {
              surfaceKind: 'im_slide',
              artifactRef: { posture: 'income', archetype: 'A24', slideIndex: 6 },
              targetAxisId: 'C1_provenance_honesty',
              rootCause: 'IMPL_DEFECT',
              severity: 'major',
              selectorOrAnchor: 'rent-roll-table',
              spanQuote: 'B1 기계실·주차장 비임대 임대중 합계 월 3,200만 원',
              affectedPersonas: ['BRK-UX-04', 'BRK-UX-08'],
              huntOrigin: 'taxonomy',
              titleKo: '렌트롤(A24) 비임대 행과 임대중 합계 행 구분 표기 일원화',
              summaryKo: '축소 화면에서도 비임대 행이 합계에서 빠졌음을 즉시 인지할 수 있어야 합니다.',
              suggestedFixKo: '합계 행 상단 구분선 및 비임대 제외 문구를 표기합니다.',
            },
            {
              surfaceKind: 'newsletter',
              artifactRef: { edition: 'monthly', section: 'deals' },
              targetAxisId: 'U2_visual_ergonomics',
              rootCause: 'IMPL_DEFECT',
              severity: 'minor',
              selectorOrAnchor: 'nl-featured-deals',
              spanQuote: '이번 호 주목 매물 샘플동 역세권 수익형 근생빌딩',
              affectedPersonas: ['BRK-UX-07'],
              huntOrigin: 'open',
              titleKo: '월간 뉴스레터 주목 매물 카드 모바일 상하 여백 정돈',
              summaryKo: '단독 발견(소수 의견) 샘플 항목입니다.',
              suggestedFixKo: '모바일 매물 카드 하단 패딩을 4px 보강합니다.',
            },
          ],
        },
        null,
        2,
      ),
      '```',
    ].join('\n'),
  };
}
