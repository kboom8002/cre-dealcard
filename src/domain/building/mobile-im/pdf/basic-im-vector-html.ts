/**
 * @file basic-im-vector-html.ts
 * @description Single-SSOT Vector HTML & Print-CSS Slide Renderer driven strictly by PreparedSlideDeck.
 * Eliminates the legacy split-brain slides-html-builder + html2canvas bitmap capture pipeline:
 *  - Identical dataMap, sequence, 6 Editorial Editions, Sharp POI/Cadastral maps, R-ONE 5-yr charts,
 *    pro-forma unit conversions, and statutory broker disclosures as MobileImPptxRenderer.
 *  - Embeds local NotoSansKR / Pretendard / GowunBatang / Inter .woff2 fonts directly for 100% vector Korean text.
 */
import type { PreparedSlideDeck } from '../pptx/pptx-renderer';
import { getEditorialEditionSpec } from '../pptx/pptx-theme';
import { formatDateYmdKst } from '../disclosure-policy';
import { buildBasicImVectorCss } from './basic-im-vector-styles';
import {
  decorateSlideWithEdition,
  esc,
  getEmbeddedImFontsCss,
  hex,
  isSlideRenderable,
} from './slides/vector-shared';
import { renderCoverSlide } from './slides/cover-slide';
import { renderSummarySlide } from './slides/summary-slide';
import { renderBuildingOverviewSlide } from './slides/building-overview-slide';
import { renderLocationSlide } from './slides/location-slide';
import { renderLandSlide } from './slides/land-slide';
import { renderRentRollSlide } from './slides/rentroll-slide';
import { renderYieldSlide } from './slides/yield-slide';
import { renderHqOccupancySlide } from './slides/hq-occupancy-slide';
import { renderDevParcelSlide } from './slides/dev-parcel-slide';
import { renderHotelOpsSlide } from './slides/hotel-ops-slide';
import {
  renderBrokerExtrasSlide,
  renderClosingSlide,
  renderGallerySlide,
  renderGenericFallbackSlide,
} from './slides/closing-and-extras-slides';

export async function renderPreparedDeckToVectorHtml(
  deck: PreparedSlideDeck,
  opts?: { embedFonts?: boolean; autoprint?: boolean }
): Promise<string> {
  const edSpec = getEditorialEditionSpec(deck.editorialEdition);
  const t = deck.theme;
  const isDark = edSpec.isDarkCanvas;
  const fontCss = opts?.embedFonts !== false ? getEmbeddedImFontsCss() : '';
  const titleFont = t.titleFont || edSpec.themePatch.titleFont || 'Pretendard';
  const bodyFont = t.bodyFont || edSpec.themePatch.bodyFont || 'Pretendard';
  const numFont = t.numFont || edSpec.themePatch.numFont || 'Inter';
  const pagePadX = Math.round((edSpec.marginX || 0.62) * 74);

  const slidePages: string[] = [];
  let pageNumCounter = 0;
  const rawSafeDocNo =
    deck.docno && !/^IM-[A-F0-9]{6}(?:-B)?$/i.test(deck.docno.trim()) ? deck.docno.trim() : '';
  const docMeta = deck.input?.doc as { created_at?: string; body?: Record<string, any> } | undefined;
  const fallbackDocDate = formatDateYmdKst(docMeta?.created_at || docMeta?.body?.as_of_date || null, '.');
  const safeDocNo = rawSafeDocNo || `CREDEAL IM · ${fallbackDocDate}`;

  for (const spec of deck.sequence) {
    const data = deck.dataMap[spec.dataKey] ?? {};
    if (!isSlideRenderable(spec, data)) continue;
    const isCover = spec.dataKey === 'cover' || spec.archetype === 'A01';
    pageNumCounter += 1;
    // T2-14: Count cover as page 01 so Summary=02, Overview=03, Location=04, Land=05, RentRoll=06, Yield=07
    // matching Editor & Basic IM Studio 1:1.
    const currentSlideNum = isCover ? 0 : pageNumCounter;

    const effArchetype =
      deck.isBasicPreset && spec.dataKey === 'land' ? 'A27' : spec.archetype;
    const wm =
      deck.blockedWarning ?? (deck.input.watermark ? deck.watermarkText : undefined);
    const allowDataTitle =
      ['cover', 'closing', 'gallery', 'rentRoll'].includes(spec.dataKey) ||
      spec.dataKey.startsWith('rentRoll_') ||
      spec.dataKey.startsWith('gallery_') ||
      Boolean(data?.overrideHeaderTitle);
    const title =
      allowDataTitle && data?.title
        ? String(data.title)
        : spec.title || String(data?.title || '세부 정보');
    const effKicker = String(data?.kicker || spec.kicker || '');

    let rawSlideHtml = '';
    if (isCover) {
      rawSlideHtml = renderCoverSlide(data, deck, wm);
    } else if (spec.dataKey === 'summary' || effArchetype === 'A02') {
      rawSlideHtml = renderSummarySlide(currentSlideNum, effKicker, title, data, safeDocNo, deck, wm);
    } else if (spec.dataKey === 'building' || effArchetype === 'A04') {
      rawSlideHtml = renderBuildingOverviewSlide(currentSlideNum, effKicker, title, data, safeDocNo, wm);
    } else if (spec.dataKey === 'location' || (effArchetype === 'A06' && spec.dataKey !== 'land')) {
      rawSlideHtml = renderLocationSlide(currentSlideNum, effKicker, title, data, safeDocNo, wm);
    } else if (spec.dataKey === 'land' || effArchetype === 'A27') {
      rawSlideHtml = renderLandSlide(currentSlideNum, effKicker, title, data, safeDocNo, wm);
    } else if (
      spec.dataKey === 'rentRoll' ||
      spec.dataKey.startsWith('rentRoll_') ||
      spec.dataKey === 'expectedRentRoll' ||
      effArchetype === 'A24'
    ) {
      rawSlideHtml = renderRentRollSlide(currentSlideNum, effKicker, title, data, safeDocNo, wm);
    } else if (spec.dataKey === 'hqOccupancy' || effArchetype === 'A28') {
      rawSlideHtml = renderHqOccupancySlide(currentSlideNum, effKicker, title, data, safeDocNo, wm);
    } else if (spec.dataKey === 'devParcel' || effArchetype === 'A29') {
      rawSlideHtml = renderDevParcelSlide(currentSlideNum, effKicker, title, data, safeDocNo, wm);
    } else if (spec.dataKey === 'hotelOps' || effArchetype === 'A30') {
      rawSlideHtml = renderHotelOpsSlide(currentSlideNum, effKicker, title, data, safeDocNo, wm);
    } else if (spec.dataKey === 'yieldFormula' || spec.dataKey === 'hqCostCompare' || effArchetype === 'A23') {
      rawSlideHtml = renderYieldSlide(currentSlideNum, effKicker, title, data, safeDocNo, wm);
    } else if (
      spec.dataKey === 'gallery' ||
      spec.dataKey.startsWith('gallery_') ||
      effArchetype === 'A14'
    ) {
      rawSlideHtml = renderGallerySlide(currentSlideNum, effKicker, title, data, safeDocNo, wm);
    } else if (effArchetype === 'A26') {
      rawSlideHtml = renderBrokerExtrasSlide(currentSlideNum, effKicker, title, data, safeDocNo, wm);
    } else if (spec.dataKey === 'closing' || effArchetype === 'A10') {
      rawSlideHtml = renderClosingSlide(currentSlideNum, effKicker, title, data, safeDocNo, wm);
    } else {
      rawSlideHtml = renderGenericFallbackSlide(currentSlideNum, effKicker, title, data, safeDocNo, wm);
    }
    slidePages.push(
      decorateSlideWithEdition(rawSlideHtml, currentSlideNum, edSpec, isCover, {
        slideTitle: title,
        slideKicker: effKicker,
        dealRibbonText: deck.dealRibbonText,
        dataKey: spec.dataKey,
      }),
    );
  }

  const autoPrintScript = opts?.autoprint
    ? `<script>window.addEventListener('load',function(){setTimeout(function(){window.print();},400);});</script>`
    : '';

  const pageTitle = String(deck.dataMap['cover']?.title || deck.input.doc.title || 'CREDEAL 투자설명서');

  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8" />
<title>${esc(pageTitle)} - 투자설명서</title>
<style>
${buildBasicImVectorCss({
  fontCss,
  titleFont,
  bodyFont,
  numFont,
  l1TitlePx: (edSpec.scale.L1_TITLE * 1.13).toFixed(1),
  l3KpiPx: (edSpec.scale.L3_KPI_VALUE * 1.08).toFixed(1),
  l4BodyPx: (edSpec.scale.L4_SPEC_VALUE * 1.18).toFixed(1),
  pagePadX,
  isDark,
  bg: hex(t.bg, 'FFFFFF'),
  surface: hex(edSpec.surfaceHex, isDark ? '141D2E' : 'FFFFFF'),
  tint: hex(t.tint, isDark ? '192338' : 'F8FAFC'),
  ink: hex(isDark ? 'F8FAFC' : t.ink, isDark ? 'F8FAFC' : '0F172A'),
  ink2: hex(isDark ? 'E2E8F0' : t.ink2, isDark ? 'E2E8F0' : '1E293B'),
  body: hex(isDark ? t.darkBody : t.body, isDark ? 'CBD5E1' : '334155'),
  mute: hex(isDark ? 'CBD5E1' : t.mute, isDark ? 'CBD5E1' : '64748B'),
  line: hex(isDark ? t.darkBorder : t.line, isDark ? '334155' : 'CBD5E1'),
  brass: hex(t.accent, 'B8860B'),
  brassInk: isDark ? '#FBBF24' : hex(t.accentD || t.accent, '784E00'),
  accentT: hex(t.accentT, 'F9EED2'),
  thBg: hex(edSpec.tableHeaderBg, '132A3A'),
  thFg: hex(edSpec.tableHeaderFg, 'FFFFFF'),
  trEven: hex(edSpec.tableEvenRowBg, 'F8FAFC'),
  trOdd: hex(edSpec.tableOddRowBg, 'FFFFFF'),
})}
</style>
</head>
<body>
${slidePages.join('\n')}
${autoPrintScript}
</body>
</html>`;
}
