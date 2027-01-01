/**
 * 덱 마무리 바인더 — 에디션 리본·표지 요약·면적 정밀도·렌트롤 페이지네이션, 공시정책(블라인드) 적용
 * W4: prepareDeck 에서 원문 그대로 이동(로직 변경 없음). 호출 순서는 pptx-renderer.ts 의 prepareDeck 이 보장한다.
 */
import { setDealRibbonText } from '../imlib';
import { normalizeAreaRowsPrecision } from './area-precision';
import { isRegisterTrustworthy } from './display-areas';
import { buildEditionRibbonAndCoverSummary } from '../builders/cover-ribbon-builder';
import { paginateRentRollSlides } from '../builders/rentroll-pagination-builder';
import { normalizeBuildingRegister } from '@/lib/external/building-register-normalize';
import { splitFloorAndUnit } from '../../floor-unit-resolver';
import { applyImDisclosurePolicyToDeck } from '../apply-disclosure-policy';
import type { DeckSequenceInput } from '../deck-sequencer';
import type { ImDisclosurePolicy } from '../../disclosure-policy';
import type { DeckBuildContext } from './deck-build-context';

/** B15 에디션 리본·표지 요약 + Basic 면적 정밀도·렌트롤 페이지네이션 (computedRibbonText 반환) */
export function bindEditionRibbonAndRentRollFinish(
  ctx: DeckBuildContext,
  sequenceInput: DeckSequenceInput,
): string | undefined {
  const { input, theme, posture, layoutCtx, isBasicPreset, enrichment, dataMap } = ctx;
  let computedRibbonText: string | undefined;
  if (theme.editorialEdition && theme.editorialEdition !== 'institutional_standard') {
    const ribbonRes = buildEditionRibbonAndCoverSummary({
      posture,
      metrics: dataMap['summary']?.metrics as Array<{ label?: string; value?: string } | null> | undefined,
      heroStats: dataMap['summary']?.heroCard?.stats as Array<{ label?: string; value?: string } | null> | undefined,
      buildingPriceValue: dataMap['building']?.priceTable?.value,
      coverPriceBand: dataMap['cover']?.priceBand,
      complementaryLedgerRows: (dataMap['summary'] as any)?.complementaryLedgerRows,
      fallbackLandSqm: Number(input.doc.body?.ssot_summary?.land_area_sqm ?? input.building?.land_area_sqm ?? 0),
      fallbackGfaSqm: Number(input.doc.body?.ssot_summary?.total_gross_area_sqm ?? input.building?.total_area_sqm ?? 0),
      isV25: layoutCtx.layoutProfile === 'v2.5',
    });
    if (ribbonRes.ribbonText) {
      computedRibbonText = ribbonRes.ribbonText;
      setDealRibbonText(computedRibbonText);
    }
    if (dataMap['cover'] && ribbonRes.coverSummaryItems) {
      (dataMap['cover'] as any).coverSummaryItems = ribbonRes.coverSummaryItems;
    }
  }
  if (isBasicPreset) {
    normalizeAreaRowsPrecision(dataMap, {
      totArea: Number(enrichment?.buildingRegister?.totalArea ?? enrichment?.buildingRegister?.totArea) || null,
      platArea: Number(enrichment?.buildingRegister?.platArea) || null,
      archArea: Number(enrichment?.buildingRegister?.archArea) || null,
      gfaAuthoritative: isRegisterTrustworthy(enrichment?.buildingRegister),
    });
    if (dataMap['rentRoll']) {
      const flsAll = Array.isArray(input.doc.body?.floor_leases) ? input.doc.body.floor_leases : [];
      const regAbove = Number(
        normalizeBuildingRegister(enrichment?.buildingRegister).floorsAbove ??
          input.doc.body?.ssot_summary?.floors_above ??
          input.building?.floors_above ??
          0,
      );
      if (regAbove > 0 && flsAll.length > 0) {
        let maxLeaseAbove = 0;
        for (const l of flsAll) {
          const rawFloor = String(l?.floor ?? '').trim();
          if (
            !rawFloor ||
            /전층|합계|전체|총계|소계|건물/.test(rawFloor) ||
            !/^(?:B?\d+(?:\s*[~-]\s*B?\d+)?F?|\d+\s*층|지하\s*\d+\s*층?)/i.test(rawFloor)
          ) {
            continue;
          }
          const resolved = splitFloorAndUnit(
            rawFloor,
            l?.unit_label ?? l?.unit_number ?? l?.unit,
          );
          if (!resolved.isSubterranean && resolved.order > maxLeaseAbove && resolved.order < 90) {
            maxLeaseAbove = resolved.order;
          }
        }
        if (maxLeaseAbove > regAbove) {
          const conflictClause = `대장 지상 ${regAbove}층 · 임대현황 ${maxLeaseAbove}F 표기 대조 필요`;
          const prevNote = String((dataMap['rentRoll'] as any).rentrollFactsNote ?? '').trim();
          if (!prevNote.includes('대조 필요')) {
            (dataMap['rentRoll'] as any).rentrollFactsNote = prevNote
              ? `${prevNote} · ${conflictClause}`
              : conflictClause;
          }
        }
      }
    }
    if ((sequenceInput.rentRollSlideCount ?? 1) > 1 && dataMap['rentRoll'] && Array.isArray(dataMap['rentRoll'].tableRows)) {
      const fls = Array.isArray(input.doc.body?.floor_leases) ? input.doc.body.floor_leases : [];
      const paged = paginateRentRollSlides({
        baseRentRoll: dataMap['rentRoll'] as Record<string, any>,
        floorLeases: fls,
        rentRollSlideCount: sequenceInput.rentRollSlideCount ?? 2,
        isV25: layoutCtx.isV25,
      });
      if (paged) {
        dataMap['rentRoll'] = paged.paginatedPrimary as any;
        for (const cont of paged.continuationSlides) {
          dataMap[cont.dataKey] = cont.data as any;
        }
      }
    }
  }
  return computedRibbonText;
}

/** B16 공시정책(블라인드) 적용 및 리본 텍스트 정리 (computedRibbonText 반환) */
export function applyDeckDisclosurePolicy(
  ctx: DeckBuildContext,
  deckDisclosurePolicy: ImDisclosurePolicy | null | undefined,
  computedRibbonText: string | undefined,
): string | undefined {
  const { input, dataMap } = ctx;
  if (deckDisclosurePolicy) {
    const isBlindInput = Boolean(
      (input.disclosurePolicy as any)?.isBlind ||
        (input.disclosurePolicy as any)?.hideBuildingName ||
        input.doc.body?.is_blind ||
        input.doc.body?.blind,
    );
    if (isBlindInput) {
      for (const k of Object.keys(dataMap)) {
        if ((k === 'gallery' || k.startsWith('gallery_')) && dataMap[k]) {
          (dataMap[k] as any).isBlind = true;
        }
      }
      if (dataMap['yieldFormula']) (dataMap['yieldFormula'] as any).isBlind = true;
    }
    const effectivePolicy = isBlindInput
      ? ({ ...deckDisclosurePolicy, isBlind: true } as any)
      : deckDisclosurePolicy;
    applyImDisclosurePolicyToDeck(
      dataMap as Record<string, unknown>,
      effectivePolicy,
      input.doc.body as Record<string, unknown> | undefined,
      input.building as Record<string, unknown> | undefined,
      input.broker as Record<string, unknown> | undefined,
    );
    if (
      isBlindInput &&
      computedRibbonText &&
      !/~\s*\d+/.test(computedRibbonText) &&
      /\d+(?:\.\d+)?\s*㎡/.test(computedRibbonText)
    ) {
      computedRibbonText = undefined;
      setDealRibbonText('');
    }
  }
  return computedRibbonText;
}
