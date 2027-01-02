/**
 * @file src/lib/deal-card/golden-reference-selector.ts
 * @description 4자 통합(Antigravity + Gemini + Claude + ChatGPT) 모범 레퍼런스 DB v2 선택기:
 *   1. qualityTier 분리: 검수 골드('gold')만 문형 참조 1순위, 공개매물('fact_only')은 직접 모방 금지·골격 보조만 허용
 *   2. MMR (λ = 0.68) 다양성 선택: 동일 전략 골드 + 경계 반례(Bad→Gold) + 보완 축 F2B 3슬롯 조합
 *   3. 탈어휘화(De-lexicalization): 고유 역명·동명·숫자를 {자리표시자}로 치환해 어휘 복붙·환각 원천 차단
 *   4. injectedPhrases 반환: 후단 combo-reranker가 8자 연속 복붙 누출을 자동 차단할 수 있게 연계
 */

import goldenDbJson from '@/domain/deal-card/reference-db/dealcard-golden-references.v1.json';
import type { DealCardPointAxis, DealCardPosture } from '@/lib/deal-card/card4-schema';

export type PromotedPriceTierBand = '50_100_eok' | '100_250_eok' | '250_500_eok';
export type ReferenceQualityTier = 'gold' | 'silver' | 'fact_only';

export interface PromotedGoldenReferencePoint {
  text: string;
  axis: DealCardPointAxis;
  provenance: 'memo' | 'public' | 'derived_band';
  benefitNote?: string;
}

export interface PromotedGoldenReferenceCard {
  refId: string;
  origin: 'seed_rewrite' | 'public_web_listing';
  qualityTier?: ReferenceQualityTier;
  seedId?: string;
  priceTier: PromotedPriceTierBand;
  posture: DealCardPosture;
  region: string;
  use: string;
  areaBand: string;
  priceBand: string;
  edgeTags: string[];
  goldHeadline: string;
  goldTop3Points: [
    PromotedGoldenReferencePoint,
    PromotedGoldenReferencePoint,
    PromotedGoldenReferencePoint,
  ];
  reservePoints: PromotedGoldenReferencePoint[];
  contributedBy: string[];
  rubricScore100?: number;
}

export interface PromotedFeatureToBenefitItem {
  id: string;
  posture: DealCardPosture | 'all';
  rawFeatureExample: string;
  badCopyExample: string;
  goodBenefitCopy: string;
  rationale: string;
  contributedBy?: string[];
}

export interface DealCardFewShotBundle {
  sectionText: string;
  injectedPhrases: string[];
  selectedRefIds: string[];
}

/** 4자 통합 8대 결손 니치 최소 대조쌍(Bad → Gold) — DB v2 증강 코어 */
export const WAVE3_CONTRASTIVE_EDGE_PAIRS: ReadonlyArray<
  PromotedFeatureToBenefitItem & { edgeTag: string }
> = [
  {
    id: 'W3-EDGE-01',
    posture: 'income',
    edgeTag: 'landmark_vs_tenant',
    rawFeatureExample: 'OO병원 사거리 인근, 대지 300평대, 자주식 주차 22대',
    badCopyExample: '병의원·의료 업종 입점',
    goodBenefitCopy: '대지 300평대, 자주식 주차 20대 이상 확보',
    rationale: '교차로 지명 안의 병원은 주변 지명이므로 임차 업종으로 오인 금지',
  },
  {
    id: 'W3-EDGE-02',
    posture: 'income',
    edgeTag: 'partial_vacancy',
    rawFeatureExample: '1층 대형 카페·지상 오피스 10개 호실 만실, 지하 1층 공실',
    badCopyExample: '전층 만실 운영 / 지하 1층 공실 있음',
    goodBenefitCopy: '지상 오피스 10개 호실 만실 / 지하 1층 공실, 추가 임대 여력',
    rationale: '만실 범위를 지상층으로 한정하고 지하 공실은 추가 임대 여력으로 전환',
  },
  {
    id: 'W3-EDGE-03',
    posture: 'value_add',
    edgeTag: 'seller_handover',
    rawFeatureExample: '매도인 책임 명도 조건, 일부 완료·잔여 협의 중',
    badCopyExample: '전층 명도 미합의·입주 협의 / 명도 완료 즉시 착공',
    goodBenefitCopy: '매도인 명도 조건(일부 완료·잔여 협의)',
    rationale: '매도인 책임 주체와 진행 상태를 보존해 오탐·과장 모두 차단',
  },
  {
    id: 'W3-EDGE-04',
    posture: 'owner_occupied',
    edgeTag: 'partial_owner_hq',
    rawFeatureExample: '2·4·5층 공실 즉시 입주, 연 임차료 약 7.5억 절감',
    badCopyExample: '전층 즉시 입주 사옥 / 공간 배치 여지',
    goodBenefitCopy: '2·4·5층 공실, 잔금 후 즉시 입주 / 자가 전환 시 연 7억대 절감 추정',
    rationale: '입주 층 범위를 명시하고 절감액은 추정 표지어로 정직하게 소구',
  },
  {
    id: 'W3-EDGE-05',
    posture: 'all',
    edgeTag: 'sparse_public_enriched',
    rawFeatureExample: '2018년 준공, 주차 20대 이상, 승강기 보유, 준공업지역',
    badCopyExample: '임차인과 방문객 편의를 위한 주차 20대 이상',
    goodBenefitCopy: '2010년대 준공, 사옥급 업무시설 / 주차 20대 이상·승강기 완비',
    rationale: '자명한 수혜자·번역체 관형절을 제거하고 16~24자 체언 명사구로 압축',
  },
  {
    id: 'W3-EDGE-06',
    posture: 'income',
    edgeTag: 'low_yield_core_pivot',
    rawFeatureExample: '실투자 수익률 2.1%, 1층 약국·상층 내과, 2·9호선 환승역 5분',
    badCopyExample: '실투자 수익률 2%대 저수익',
    goodBenefitCopy: '약국·내과 입점, 생활밀착 근생 / 2·9호선 환승역 도보 5분 입지',
    rationale: '3.5% 미만 저수익 수치는 노출 차단하고 입지·필수 업종·자산가치로 피벗',
  },
  {
    id: 'W3-EDGE-07',
    posture: 'income',
    edgeTag: 'jeonse_mixed_honesty',
    rawFeatureExample: '월세 합계 3,200만원 + 3층 전세 보증금 4억 원 혼재',
    badCopyExample: '전층 월세 고수익 / 전세 보증금 부담',
    goodBenefitCopy: '임대보증금 승계, 초기 자금 부담 완화',
    rationale: '전세금을 임의 월세로 환산하지 않고 초기 자금 경감 실익과 참고 고지 분리',
  },
  {
    id: 'W3-EDGE-08',
    posture: 'all',
    edgeTag: 'mixed_parking_honesty',
    rawFeatureExample: '자주식 12대 + 기계식 9대(총 21대), 승강기 1대',
    badCopyExample: '자주식 주차 20대 이상 확보',
    goodBenefitCopy: '주차 20대 이상(자주식·기계식)·승강기 완비',
    rationale: '기계식 포함 총대수를 자주식 단독 대수로 과장 금지',
  },
];

const PROMOTED_REFERENCES = (
  (goldenDbJson.references ?? []) as unknown as PromotedGoldenReferenceCard[]
).map((ref) => ({
  ...ref,
  qualityTier:
    ref.qualityTier ??
    (ref.origin === 'seed_rewrite'
      ? 'gold'
      : (ref.contributedBy?.length ?? 0) >= 2 && (ref.rubricScore100 ?? 0) >= 90
        ? 'silver'
        : 'fact_only'),
}));

const PROMOTED_F2B_PATTERNS = [
  ...WAVE3_CONTRASTIVE_EDGE_PAIRS,
  ...((goldenDbJson.featureToBenefitPatterns ?? []) as unknown as PromotedFeatureToBenefitItem[]),
];

export function getPromotedDealCardReferences(): readonly PromotedGoldenReferenceCard[] {
  return PROMOTED_REFERENCES;
}

export function getPromotedFeatureToBenefitPatterns(): readonly PromotedFeatureToBenefitItem[] {
  return PROMOTED_F2B_PATTERNS;
}

/**
 * 레퍼런스 문구에서 타 매물의 고유 역명·동명·구체 금액/면적 숫자를 자리표시자로 탈어휘화한다.
 * LLM이 문장 구조·리듬만 학습하고 타 매물 역명·숫자를 복사하는 앵커링 환각을 원천 차단한다.
 */
export function delexicalizeReferenceLine(text: string): string {
  return String(text ?? '')
    .replace(/([가-힣0-9]{2,6}·)?[가-힣0-9]{2,6}역/g, (m) =>
      /(?:지역|권역|(?<!입)구역|영역|광역|(?<!대)전역|내역)$/.test(m) ? m : '{역명}',
    )
    .replace(/도보\s*\d+(?:~\d+)?분/g, '도보 {N}분')
    .replace(/(?:월\s*임대료|월세|계약\s*월세)\s*[\d,]+(?:천?만원대|억원대)/g, '월 임대료 {월세구간}')
    .replace(/(?:대지|연면적)\s*[\d,]+평대/g, (m) =>
      m.startsWith('대지') ? '대지 {면적구간}' : '연면적 {면적구간}',
    )
    .replace(/\d+억(?:원)?대/g, '{금액구간}')
    .replace(/(?:19|20)\d0년대/g, '{준공연대}')
    .replace(/[가-힣]{2,5}(?:구\s+[가-힣0-9]{2,5}동(?:\d+가)?|동(?:\d+가)?)/g, (m) =>
      /^(?:유동|변동|연동|자동|공동|활동|운동|이동|전동|단독)/.test(m) ? m : '{권역}',
    )
    .trim();
}

export function inferDealCardPostureFromPromptInput(params: {
  postureTitle?: string;
  use?: string;
  facts?: Record<string, string | number | boolean | undefined>;
}): DealCardPosture {
  const joined = `${params.postureTitle ?? ''} ${params.use ?? ''} ${String(params.facts?.memoSummary ?? '')}`;
  if (/사옥|자가\s*사용|owner_occupied/i.test(params.postureTitle ?? '')) return 'owner_occupied';
  if (/신축|개발|밸류|리모델링|value_add/i.test(params.postureTitle ?? '')) return 'value_add';
  if (/임대|수익|income/i.test(params.postureTitle ?? '')) return 'income';
  if (/신축\s*부지|개발\s*부지/.test(joined)) return 'value_add';
  if (/사옥/.test(joined)) return 'owner_occupied';
  return 'income';
}

export function inferDealCardPriceTierFromBand(priceBand?: string): PromotedPriceTierBand {
  const m = String(priceBand ?? '').match(/(\d[\d,]*)\s*억/);
  if (!m) return '100_250_eok';
  const eok = parseInt(m[1]!.replace(/,/g, ''), 10);
  if (!Number.isFinite(eok)) return '100_250_eok';
  if (eok < 100) return '50_100_eok';
  if (eok < 250) return '100_250_eok';
  return '250_500_eok';
}

export function inferDealCardEdgeTagsFromFacts(params: {
  region?: string;
  use?: string;
  facts?: Record<string, string | number | boolean | undefined>;
  verifiedPublicFacts?: Record<string, string | number | boolean | undefined>;
}): string[] {
  const tags: string[] = [];
  const f = params.facts ?? {};
  const memo = `${String(f.memoSummary ?? '')} ${String(f.occupancyStatus ?? '')}`;
  const cleanReg = String(params.region ?? '').trim();

  if (/^(?:도심권|강남권|여의도권|(?:중|서|동|남|북)구|[가-힣]{2,5}구)$/.test(cleanReg)) {
    tags.push('gu_blind', 'multi_lot_gu_blind', 'double_station_gu_blind');
  }
  if (typeof f.yieldPct === 'number' && f.yieldPct > 0 && f.yieldPct < 3.5) {
    tags.push('low_yield_core_pivot', 'low_yield');
  }
  if (f.conditionalYieldHint) tags.push('conditional_yield');
  if (f.priceCompetitiveness) tags.push('seller_distress_scrub');
  if (params.verifiedPublicFacts && Object.keys(params.verifiedPublicFacts).length > 0) {
    tags.push('trusted_public_enrichment', 'sparse_public_enriched');
  }
  if (f.multiStationHint) tags.push('double_station_rnd_hq', 'one_station_two_lines');
  if (/사거리|교차로|앞|인근/.test(memo) && /병원|은행|약국/.test(memo)) {
    tags.push('landmark_vs_tenant');
  }
  if (/공실/.test(memo) && /임대|월세|만실/.test(memo)) {
    tags.push('partial_vacancy', 'lease_up_or_self_use', 'rent_free_partial_vacancy');
  }
  if (/공실/.test(memo) && /사옥|입주/.test(memo)) {
    tags.push('partial_owner_hq');
  }
  if (/명도\s*완료/.test(memo)) {
    tags.push('full_vacant_handover', 'zero_rent_remodel');
  } else if (/잔금\s*시/.test(memo)) {
    tags.push('closing_handover_tense', 'upper_hq_lower_bank_hybrid');
  } else if (/명도/.test(memo)) {
    tags.push('seller_handover', 'negotiated_entry', 'full_handover_possible');
  }
  if (/전세/.test(memo)) {
    tags.push('jeonse_mixed_honesty', 'multi_floor_rent_sum');
  } else if (f.totalMonthlyRentBand) {
    tags.push('multi_floor_rent_sum');
  }
  if (/기계식/.test(memo) && /자주식/.test(memo)) {
    tags.push('mixed_parking_honesty');
  }
  if (f.remodelingYear || /리모델링|대수선/.test(memo)) {
    tags.push('remodel_decade_band', 'remodeled', 'recent_major_repair');
  }
  if (/신축\s*부지|개발\s*부지/.test(`${params.use ?? ''} ${memo}`)) {
    tags.push('dev_site_no_temp_rent', 'commercial_zoning_corner', 'far_headroom');
  }
  if (/코너|각지/.test(`${String(f.roadContact ?? '')} ${memo}`)) {
    tags.push('boulevard_corner', 'two_roads', 'park_front_corner');
  }
  return tags;
}

function isSameNeighborhoodRegion(regionA?: string, regionB?: string): boolean {
  const a = String(regionA ?? '').trim();
  const b = String(regionB ?? '').trim();
  if (!a || !b) return false;
  if (a === b) return true;
  const dongA = a.match(/([가-힣0-9]{2,8}(?:동(?:\d+가)?|[1-9]가))$/)?.[1];
  const dongB = b.match(/([가-힣0-9]{2,8}(?:동(?:\d+가)?|[1-9]가))$/)?.[1];
  return Boolean(dongA && dongB && dongA === dongB);
}

function computeRefSimilarity(a: PromotedGoldenReferenceCard, b: PromotedGoldenReferenceCard): number {
  const tagsA = new Set(a.edgeTags);
  const tagsB = new Set(b.edgeTags);
  let tagInter = 0;
  for (const t of tagsA) if (tagsB.has(t)) tagInter += 1;
  const tagUnion = tagsA.size + tagsB.size - tagInter;
  const tagSim = tagUnion > 0 ? tagInter / tagUnion : 0;

  const axesA = a.goldTop3Points.map((p) => p.axis).join('|');
  const axesB = b.goldTop3Points.map((p) => p.axis).join('|');
  const axisSim = axesA === axesB ? 1 : 0.35;

  return 0.6 * tagSim + 0.4 * axisSim;
}

/**
 * MMR (λ = 0.68) 기반 레퍼런스 선택:
 * - qualityTier === 'gold' (검증 골드)에 최우선 가중치 부여, 'fact_only'는 골드 부족 시에만 보조 사용
 * - 2번째 선택부터 이미 선택된 카드와 엣지/축 중복을 페널티 처리해 문형 고착 방지
 */
export function selectMatchedDealCardGoldenReferences(params: {
  posture: DealCardPosture;
  priceTier?: PromotedPriceTierBand;
  regionToExclude?: string;
  edgeTags?: readonly string[];
  limit?: number;
}): PromotedGoldenReferenceCard[] {
  const limit = Math.max(1, Math.min(4, params.limit ?? 2));
  const wanted = new Set(params.edgeTags ?? []);
  const lambda = 0.68;

  const eligible = PROMOTED_REFERENCES.filter(
    (ref) => !isSameNeighborhoodRegion(ref.region, params.regionToExclude),
  );
  // 검수된 gold/silver 우선 풀 (충분하면 fact_only 제외)
  const verifiedPool = eligible.filter((r) => r.qualityTier !== 'fact_only');
  const pool = verifiedPool.length >= limit ? verifiedPool : eligible;

  const relScores = new Map<string, number>();
  for (const ref of pool) {
    let rel = 0;
    if (ref.posture === params.posture) rel += 0.42;
    if (params.priceTier && ref.priceTier === params.priceTier) rel += 0.08;
    const tagHits = ref.edgeTags.filter((t) => wanted.has(t)).length;
    rel += Math.min(0.32, tagHits * 0.12);
    rel += ref.qualityTier === 'gold' ? 0.12 : ref.qualityTier === 'silver' ? 0.06 : 0.0;
    rel += Math.min(0.06, ((ref.rubricScore100 ?? 85) - 70) / 500);
    relScores.set(ref.refId, rel);
  }

  const selected: PromotedGoldenReferenceCard[] = [];
  const remaining = [...pool];

  while (selected.length < limit && remaining.length > 0) {
    let bestIdx = 0;
    let bestMmr = -Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      const rel = relScores.get(cand.refId) ?? 0;
      const maxSim =
        selected.length === 0
          ? 0
          : Math.max(...selected.map((s) => computeRefSimilarity(cand, s)));
      const mmr = lambda * rel - (1 - lambda) * maxSim;
      if (mmr > bestMmr) {
        bestMmr = mmr;
        bestIdx = i;
      }
    }
    selected.push(remaining.splice(bestIdx, 1)[0]);
  }

  return selected;
}

export function buildDealCardFewShotBundle(params: {
  postureTitle: string;
  region?: string;
  use?: string;
  priceBand?: string;
  facts?: Record<string, string | number | boolean | undefined>;
  verifiedPublicFacts?: Record<string, string | number | boolean | undefined>;
}): DealCardFewShotBundle {
  if (PROMOTED_REFERENCES.length === 0) {
    return { sectionText: '', injectedPhrases: [], selectedRefIds: [] };
  }
  const posture = inferDealCardPostureFromPromptInput({
    postureTitle: params.postureTitle,
    use: params.use,
    facts: params.facts,
  });
  const priceTier = inferDealCardPriceTierFromBand(params.priceBand);
  const edgeTags = inferDealCardEdgeTagsFromFacts({
    region: params.region,
    use: params.use,
    facts: params.facts,
    verifiedPublicFacts: params.verifiedPublicFacts,
  });
  const wantedSet = new Set(edgeTags);

  const matchedRefs = selectMatchedDealCardGoldenReferences({
    posture,
    priceTier,
    regionToExclude: params.region,
    edgeTags,
    limit: 2,
  });

  // 경계 반례(Bad→Gold) 우선 매칭 + 일반 F2B 1건 보강
  const edgeContrastive = WAVE3_CONTRASTIVE_EDGE_PAIRS.filter(
    (p) => (p.posture === posture || p.posture === 'all') && wantedSet.has(p.edgeTag),
  );
  const fallbackF2b = PROMOTED_F2B_PATTERNS.filter(
    (p) => (p.posture === posture || p.posture === 'all') && !edgeContrastive.includes(p as never),
  );
  const matchedPatterns = [...edgeContrastive.slice(0, 2), ...fallbackF2b].slice(0, 2);

  if (matchedRefs.length === 0 && matchedPatterns.length === 0) {
    return { sectionText: '', injectedPhrases: [], selectedRefIds: [] };
  }

  const lines: string[] = [];
  const injectedPhrases: string[] = [];

  matchedRefs.forEach((ref, idx) => {
    const delexHead = delexicalizeReferenceLine(ref.goldHeadline);
    const delexPts = ref.goldTop3Points.map(
      (p) => `"${delexicalizeReferenceLine(p.text)}"(${p.axis})`,
    );
    injectedPhrases.push(ref.goldHeadline, ...ref.goldTop3Points.map((p) => p.text));
    lines.push(
      `- 문형골격${idx + 1}(${ref.qualityTier ?? 'gold'}·${ref.use}): 제목="${delexHead}" | 3줄=[${delexPts.join(', ')}]`,
    );
  });

  if (matchedPatterns.length > 0) {
    const patStr = matchedPatterns
      .map((p) => `× "${p.badCopyExample}" → ○ "${p.goodBenefitCopy}"`)
      .join(' / ');
    lines.push(`- 경계·실익 대조: ${patStr}`);
  }

  return {
    sectionText: lines.join('\n'),
    injectedPhrases,
    selectedRefIds: matchedRefs.map((r) => r.refId),
  };
}

export function formatDealCardGoldenFewShotSection(params: {
  postureTitle: string;
  region?: string;
  use?: string;
  priceBand?: string;
  facts?: Record<string, string | number | boolean | undefined>;
  verifiedPublicFacts?: Record<string, string | number | boolean | undefined>;
}): string {
  return buildDealCardFewShotBundle(params).sectionText;
}
