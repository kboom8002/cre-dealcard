/**
 * @file src/domain/deal-card/combo-reranker.ts
 * @description CREDEAL 블라인드 딜카드 1+3 조합 단위 결정론 리랭커 · 4렌즈 예비 트레이 ·
 *              교체 시뮬레이션(simulateEachAllowedSwap) · 8자 복붙 누출 차단.
 *
 * 4자 통합 마스터 전략서 Wave 2:
 *   Q(S) = 100 * [ Σ_i λ_i * (0.30*A + 0.25*B + 0.20*C + 0.10*T) + 0.15*Y(h, p1..p3, chips) ]
 *   λ = (0.45, 0.33, 0.22)
 *
 * - LLM의 preferredRec 순서 의존을 폐지하고, 7대 서브포스처 × 18종 AlphaCode × 슬롯 중요도로 최적화.
 * - 상단 4칩 에코, 제목-본문 중복, 동일 AlphaCode/클러스터 충돌, 8자 Few-Shot 복붙, 4대 표지어 위반을 차단.
 */

import type { DealCardPointAxis } from '@/lib/deal-card/card4-schema';
import {
  ALPHA_CODE_TO_AXIS,
  validateFourTruthMarkers,
  type DealCardAlphaCode,
  type DealCardFactBook,
  type DealCardSubPosture,
} from './fact-frame';
import { inspectDealCardStyleAntiPatterns } from './style-linter';

export type BuyerLens = 'cashflow' | 'asset' | 'self_use' | 'dev';

export interface RerankCandidateInput {
  text: string;
  axis: DealCardPointAxis;
  preferredRec?: boolean;
  alphaCode?: DealCardAlphaCode;
  source?: 'llm' | 'memo' | 'public' | 'fallback';
}

export interface ScoredReserveCandidate<T extends RerankCandidateInput> {
  candidate: T;
  alphaCode: DealCardAlphaCode;
  buyerLens: BuyerLens;
  lineScore: number;
  allowedSlots: Array<0 | 1 | 2>;
}

export interface ComboRerankResult<T extends RerankCandidateInput> {
  selectedHeadline: string;
  recommendedList: T[];
  reserveList: T[];
  scoredReserves: Array<ScoredReserveCandidate<T>>;
  winningComboScore: number;
}

const SLOT_WEIGHTS: readonly [number, number, number] = [0.45, 0.33, 0.22];

// ── 1. 결정론 AlphaCode 및 BuyerLens 추론 ───────────────────────────────────────

export function inferAlphaCodeFromLine(
  text: string,
  axis: DealCardPointAxis,
): DealCardAlphaCode {
  const s = String(text ?? '');
  if (/임차료[^\n]{0,8}절감|손익분기|이자\s*(?:상쇄|방어|부담\s*완화)/.test(s)) {
    return 'occupancy_cost_saving';
  }
  if (/인근\s*실거래|저평가|하회|공시지가\s*비중|토지가치\s*비중/.test(s)) {
    return 'comp_price_gap';
  }
  if (/공실[^\n]{0,14}(?:추가\s*임대|임대\s*여력|수익\s*개선|임차\s*유치)|자가\s*사용층[^\n]{0,10}임대/.test(s)) {
    return 'vacancy_leaseup_gain';
  }
  if (/시세\s*대비\s*낮은\s*임대료|임대료\s*재조정|임대조건\s*재협의|임대\s*리뉴얼/.test(s)) {
    return 'rent_reset_headroom';
  }
  if (/보증금\s*승계|초기\s*자금\s*경감|실투자금\s*부담\s*완화/.test(s)) {
    return 'deposit_equity_relief';
  }
  if (/월\s*임대료|월세\s*합계|계약\s*월세|실투자\s*수익률|연\s*\d+(?:\.\d+)?%/.test(s)) {
    return 'verified_yield_rent';
  }
  if (/약국|내과|병의원|의원|메디컬|치과|피부과|한의원/.test(s)) {
    return 'medical_essential_mix';
  }
  if (/카페|은행|금융기관|프랜차이즈|쇼룸|전시장|1층\s*[^\n]{1,10}입점/.test(s)) {
    return 'anchor_ground_floor';
  }
  if (/만실|다호실|업종\s*분산|호실\s*분산|분산\s*임차/.test(s)) {
    return 'diversified_full_lease';
  }
  if (
    /즉시\s*(?:입주|사용)|잔금\s*(?:시|후)\s*(?:전\s*층\s*)?(?:명도|인도|입주|인테리어|바로\s*사용|사용)|직접\s*사용|(?:\d+(?:[·,]\d+)*\s*층)\s*공실/.test(
      s,
    )
  ) {
    return 'immediate_entry_scope';
  }
  if (/매도인\s*(?:책임\s*)?명도|용적률|준공업|상업지역|준주거|신축\s*(?:계획|검토|부지|임대\s*구성)|리모델링\s*(?:계획|수익\s*개선)/.test(s)) {
    return 'dev_far_handover_plan';
  }
  if (/다필지|[2-9]\s*필지|대지\s*\d+평대/.test(s)) {
    return 'large_multi_parcel';
  }
  if (/단독\s*(?:사옥|사용)|본사\s*(?:통합|사옥)|연면적\s*\d+평대[^\n]{0,8}사옥/.test(s)) {
    return 'standalone_hq_scale';
  }
  if (/주차|승강기|엘리베이터/.test(s)) {
    return 'parking_elevator_spec';
  }
  if (/준공|사용\s*승인|올리모델링|대수선|리모델링\s*완료|신축급|통유리/.test(s)) {
    return 'recent_or_remodel_cond';
  }
  if (/코너|각지|대로변|양면\s*도로|중로|전면\s*노출/.test(s)) {
    return 'corner_road_frontage';
  }
  if (/플랫폼시티|GTX|도시개발|재개발|배후\s*수요|주거\s*상권|상권\s*배후/.test(s)) {
    return 'district_demand_catalyst';
  }
  if (/역\s*도보|환승역|더블\s*역세권|트리플\s*역세권|지하철|\d+호선|출퇴근/.test(s)) {
    return 'transit_hub_access';
  }

  // 축별 기본 알파코드 매핑
  switch (axis) {
    case 'yield':
      return 'verified_yield_rent';
    case 'tenant':
      return 'diversified_full_lease';
    case 'location':
      return 'transit_hub_access';
    case 'scarcity':
      return 'corner_road_frontage';
    case 'building':
      return 'parking_elevator_spec';
    case 'value':
    default:
      return 'dev_far_handover_plan';
  }
}

export function inferBuyerLensFromAlphaCode(alpha: DealCardAlphaCode): BuyerLens {
  switch (alpha) {
    case 'verified_yield_rent':
    case 'vacancy_leaseup_gain':
    case 'rent_reset_headroom':
    case 'deposit_equity_relief':
    case 'anchor_ground_floor':
    case 'medical_essential_mix':
    case 'diversified_full_lease':
      return 'cashflow';
    case 'occupancy_cost_saving':
    case 'immediate_entry_scope':
    case 'standalone_hq_scale':
    case 'parking_elevator_spec':
    case 'recent_or_remodel_cond':
      return 'self_use';
    case 'dev_far_handover_plan':
      return 'dev';
    case 'comp_price_gap':
    case 'large_multi_parcel':
    case 'corner_road_frontage':
    case 'transit_hub_access':
    case 'district_demand_catalyst':
    default:
      return 'asset';
  }
}

// ── 2. 7대 서브포스처 × 18종 AlphaCode 가중치 매트릭스 (0.2 ~ 1.0) ─────────────────

const SUB_POSTURE_ALPHA_WEIGHTS: Readonly<
  Record<DealCardSubPosture, Partial<Record<DealCardAlphaCode, number>>>
> = {
  income_core: {
    verified_yield_rent: 1.0,
    medical_essential_mix: 0.96,
    anchor_ground_floor: 0.95,
    diversified_full_lease: 0.9,
    transit_hub_access: 0.85,
    corner_road_frontage: 0.84,
    district_demand_catalyst: 0.82,
    vacancy_leaseup_gain: 0.8,
    deposit_equity_relief: 0.78,
    parking_elevator_spec: 0.7,
    recent_or_remodel_cond: 0.72,
    large_multi_parcel: 0.65,
  },
  income_leaseup: {
    diversified_full_lease: 0.98,
    verified_yield_rent: 0.95,
    vacancy_leaseup_gain: 0.96,
    anchor_ground_floor: 0.93,
    medical_essential_mix: 0.9,
    large_multi_parcel: 0.8,
    transit_hub_access: 0.82,
    corner_road_frontage: 0.8,
    parking_elevator_spec: 0.72,
  },
  trading_undervalued: {
    comp_price_gap: 1.0,
    large_multi_parcel: 0.95,
    corner_road_frontage: 0.88,
    parking_elevator_spec: 0.86,
    transit_hub_access: 0.85,
    dev_far_handover_plan: 0.82,
    recent_or_remodel_cond: 0.78,
    district_demand_catalyst: 0.76,
  },
  owner_immediate: {
    immediate_entry_scope: 1.0,
    occupancy_cost_saving: 0.98,
    standalone_hq_scale: 0.92,
    parking_elevator_spec: 0.88,
    transit_hub_access: 0.88,
    recent_or_remodel_cond: 0.85,
    corner_road_frontage: 0.8,
    dev_far_handover_plan: 0.78,
  },
  owner_hybrid: {
    immediate_entry_scope: 0.98,
    occupancy_cost_saving: 0.95,
    verified_yield_rent: 0.93,
    deposit_equity_relief: 0.86,
    parking_elevator_spec: 0.86,
    recent_or_remodel_cond: 0.85,
    transit_hub_access: 0.85,
    dev_far_handover_plan: 0.8,
    standalone_hq_scale: 0.82,
  },
  dev_newbuild: {
    dev_far_handover_plan: 1.0,
    large_multi_parcel: 0.96,
    transit_hub_access: 0.9,
    corner_road_frontage: 0.9,
    comp_price_gap: 0.85,
    district_demand_catalyst: 0.82,
  },
  dev_remodel: {
    dev_far_handover_plan: 0.98,
    rent_reset_headroom: 0.95,
    parking_elevator_spec: 0.88,
    corner_road_frontage: 0.88,
    vacancy_leaseup_gain: 0.86,
    transit_hub_access: 0.84,
    recent_or_remodel_cond: 0.8,
  },
};

function getAlphaFitScore(
  subPosture: DealCardSubPosture,
  alphaCode: DealCardAlphaCode,
  source: RerankCandidateInput['source'],
): number {
  const base = SUB_POSTURE_ALPHA_WEIGHTS[subPosture]?.[alphaCode] ?? 0.55;
  const sourceFactor =
    source === 'public' ? 0.98 : source === 'memo' ? 0.95 : source === 'fallback' ? 0.65 : 1.0;
  return base * sourceFactor;
}

// ── 3. 단일 라인 피처 (B 실익 밀도, C 압축도, T 정직 긍정 극성) ────────────────────

function computeBenefitDensity(text: string): number {
  let score = 0;
  // 1) 구체 사실/수치/구간/앵커 업종
  if (
    /(?:[\d,]+(?:만원대|천만원대|억원대|억대|평대|대\s*이상|개\s*호실|개\s*층|%)|\d+(?:[·,~-]\d+)*\s*층|지하\s*\d+\s*층|약국|내과|병의원|의원|시중\s*은행|대형\s*카페|플랫폼시티|GTX|다필지|매도인\s*(?:책임\s*)?명도|자주식\s*주차|2·9호선|환승역|트리플\s*역세권|더블\s*역세권)/.test(
      text,
    )
  ) {
    score += 0.45;
  }
  // 2) 매수자 실익·의사결정 결과 명사
  if (
    /(?:여력|절감|확보|완비|입점|만실|즉시\s*(?:입주|사용)|잔금\s*(?:시|후)|개발\s*(?:규모|여력|부지)|수혜|경쟁력|하회|접근|노출|통합\s*규모|임대\s*구성|재협의|개선|조건|적합|사옥|오피스|근생|입지)/.test(
      text,
    )
  ) {
    score += 0.35;
  }
  // 3) 2단 호흡(구체 팩트 + 실익 결합)
  if (/[·,]/.test(text) && text.length >= 13) {
    score += 0.2;
  }
  // 무의미한 제네릭 확인 문구 감점
  if (/(?:현장\s*확인|확인\s*가능|여건\s*확인|검토\s*가능|검토\s*적합)$/.test(text)) {
    score -= 0.45;
  }
  return Math.max(0, Math.min(1, score));
}

function computeCraftCompactness(text: string): number {
  const len = text.trim().length;
  let score = 0;
  // 16~24자 스윗스팟 (12~26자까지 완만 허용)
  if (len >= 15 && len <= 24) score += 0.55;
  else if (len >= 11 && len <= 28) score += 0.4;
  else score += 0.15;

  // 체언/명사구 종결
  if (!/(?:다|요|음|함|됨)\.?$/.test(text.trim())) {
    score += 0.25;
  }

  // STYLE-01~10 린터 감점 반영
  const lint = inspectDealCardStyleAntiPatterns(text);
  if (lint.hasHardBlock) return 0;
  score += Math.max(0, 0.2 * (1 - lint.penaltyScore));
  return Math.max(0, Math.min(1, score));
}

function computePositiveTruthfulPolarity(text: string): number {
  if (/(?:미합의|입주\s*불가|부담|리스크|우려|하자|미달|주의)/.test(text)) {
    return 0.05;
  }
  if (
    /(?:추가\s*임대\s*여력|수익\s*개선|절감|확보|완비|매도인\s*(?:책임\s*)?명도|즉시\s*(?:입주|사용)|잔금\s*(?:시|후)\s*(?:바로\s*사용|인테리어|입주|명도|인도)|만실|입점|하회|수혜|전면\s*노출|효율|개편|재협의)/.test(
      text,
    )
  ) {
    return 1.0;
  }
  return 0.7;
}

// ── 4. 8자 연속 Few-Shot 복붙 누출 검사 (Claude 핵심 규칙) ─────────────────────────

export function hasFewShotCopyLeak(
  candidateText: string,
  injectedRefPhrases: readonly string[],
  minContiguousChars = 8,
): boolean {
  const normCand = candidateText.replace(/[\s·,()]+/g, '');
  if (normCand.length < minContiguousChars || injectedRefPhrases.length === 0) return false;
  for (const ref of injectedRefPhrases) {
    const normRef = String(ref ?? '').replace(/[\s·,()]+/g, '');
    if (normRef.length < minContiguousChars) continue;
    for (let i = 0; i <= normCand.length - minContiguousChars; i++) {
      const slice = normCand.slice(i, i + minContiguousChars);
      // 자리표시자나 일반 부동산 관용구 단독은 제외하고 8자 연속 복사만 탐지
      if (normRef.includes(slice)) {
        return true;
      }
    }
  }
  return false;
}

// ── 5. 칩 에코 및 제목-본문 시너지 계산 ──────────────────────────────────────────

function computeChipEchoPenalty(
  text: string,
  chips?: { region?: string; use?: string; area?: string; priceBand?: string },
): number {
  if (!chips) return 0;
  const norm = text.replace(/\s+/g, '');
  let penalty = 0;
  const areaDigits = String(chips.area ?? '').match(/(\d{2,4})평대?/)?.[1];
  if (areaDigits && new RegExp(`^연면적${areaDigits}평대?(?:규모|건물|빌딩)?$`).test(norm)) {
    penalty += 0.2;
  }
  const priceDigits = String(chips.priceBand ?? '').match(/(\d{2,4})억/)?.[1];
  if (priceDigits && norm.includes(`${priceDigits}억`)) {
    penalty += 0.15;
  }
  const regLast = String(chips.region ?? '').trim().split(/\s+/).pop() ?? '';
  if (regLast.length >= 2 && new RegExp(`^${regLast}(?:일대|소재|위치|인근)$`).test(norm)) {
    penalty += 0.25;
  }
  return penalty;
}

function getSemanticClusters(text: string): string[] {
  const out: string[] = [];
  if (/더블\s*역세권|트리플\s*역세권|지하철\s*[2-9]개|복수\s*노선|환승역/.test(text)) {
    out.push('multi_station_cluster');
  }
  if (/도보\s*\d+\s*분/.test(text)) {
    const m = text.match(/도보\s*(\d+)\s*분/);
    if (m) out.push(`walk_min_${m[1]}`);
  }
  if (/(?:도시\s*개발|플랫폼시티|신도시급?|GTX)[^\n]*수혜|수혜\s*(?:지역|권역)/.test(text)) {
    out.push('dev_catalyst_cluster');
  }
  const rentM = text.match(/([\d,]+(?:천?만원대|억원대))/);
  if (rentM && /월세|임대료/.test(text)) {
    out.push(`rent_${rentM[1].replace(/,/g, '')}`);
  }
  if (/자주식\s*주차|주차\s*\d+대/.test(text)) {
    out.push('parking_cluster');
  }
  return out;
}

function extractKeyBigrams(s: string): Set<string> {
  const tokens = s
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  const set = new Set<string>();
  for (const t of tokens) set.add(t);
  return set;
}

function computeTokenJaccard(a: string, b: string): number {
  const setA = extractKeyBigrams(a);
  const setB = extractKeyBigrams(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  for (const t of setA) {
    if (setB.has(t)) inter += 1;
  }
  const union = setA.size + setB.size - inter;
  return union > 0 ? inter / union : 0;
}

function computeSetSynergy(params: {
  headline: string;
  triple: readonly [RerankCandidateInput, RerankCandidateInput, RerankCandidateInput];
  alphas: readonly [DealCardAlphaCode, DealCardAlphaCode, DealCardAlphaCode];
  isRedundantWithHeadline: (headline: string, point: string) => boolean;
  chips?: { region?: string; use?: string; area?: string; priceBand?: string };
}): number {
  const { headline, triple, alphas, isRedundantWithHeadline, chips } = params;

  // 1) Axis spread (0 ~ 1): 서로 다른 축 수 / 3
  const uniqueAxes = new Set(triple.map((c) => c.axis)).size;
  const axisSpread = uniqueAxes / 3;

  // 2) Role flow (0 ~ 1): 서로 다른 알파코드 + 1번 슬롯이 2·3번보다 강한 훅인지
  const uniqueAlphas = new Set(alphas).size;
  const roleFlow = uniqueAlphas === 3 ? 1.0 : uniqueAlphas === 2 ? 0.5 : 0.0;

  // 3) Novelty (0 ~ 1): 제목-본문 중복 및 본문 간 어휘 중복, 칩 에코 억제
  let overlapSum = 0;
  for (const pt of triple) {
    if (isRedundantWithHeadline(headline, pt.text)) {
      overlapSum += 0.65;
    } else {
      overlapSum += computeTokenJaccard(headline, pt.text) * 0.5;
    }
    overlapSum += computeChipEchoPenalty(pt.text, chips);
  }
  overlapSum += computeTokenJaccard(triple[0].text, triple[1].text) * 0.5;
  overlapSum += computeTokenJaccard(triple[1].text, triple[2].text) * 0.5;
  overlapSum += computeTokenJaccard(triple[0].text, triple[2].text) * 0.5;
  const novelty = Math.max(0, 1 - overlapSum / 2.2);

  return 0.4 * roleFlow + 0.3 * axisSpread + 0.3 * novelty;
}

// ── 6. 조합 단위 전수 리랭커 + 4렌즈 예비 트레이 + 교체 시뮬레이션 ───────────────────

export function rerankDealCardCombo<T extends RerankCandidateInput>(params: {
  headlineCandidates: readonly string[];
  candidatePool: readonly T[];
  factBook: DealCardFactBook;
  memoText?: string;
  chips?: { region?: string; use?: string; area?: string; priceBand?: string };
  injectedFewShotPhrases?: readonly string[];
  isRedundantWithHeadline: (headline: string, point: string) => boolean;
}): ComboRerankResult<T> {
  const {
    headlineCandidates,
    candidatePool,
    factBook,
    memoText = '',
    chips,
    injectedFewShotPhrases = [],
    isRedundantWithHeadline,
  } = params;

  const cleanHeadlines = Array.from(
    new Set(headlineCandidates.map((h) => String(h ?? '').trim()).filter(Boolean)),
  ).slice(0, 3);
  if (cleanHeadlines.length === 0) cleanHeadlines.push('');

  // 사전 후보 주석화 + 4대 표지어·8자 복붙·미검증 추정치 필터링
  type Annotated = {
    idx: number;
    candidate: T;
    alphaCode: DealCardAlphaCode;
    buyerLens: BuyerLens;
    clusters: string[];
    baseLineScore: number;
    eligibleForTop3: boolean;
  };

  const annotated: Annotated[] = candidatePool.map((candidate, idx) => {
    const alphaCode =
      candidate.alphaCode ?? inferAlphaCodeFromLine(candidate.text, candidate.axis);
    const buyerLens = inferBuyerLensFromAlphaCode(alphaCode);
    const clusters = getSemanticClusters(candidate.text);
    const truthCheck = validateFourTruthMarkers(candidate.text, factBook, memoText);
    const leakHit = hasFewShotCopyLeak(candidate.text, injectedFewShotPhrases, 8);
    const lint = inspectDealCardStyleAntiPatterns(candidate.text);

    // 미검증 경제 추정치(CASE-02 미검증 저평가 갭 · CASE-03 미검증 4.2년 손익분기)는 Top-3 승격 차단(예비 격리)
    const isUnverifiedCompGap =
      alphaCode === 'comp_price_gap' &&
      /실거래[^\n]{0,12}(?:저평가|하회|저렴|할인)/.test(candidate.text) &&
      !factBook.economicEstimates.compGapVerified;
    const isUnverifiedBep =
      /손익분기/.test(candidate.text) && !factBook.economicEstimates.bepVerified;

    const A = getAlphaFitScore(factBook.subPosture, alphaCode, candidate.source);
    const B = computeBenefitDensity(candidate.text);
    const C = computeCraftCompactness(candidate.text);
    const T_pol = computePositiveTruthfulPolarity(candidate.text);
    const chipPen = computeChipEchoPenalty(candidate.text, chips);
    const baseLineScore = Math.max(
      0,
      0.3 * A + 0.25 * B + 0.2 * C + 0.1 * T_pol - chipPen * 0.5,
    );

    const eligibleForTop3 =
      truthCheck.ok &&
      !leakHit &&
      !lint.hasHardBlock &&
      !isUnverifiedCompGap &&
      !isUnverifiedBep;

    return {
      idx,
      candidate,
      alphaCode,
      buyerLens,
      clusters,
      baseLineScore,
      eligibleForTop3,
    };
  });

  // Top-3 후보 풀 (최대 10개 상한으로 조합 탐색 폭 제어: 3 * 10 * 9 * 8 = 2,160 이내)
  const top3Eligible = annotated
    .filter((a) => a.eligibleForTop3)
    .sort((a, b) => b.baseLineScore - a.baseLineScore)
    .slice(0, 10);

  const searchPool =
    top3Eligible.length >= 3
      ? top3Eligible
      : annotated.sort((a, b) => b.baseLineScore - a.baseLineScore).slice(0, 10);

  let bestScore = -Infinity;
  let bestHeadline = cleanHeadlines[0];
  let bestTriple: [Annotated, Annotated, Annotated] | null = null;

  const hasClusterConflict = (a: Annotated, b: Annotated): boolean => {
    if (a.alphaCode === b.alphaCode) return true;
    for (const cl of a.clusters) {
      if (b.clusters.includes(cl)) return true;
    }
    return false;
  };

  if (searchPool.length >= 3) {
    for (const h of cleanHeadlines) {
      for (let i = 0; i < searchPool.length; i++) {
        const c1 = searchPool[i];
        for (let j = 0; j < searchPool.length; j++) {
          if (j === i) continue;
          const c2 = searchPool[j];
          if (hasClusterConflict(c1, c2)) continue;
          for (let k = 0; k < searchPool.length; k++) {
            if (k === i || k === j) continue;
            const c3 = searchPool[k];
            if (hasClusterConflict(c1, c3) || hasClusterConflict(c2, c3)) continue;

            const weightedLineSum =
              SLOT_WEIGHTS[0] * c1.baseLineScore +
              SLOT_WEIGHTS[1] * c2.baseLineScore +
              SLOT_WEIGHTS[2] * c3.baseLineScore;

            const synergy = computeSetSynergy({
              headline: h,
              triple: [c1.candidate, c2.candidate, c3.candidate],
              alphas: [c1.alphaCode, c2.alphaCode, c3.alphaCode],
              isRedundantWithHeadline,
              chips,
            });

            // 1번 슬롯에 제목 중복이 오면 추가 감점
            const headDupPen = isRedundantWithHeadline(h, c1.candidate.text) ? 0.15 : 0;
            const total = 100 * (weightedLineSum + 0.15 * synergy - headDupPen);

            if (total > bestScore) {
              bestScore = total;
              bestHeadline = h;
              bestTriple = [c1, c2, c3];
            }
          }
        }
      }
    }
  }

  // 클러스터 제약이 너무 빡빡해 조합이 0개이면 상위 3개 안전 폴백
  if (!bestTriple) {
    const fallback3 = searchPool.slice(0, 3);
    const chosenIdxs = new Set(fallback3.map((x) => x.idx));
    return {
      selectedHeadline: bestHeadline,
      recommendedList: fallback3.map((x) => x.candidate),
      reserveList: annotated.filter((x) => !chosenIdxs.has(x.idx)).map((x) => x.candidate),
      scoredReserves: annotated
        .filter((x) => !chosenIdxs.has(x.idx))
        .map((x) => ({
          candidate: x.candidate,
          alphaCode: x.alphaCode,
          buyerLens: x.buyerLens,
          lineScore: Math.round(x.baseLineScore * 100),
          allowedSlots: [0, 1, 2],
        })),
      winningComboScore: 0,
    };
  }

  const chosenSet = new Set(bestTriple.map((x) => x.idx));
  const chosenLenses = new Set(bestTriple.map((x) => x.buyerLens));
  const remaining = annotated.filter((x) => !chosenSet.has(x.idx));

  // 4-Lens Reserve Tray 정렬: Top-3가 다루지 않은 매수 성향 렌즈 최고 후보를 먼저 1개씩 배치
  const lensOrder: BuyerLens[] = ['cashflow', 'asset', 'self_use', 'dev'];
  const orderedReserves: Annotated[] = [];
  const usedReserveIdxs = new Set<number>();

  for (const lens of lensOrder) {
    if (chosenLenses.has(lens)) continue;
    const bestForLens = remaining
      .filter((r) => r.buyerLens === lens && !usedReserveIdxs.has(r.idx))
      .sort((a, b) => b.baseLineScore - a.baseLineScore)[0];
    if (bestForLens) {
      orderedReserves.push(bestForLens);
      usedReserveIdxs.add(bestForLens.idx);
    }
  }
  for (const rest of remaining
    .filter((r) => !usedReserveIdxs.has(r.idx))
    .sort((a, b) => b.baseLineScore - a.baseLineScore)) {
    orderedReserves.push(rest);
  }

  // simulateEachAllowedSwap: 각 예비 후보를 슬롯 0, 1, 2에 대입해 중복/표지어 안전 슬롯만 허용
  const scoredReserves: Array<ScoredReserveCandidate<T>> = orderedReserves.map((res) => {
    const allowedSlots: Array<0 | 1 | 2> = [];
    const truthOk = validateFourTruthMarkers(res.candidate.text, factBook, memoText).ok;
    if (truthOk) {
      for (const slot of [0, 1, 2] as const) {
        const others = bestTriple!.filter((_x, idx) => idx !== slot);
        const conflictsOther = others.some(
          (o) =>
            o.candidate.text.replace(/\s+/g, '') === res.candidate.text.replace(/\s+/g, '') ||
            hasClusterConflict(o, res),
        );
        const redundantHead = isRedundantWithHeadline(bestHeadline, res.candidate.text);
        if (!conflictsOther && !redundantHead) {
          allowedSlots.push(slot);
        }
      }
    }
    return {
      candidate: res.candidate,
      alphaCode: res.alphaCode,
      buyerLens: res.buyerLens,
      lineScore: Math.round(res.baseLineScore * 100),
      allowedSlots,
    };
  });

  return {
    selectedHeadline: bestHeadline,
    recommendedList: bestTriple.map((x) => x.candidate),
    reserveList: scoredReserves.map((r) => r.candidate),
    scoredReserves,
    winningComboScore: Math.round(bestScore * 10) / 10,
  };
}

export { ALPHA_CODE_TO_AXIS };
