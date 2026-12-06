/**
 * @file scripts/qa/council-pack/slide-archetype-map.ts
 * @description Maps rendered PPTX slide indices (`0..N-1`) to `A01..A27` archetype codes
 *   by mirroring `MobileImPptxRenderer._renderInternal`'s `prepareDeck` + `hasContent` skip filter,
 *   with slide title/kicker text fallback if pagination splits a table (`A24` rentRoll).
 */

import { buildRenderInput, type GoldenSnapshot } from '../../golden-snapshot/lib';
import { MobileImPptxRenderer } from '../../../src/domain/building/mobile-im/pptx/pptx-renderer';
import { setOfflineEnrichment } from '../../../src/domain/building/mobile-im/pptx/basic-im-enrichment';

export interface MappedSlideInfo {
  slideIndex: number;
  archetype: string;
  dataKey: string;
  title: string;
}

const STATIC_DATA_KEYS = new Set([
  'cover',
  'closing',
  'gallery',
  'summary',
  'yieldFormula',
  'stackingPlan',
  'agenda',
  'rentRoll',
  'land',
  'location',
]);

const STATIC_ARCHETYPES = new Set(['A06', 'A14', 'A22', 'A23', 'A24', 'A25', 'A27']);

function checkHasSlideContent(slideData: Record<string, any> | undefined): boolean {
  if (!slideData) return false;
  return Boolean(
    (slideData.content && slideData.content.trim().length > 0) ||
      (slideData.tables && slideData.tables.length > 0) ||
      (slideData.photos && slideData.photos.length > 0) ||
      (slideData.photoUrls && slideData.photoUrls.length > 0) ||
      (slideData.left?.rows?.length ?? 0) > 0 ||
      Boolean(slideData.left?.sub) ||
      (slideData.right?.stats?.length ?? 0) > 0 ||
      (slideData.right?.callouts?.length ?? 0) > 0 ||
      (slideData.right?.rows?.length ?? 0) > 0 ||
      (slideData.overviewRows?.length ?? 0) > 0 ||
      slideData.landUseConfirm != null ||
      (slideData.blocks?.length ?? 0) > 0 ||
      (slideData.table1?.rows?.length ?? 0) > 0 ||
      (slideData.tableRows?.length ?? 0) > 0 ||
      (slideData.steps?.length ?? 0) > 0 ||
      (slideData.stackingPlan && slideData.stackingPlan.length > 0) ||
      slideData.capRateAsIs != null ||
      (slideData.kpiRows?.length ?? 0) > 0 ||
      (slideData.statCards?.length ?? 0) > 0 ||
      slideData.equityBreakdown != null ||
      (slideData.ltvScenarios?.length ?? 0) > 0 ||
      (slideData.ownershipRows?.length ?? 0) > 0 ||
      (slideData.roomTypes?.length ?? 0) > 0 ||
      (slideData.checkItems?.length ?? 0) > 0 ||
      (slideData.pillars?.length ?? 0) > 0 ||
      (slideData.agendaItems?.length ?? 0) > 0 ||
      slideData.romanNumeral != null ||
      slideData.mapImageUrl != null ||
      slideData.coordinates != null ||
      slideData.cadastralImage != null ||
      Boolean(slideData.markdown && slideData.markdown.trim().length > 0),
  );
}

function inferArchetypeFromText(slideText: string, idx: number, total: number): string {
  const t = slideText.toUpperCase();
  if (idx === 0) return 'A01';
  if (idx === total - 1 && (t.includes('CONTACT') || t.includes('면책') || t.includes('유의사항'))) {
    return 'A10';
  }
  if (t.includes('RENT ROLL') || t.includes('임대 현황') || t.includes('임대차 현황')) return 'A24';
  if (t.includes('STACKING') || t.includes('스태킹')) return 'A22';
  if (t.includes('YIELD') || t.includes('수익률 산출') || t.includes('NOI')) return 'A23';
  if (t.includes('LOCATION') || t.includes('입지') || t.includes('역세권')) return 'A06';
  if (t.includes('LAND') || t.includes('토지') || t.includes('공시지가')) return 'A27';
  if (t.includes('GALLERY') || t.includes('현장 사진') || t.includes('외관')) return 'A14';
  if (idx === 1 || t.includes('SUMMARY') || t.includes('투자 요약')) return 'A02';
  return 'A04';
}

export async function mapSlidesToArchetypes(
  snap: GoldenSnapshot,
  slideTexts: readonly string[],
): Promise<MappedSlideInfo[]> {
  setOfflineEnrichment(snap.liveEnrichment ?? null);
  const input = await buildRenderInput(snap);
  const prepared = await new MobileImPptxRenderer().prepareDeck(input as any);

  const activeSpecs: Array<{ archetype: string; dataKey: string; title: string }> = [];
  for (const spec of prepared.sequence) {
    if (spec.suppress) continue;
    const isStatic =
      STATIC_DATA_KEYS.has(spec.dataKey) ||
      spec.dataKey.startsWith('gallery_') ||
      spec.dataKey.startsWith('rentRoll_') ||
      spec.dataKey.includes('divider') ||
      STATIC_ARCHETYPES.has(spec.archetype);
    const hasContent = checkHasSlideContent(prepared.dataMap[spec.dataKey]);
    if (!hasContent && !isStatic) continue;

    const effectiveArch =
      prepared.isBasicPreset && spec.dataKey === 'land' ? 'A27' : spec.archetype;
    activeSpecs.push({
      archetype: effectiveArch,
      dataKey: spec.dataKey,
      title: spec.title || effectiveArch,
    });
  }

  if (activeSpecs.length === slideTexts.length) {
    return activeSpecs.map((sp, i) => ({
      slideIndex: i + 1,
      archetype: sp.archetype,
      dataKey: sp.dataKey,
      title: sp.title,
    }));
  }

  // Fallback when multi-page rentRoll/gallery expands slide count
  return slideTexts.map((txt, i) => ({
    slideIndex: i + 1,
    archetype: inferArchetypeFromText(txt, i, slideTexts.length),
    dataKey: `slide_${i + 1}`,
    title: txt.slice(0, 40).trim() || `Slide ${i + 1}`,
  }));
}
