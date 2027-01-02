/**
 * @file src/domain/building/mobile-im/im-points-reranker.ts
 * @description CREDEAL IM Slide 2 투자 포인트 6후보 과생성 → 결정론 조합 리랭커 (Wave 2).
 *
 * - 기존 1-Shot 3개 고정 생성에서 1건 탈락 시 기계적 폴백으로 문체가 끊기는 "문체 누더기" 문제를 해결.
 * - LLM이 생성한 6개 후보(points 3 + reservePoints 3)에서 검증 통과한 후보만으로
 *   최적 3선(Top-3) + 스튜디오 1탭 교체용 예비 3개를 선별한다.
 * - 7대 서브포스처 × 3축 직교성 × 소제목-본문 비복창 × 어미 변주 × 14~22자/54~84자 스윗스팟 × 필수 제약 고지 최적화.
 */

import type { DealCardSubPosture } from '@/domain/deal-card/fact-frame';
import {
  compute3GramJaccard,
  detectMonotoneSentenceEndings,
  hasImFewShotCopyLeak,
  inspectImCopyStyle,
} from './im-style-linter';

export type ImPointTopicAxis =
  | 'yield_cashflow'
  | 'tenant_lease'
  | 'location_transit'
  | 'land_development'
  | 'building_hq_spec'
  | 'valuation_price';

export interface ImPointCandidateInput {
  title: string;
  body: string;
  source: 'llm' | 'fallback';
  axis?: ImPointTopicAxis;
}

export interface ImPointsRerankResult {
  top3: [ImPointCandidateInput, ImPointCandidateInput, ImPointCandidateInput];
  reserves: ImPointCandidateInput[];
  winningScore100: number;
}

const SLOT_WEIGHTS: readonly [number, number, number] = [0.45, 0.33, 0.22];

export function inferImPointTopicAxis(title: string, body: string): ImPointTopicAxis {
  const s = `${title} ${body}`;
  if (/실투자\s*수익률|렌트프리|월\s*임대료|월세\s*합계|보증금|실투자금|연\s*임대수입/.test(s)) {
    return 'yield_cashflow';
  }
  if (/임차|입점|만실|공실|전세|명도|만기|승계|업종/.test(s)) {
    return 'tenant_lease';
  }
  if (/용적률|건폐율|신축|철거|증축|리모델링|다필지|용도지역|대지\s*평당가/.test(s)) {
    return 'land_development';
  }
  if (/실거래|비교\s*사례|공시지가|가격\s*경쟁력|저평가|하회/.test(s)) {
    return 'valuation_price';
  }
  if (/단독\s*사옥|연면적|주차|승강기|준공|외관|로비|지하\s*\d+층~지상/.test(s)) {
    return 'building_hq_spec';
  }
  return 'location_transit';
}

const SUB_POSTURE_IM_AXIS_WEIGHTS: Readonly<
  Record<DealCardSubPosture, Record<ImPointTopicAxis, number>>
> = {
  income_core: {
    yield_cashflow: 1.0,
    tenant_lease: 0.95,
    location_transit: 0.88,
    valuation_price: 0.82,
    building_hq_spec: 0.78,
    land_development: 0.7,
  },
  income_leaseup: {
    tenant_lease: 1.0,
    yield_cashflow: 0.96,
    location_transit: 0.86,
    building_hq_spec: 0.8,
    valuation_price: 0.78,
    land_development: 0.72,
  },
  trading_undervalued: {
    valuation_price: 1.0,
    land_development: 0.94,
    location_transit: 0.9,
    building_hq_spec: 0.84,
    tenant_lease: 0.78,
    yield_cashflow: 0.72,
  },
  owner_immediate: {
    tenant_lease: 0.98,
    building_hq_spec: 1.0,
    location_transit: 0.9,
    valuation_price: 0.82,
    land_development: 0.76,
    yield_cashflow: 0.65,
  },
  owner_hybrid: {
    building_hq_spec: 0.98,
    yield_cashflow: 0.95,
    tenant_lease: 0.94,
    location_transit: 0.86,
    valuation_price: 0.78,
    land_development: 0.72,
  },
  dev_newbuild: {
    land_development: 1.0,
    tenant_lease: 0.94,
    location_transit: 0.9,
    valuation_price: 0.88,
    building_hq_spec: 0.74,
    yield_cashflow: 0.55,
  },
  dev_remodel: {
    land_development: 0.98,
    building_hq_spec: 0.94,
    tenant_lease: 0.92,
    location_transit: 0.86,
    valuation_price: 0.82,
    yield_cashflow: 0.78,
  },
};

function scoreSingleImPoint(
  cand: ImPointCandidateInput,
  axis: ImPointTopicAxis,
  subPosture: DealCardSubPosture,
): number {
  const titleLen = cand.title.trim().length;
  const bodyLen = cand.body.trim().length;

  // 1) 포스처 적합도 (0.30) — LLM 검증 후보를 결정론 폴백보다 우선해 문체 통일 유지
  const postureFit = SUB_POSTURE_IM_AXIS_WEIGHTS[subPosture]?.[axis] ?? 0.75;
  const sourceMult = cand.source === 'llm' ? 1.0 : 0.72;

  // 2) 다원천 팩트 밀도 (0.25)
  let density = 0.25;
  const joined = `${cand.title} ${cand.body}`;
  if (/\d[\d,.]*\s*(?:억|만\s*원|%|평|㎡|대|분|층|건|호실)/.test(joined)) density += 0.4;
  if (/(?:실투자\s*수익률|렌트프리|보증금|용적률|공시지가|실거래|명도|공실|승강기|주차|코너|역\s*도보)/.test(joined)) {
    density += 0.35;
  }
  density = Math.min(1, density);

  // 3) 조판 밀도 스윗스팟 & 문체 린터 (0.20)
  const titleSweet = titleLen >= 12 && titleLen <= 24 ? 1.0 : titleLen >= 8 && titleLen <= 28 ? 0.75 : 0.35;
  const bodySweet = bodyLen >= 50 && bodyLen <= 92 ? 1.0 : bodyLen >= 38 && bodyLen <= 110 ? 0.75 : 0.3;
  const lint = inspectImCopyStyle({ title: cand.title, body: cand.body });
  if (lint.hasHardBlock) return 0;
  const craft = Math.max(0, 0.45 * titleSweet + 0.45 * bodySweet - lint.penaltyScore * 0.5 + 0.1);

  return 0.3 * postureFit * sourceMult + 0.25 * density + 0.2 * craft;
}

function computeMandatoryConstraintCoverage(
  triple: readonly [ImPointCandidateInput, ImPointCandidateInput, ImPointCandidateInput],
  mandatoryConstraints: readonly string[],
): number {
  if (mandatoryConstraints.length === 0) return 1.0;
  const joined = triple.map((p) => `${p.title} ${p.body}`).join(' ');
  let covered = 0;
  for (const c of mandatoryConstraints) {
    if (c === 'rent_free' && /렌트프리|무상\s*임대/.test(joined)) covered += 1;
    else if (c === 'jeonse_return' && /전세/.test(joined)) covered += 1;
    else if (c === 'partial_vacancy' && /공실/.test(joined)) covered += 1;
    else if (c === 'short_expiry' && /만기/.test(joined)) covered += 1;
    else covered += 0.5;
  }
  return covered / mandatoryConstraints.length;
}

/**
 * 6개 이상의 IM 투자 포인트 후보(검증된 LLM 후보 + 안전 폴백)에서 최적 3선 + 예비 후보를 결정론 선별한다.
 */
export function rerankImInvestmentPoints(params: {
  candidates: readonly ImPointCandidateInput[];
  fallbackPoints: readonly [ImPointCandidateInput, ImPointCandidateInput, ImPointCandidateInput];
  subPosture: DealCardSubPosture;
  mandatoryConstraints?: readonly string[];
  injectedFewShotPhrases?: readonly string[];
}): ImPointsRerankResult {
  const {
    candidates,
    fallbackPoints,
    subPosture,
    mandatoryConstraints = [],
    injectedFewShotPhrases = [],
  } = params;

  // 중복 제거 + 10자 Few-Shot 복붙 · 스타일 하드블록 제거
  const deduped: Array<{
    cand: ImPointCandidateInput;
    axis: ImPointTopicAxis;
    lineScore: number;
  }> = [];
  const seenKeys = new Set<string>();

  for (const c of [...candidates, ...fallbackPoints]) {
    const title = String(c.title ?? '').trim();
    const body = String(c.body ?? '').trim();
    if (!title || !body) continue;
    const key = `${title}|${body}`.replace(/\s+/g, '');
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    if (
      c.source === 'llm' &&
      hasImFewShotCopyLeak(`${title} ${body}`, injectedFewShotPhrases, 10)
    ) {
      continue;
    }

    const axis = c.axis ?? inferImPointTopicAxis(title, body);
    const lineScore = scoreSingleImPoint({ ...c, title, body }, axis, subPosture);
    if (lineScore <= 0 && c.source === 'llm') continue;

    deduped.push({ cand: { ...c, title, body, axis }, axis, lineScore });
  }

  // 최대 8개 상위 후보로 순열 탐색 (8 * 7 * 6 = 336 조합 — <1ms)
  const pool = deduped
    .sort((a, b) => b.lineScore - a.lineScore)
    .slice(0, 8);

  if (pool.length < 3) {
    return {
      top3: [fallbackPoints[0], fallbackPoints[1], fallbackPoints[2]],
      reserves: [],
      winningScore100: 0,
    };
  }

  let bestScore = -Infinity;
  let bestTriple: [number, number, number] = [0, 1, 2];

  for (let i = 0; i < pool.length; i++) {
    for (let j = 0; j < pool.length; j++) {
      if (j === i) continue;
      for (let k = 0; k < pool.length; k++) {
        if (k === i || k === j) continue;

        const a = pool[i];
        const b = pool[j];
        const c = pool[k];

        // 본문 간 3-gram 과다 중복(>0.45) 조합 차단
        const maxPairOverlap = Math.max(
          compute3GramJaccard(a.cand.body, b.cand.body),
          compute3GramJaccard(b.cand.body, c.cand.body),
          compute3GramJaccard(a.cand.body, c.cand.body),
        );
        if (maxPairOverlap > 0.45) continue;

        const weightedBase =
          SLOT_WEIGHTS[0] * a.lineScore +
          SLOT_WEIGHTS[1] * b.lineScore +
          SLOT_WEIGHTS[2] * c.lineScore;

        const uniqueAxes = new Set([a.axis, b.axis, c.axis]).size;
        const orthogonality = (uniqueAxes / 3) * 0.65 + (1 - maxPairOverlap) * 0.35;
        const endingPenalty = detectMonotoneSentenceEndings([
          a.cand.body,
          b.cand.body,
          c.cand.body,
        ])
          ? 0.08
          : 0;
        // 동일 지하철역명(예: 양재역)이 2개 이상 포인트 제목·본문에 중복되면 감점해 3대 논거 분산을 유도
        const extractStations = (s: string) =>
          new Set(
            Array.from(s.matchAll(/([가-힣0-9]{2,6}역)/g))
              .map((m) => m[1])
              .filter((st) => !/(?:지역|권역|(?<!입)구역|영역|광역|(?<!대)전역|내역)$/.test(st)),
          );
        const stSets = [
          extractStations(`${a.cand.title} ${a.cand.body}`),
          extractStations(`${b.cand.title} ${b.cand.body}`),
          extractStations(`${c.cand.title} ${c.cand.body}`),
        ];
        let sharedStationPenalty = 0;
        for (let x = 0; x < 3; x++) {
          for (let y = x + 1; y < 3; y++) {
            for (const st of stSets[x]) {
              if (stSets[y].has(st)) {
                sharedStationPenalty += 0.14;
                break;
              }
            }
          }
        }
        const constraintScore = computeMandatoryConstraintCoverage(
          [a.cand, b.cand, c.cand],
          mandatoryConstraints,
        );

        const total =
          100 *
          (weightedBase +
            0.15 * orthogonality +
            0.1 * constraintScore -
            endingPenalty -
            sharedStationPenalty);
        if (total > bestScore) {
          bestScore = total;
          bestTriple = [i, j, k];
        }
      }
    }
  }

  const chosenSet = new Set<number>(bestTriple);
  const top3: [ImPointCandidateInput, ImPointCandidateInput, ImPointCandidateInput] = [
    pool[bestTriple[0]].cand,
    pool[bestTriple[1]].cand,
    pool[bestTriple[2]].cand,
  ];
  const reserves = pool
    .filter((_x, idx) => !chosenSet.has(idx) && pool[idx].cand.source === 'llm')
    .slice(0, 3)
    .map((x) => x.cand);

  return {
    top3,
    reserves,
    winningScore100: Math.round(Math.max(0, bestScore) * 10) / 10,
  };
}
