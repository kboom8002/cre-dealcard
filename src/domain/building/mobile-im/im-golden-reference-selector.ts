/**
 * @file src/domain/building/mobile-im/im-golden-reference-selector.ts
 * @description 3대 프론티어 LLM 포용 정합 IM 모범 레퍼런스 SSoT DB(`im-golden-references.v1.json`) v2 선택기:
 *   1. qualityTier 분리: 검수 골드('gold') 최우선, 공개매물('fact_only')은 직접 모방 배제·골격 보조만 허용
 *   2. MMR (λ = 0.68) 다양성 선택: 동일 전략 골드 + 서로 다른 축/엣지 보강 조합으로 문형 고착 방지
 *   3. 탈어휘화(De-lexicalization): 타 매물 역명·동명·정밀 금액/면적/수익률을 {자리표시자}로 치환
 *   4. injectedPhrases 반환: 후단 im-points-reranker가 10자 연속 복붙 누출을 자동 차단할 수 있게 연계
 *
 * 도메인 순수성(boundary-guard):
 * - 외부 I/O, Supabase, `src/app/*`, `next/*` 의존성 0건.
 */

import imGoldenDbJson from './reference-db/im-golden-references.v1.json';
import type { MobileIMSectionType } from './types';

export type ImRefCanonicalPosture = 'income' | 'owner_occupied' | 'development';
export type ImRefPriceTier = '50_100_eok' | '100_250_eok' | '250_500_eok';
export type ImReferenceQualityTier = 'gold' | 'silver' | 'fact_only';

export interface PromotedImPoint {
  title: string;
  body: string;
  axis: string;
}

export interface PromotedImReferenceEntry {
  refId: string;
  origin: 'seed_rewrite' | 'public_web_listing';
  qualityTier?: ImReferenceQualityTier;
  seedId?: string;
  priceTier: ImRefPriceTier;
  posture: ImRefCanonicalPosture;
  disclosureMode: 'detailed_a2' | 'strict_blind';
  region: string;
  assetLabel: string;
  priceBand: string;
  edgeTags: string[];
  goldInvestmentPoints3: [PromotedImPoint, PromotedImPoint, PromotedImPoint];
  reserveInvestmentPoints: PromotedImPoint[];
  dcToImUpgradePair?: {
    dealCardBlindPoints: [string, string, string];
    imUpgradedPoints: [PromotedImPoint, PromotedImPoint, PromotedImPoint];
    upgradePrincipleKo?: string;
  };
  slideNarratives: {
    location?: string;
    land?: string;
    leaseYield?: string;
    compsClosing?: string;
  };
  contributedBy: string[];
  rubricScore100?: number;
}

export interface PromotedImUpgradePattern {
  id: string;
  posture: ImRefCanonicalPosture | 'all';
  slot: string;
  rawFactOrTeaserExample: string;
  badImCopyExample: string;
  goodImCopyExample: string;
  rationale: string;
}

export interface ImFactEdgeHints {
  hasRentFree?: boolean;
  hasJeonse?: boolean;
  hasPartialVacancy?: boolean;
  isLowYield?: boolean;
  isMultiParcel?: boolean;
  hasCornerRoad?: boolean;
}

const PROMOTED_IM_REFERENCES: readonly PromotedImReferenceEntry[] = (
  (imGoldenDbJson.references ?? []) as unknown as PromotedImReferenceEntry[]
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

const PROMOTED_IM_PATTERNS = (imGoldenDbJson.imUpgradePatterns ??
  []) as unknown as readonly PromotedImUpgradePattern[];

export function getPromotedImGoldenReferences(): readonly PromotedImReferenceEntry[] {
  return PROMOTED_IM_REFERENCES;
}

export function getPromotedImUpgradePatterns(): readonly PromotedImUpgradePattern[] {
  return PROMOTED_IM_PATTERNS;
}

/**
 * IM 레퍼런스 문구에서 타 매물의 고유 역명·동명·구체 금액/면적/수익률을 자리표시자로 탈어휘화한다.
 * LLM이 기관급 문장 호흡과 논리 구조만 학습하고 타 매물 수치·역명을 복사하지 않도록 차단한다.
 */
export function delexicalizeImReferenceText(text: string): string {
  return String(text ?? '')
    .replace(/([가-힣0-9]{2,6}·)?[가-힣0-9]{2,6}역/g, (m) =>
      /(?:지역|권역|(?<!입)구역|영역|광역|(?<!대)전역|내역)$/.test(m) ? m : '{역명}',
    )
    .replace(/도보\s*\d+(?:~\d+)?분/g, '도보 {N}분')
    .replace(/\d[\d,]*억(?:\s*[\d,]+만)?\s*원/g, '{금액}')
    .replace(/(?:월\s*임대료|계약\s*월세|월세|월)\s*[\d,]+만\s*원/g, '월 임대료 {월세}')
    .replace(/[\d,.]+%/g, '{비율}%')
    .replace(/(?:약\s*)?[\d,.]+평/g, '{면적}평')
    .replace(/[\d,.]+㎡/g, '{면적}㎡')
    .replace(/[가-힣]{2,5}(?:구\s+[가-힣0-9]{2,5}동(?:\d+가)?|동(?:\d+가)?)/g, (m) =>
      /^(?:유동|변동|연동|자동|공동|활동|운동|이동|전동|단독)/.test(m) ? m : '{권역}',
    )
    .trim();
}

function mapGoldenBandToPriceTier(goldenPriceBand?: string): ImRefPriceTier {
  if (goldenPriceBand === 'B1' || goldenPriceBand === 'B2') return '50_100_eok';
  if (goldenPriceBand === 'B5') return '250_500_eok';
  return '100_250_eok';
}

function mapPostureToImRefPosture(posture?: string): ImRefCanonicalPosture {
  const norm = String(posture ?? '').toLowerCase();
  if (norm.includes('owner')) return 'owner_occupied';
  if (norm.includes('dev') || norm.includes('value')) return 'development';
  return 'income';
}

function inferWantedImEdgeTags(hints?: ImFactEdgeHints): string[] {
  if (!hints) return [];
  const tags: string[] = [];
  if (hints.hasRentFree) tags.push('rent_free_dual_yield_mandatory');
  if (hints.hasJeonse) tags.push('jeonse_return_obligation_first');
  if (hints.hasPartialVacancy) tags.push('partial_vacancy', 'partial_vacancy_honesty');
  if (hints.isLowYield) tags.push('low_yield_core_retail', 'low_yield_commercial_land_value');
  if (hints.isMultiParcel) tags.push('multi_parcel_2lots', 'multi_lot_mixed_zoning');
  if (hints.hasCornerRoad) tags.push('dev_site_far_caveat', 'park_front_level_access');
  return tags;
}

function isSameAddressNeighborhood(refRegion: string, targetAddress?: string): boolean {
  const addr = String(targetAddress ?? '').trim();
  if (!addr || !refRegion) return false;
  const dongMatch = addr.match(/([가-힣0-9]{2,8}(?:동(?:\d+가)?|[1-9]가))(?=\s|$)/)?.[1];
  return Boolean(dongMatch && refRegion.includes(dongMatch));
}

function computeImRefSimilarity(a: PromotedImReferenceEntry, b: PromotedImReferenceEntry): number {
  const setA = new Set(a.edgeTags);
  const setB = new Set(b.edgeTags);
  let inter = 0;
  for (const t of setA) if (setB.has(t)) inter += 1;
  const union = setA.size + setB.size - inter;
  const tagSim = union > 0 ? inter / union : 0;

  const axesA = a.goldInvestmentPoints3.map((p) => p.axis).join('|');
  const axesB = b.goldInvestmentPoints3.map((p) => p.axis).join('|');
  const axisSim = axesA === axesB ? 1 : 0.35;

  return 0.6 * tagSim + 0.4 * axisSim;
}

/**
 * MMR (λ = 0.68) 기반 IM 모범 레퍼런스 선택:
 * - qualityTier === 'gold' / 'silver' 검증 풀을 우선 사용(공개매물 fact_only 단독 모방 방지)
 * - 2번째 선택부터 이미 선택된 레퍼런스와의 엣지/축 중복을 페널티 처리
 */
export function selectMatchedStaticImReferences(params: {
  posture?: string;
  goldenPriceBand?: string;
  addressToExclude?: string;
  hasDealCardSeeds?: boolean;
  isStrictBlind?: boolean;
  factHints?: ImFactEdgeHints;
  limit?: number;
}): PromotedImReferenceEntry[] {
  if (PROMOTED_IM_REFERENCES.length === 0) return [];
  const limit = Math.max(1, Math.min(3, params.limit ?? 2));
  const targetPosture = mapPostureToImRefPosture(params.posture);
  const targetTier = mapGoldenBandToPriceTier(params.goldenPriceBand);
  const wantedTags = new Set(inferWantedImEdgeTags(params.factHints));
  const lambda = 0.68;

  const nonLocal = PROMOTED_IM_REFERENCES.filter(
    (ref) => !isSameAddressNeighborhood(ref.region, params.addressToExclude),
  );
  const basePool = nonLocal.length > 0 ? nonLocal : [...PROMOTED_IM_REFERENCES];
  const verifiedPool = basePool.filter((r) => r.qualityTier !== 'fact_only');
  const candidates = verifiedPool.length >= limit ? verifiedPool : basePool;

  const relScores = new Map<string, number>();
  for (const ref of candidates) {
    let rel = 0;
    if (ref.posture === targetPosture) rel += 0.42;
    if (ref.priceTier === targetTier) rel += 0.08;
    if (params.isStrictBlind && ref.disclosureMode === 'strict_blind') rel += 0.16;
    else if (!params.isStrictBlind && ref.disclosureMode === 'detailed_a2') rel += 0.04;
    const tagHits = ref.edgeTags.filter((t) => wantedTags.has(t)).length;
    rel += Math.min(0.24, tagHits * 0.1);
    if (params.hasDealCardSeeds && ref.dcToImUpgradePair) rel += 0.08;
    rel += ref.qualityTier === 'gold' ? 0.12 : ref.qualityTier === 'silver' ? 0.06 : 0;
    rel += Math.min(0.06, ((ref.rubricScore100 ?? 85) - 70) / 500);
    relScores.set(ref.refId, rel);
  }

  const selected: PromotedImReferenceEntry[] = [];
  const remaining = [...candidates];

  while (selected.length < limit && remaining.length > 0) {
    let bestIdx = 0;
    let bestMmr = -Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      const rel = relScores.get(cand.refId) ?? 0;
      const maxSim =
        selected.length === 0
          ? 0
          : Math.max(...selected.map((s) => computeImRefSimilarity(cand, s)));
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

export function formatStaticImGoldenFewShotBlock(params: {
  posture?: string;
  goldenPriceBand?: string;
  sectionType: MobileIMSectionType;
  address?: string;
  hasDealCardSeeds?: boolean;
  isStrictBlind?: boolean;
  factHints?: ImFactEdgeHints;
}): { formatted: string; usedRefIds: string[]; injectedPhrases: string[] } {
  const matched = selectMatchedStaticImReferences({
    posture: params.posture,
    goldenPriceBand: params.goldenPriceBand,
    addressToExclude: params.address,
    hasDealCardSeeds: params.hasDealCardSeeds,
    isStrictBlind: params.isStrictBlind,
    factHints: params.factHints,
    limit: 2,
  });
  if (matched.length === 0) return { formatted: '', usedRefIds: [], injectedPhrases: [] };

  const targetPosture = mapPostureToImRefPosture(params.posture);
  const lines: string[] = [];
  const injectedPhrases: string[] = [];

  if (params.sectionType === 'investment_thesis') {
    matched.forEach((ref, idx) => {
      const pts = ref.goldInvestmentPoints3
        .map((p, i) => {
          injectedPhrases.push(p.title, p.body);
          return `  (${i + 1}) [${delexicalizeImReferenceText(p.title)}] ${delexicalizeImReferenceText(p.body)}`;
        })
        .join('\n');
      lines.push(
        `[모범 IM 투자포인트 골격 ${idx + 1} (${ref.qualityTier ?? 'gold'}) — ${ref.priceBand} ${ref.assetLabel}]\n${pts}`,
      );
      if (params.hasDealCardSeeds && idx === 0 && ref.dcToImUpgradePair?.upgradePrincipleKo) {
        lines.push(`  · DC→IM 격상 원칙: ${ref.dcToImUpgradePair.upgradePrincipleKo}`);
      }
    });
  } else {
    const slotKey: keyof PromotedImReferenceEntry['slideNarratives'] =
      params.sectionType === 'location_access'
        ? 'location'
        : params.sectionType === 'land_detail' || params.sectionType === 'property_overview'
          ? 'land'
          : params.sectionType === 'lease_status' || params.sectionType === 'income_analysis'
            ? 'leaseYield'
            : 'compsClosing';
    matched.forEach((ref, idx) => {
      const snippet = ref.slideNarratives[slotKey];
      if (snippet) {
        injectedPhrases.push(snippet);
        lines.push(
          `[모범 슬라이드 해설 골격 ${idx + 1} (${ref.qualityTier ?? 'gold'}) — ${ref.priceBand} ${ref.assetLabel}] ${delexicalizeImReferenceText(snippet)}`,
        );
      }
    });
  }

  const wantedPatternSlot =
    params.sectionType === 'investment_thesis'
      ? params.hasDealCardSeeds
        ? 'dc_to_im_handoff'
        : 'investment_point'
      : params.sectionType === 'location_access'
        ? 'location'
        : params.sectionType === 'land_detail' || params.sectionType === 'property_overview'
          ? 'land'
          : params.sectionType === 'lease_status' || params.sectionType === 'income_analysis'
            ? 'lease_yield'
            : 'comps_closing';

  const matchedPattern =
    PROMOTED_IM_PATTERNS.find(
      (p) => p.slot === wantedPatternSlot && (p.posture === targetPosture || p.posture === 'all'),
    ) ??
    PROMOTED_IM_PATTERNS.find(
      (p) => p.posture === targetPosture || p.posture === 'all',
    );
  if (matchedPattern) {
    lines.push(
      `[언더라이팅 문장 대조] × "${matchedPattern.badImCopyExample}" → ○ "${matchedPattern.goodImCopyExample}"`,
    );
  }

  return {
    formatted: lines.join('\n'),
    usedRefIds: matched.map((r) => r.refId),
    injectedPhrases,
  };
}
