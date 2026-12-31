/**
 * @file src/lib/deal-card/golden-reference-selector.ts
 * @description 3대 프론티어 LLM(Claude · ChatGPT · Gemini) 포용 정합 모범 레퍼런스 DB(49건 + F2B 58건)에서
 *              현재 생성 대상 매물의 포스처·가격대·엣지 특성에 맞는 동적 Few-Shot 예시를 선택한다.
 *
 * 안전 설계:
 * - [R] 블록은 userPrompt에만 주입하고 factContext(숫자 허용 원장)에는 절대 넣지 않는다.
 *   따라서 LLM이 레퍼런스의 숫자를 복사하더라도 후단 stripUngroundedNumbers가 100% 차단한다.
 * - 동일 법정동/권역 매물은 Few-Shot 후보에서 제외해 역명·상권 오염(Self/Neighbor Contamination)을 원천 방지한다.
 */

import goldenDbJson from '@/domain/deal-card/reference-db/dealcard-golden-references.v1.json';
import type { DealCardPointAxis, DealCardPosture } from '@/lib/deal-card/card4-schema';

export type PromotedPriceTierBand = '50_100_eok' | '100_250_eok' | '250_500_eok';

export interface PromotedGoldenReferencePoint {
  text: string;
  axis: DealCardPointAxis;
  provenance: 'memo' | 'public' | 'derived_band';
  benefitNote?: string;
}

export interface PromotedGoldenReferenceCard {
  refId: string;
  origin: 'seed_rewrite' | 'public_web_listing';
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

const PROMOTED_REFERENCES = (goldenDbJson.references ?? []) as unknown as readonly PromotedGoldenReferenceCard[];
const PROMOTED_F2B_PATTERNS = (goldenDbJson.featureToBenefitPatterns ??
  []) as unknown as readonly PromotedFeatureToBenefitItem[];

export function getPromotedDealCardReferences(): readonly PromotedGoldenReferenceCard[] {
  return PROMOTED_REFERENCES;
}

export function getPromotedFeatureToBenefitPatterns(): readonly PromotedFeatureToBenefitItem[] {
  return PROMOTED_F2B_PATTERNS;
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
  if (f.conditionalYieldHint) {
    tags.push('conditional_yield');
  }
  if (f.priceCompetitiveness) {
    tags.push('seller_distress_scrub');
  }
  if (params.verifiedPublicFacts && Object.keys(params.verifiedPublicFacts).length > 0) {
    tags.push('trusted_public_enrichment');
  }
  if (f.multiStationHint) {
    tags.push('double_station_rnd_hq', 'one_station_two_lines');
  }
  if (/공실/.test(memo) && /임대|월세/.test(memo)) {
    tags.push('partial_vacancy', 'lease_up_or_self_use', 'rent_free_partial_vacancy');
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

export function selectMatchedDealCardGoldenReferences(params: {
  posture: DealCardPosture;
  priceTier?: PromotedPriceTierBand;
  regionToExclude?: string;
  edgeTags?: readonly string[];
  limit?: number;
}): PromotedGoldenReferenceCard[] {
  const limit = Math.max(1, Math.min(4, params.limit ?? 2));
  const wanted = new Set(params.edgeTags ?? []);

  return [...PROMOTED_REFERENCES]
    .filter((ref) => !isSameNeighborhoodRegion(ref.region, params.regionToExclude))
    .map((ref) => {
      let score = 0;
      if (ref.posture === params.posture) score += 60;
      if (params.priceTier && ref.priceTier === params.priceTier) score += 18;
      for (const tag of ref.edgeTags) {
        if (wanted.has(tag)) score += 16;
      }
      score += Math.min(9, (ref.contributedBy?.length ?? 1) * 3);
      score += (ref.rubricScore100 ?? 85) * 0.1;
      return { ref, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.ref);
}

export function formatDealCardGoldenFewShotSection(params: {
  postureTitle: string;
  region?: string;
  use?: string;
  priceBand?: string;
  facts?: Record<string, string | number | boolean | undefined>;
  verifiedPublicFacts?: Record<string, string | number | boolean | undefined>;
}): string {
  if (PROMOTED_REFERENCES.length === 0) return '';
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

  const matchedRefs = selectMatchedDealCardGoldenReferences({
    posture,
    priceTier,
    regionToExclude: params.region,
    edgeTags,
    limit: 2,
  });

  const matchedPatterns = PROMOTED_F2B_PATTERNS.filter(
    (p) => p.posture === posture || p.posture === 'all',
  ).slice(0, 2);

  if (matchedRefs.length === 0) return '';

  const lines: string[] = [];
  matchedRefs.forEach((ref, idx) => {
    const pts = ref.goldTop3Points.map((p) => `"${p.text}"(${p.axis})`).join(', ');
    lines.push(
      `- 모범사례${idx + 1}(${ref.priceBand}·${ref.use}): 제목="${ref.goldHeadline}" | 추천3줄=[${pts}]`,
    );
  });
  if (matchedPatterns.length > 0) {
    const patStr = matchedPatterns
      .map((p) => `× "${p.badCopyExample}" → ○ "${p.goodBenefitCopy}"`)
      .join(' / ');
    lines.push(`- 실익변환 대조: ${patStr}`);
  }
  return lines.join('\n');
}
