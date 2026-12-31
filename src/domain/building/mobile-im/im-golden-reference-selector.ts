/**
 * @file src/domain/building/mobile-im/im-golden-reference-selector.ts
 * @description 3대 프론티어 LLM 포용 정합 IM 모범 레퍼런스 SSoT DB(`im-golden-references.v1.json`)에서
 *              포스처·가격대·섹션 슬롯·DC→IM 핸드오프 여부에 맞는 0ms 인메모리 Few-Shot 예시를 선택한다.
 *
 * 도메인 순수성(boundary-guard):
 * - 외부 I/O, Supabase, `src/app/*`, `next/*` 의존성 0건.
 * - 선택된 레퍼런스는 오직 프롬프트 문체·논리 구조 참고용으로만 주입하며, 본건 `numberAllowlistContext`에는 절대 넣지 않는다.
 */

import imGoldenDbJson from './reference-db/im-golden-references.v1.json';
import type { MobileIMSectionType } from './types';

export type ImRefCanonicalPosture = 'income' | 'owner_occupied' | 'development';
export type ImRefPriceTier = '50_100_eok' | '100_250_eok' | '250_500_eok';

export interface PromotedImPoint {
  title: string;
  body: string;
  axis: string;
}

export interface PromotedImReferenceEntry {
  refId: string;
  origin: 'seed_rewrite' | 'public_web_listing';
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

const PROMOTED_IM_REFERENCES = (imGoldenDbJson.references ??
  []) as unknown as readonly PromotedImReferenceEntry[];
const PROMOTED_IM_PATTERNS = (imGoldenDbJson.imUpgradePatterns ??
  []) as unknown as readonly PromotedImUpgradePattern[];

export function getPromotedImGoldenReferences(): readonly PromotedImReferenceEntry[] {
  return PROMOTED_IM_REFERENCES;
}

export function getPromotedImUpgradePatterns(): readonly PromotedImUpgradePattern[] {
  return PROMOTED_IM_PATTERNS;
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

  const pool = PROMOTED_IM_REFERENCES.filter(
    (ref) => !isSameAddressNeighborhood(ref.region, params.addressToExclude),
  );
  const candidates = pool.length > 0 ? pool : [...PROMOTED_IM_REFERENCES];

  return candidates
    .map((ref) => {
      let score = 0;
      if (ref.posture === targetPosture) score += 60;
      if (ref.priceTier === targetTier) score += 16;
      if (params.isStrictBlind && ref.disclosureMode === 'strict_blind') score += 35;
      else if (!params.isStrictBlind && ref.disclosureMode === 'detailed_a2') score += 6;
      for (const t of ref.edgeTags) {
        if (wantedTags.has(t)) score += 18;
      }
      if (params.hasDealCardSeeds && ref.dcToImUpgradePair) score += 12;
      score += Math.min(9, (ref.contributedBy?.length ?? 0) * 3);
      score += (ref.rubricScore100 ?? 85) * 0.1;
      return { ref, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.ref);
}

export function formatStaticImGoldenFewShotBlock(params: {
  posture?: string;
  goldenPriceBand?: string;
  sectionType: MobileIMSectionType;
  address?: string;
  hasDealCardSeeds?: boolean;
  isStrictBlind?: boolean;
  factHints?: ImFactEdgeHints;
}): { formatted: string; usedRefIds: string[] } {
  const matched = selectMatchedStaticImReferences({
    posture: params.posture,
    goldenPriceBand: params.goldenPriceBand,
    addressToExclude: params.address,
    hasDealCardSeeds: params.hasDealCardSeeds,
    isStrictBlind: params.isStrictBlind,
    factHints: params.factHints,
    limit: 2,
  });
  if (matched.length === 0) return { formatted: '', usedRefIds: [] };

  const targetPosture = mapPostureToImRefPosture(params.posture);
  const lines: string[] = [];

  if (params.sectionType === 'investment_thesis') {
    matched.forEach((ref, idx) => {
      const pts = ref.goldInvestmentPoints3
        .map((p, i) => `  (${i + 1}) [${p.title}] ${p.body}`)
        .join('\n');
      lines.push(`[모범 IM 투자포인트 사례 ${idx + 1} — ${ref.priceBand} ${ref.assetLabel}]\n${pts}`);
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
        lines.push(`[모범 슬라이드 해설 ${idx + 1} — ${ref.priceBand} ${ref.assetLabel}] ${snippet}`);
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
  };
}
