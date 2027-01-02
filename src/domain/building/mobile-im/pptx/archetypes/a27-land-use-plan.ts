/**
 * @file a27-land-use-plan.ts
 * @description A27_LAND_USE_PLAN — Basic IM 전용 토지현황 및 토지이용계획확인원 슬라이드
 *
 * 중개 실무 표준 양식(토지이용계획확인원 포맷)에 맞춰 좌측에:
 *   1) ■ 토지개요 (소재지 / 지목 / 면적 / 개별공시지가)
 *   2) ■ 토지이용계획 (국계법 지역·지구 / 다른 법령 지역·지구 / 시행령 제9조제4항 해당 시)
 * 우측에:
 *   - 지적도·용도지역도 이미지 + 본건 마커 배지 + 하단 범례 스와치
 *   - 필지가 2개 이상 용도지역에 걸친 경우에만 조건부 비율 콜아웃 박스 표시
 */

import * as L from '../imlib';
import type { ArchetypeInput, ArchetypeOutput } from './index';
import { optimizeImageForPptx } from '../utils/image-optimizer';
import { readMapMarkerMeta } from '@/lib/external/map-overlay-meta';
import {
  synthesizeLandUseConfirmFromSnapshot,
  triageLandUseRegulations,
  type LandUseRegulationSummary,
} from '@/lib/external/land-use-api';
import { resolveDisplayAreas } from '../binder/display-areas';
import { LIVE_LAND_SOURCE_LABEL } from '../binder/data-provenance';
import { parseBrokerParcels, summarizeParcels, type BrokerParcel } from '../../parcel-input';
import { readBrokerExtras } from '../broker-extras-slides';
import { REGULATORY_KIND_LABELS } from '../../broker-extras';
import { formatPyeong, SQM_RATIO } from '@/lib/utils/area-conversion';
import { resolveOverviewSpecs, fmtPct } from '../spec-resolver';
import {
  evaluateNationalPlanningArticle84,
  lookupMunicipalZoningOrdinance,
} from '../../municipal-zoning-ordinance';

const { C, KR, NUM, M, CW } = L;

function formatBrokerRegulationNotes(body: unknown): string {
  const extras = readBrokerExtras(body);
  const notes = extras?.regulatory_notes ?? [];
  if (notes.length === 0) return '';
  return notes
    .map((n) => {
      const kindLabel = REGULATORY_KIND_LABELS[n.kind] || '규제·계획';
      const head = n.title && n.title !== kindLabel ? `[${kindLabel}] ${n.title}` : `[${kindLabel}]`;
      const metaParts: string[] = [];
      if (n.basis) metaParts.push(`근거: ${n.basis}`);
      if (n.restricted_acts) metaParts.push(`제한: ${n.restricted_acts}`);
      if (n.period) metaParts.push(`기한: ${n.period}`);
      const metaSuffix = metaParts.length > 0 ? ` (${metaParts.join(' · ')})` : '';
      return `• ${head}: ${n.detail}${metaSuffix}`;
    })
    .filter(Boolean)
    .join('\n');
}

export interface ZoningShareItem {
  zone: string;
  areaSqm?: number;
  totalAreaSqm?: number;
  sharePct: number;
}

export interface ZoningLegendItem {
  label: string;
  fillColor: string;
  borderColor?: string;
}

export interface ParcelRowItem {
  jibun: string;
  jimok: string;
  areaText: string;
  priceText: string;
}

function fmtNum(n: number, decimals = 1): string {
  if (!Number.isFinite(n)) return '0';
  const rounded = Number(n.toFixed(decimals));
  return rounded.toLocaleString('ko-KR', {
    maximumFractionDigits: decimals,
  });
}

function resolveZoningSwatchColor(zoneName: string): { fill: string; border: string } {
  const z = zoneName.trim();
  if (z.includes('준공업')) return { fill: 'D8B4E2', border: '9C6ADE' };
  if (z.includes('공업')) return { fill: 'C5A3D9', border: '8A56AC' };
  if (z.includes('중심상업') || z.includes('일반상업') || z.includes('근린상업') || z.includes('유통상업')) {
    return { fill: 'F4B6C2', border: 'D64550' };
  }
  if (z.includes('준주거')) return { fill: 'F9D5A7', border: 'E07A2A' };
  if (z.includes('전용주거') || z.includes('일반주거') || z.includes('주거')) {
    return { fill: 'FBE7A1', border: 'D4A017' };
  }
  if (z.includes('녹지')) return { fill: 'B8E0B8', border: '3B873E' };
  if (z.includes('관리')) return { fill: 'D5E8D4', border: '67AB9F' };
  if (z.includes('농림')) return { fill: 'C8E6C9', border: '2E7D32' };
  if (z.includes('자연환경보전')) return { fill: 'B2DFDB', border: '00695C' };
  return { fill: 'DCE4EC', border: '64748B' };
}

function normalizeZoningShares(
  rawShares: any,
  fallbackTotalAreaSqm?: number,
): ZoningShareItem[] | undefined {
  if (!Array.isArray(rawShares) || rawShares.length < 2) return undefined;
  const sumArea = rawShares.reduce(
    (acc: number, item: any) => acc + (Number(item?.areaSqm || 0) || 0),
    0,
  );
  const defaultTotal =
    fallbackTotalAreaSqm && fallbackTotalAreaSqm > 0
      ? fallbackTotalAreaSqm
      : sumArea > 0
        ? sumArea
        : undefined;

  const items: ZoningShareItem[] = rawShares
    .map((item: any): ZoningShareItem | null => {
      if (!item || typeof item !== 'object') return null;
      const zone = String(item.zone || item.zoneName || '').trim();
      const sharePct = Number(item.sharePct ?? item.ratioPct ?? 0);
      if (!zone || !Number.isFinite(sharePct) || sharePct <= 0) return null;
      const areaSqm = Number(item.areaSqm || 0) || undefined;
      const totalAreaSqm = Number(item.totalAreaSqm || defaultTotal || 0) || undefined;
      return {
        zone,
        ...(areaSqm ? { areaSqm } : {}),
        ...(totalAreaSqm ? { totalAreaSqm } : {}),
        sharePct,
      };
    })
    .filter((x): x is ZoningShareItem => !!x);

  return items.length >= 2 ? items : undefined;
}

/**
 * Basic IM Land 슬라이드용 입력 데이터 빌더.
 * 라이브 enrichment 또는 오프라인 스냅샷으로부터 토지개요 4행 + 토지이용계획확인원 2~3행 데이터를 조립합니다.
 */
export function buildBasicLandSlideData(params: {
  existingLandData?: any;
  enrichment?: any;
  ssot?: any;
  building?: any;
  body?: any;
  cadastralImg?: string | null;
}): Record<string, any> {
  const {
    existingLandData = {},
    enrichment = {},
    ssot = {},
    building = {},
    body = {},
    cadastralImg = null,
  } = params;

  const pnu = String(
    ssot?.pnu ||
      ssot?.register_main_pnu ||
      enrichment?.buildingRegister?.mainPnu ||
      body?.pnu ||
      existingLandData?.pnu ||
      '',
  ).trim();

  const rawConfirmInput = existingLandData?.landUseConfirm || body?.landUseConfirm;
  let landUseConfirm: LandUseRegulationSummary;
  if (rawConfirmInput && (rawConfirmInput.nationalLaw || rawConfirmInput.otherLaws)) {
    landUseConfirm = rawConfirmInput;
  } else if (
    rawConfirmInput &&
    (Array.isArray(rawConfirmInput.nationalPlanItems) ||
      Array.isArray(rawConfirmInput.otherLawItems) ||
      Array.isArray(rawConfirmInput.implementationRuleItems))
  ) {
    const natItems: string[] = Array.isArray(rawConfirmInput.nationalPlanItems)
      ? rawConfirmInput.nationalPlanItems
      : [];
    const othItems: string[] = Array.isArray(rawConfirmInput.otherLawItems)
      ? rawConfirmInput.otherLawItems
      : [];
    const implItems: string[] = Array.isArray(rawConfirmInput.implementationRuleItems)
      ? rawConfirmInput.implementationRuleItems
      : [];
    landUseConfirm = {
      pnu,
      jibunAddress: rawConfirmInput.jibunAddress,
      nationalLaw: natItems.join(', '),
      otherLaws: othItems.join(', '),
      article9_4: implItems.length > 0 ? implItems.join(', ') : null,
      nationalItems: natItems.map((name) => ({
        code: 'UQA',
        name,
        conflict: '포함' as const,
        formatted: name,
      })),
      otherItems: othItems.map((name) => ({
        code: 'ETC',
        name,
        conflict: '포함' as const,
        formatted: name,
      })),
      source: 'offline_snapshot',
    };
  } else {
    const synth = synthesizeLandUseConfirmFromSnapshot(enrichment, ssot, pnu);
    const fallbackArt94 =
      rawConfirmInput?.article9_4 ||
      (Array.isArray(rawConfirmInput?.implementationRuleItems) &&
      rawConfirmInput.implementationRuleItems.length > 0
        ? rawConfirmInput.implementationRuleItems.join(', ')
        : null);
    landUseConfirm = fallbackArt94 && !synth.article9_4
      ? { ...synth, article9_4: fallbackArt94 }
      : synth;
  }

  const rawParcelsInput = body?.parcels ?? ssot?.parcels ?? building?.parcels ?? undefined;
  const parsedParcels = parseBrokerParcels(rawParcelsInput);
  const parcels: BrokerParcel[] = parsedParcels.ok ? parsedParcels.parcels : [];
  const parcelSummary = summarizeParcels(rawParcelsInput);
  const hideParcelJibun = Boolean(
    body?.disclosure_policy?.hideAddressDetail === true ||
      body?.disclosurePolicy?.hideAddressDetail === true ||
      body?.is_blind === true ||
      body?.isBlind === true ||
      existingLandData?.disclosurePolicy?.hideAddressDetail === true ||
      (body?.disclosure_policy?.mode === 'blind' &&
        body?.disclosure_policy?.hideAddressDetail !== false),
  );
  const brokerLandSqm = Number(
    ssot?.land_area_sqm ||
      building?.land_area_sqm ||
      body?.land_area_sqm ||
      enrichment?.buildingRegister?.platArea ||
      enrichment?.landUsePlan?.landArea ||
      0,
  ) || undefined;
  const brokerGfaSqm = Number(
    ssot?.gross_floor_area_sqm ||
      building?.gross_floor_area_sqm ||
      body?.gross_floor_area_sqm ||
      enrichment?.buildingRegister?.totalArea ||
      0,
  ) || undefined;
  const displayAreas = resolveDisplayAreas({
    brokerLandSqm,
    brokerGfaSqm,
    register: enrichment?.buildingRegister ?? null,
  });

  // 1) 소재지 (지번 주소 우선)
  const rawJibun = String(
    enrichment?.landUsePlan?.jibunAddress ||
      landUseConfirm?.jibunAddress ||
      enrichment?.buildingRegister?.platPlc ||
      ssot?.jibun_address ||
      building?.jibun_address ||
      body?.jibun_address ||
      '',
  ).trim();
  const roadAddress = String(
    ssot?.address || building?.address || body?.address || '',
  ).trim();

  let locationText = (rawJibun || roadAddress)
    .replace(/\s*\((?:\s*(?:산\s*)?\d+(?:-\d+)?\s*[,/·\s]*)+\)\s*$/, '')
    .trim();
  const explicitParcelCount =
    Number(
      (ssot as Record<string, unknown> | undefined)?.parcel_count ??
        (building as Record<string, unknown> | undefined)?.parcel_count ??
        (body as Record<string, unknown> | undefined)?.parcel_count ??
        (enrichment?.landUsePlan as Record<string, unknown> | undefined)?.parcelCount ??
        0,
    ) || 0;
  const effectiveParcelCount = Math.max(
    parcelSummary.isMulti ? parcelSummary.count : parcels.length,
    explicitParcelCount,
  );
  if (effectiveParcelCount > 1) {
    const hasExplicitMultiLots = /\d+(?:-\d+)?\s*[,/]\s*(?:산\s*)?\d+/.test(locationText);
    if (
      locationText &&
      !locationText.includes('외 ') &&
      !locationText.includes('필지') &&
      !hasExplicitMultiLots
    ) {
      locationText = `${locationText} 외 ${effectiveParcelCount - 1}필지`;
    }
  }

  // 2) 지목
  let jimokText = '';
  if (parcelSummary.isMulti && parcelSummary.landCategoryLabel) {
    jimokText = parcelSummary.landCategoryLabel;
  } else {
    jimokText = String(
      enrichment?.landUsePlan?.lndcgrCodeNm ||
        parcelSummary.landCategoryLabel ||
        parcels[0]?.landCategory ||
        ssot?.jimok ||
        building?.jimok ||
        body?.jimok ||
        '대',
    ).trim();
  }

  // 3) 면적 (ChatGPT T2-03/04 R10: Do not overwrite explicitly adopted broker land area with conflicting multi-parcel ledger sum)
  let effectiveAreaSqm = displayAreas.landSqm ?? brokerLandSqm ?? 0;
  const hasParcelSumConflictWithBroker =
    Boolean(brokerLandSqm && brokerLandSqm > 0) &&
    Boolean(parcelSummary.isMulti && parcelSummary.totalAreaM2 && parcelSummary.totalAreaM2 > 0) &&
    Math.abs((parcelSummary.totalAreaM2 ?? 0) - (brokerLandSqm ?? 0)) / Math.max(1, brokerLandSqm ?? 1) >= 0.15;
  if (hasParcelSumConflictWithBroker && brokerLandSqm) {
    effectiveAreaSqm = brokerLandSqm;
  } else if (parcelSummary.isMulti && parcelSummary.totalAreaM2 && parcelSummary.totalAreaM2 > 0) {
    effectiveAreaSqm = parcelSummary.totalAreaM2;
  }
  let areaText = '';
  if (effectiveAreaSqm > 0) {
    const multiSuffix =
      effectiveParcelCount > 1
        ? hasParcelSumConflictWithBroker
          ? ` · ${effectiveParcelCount}필지 합계(중개사 제공)`
          : ` · ${effectiveParcelCount}필지 합계`
        : '';
    const fmtAreaSqmExact = (n: number): string =>
      Number.isInteger(n)
        ? n.toLocaleString('ko-KR')
        : n.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    // Claude T2-10 (R10): Canonical 2-decimal pyeong parity across all 5 surfaces (e.g. 84.23평)
    areaText = `${fmtAreaSqmExact(effectiveAreaSqm)}㎡ (${formatPyeong(effectiveAreaSqm, 2)}평)${multiSuffix}`;
  }

  // 4) 개별공시지가(㎡당)
  const histArr = Array.isArray(enrichment?.landPriceHistory?.history)
    ? enrichment.landPriceHistory.history
    : [];
  const histLatestPrice = Number(enrichment?.landPriceHistory?.latestPricePerSqm || 0);
  const histLatestYear = Number(
    enrichment?.landPriceHistory?.latestYear ||
      (histArr.length > 0 ? histArr[histArr.length - 1]?.year : 0) ||
      0,
  );
  const lupPrice = Number(enrichment?.landUsePlan?.pblntfPclnd || 0);
  const lupYear = Number(enrichment?.landUsePlan?.stdrYear || 0);
  const lupMonth = Number(enrichment?.landUsePlan?.stdrMt || 1) || 1;
  const ssotPrice = Number(
    ssot?.official_land_price_per_sqm ||
      building?.official_land_price_per_sqm ||
      parcelSummary.weightedOfficialPricePerM2 ||
      parcels[0]?.officialPricePerM2 ||
      0,
  );

  let pricePerSqm = 0;
  let priceYear = 0;
  let priceMonth = 1;

  if (
    parcelSummary.isMulti &&
    parcelSummary.weightedOfficialPricePerM2 &&
    parcelSummary.weightedOfficialPricePerM2 > 0
  ) {
    pricePerSqm = parcelSummary.weightedOfficialPricePerM2;
    priceYear = histLatestYear || lupYear;
    priceMonth = lupMonth || 1;
  } else if (histLatestPrice > 0) {
    pricePerSqm = histLatestPrice;
    priceYear = histLatestYear || lupYear;
    priceMonth = lupMonth || 1;
  } else if (lupPrice > 0) {
    pricePerSqm = lupPrice;
    priceYear = lupYear;
    priceMonth = lupMonth || 1;
  } else if (ssotPrice > 0) {
    pricePerSqm = ssotPrice;
    priceYear = histLatestYear || lupYear;
  }

  let officialPriceText = '';
  if (pricePerSqm > 0) {
    const pyeongMan = Math.round((pricePerSqm * SQM_RATIO) / 10_000);
    const pyeongPart = pyeongMan >= 1 ? `약 ${pyeongMan.toLocaleString('ko-KR')}만원/평` : '';
    const datePart =
      priceYear >= 2000
        ? `'${String(priceYear).slice(-2)}.${String(priceMonth).padStart(2, '0')}`
        : '';
    const multiPart =
      parcelSummary.isMulti && parcelSummary.weightedOfficialPricePerM2
        ? '가중평균'
        : parcelSummary.isMulti
          ? '대표필지'
          : '';
    const metaTail = [datePart, multiPart].filter(Boolean).join(' ');
    const parenParts = [pyeongPart, metaTail].filter(Boolean);
    const baseSqm = `${Math.round(pricePerSqm).toLocaleString('ko-KR')}원/㎡`;
    officialPriceText =
      parenParts.length > 0 ? `${baseSqm} (${parenParts.join(' · ')})` : baseSqm;
  }

  const overviewRows: Array<[string, string]> = [];
  if (locationText) overviewRows.push(['소재지', locationText]);
  if (jimokText) overviewRows.push(['지목', jimokText]);
  if (areaText) overviewRows.push(['면적', areaText]);
  if (officialPriceText) overviewRows.push(['개별공시지가(㎡당)', officialPriceText]);

  // 다필지 개별 행 (2필지 이상일 때) — 19자리 PNU는 법정동 + 본번-부번 지번으로 변환
  const dongSearchSource = [
    rawJibun,
    roadAddress,
    String(building?.raw_input || ''),
    String(body?.raw_text || ''),
  ].join('\n');
  const dongPrefixMatch = /(?:^|[\s·,(\[])([가-힣0-9]+(?:동|읍|면|리|가))(?=\s+\d|\s+산\s*\d)/m.exec(
    dongSearchSource,
  );
  const dongPrefix = dongPrefixMatch ? dongPrefixMatch[1] : '';
  const formatParcelJibun = (rawPnu: string | undefined, idx: number): string => {
    const s = String(rawPnu || '').trim();
    if (!s) return `필지 ${idx + 1}`;
    if (/^\d{19}$/.test(s)) {
      const san = s[10] === '2' ? '산 ' : '';
      const bon = parseInt(s.slice(11, 15), 10);
      const bu = parseInt(s.slice(15, 19), 10);
      if (Number.isFinite(bon) && bon > 0) {
        const lot = bu > 0 ? `${san}${bon}-${bu}` : `${san}${bon}`;
        return dongPrefix ? `${dongPrefix} ${lot}` : `${lot}번지`;
      }
    }
    return s;
  };
  const parcelRows: ParcelRowItem[] =
    parcelSummary.isMulti && parcels.length >= 2
      ? parcels.slice(0, 5).map((p: BrokerParcel, idx: number) => ({
          jibun: hideParcelJibun
            ? `필지 ${idx + 1}`
            : formatParcelJibun(
                (p as any).jibun || (p as any).address || (p as any).lot || p.pnu,
                idx,
              ),
          jimok: p.landCategory || '-',
          areaText:
            typeof p.areaM2 === 'number' && p.areaM2 > 0
              ? `${p.areaM2.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}㎡`
              : '-',
          priceText:
            typeof p.officialPricePerM2 === 'number' && p.officialPricePerM2 > 0
              ? `${Math.round(p.officialPricePerM2).toLocaleString('ko-KR')}원`
              : '-',
        }))
      : [];

  // 조건부 용도지역 비율 콜아웃 (2개 이상 용도지역 비율이 명시된 경우 또는 다필지 이종 용도지역인 경우 활성화)
  let rawShares =
    existingLandData?.zoningShares ||
    existingLandData?.landUseConfirm?.zoningShares ||
    body?.landUseConfirm?.zoningShares ||
    body?.zoning_shares ||
    body?.zoningShares ||
    ssot?.zoning_shares ||
    ssot?.zoningShares ||
    enrichment?.landUsePlan?.zoningShares ||
    undefined;

  if (
    (!Array.isArray(rawShares) || rawShares.length < 2) &&
    Array.isArray(enrichment?.landUseByParcel) &&
    enrichment.landUseByParcel.length >= 2
  ) {
    const zoneAreaMap = new Map<string, number>();
    let totalMappedArea = 0;
    for (const entry of enrichment.landUseByParcel) {
      const zName = String(entry?.zoningDistrict || '').trim();
      if (!zName || zName === '도시지역') continue;
      const matchedParcel = parcels.find((p) => p.pnu && p.pnu === entry.pnu);
      const area =
        typeof matchedParcel?.areaM2 === 'number' && matchedParcel.areaM2 > 0
          ? matchedParcel.areaM2
          : effectiveAreaSqm > 0
            ? effectiveAreaSqm / enrichment.landUseByParcel.length
            : 1;
      zoneAreaMap.set(zName, (zoneAreaMap.get(zName) || 0) + area);
      totalMappedArea += area;
    }
    if (zoneAreaMap.size >= 2 && totalMappedArea > 0) {
      rawShares = Array.from(zoneAreaMap.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([zoneName, areaSqm]) => ({
          zoneName,
          areaSqm: Math.round(areaSqm * 10) / 10,
          totalAreaSqm: Math.round(totalMappedArea * 10) / 10,
          ratioPct: Math.round((areaSqm / totalMappedArea) * 1000) / 10,
        }));
    }
  }

  const zoningShares = normalizeZoningShares(rawShares, effectiveAreaSqm);

  // 용도지역 범례
  const zoningDistrict = String(
    enrichment?.landUsePlan?.zoningDistrict ||
      ssot?.zoning ||
      ssot?.zone_type ||
      building?.zoning ||
      (landUseConfirm.nationalItems.find((i) => i.code.startsWith('UQA') && i.name !== '도시지역')?.name ?? ''),
  ).trim();
  const splitDistrictTokens = zoningDistrict
    .split(/\s*[·,/]\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  const zoningOverlap: string[] = Array.isArray(enrichment?.landUsePlan?.zoningOverlap)
    ? enrichment.landUsePlan.zoningOverlap.filter(Boolean)
    : [];
  const shareZoneNames = zoningShares ? zoningShares.map((s) => s.zone) : [];

  const zoningLegend: ZoningLegendItem[] = [];
  const seenLegend = new Set<string>();
  for (const z of [...splitDistrictTokens, ...zoningOverlap, ...shareZoneNames]) {
    if (!z || z === '도시지역' || seenLegend.has(z)) continue;
    seenLegend.add(z);
    const swatch = resolveZoningSwatchColor(z);
    zoningLegend.push({
      label: z,
      fillColor: swatch.fill,
      borderColor: swatch.border,
    });
  }
  const resolvedMapImg =
    cadastralImg ||
    enrichment?.cadastralMapImage ||
    existingLandData?.cadastralImage ||
    existingLandData?.zoningMapImage ||
    existingLandData?.mapImageUrl ||
    existingLandData?.photoUrl ||
    null;

  const mapMeta = resolvedMapImg ? readMapMarkerMeta(resolvedMapImg) : null;
  const showParcelLegend = Boolean(resolvedMapImg) && mapMeta?.hasPolygon !== false;
  if (showParcelLegend) {
    zoningLegend.push({
      label: '본건 필지 경계',
      fillColor: 'FFFFFF',
      borderColor: 'DC2626',
    });
  }
  if (mapMeta?.hasUrbanRoadLayer === true) {
    zoningLegend.push({
      label: '도시계획도로',
      fillColor: 'FEF3C7',
      borderColor: 'D97706',
    });
  }
  if (mapMeta?.hasDistrictPlanLayer === true) {
    zoningLegend.push({
      label: '지구단위계획',
      fillColor: 'DBEAFE',
      borderColor: '2563EB',
    });
  }

  const resolvedCoordinates =
    existingLandData?.coordinates ||
    body?.coordinates ||
    ssot?.coordinates ||
    (Number.isFinite(Number(building?.lat)) &&
    Number.isFinite(Number(building?.lng)) &&
    Number(building?.lat) !== 0 &&
    Number(building?.lng) !== 0
      ? { lat: Number(building.lat), lng: Number(building.lng) }
      : null);

  const brokerRegulationText = formatBrokerRegulationNotes(body);

  const ordinanceReference =
    !zoningShares && splitDistrictTokens.length <= 1
      ? lookupMunicipalZoningOrdinance({
          pnu,
          address: rawJibun || roadAddress,
          zoningDistrict,
        })
      : null;

  const article84Note =
    zoningShares && zoningShares.length >= 2
      ? evaluateNationalPlanningArticle84({
          zoningShares,
          totalAreaSqm: effectiveAreaSqm,
          pnu,
          address: rawJibun || roadAddress,
        })
      : null;

  const lotNumMatchVm = String(locationText || '').match(/((?:산\s*)?\d+(?:-\d+)?(?:\s*외\s*\d+필지)?)\s*$/);
  const nativeLotBadge = lotNumMatchVm
    ? [lotNumMatchVm[1], jimokText && jimokText.length <= 6 ? jimokText : ''].filter(Boolean).join(' · ')
    : '';
  const roadAccVm = String(enrichment?.landUsePlan?.roadAccess || ssot?.road_condition || '').trim();
  const landShapeVm = String(enrichment?.landUsePlan?.landShape || '').trim();
  const sitePhysicalSummary = [
    roadAccVm && !['-', '지정되지않음'].includes(roadAccVm) ? roadAccVm : '',
    landShapeVm && !['-', '지정되지않음'].includes(landShapeVm) ? landShapeVm : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return {
    ...existingLandData,
    kicker: existingLandData?.kicker || 'LAND & ZONING',
    title: existingLandData?.title || '토지 및 용도지역',
    overviewRows,
    landUseConfirm,
    enrichment,
    ssot,
    building,
    body,
    ...(brokerRegulationText ? { brokerRegulationText } : {}),
    ...(ordinanceReference ? { ordinanceReference } : {}),
    ...(article84Note ? { article84Note } : {}),
    ...(nativeLotBadge ? { nativeLotBadge } : {}),
    ...(sitePhysicalSummary ? { sitePhysicalSummary } : {}),
    parcelRows: parcelRows.length >= 2 ? parcelRows : undefined,
    zoningLegend,
    zoningShares,
    coordinates: resolvedCoordinates,
    cadastralImage: resolvedMapImg,
    zoningMapImage: resolvedMapImg,
    mapImageUrl: resolvedMapImg,
    source: LIVE_LAND_SOURCE_LABEL,
  };
}

async function placeLandMapImage(
  s: any,
  imgSrc: string,
  x: number,
  y: number,
  w: number,
  h: number,
  lotLabel?: string,
): Promise<boolean> {
  const markerMeta = readMapMarkerMeta(imgSrc);
  const isInlinePng = /^data:image\/png;base64,/i.test(imgSrc);
  const opt = isInlinePng ? null : await optimizeImageForPptx(imgSrc, 1600, 92);
  if (!isInlinePng && !opt) return false;

  const targetRatio = w / h;
  let finalData = isInlinePng ? imgSrc : opt!.base64;
  let cropScaleX = 1;
  let cropScaleY = 1;

  try {
    const sharpMod = (await import('sharp')).default;
    const rawBuf = isInlinePng
      ? Buffer.from(imgSrc.slice(imgSrc.indexOf(',') + 1), 'base64')
      : opt!.buffer || Buffer.from(opt!.base64.replace(/^data:image\/\w+;base64,/, ''), 'base64');
    const meta = await sharpMod(rawBuf).metadata();
    if (meta.width && meta.height) {
      const srcRatio = meta.width / meta.height;
      let extractW = meta.width;
      let extractH = meta.height;
      let left = 0;
      let top = 0;

      if (srcRatio > targetRatio * 1.02) {
        extractW = Math.max(1, Math.min(meta.width, Math.round(meta.height * targetRatio)));
        left = Math.max(0, Math.min(meta.width - extractW, Math.round((meta.width - extractW) / 2)));
        cropScaleX = meta.width / extractW;
      } else if (srcRatio < targetRatio * 0.98) {
        extractH = Math.max(1, Math.min(meta.height, Math.round(meta.width / targetRatio)));
        top = Math.max(0, Math.min(meta.height - extractH, Math.round((meta.height - extractH) / 2)));
        cropScaleY = meta.height / extractH;
      }

      if (left > 0 || top > 0) {
        // 무손실 PNG 보존: 분홍·노랑 용도지역 해칭 위 지번·지적선의 JPEG 색번짐 열화를 원천 차단
        const croppedBuf = await sharpMod(rawBuf)
          .extract({ left, top, width: extractW, height: extractH })
          .png({ compressionLevel: 6 })
          .toBuffer();
        finalData = `image/png;base64,${croppedBuf.toString('base64')}`;
      }
    }
  } catch {
    // sharp 실패 시 원본 비율 유지
  }

  if (finalData.startsWith('data:')) {
    finalData = finalData.replace(/^data:/, '');
  }
  s.addImage({ data: finalData, x, y, w, h });

  // Rule 66: 네이티브 본건 마커 배지 + 고대비 지번·지목 보조 필
  const rawRx = markerMeta?.target ? markerMeta.target.x : 0.5;
  const rawRy = markerMeta?.target ? markerMeta.target.y : 0.5;
  const adjRx = 0.5 + (rawRx - 0.5) * cropScaleX;
  const adjRy = 0.5 + (rawRy - 0.5) * cropScaleY;
  const clampedRx = Math.max(0.14, Math.min(0.86, adjRx));
  const clampedRy = Math.max(0.16, Math.min(0.82, adjRy));

  const badgeW = 0.56;
  const badgeH = 0.25;
  const bx = x + w * clampedRx - badgeW / 2;
  const by = y + h * clampedRy - badgeH / 2;
  const isComfort = L.getEditionId() === 'heritage_comfort';
  const isDark = L.isDarkCanvasEdition();

  s.addShape('roundRect' as any, {
    x: bx,
    y: by,
    w: badgeW,
    h: badgeH,
    rectRadius: 0.05,
    fill: { color: 'C92A2A' },
    line: { color: 'FFFFFF', width: 1.3 },
  });
  s.addText('본건', {
    x: bx,
    y: by,
    w: badgeW,
    h: badgeH,
    fontFace: KR,
    fontSize: isComfort ? 9.6 : 9.0,
    bold: true,
    color: 'FFFFFF',
    align: 'center',
    valign: 'middle',
    margin: 0,
  });

  if (lotLabel && lotLabel.trim().length > 0 && lotLabel.length <= 24) {
    const lotW = Math.min(w - 0.30, Math.max(0.88, lotLabel.length * 0.115 + 0.24));
    const lotH = 0.22;
    const lx = Math.max(x + 0.10, Math.min(x + w - lotW - 0.10, x + w * clampedRx - lotW / 2));
    const ly = Math.min(y + h - lotH - 0.08, by + badgeH + 0.04);
    s.addShape('roundRect' as any, {
      x: lx,
      y: ly,
      w: lotW,
      h: lotH,
      rectRadius: 0.04,
      fill: { color: isDark ? '131C31' : 'FFFFFF', transparency: 6 },
      line: { color: C.ink, width: 0.8 },
    });
    s.addText(lotLabel, {
      x: lx,
      y: ly,
      w: lotW,
      h: lotH,
      fontFace: KR,
      fontSize: isComfort ? 9.6 : 8.5,
      bold: true,
      color: C.ink,
      align: 'center',
      valign: 'middle',
      shrinkText: true,
      margin: 0,
    });
  }

  return true;
}

function makeOpenRowBorders(rowIdx: number, totalRows: number): [any, any, any, any] {
  const edSpec = L.getEditionSpec();
  if (edSpec.tableGrammar === 'full_grid_ledger') {
    const outerTop = rowIdx === 0 ? 1.0 : 0.75;
    const outerBot = rowIdx === totalRows - 1 ? 1.0 : 0.75;
    return [
      { type: 'solid' as const, pt: outerTop, color: rowIdx === 0 ? C.ink : C.line },
      { type: 'solid' as const, pt: 0.75, color: C.line },
      { type: 'solid' as const, pt: outerBot, color: rowIdx === totalRows - 1 ? C.ink : C.line },
      { type: 'solid' as const, pt: 0.75, color: C.line },
    ];
  }
  const topBorder =
    rowIdx === 0
      ? { type: 'solid' as const, pt: 1.1, color: C.ink }
      : { type: 'solid' as const, pt: 0.6, color: C.line };
  const bottomBorder =
    rowIdx === totalRows - 1
      ? { type: 'solid' as const, pt: 0.9, color: C.ink }
      : { type: 'solid' as const, pt: 0.6, color: C.line };
  const noSide = { type: 'none' as const, pt: 0, color: C.bg };
  // PptxGenJS border tuple order: [top, right, bottom, left]
  return [topBorder, noSide, bottomBorder, noSide];
}

export async function buildA27LandUsePlan(input: ArchetypeInput): Promise<ArchetypeOutput> {
  const s = L.light(input.pres);
  const rawD = input.data || {};
  const d =
    Array.isArray(rawD.overviewRows) && rawD.landUseConfirm
      ? rawD
      : buildBasicLandSlideData({
          existingLandData: rawD,
          enrichment: rawD.enrichment,
          ssot: rawD.ssot,
          building: rawD.building,
          body: rawD.body,
          cadastralImg: rawD.cadastralImage || rawD.zoningMapImage || rawD.mapImageUrl,
        });

  L.head(
    s,
    input.slideNum,
    d.kicker || 'LAND & ZONING',
    d.title || '토지 및 용도지역',
  );

  const editionId = L.getEditionId();
  const edSpec = L.getEditionSpec();
  const isComfort = editionId === 'heritage_comfort';
  const mx = L.getMarginX();
  const cw = L.getContentW();
  const layoutVariant = String(rawD.layoutVariant || d.layoutVariant || '').trim();
  const isCadastralFocus =
    layoutVariant === 'cadastral_focus' || layoutVariant === 'A06_LAND_CADASTRAL';

  // 사전 지도 가용성 확인: 도면이 없고 블라인드가 아닌 일반 폴백(editorial_fallback)이면 50% 빈 회색 박스를 제거하고 1단 전폭 표로 전환
  const rawImgCandidate = d.zoningMapImage || d.cadastralImage || d.mapImageUrl || d.photoUrl;
  let preparedMapData: { src: string; isSynthetic: boolean } | null = null;
  if (rawImgCandidate) {
    const isInlinePng = /^data:image\/png;base64,/i.test(String(rawImgCandidate));
    const preOpt = isInlinePng ? null : await optimizeImageForPptx(String(rawImgCandidate), 1600, 92);
    if (isInlinePng || preOpt) {
      preparedMapData = {
        src: isInlinePng ? String(rawImgCandidate) : preOpt!.base64,
        isSynthetic: !d.enrichment?.cadastralMapImage && !d.body?.cadastralImage,
      };
    }
  }
  if (!preparedMapData && !d.isBlind) {
    const fbCoords =
      d.coordinates ||
      d.body?.coordinates ||
      d.ssot?.coordinates ||
      (Number.isFinite(Number(d.building?.lat)) &&
      Number.isFinite(Number(d.building?.lng)) &&
      Number(d.building?.lat) !== 0 &&
      Number(d.building?.lng) !== 0
        ? { lat: Number(d.building.lat), lng: Number(d.building.lng) }
        : null);
    if (fbCoords && Number.isFinite(Number(fbCoords.lat)) && Number.isFinite(Number(fbCoords.lng))) {
      try {
        const kakaoKey = (process.env.KAKAO_REST_API_KEY || '').trim();
        if (kakaoKey) {
          const lat = Number(fbCoords.lat);
          const lng = Number(fbCoords.lng);
          const kakaoUrl = `https://dapi.kakao.com/v2/maps/staticmap?center=${lng},${lat}&size=180x135&level=2`;
          const kRes = await fetch(kakaoUrl, {
            headers: { Authorization: `KakaoAK ${kakaoKey}` },
            signal: AbortSignal.timeout(6000),
          });
          if (kRes.ok) {
            const kBuf = Buffer.from(await kRes.arrayBuffer());
            const sharpMod = (await import('sharp')).default;
            const ringSvg = Buffer.from(
              `<svg width="1120" height="840" viewBox="0 0 1120 840" xmlns="http://www.w3.org/2000/svg">` +
                `<rect x="462" y="340" width="196" height="160" rx="8" fill="#DC2626" fill-opacity="0.10" stroke="#DC2626" stroke-width="3.5" stroke-dasharray="10,6"/>` +
                `</svg>`,
            );
            const parcelBuf = await sharpMod(kBuf)
              .resize(1120, 840, { fit: 'fill' })
              .composite([{ input: ringSvg, left: 0, top: 0 }])
              .png()
              .toBuffer();
            preparedMapData = {
              src: `data:image/png;base64,${parcelBuf.toString('base64')}`,
              isSynthetic: true,
            };
          }
        }
      } catch {
        // graceful fallback to 1-column full-width layout below
      }
    }
  }

  const isNoMapVerificationMode = !preparedMapData && !d.isBlind;
  const isSingleColumnNoMap = false;

  let leftX = M;
  let leftW = 5.80;
  let rightX = 6.68;
  let rightW = 6.03;
  if (editionId !== 'institutional_standard' || isCadastralFocus) {
    const colGap = editionId === 'deal_sheet_compact' ? 0.24 : 0.26;
    const leftRatio = isCadastralFocus
      ? 0.44
      : editionId === 'swiss_minimal_modern' || editionId === 'editorial_monograph'
        ? 0.47
        : 0.49;
    leftX = mx;
    leftW = Number(((cw - colGap) * leftRatio).toFixed(2));
    rightX = Number((mx + leftW + colGap).toFixed(2));
    rightW = Number((cw - leftW - colGap).toFixed(2));
  }
  const labelFillHex =
    edSpec.tableGrammar === 'hairline_no_box'
      ? C.bg
      : edSpec.isDarkCanvas
        ? edSpec.tableEvenRowBg
        : C.tint;
  const valFillHex = edSpec.isDarkCanvas ? edSpec.surfaceHex : edSpec.tableGrammar === 'full_grid_ledger' ? edSpec.surfaceHex : C.bg;

  // ─────────────────────────────────────────────────────────────
  // 좌측 상단: 토지개요 (상·하 오픈 보더 + 좌정렬 10pt Bold 라벨 + 10.2pt 값)
  // ─────────────────────────────────────────────────────────────
  L.sub(s, leftX, 1.48, leftW, '토지개요');

  const baseOverviewRows: Array<[string, string]> = Array.isArray(d.overviewRows)
    ? d.overviewRows.filter((r: any) => Array.isArray(r) && r[0] && r[1] && r[1] !== '-')
    : [];

  // 다필지(2필지 이상) 명세를 3번째 8pt 격자표로 쪼개지 않고 토지개요 '구성 필지' 행(9.8pt)으로 일원화
  const hasMultiParcelRows = Array.isArray(d.parcelRows) && d.parcelRows.length >= 2;
  const overviewRows: Array<[string, string]> = [...baseOverviewRows.slice(0, 4)];
  if (hasMultiParcelRows) {
    const pRows: ParcelRowItem[] = d.parcelRows.slice(0, 5);
    const compactParcels = pRows
      .map((r) => {
        const rawJ = String(r.jibun || '').trim();
        const lotMatch = /^필지\s*\d+$/.test(rawJ)
          ? null
          : rawJ.match(/((?:산\s*)?\d+(?:-\d+)?(?:번지)?)\s*$/);
        const shortLot = lotMatch ? lotMatch[1] : rawJ;
        return r.areaText && r.areaText !== '-' ? `${shortLot}(${r.areaText})` : shortLot;
      })
      .join(' · ');
    const moreSuffix = d.parcelRows.length > 5 ? ` 외 ${d.parcelRows.length - 5}필지` : '';
    overviewRows.push(['구성 필지', `${compactParcels}${moreSuffix}`]);
  }

  const overviewLabelColW = isSingleColumnNoMap ? 2.15 : 1.72;
  const overviewTableY = 1.80;
  const overviewValSafeW = (leftW - overviewLabelColW - 0.28) / 1.08;
  const overviewRowHeights: number[] = overviewRows.map(([, val]) => {
    const cleanV = String(val).replace(/\s*\n\s*/g, ' ').trim();
    const simPt = isComfort ? 11.6 : cleanV.length > 36 ? 10.6 : 11.4;
    const sim = L.simulateTextWrap(cleanV, overviewValSafeW, simPt);
    const lines = Math.max(1, sim.lines.length);
    return lines >= 2
      ? Number((lines * (isComfort ? 0.24 : 0.22) + 0.10).toFixed(2))
      : isComfort
        ? 0.35
        : 0.33;
  });
  const overviewTotalH = overviewRowHeights.reduce((acc, h) => acc + h, 0);

  if (overviewRows.length > 0) {
    const totalOvRows = overviewRows.length;
    const tblRows = overviewRows.map(([label, val], rIdx) => {
      let valText = String(val).replace(/\s*\n\s*/g, ' ').trim();
      if (valText.length > 32) {
        valText = valText.replace(
          /'(\d{2})년\s*(\d{1,2})월\s*기준/g,
          (_m, yy, mm) => `'${yy}.${String(mm).padStart(2, '0')}`,
        );
      }
      const boundVal = L.bindKoreanDisplayTokens(valText);
      const isPendingVal = /공적장부[\s\u00A0]*확인[\s\u00A0]*필요|확인[\s\u00A0]*필요/.test(valText);
      const isPrimaryBold = !isPendingVal && (label === '소재지' || label === '면적' || label === '지목');
      const valueFontSize = isComfort
        ? 11.6
        : valText.length > 46
          ? L.IM_EDITORIAL_SCALE.L4_MIN_FLOOR
          : valText.length > 36
            ? 10.6
            : 11.4;
      const cellBorder = makeOpenRowBorders(rIdx, totalOvRows);
      return [
        {
          text: L.bindKoreanDisplayTokens(String(label)),
          options: {
            fontFace: KR,
            fontSize: isComfort ? 11.2 : L.IM_EDITORIAL_SCALE.L4_SPEC_LABEL,
            bold: true,
            color: C.ink2,
            fill: { color: labelFillHex },
            border: cellBorder,
            align: 'left' as const,
            valign: 'middle' as const,
            margin: [3, 8, 3, 8] as [number, number, number, number],
          },
        },
        {
          text: boundVal,
          options: {
            fontFace: KR,
            fontSize: valueFontSize,
            bold: isPrimaryBold,
            color: isPendingVal ? C.mute : C.ink,
            fill: { color: valFillHex },
            border: cellBorder,
            align: 'left' as const,
            valign: 'middle' as const,
            margin: [3, 10, 3, 10] as [number, number, number, number],
          },
        },
      ];
    });

    s.addTable(tblRows, {
      x: leftX,
      y: overviewTableY,
      w: leftW,
      colW: [overviewLabelColW, leftW - overviewLabelColW],
      rowH: overviewRowHeights,
    });
  }

  // ─────────────────────────────────────────────────────────────
  // 좌측 중단: 토지이용계획 (정식 법령명 복원 + 상시 2행 이상 법령 트리아지 + 실측 줄수 기반 무충돌 높이)
  // ─────────────────────────────────────────────────────────────
  const section2Y = Math.max(3.18, overviewTableY + overviewTotalH + (isComfort ? 0.16 : 0.20));
  L.sub(s, leftX, section2Y, leftW, '토지이용계획');

  const confirm: LandUseRegulationSummary =
    d.landUseConfirm || synthesizeLandUseConfirmFromSnapshot(d.enrichment, d.ssot, d.pnu);

  const planTableY = section2Y + 0.30;

  type PlanRowSpec = {
    label: string;
    cellContent: string | Array<{ text: string; options?: Record<string, any> }>;
    plainTextForSim: string;
    plainLen: number;
    weight: number;
    fontSize: number;
    bold?: boolean;
  };
  const planEntries: PlanRowSpec[] = [];

  const nationalLawRaw = String(confirm?.nationalLaw || '').trim() || '공적장부 확인 필요';
  const nationalLawText = L.bindKoreanDisplayTokens(nationalLawRaw);
  planEntries.push({
    label: '「국토의 계획 및 이용에\n관한 법률」 지역·지구등',
    cellContent: nationalLawText,
    plainTextForSim: nationalLawRaw,
    plainLen: nationalLawRaw.length,
    weight: 1.05,
    fontSize: isComfort ? 11.2 : isSingleColumnNoMap ? 10.8 : nationalLawRaw.length > 52 ? 9.7 : 10.4,
    bold: true,
  });

  const brokerRegText = String(d.brokerRegulationText || formatBrokerRegulationNotes(d.body) || '').trim();
  const triagedOther = triageLandUseRegulations(confirm);
  if (triagedOther.primaryText || triagedOther.secondaryText) {
    const runs: Array<{ text: string; options?: Record<string, any> }> = [];
    triagedOther.tier1Items.forEach((item, idx) => {
      if (idx > 0) {
        runs.push({
          text: ' · ',
          options: { fontFace: KR, fontSize: isComfort ? 11.0 : 10.0, bold: false, color: C.mute },
        });
      }
      runs.push({
        text: L.bindKoreanDisplayTokens(item.text),
        options: {
          fontFace: KR,
          fontSize: isComfort ? 11.0 : isSingleColumnNoMap ? 10.6 : 10.2,
          bold: true,
          color: item.isCritical ? C.red : C.ink,
        },
      });
    });
    const compactSecondary =
      triagedOther.secondaryText && triagedOther.tier1Items.length >= 2 && triagedOther.secondaryText.length > 26
        ? triagedOther.secondaryText.replace(/\s*·\s*[^()·]+?\s*등\)/, ' 등)')
        : triagedOther.secondaryText;
    if (compactSecondary) {
      runs.push({
        text: `${runs.length > 0 ? '\n' : ''}${L.bindKoreanDisplayTokens(compactSecondary)}`,
        options: {
          fontFace: KR,
          fontSize: isComfort ? 11.0 : L.IM_EDITORIAL_SCALE.L4_MIN_FLOOR,
          bold: false,
          color: C.mute,
        },
      });
    }
    const hasPermitZoneNote = /토지거래(?:계약에관한)?허가/.test(
      `${triagedOther.primaryText} ${compactSecondary} ${String(confirm?.otherLaws || '')}`,
    );
    if (hasPermitZoneNote) {
      // ChatGPT T2-13 (R10): Keep permit notice concise & slightly smaller so LibreOffice Korean fallback never wraps into source line
      runs.push({
        text: `\n※ 비주택(근생 등) 토지거래허가 대상 여부는 관할 구청 확인 필요`,
        options: {
          fontFace: KR,
          fontSize: isComfort ? 9.6 : 9.4,
          bold: false,
          color: C.mute,
        },
      });
    }
    const simPlain = [
      triagedOther.primaryText,
      compactSecondary,
      hasPermitZoneNote ? '※ 비주택(근생 등) 토지거래허가 대상 여부는 관할 구청 확인 필요' : '',
    ]
      .filter(Boolean)
      .join('\n');
    planEntries.push({
      label: '다른 법령 등에 따른\n지역·지구등',
      cellContent: runs,
      plainTextForSim: simPlain,
      plainLen: simPlain.length,
      weight: hasPermitZoneNote ? (compactSecondary ? 1.75 : 1.45) : (compactSecondary ? 1.45 : 1.10),
      fontSize: isComfort ? 10.6 : isSingleColumnNoMap ? 10.2 : 9.8,
    });
  } else {
    const emptyOtherRaw = brokerRegText
      ? '공적장부 원문 대조 필요 (하단 중개인 확인 규제 참조)'
      : confirm?.source === 'vworld_api' || confirm?.source === 'offline_snapshot'
        ? '별도 지정 행위제한 없음 (공적장부 기준)'
        : '토지이용계획확인서 원문 실사 확인 필요';
    const emptyOther = L.bindKoreanDisplayTokens(emptyOtherRaw);
    const isPendingOther = /확인\s*필요|대조\s*필요/.test(emptyOtherRaw);
    planEntries.push({
      label: '다른 법령 등에 따른\n지역·지구등',
      cellContent: [
        {
          text: emptyOther,
          options: {
            fontFace: KR,
            fontSize: isComfort ? 11.0 : isSingleColumnNoMap ? 10.4 : 10.0,
            bold: false,
            color: isPendingOther ? C.mute : C.ink,
          },
        },
      ],
      plainTextForSim: emptyOtherRaw,
      plainLen: emptyOtherRaw.length,
      weight: 0.95,
      fontSize: isComfort ? 11.0 : isSingleColumnNoMap ? 10.4 : 10.0,
      bold: false,
    });
  }

  const article94Text = confirm?.article9_4
    ? String(confirm.article9_4).replace(/<[^>]+>/g, '').trim()
    : '';
  if (article94Text) {
    planEntries.push({
      label: '토지이용규제법 시행령\n제9조제4항 사항',
      cellContent: L.bindKoreanDisplayTokens(article94Text),
      plainTextForSim: article94Text,
      plainLen: article94Text.length,
      weight: article94Text.length > 90 ? 1.30 : 1.0,
      fontSize: isComfort ? 11.0 : 10.0,
      bold: false,
    });
  }

  if (brokerRegText) {
    planEntries.push({
      label: d?.isV25
        ? '실사 확인 대상 규제 항목\n(중개인 제기 · 공부 대조 전)'
        : '중개인 제공 규제 사항\n(공적장부 대조 전)',
      cellContent: L.bindKoreanDisplayTokens(brokerRegText),
      plainTextForSim: brokerRegText,
      plainLen: brokerRegText.length,
      weight: brokerRegText.length > 90 ? 1.30 : 1.05,
      fontSize: isComfort ? 11.0 : 10.0,
      bold: false,
    });
  }

  const planLabelColW = isSingleColumnNoMap ? 2.15 : 1.86;
  const planValSafeW = (leftW - planLabelColW - 0.24) / 1.08;
  const maxPlanBottomY = planEntries.length >= 3 ? 5.38 : 5.20;
  const availPlanH = Math.max(1.12, maxPlanBottomY - planTableY);
  let planBottomActual = planTableY;

  if (planEntries.length > 0) {
    const totalWeight = planEntries.reduce((acc, e) => acc + e.weight, 0);
    const rowHeights = planEntries.map((e) => {
      const sim = L.simulateTextWrap(e.plainTextForSim, planValSafeW, e.fontSize);
      const valLines = Math.max(1, sim.lines.length);
      const labelLines = e.label.split('\n').length;
      const trueRenderedH = Math.max(
        labelLines * (isComfort ? 0.23 : 0.21) + 0.12,
        valLines * ((e.fontSize / 72) * 1.45) + 0.16,
      );
      const weightedH = (availPlanH * e.weight) / Math.max(0.1, totalWeight);
      const maxH = Math.max(trueRenderedH, e.plainLen > 90 ? 1.08 : 0.72);
      return Number(Math.min(maxH, Math.max(trueRenderedH, weightedH)).toFixed(2));
    });
    planBottomActual = planTableY + rowHeights.reduce((acc, h) => acc + h, 0);

    const totalPlanRows = planEntries.length;
    const planTblRows = planEntries.map((entry, rIdx) => {
      const cellBorder = makeOpenRowBorders(rIdx, totalPlanRows);
      return [
        {
          text: entry.label,
          options: {
            fontFace: KR,
            fontSize: isComfort ? 11.0 : L.IM_EDITORIAL_SCALE.L4_MIN_FLOOR,
            bold: true,
            color: C.ink2,
            fill: { color: labelFillHex },
            border: cellBorder,
            align: 'left' as const,
            valign: 'middle' as const,
            margin: [4, 6, 4, 6] as [number, number, number, number],
          },
        },
        {
          text: entry.cellContent as any,
          options: {
            fontFace: KR,
            fontSize: Math.max(isComfort ? 11.0 : L.IM_EDITORIAL_SCALE.L4_MIN_FLOOR, entry.fontSize),
            bold: Boolean(entry.bold),
            color: C.ink,
            fill: { color: valFillHex },
            border: cellBorder,
            align: 'left' as const,
            valign: 'middle' as const,
            lineSpacingMultiple: 1.40,
            margin: [5, 8, 5, 8] as [number, number, number, number],
          },
        },
      ];
    });

    s.addTable(planTblRows, {
      x: leftX,
      y: planTableY,
      w: leftW,
      colW: [planLabelColW, leftW - planLabelColW],
      rowH: rowHeights,
    });
  }

  // ─────────────────────────────────────────────────────────────
  // 좌측 하단 보강: 건축 밀도 · 법정 한도 대비 현황 바 (우측 지적도 범례 y=6.02~6.36과 정밀 정렬)
  // ─────────────────────────────────────────────────────────────
  const densitySpecs = resolveOverviewSpecs(
    d.enrichment,
    d.ssot,
    d.body?.heroCard,
    d.body?.parcels,
    { building: d.building },
  );
  const densityTargetBottom = 6.06;
  const densityY = Math.max(5.12, planBottomActual + 0.14);
  const densityH = densityTargetBottom - densityY;

  const hasBlindDensity = Boolean(d.blindDensityLabel);
  if (!isSingleColumnNoMap && densityH >= 0.48) {
    s.addShape(input.pres.ShapeType.roundRect, {
      x: leftX,
      y: densityY,
      w: leftW,
      h: densityH,
      rectRadius: 0.05,
      fill: { color: C.tint },
      line: { color: C.line, width: 0.7 },
    });
    s.addShape(input.pres.ShapeType.rect, {
      x: leftX,
      y: densityY + 0.06,
      w: 0.05,
      h: Math.max(0.18, densityH - 0.12),
      fill: { color: C.ink },
      line: { color: C.ink, width: 0 },
    });

    if (densitySpecs.bcrNow || densitySpecs.farNow || hasBlindDensity) {
      if (densityH < 0.60) {
        // 컴팩트 1줄 모드 (토지이용계획 행이 길어졌을 때 겹침 없이 깔끔하게 1줄 배너로 표시)
        const inlineParts = d.blindDensityLabel
          ? [String(d.blindDensityLabel)]
          : [
              densitySpecs.bcrNow
                ? `건폐율 ${fmtPct(densitySpecs.bcrNow)}${densitySpecs.bcrMax ? ` (법정 ${fmtPct(densitySpecs.bcrMax)})` : ''}`
                : '',
              densitySpecs.farNow
                ? `용적률 ${fmtPct(densitySpecs.farNow)}${densitySpecs.farMax ? ` (법정 ${fmtPct(densitySpecs.farMax)})` : ''}`
                : '',
            ].filter(Boolean);
        s.addText(`건축 밀도 현황  |  ${inlineParts.join('  ·  ')}`, {
          x: leftX + 0.16,
          y: densityY,
          w: leftW - 0.28,
          h: densityH,
          fontFace: KR,
          fontSize: isComfort ? 9.8 : 9.5,
          bold: true,
          color: C.ink,
          valign: 'middle',
          shrinkText: true,
          margin: 0,
        });
      } else {
        const hasAnyStatutoryMax = Boolean(
          (densitySpecs.bcrMax && densitySpecs.bcrMax > 0) ||
            (densitySpecs.farMax && densitySpecs.farMax > 0),
        );
        const isExistingOverMaxFar = Boolean(
          densitySpecs.farNow &&
            densitySpecs.farMax &&
            densitySpecs.farNow > densitySpecs.farMax + 0.5,
        );
        const densityBoxHeader = hasBlindDensity
          ? '건축 밀도 (개략)'
          : !hasAnyStatutoryMax
            ? '건축 밀도 · 건축물대장 현황'
            : isExistingOverMaxFar
              ? '건축 밀도 · 공법 한도 대비 현황 (현황 초과 — 허가 당시 기준 확인 필요)'
              : '건축 밀도 · 공법 한도 대비 현황';
        s.addText(densityBoxHeader, {
          x: leftX + 0.16,
          y: densityY + 0.06,
          w: leftW - 0.28,
          h: 0.20,
          fontFace: KR,
          fontSize: isComfort ? 10.2 : 9.8,
          bold: true,
          color: C.ink2,
          valign: 'middle',
          shrinkText: true,
          margin: 0,
        });

        const halfW = (leftW - 0.42) / 2;
        const metricItems = [
          {
            label: '건폐율',
            now: densitySpecs.bcrNow,
            max: densitySpecs.bcrMax,
          },
          {
            label: '용적률',
            now: densitySpecs.farNow,
            max: densitySpecs.farMax,
          },
        ];
        if (d.blindDensityLabel) {
          s.addText(String(d.blindDensityLabel), {
            x: leftX + 0.16,
            y: densityY + 0.28,
            w: leftW - 0.32,
            h: 0.24,
            fontFace: KR,
            fontSize: isComfort ? 11.0 : 10.6,
            bold: true,
            color: C.ink,
            valign: 'middle',
            shrinkText: true,
            margin: 0,
          });
        } else {
        metricItems.forEach((mItem, idx) => {
          const mx = leftX + 0.16 + idx * (halfW + 0.14);
          const my = densityY + 0.28;
          const valDisplay = mItem.now
            ? mItem.max
              ? `${fmtPct(mItem.now)} / 법정 ${fmtPct(mItem.max)}`
              : fmtPct(mItem.now)
            : mItem.max
              ? `법정 상한 ${fmtPct(mItem.max)}`
              : '-';
          s.addText(`${mItem.label}  ${valDisplay}`, {
            x: mx,
            y: my,
            w: halfW,
            h: 0.24,
            fontFace: KR,
            fontSize: isComfort ? 11.0 : 10.6,
            bold: true,
            color: C.ink,
            valign: 'middle',
            shrinkText: true,
            margin: 0,
          });
          if (densityH >= 0.68 && mItem.now && mItem.max && mItem.max > 0) {
            const barY = my + 0.24;
            const barH = 0.08;
            const fillRatio = Math.max(0.06, Math.min(1.0, mItem.now / mItem.max));
            s.addShape(input.pres.ShapeType.rect, {
              x: mx,
              y: barY,
              w: halfW,
              h: barH,
              fill: { color: C.line2 || 'E2E8F0' },
              line: { color: C.line, width: 0.5 },
            });
            s.addShape(input.pres.ShapeType.rect, {
              x: mx,
              y: barY,
              w: Number((halfW * fillRatio).toFixed(3)),
              h: barH,
              fill: { color: fillRatio >= 0.92 ? C.brass : C.ink3 },
              line: { color: fillRatio >= 0.92 ? C.brass : C.ink3, width: 0 },
            });
          }
        });
        if (!hasAnyStatutoryMax && d.ordinanceReference?.referenceLabel && densityH >= 0.72) {
          s.addText(`※ ${String(d.ordinanceReference.referenceLabel)}`, {
            x: leftX + 0.16,
            y: densityY + 0.51,
            w: leftW - 0.30,
            h: Math.max(0.18, densityH - 0.54),
            fontFace: KR,
            fontSize: isComfort ? 9.6 : 8.3,
            color: C.mute,
            valign: 'middle',
            shrinkText: true,
            margin: 0,
          });
        }
        }
      }
    } else if (densitySpecs.bcrMax || densitySpecs.farMax) {
      const limParts = [
        densitySpecs.bcrMax ? `법정 건폐율 상한 ${fmtPct(densitySpecs.bcrMax)}` : '',
        densitySpecs.farMax ? `법정 용적률 상한 ${fmtPct(densitySpecs.farMax)}` : '',
      ].filter(Boolean);
      s.addText('법정 건축 한도 기준 (공적장부)', {
        x: leftX + 0.16,
        y: densityY + 0.05,
        w: leftW - 0.28,
        h: 0.20,
        fontFace: KR,
        fontSize: isComfort ? 9.8 : 9.2,
        bold: true,
        color: C.ink2,
        valign: 'middle',
        margin: 0,
      });
      s.addText(limParts.join('  ·  '), {
        x: leftX + 0.16,
        y: densityY + 0.26,
        w: leftW - 0.28,
        h: Math.max(0.20, densityH - 0.28),
        fontFace: KR,
        fontSize: isComfort ? 10.0 : 9.6,
        bold: true,
        color: C.ink,
        valign: 'middle',
        margin: 0,
      });
    } else {
      const fallbackDensityLabel = d.ordinanceReference?.referenceLabel && !d.blindDensityLabel
        ? `※ ${String(d.ordinanceReference.referenceLabel)}  |  ${d.hasVerifiedLandLedger === false ? '공적장부 확인 전' : '토지이음 원장 대조'}`
        : d.hasVerifiedLandLedger === false
          ? '공적장부 확인 전  |  실사 시 토지이용계획확인서 원문 대조'
          : '공적장부 열람 및 경계 기준  |  토지이음(eum.go.kr) 원장 대조';
      s.addText(fallbackDensityLabel, {
        x: leftX + 0.16,
        y: densityY,
        w: leftW - 0.28,
        h: densityH,
        fontFace: KR,
        fontSize: isComfort ? 9.8 : 9.1,
        bold: true,
        color: C.ink2,
        valign: 'middle',
        shrinkText: true,
        margin: 0,
      });
    }
  }

  // ─────────────────────────────────────────────────────────────
  // 좌측 최하단: 출처 주석 (우측 범례 하단 y=6.36과 정합)
  // ─────────────────────────────────────────────────────────────
  const sourceText = String(d.source || LIVE_LAND_SOURCE_LABEL);
  s.addText(sourceText, {
    x: leftX,
    y: 6.13,
    w: leftW,
    h: 0.23,
    fontFace: KR,
    fontSize: isComfort ? 9.6 : L.IM_EDITORIAL_SCALE.L5_CAPTION,
    color: C.mute,
    valign: 'middle',
    margin: 0,
  });

  // ─────────────────────────────────────────────────────────────
  // 복합용도 비율 패널 데이터 산출 (2개 이상 용도지역 혼재 시 활성화)
  // ─────────────────────────────────────────────────────────────
  const resolvedShares = normalizeZoningShares(
    d.zoningShares ||
      d.landUseConfirm?.zoningShares ||
      d.body?.landUseConfirm?.zoningShares ||
      d.enrichment?.landUsePlan?.zoningShares,
    Number(
      d.ssot?.land_area_sqm ||
        d.building?.land_area_sqm ||
        d.enrichment?.landUsePlan?.landArea ||
        0,
    ) || undefined,
  );
  let shareCalloutLines: string[] = [];
  if (resolvedShares && resolvedShares.length >= 2) {
    const shareLines = resolvedShares.slice(0, 3).map((z: ZoningShareItem) => {
      const pctStr = Number(z.sharePct).toFixed(1);
      if (z.totalAreaSqm && z.totalAreaSqm > 0) {
        const partArea = fmtNum(Math.round((z.totalAreaSqm * Number(z.sharePct)) / 100), 0);
        return `• ${z.zone}: 총 대지면적 ${fmtNum(z.totalAreaSqm, 0)}㎡ 중 ${pctStr}% 구성 (${partArea}㎡)`;
      }
      return `• ${z.zone}: ${pctStr}%`;
    });
    const rawParcelsForBox = Array.isArray(d.body?.parcels) ? (d.body.parcels as any[]) : [];
    const parcelBreakdown = rawParcelsForBox.length >= 2
      ? `필지 구성: ${rawParcelsForBox.slice(0, 4).map((p: any) => {
          const a = Number(p?.areaSqm ?? p?.areaM2 ?? 0);
          const z = String(p?.zoning ?? '').replace(/지역$/, '');
          return a > 0 ? `${Math.round(a)}㎡${z ? `(${z})` : ''}` : '';
        }).filter(Boolean).join(' · ')}`
      : '';
    const ratioSummary = resolvedShares
      .slice(0, 3)
      .map((z: ZoningShareItem) => `${z.zone} ${Number(z.sharePct).toFixed(1)}%`)
      .join(' / ');
    const baseCalloutLines =
      rawParcelsForBox.length >= 2 && parcelBreakdown
        ? [...shareLines, `• ${parcelBreakdown}`]
        : [...shareLines, `• 비율 구성: ${ratioSummary}`];
    shareCalloutLines = d.article84Note?.summary
      ? [...baseCalloutLines, `• ${String(d.article84Note.summary).replace(/^[•·\-]\s*/, '')}`]
      : baseCalloutLines;
  }

  const sharePanelH =
    shareCalloutLines.length > 0
      ? Math.min(1.22, 0.24 + shareCalloutLines.length * 0.22)
      : 0;

  if (isNoMapVerificationMode) {
    // 도면 미확보 폴백: 반쯤 빈 1단 표 대신 좌(토지개요·토지이용계획·밀도·출처) : 우(공적장부 실사 체크포인트 4단 카드) 2단 균형 레이아웃 (y=1.48~6.34 정밀 정렬)
    let rightCurY = 1.48;
    if (shareCalloutLines.length > 0 && sharePanelH > 0) {
      s.addShape(input.pres.ShapeType.rect, {
        x: rightX,
        y: rightCurY,
        w: rightW,
        h: sharePanelH,
        fill: { color: 'FFFDF7' },
        line: { color: C.brass, width: 1.0 },
      });
      s.addShape(input.pres.ShapeType.rect, {
        x: rightX,
        y: rightCurY,
        w: 0.05,
        h: sharePanelH,
        fill: { color: C.brass },
        line: { color: C.brass, width: 0 },
      });
      s.addText(shareCalloutLines.map((ln) => L.bindKoreanDisplayTokens(ln)).join('\n'), {
        x: rightX + 0.18,
        y: rightCurY + 0.08,
        w: rightW - 0.30,
        h: sharePanelH - 0.16,
        fontFace: KR,
        fontSize: isComfort ? 10.6 : 10.2,
        bold: false,
        color: C.ink,
        valign: 'middle',
        lineSpacingMultiple: 1.26,
        shrinkText: true,
        margin: 0,
      });
      rightCurY = Number((rightCurY + sharePanelH + 0.14).toFixed(2));
    }

    L.sub(s, rightX, rightCurY, rightW, '공적장부 · 필지 경계 실사 확인 항목');
    const cardTop = Number((rightCurY + 0.34).toFixed(2));
    const cardBottom = 6.34;
    const landChecks: Array<[string, string]> = [
      ['01  토지이용계획원문 열람', '토지이음(eum.go.kr) 발급본으로 세부 지구·구역 및 건축 행위제한 여부 확인'],
      ['02  지적 경계 · 대장 대조', '토지대장·지적도 등본 기준 경계선, 지목 일치 여부 및 인접 필지 침범 점검'],
      ['03  접도 폭원 · 건축선 후퇴', '전면·측면 도로 실제 폭원, 가각전제 및 정북 방향 일조사선 영향 실측'],
      ['04  자치구 조례 · 개발 한도', '해당 지자체 도시계획조례상 건폐율·용적률 상한 및 주차장 부설 기준 대조'],
    ];
    const visibleChecks = cardBottom - cardTop >= 3.20 ? landChecks : landChecks.slice(0, 3);
    const cGap = 0.14;
    const cH = Number(((cardBottom - cardTop - cGap * (visibleChecks.length - 1)) / visibleChecks.length).toFixed(3));
    visibleChecks.forEach(([head, desc], idx) => {
      const cy = Number((cardTop + idx * (cH + cGap)).toFixed(3));
      s.addShape(input.pres.ShapeType.roundRect, {
        x: rightX,
        y: cy,
        w: rightW,
        h: cH,
        rectRadius: 0.05,
        fill: { color: C.tint },
        line: { color: C.line, width: 0.65 },
      });
      s.addShape(input.pres.ShapeType.rect, {
        x: rightX,
        y: cy + 0.08,
        w: 0.045,
        h: cH - 0.16,
        fill: { color: idx === 0 ? C.brass : C.ink },
        line: { color: idx === 0 ? C.brass : C.ink, width: 0 },
      });
      s.addText(
        [
          {
            text: `${L.bindKoreanDisplayTokens(head)}\n`,
            options: { fontFace: KR, fontSize: 11.8, bold: true, color: C.ink },
          },
          {
            text: L.bindKoreanDisplayTokens(desc),
            options: { fontFace: KR, fontSize: 10.6, bold: false, color: C.body },
          },
        ],
        {
          x: rightX + 0.18,
          y: cy + 0.05,
          w: rightW - 0.28,
          h: cH - 0.10,
          valign: 'middle',
          lineSpacingMultiple: 1.24,
          shrinkText: true,
          margin: 0,
        },
      );
    });
  } else {
    // 2단 레이아웃 우측: 좌측 '토지개요'(y=1.48)와 동일한 상단 소제목 기준선을 맞추고, 복합용도 비율 카드 유무에 따라 지적도를 정밀 배치
    let mapY = 1.80;
    let mapH = 4.14;
    if (shareCalloutLines.length > 0 && sharePanelH > 0) {
      const boxY = 1.48;
      s.addShape(input.pres.ShapeType.rect, {
        x: rightX,
        y: boxY,
        w: rightW,
        h: sharePanelH,
        fill: { color: 'FFFDF7' },
        line: { color: C.brass, width: 1.0 },
      });
      s.addShape(input.pres.ShapeType.rect, {
        x: rightX,
        y: boxY,
        w: 0.05,
        h: sharePanelH,
        fill: { color: C.brass },
        line: { color: C.brass, width: 0 },
      });
      s.addText(shareCalloutLines.map((ln) => L.bindKoreanDisplayTokens(ln)).join('\n'), {
        x: rightX + 0.18,
        y: boxY + 0.08,
        w: rightW - 0.30,
        h: sharePanelH - 0.16,
        fontFace: KR,
        fontSize: isComfort ? 10.6 : 10.2,
        bold: false,
        color: C.ink,
        valign: 'middle',
        lineSpacingMultiple: 1.26,
        shrinkText: true,
        margin: 0,
      });
      mapY = Number((1.48 + sharePanelH + 0.14).toFixed(2));
      mapH = Number((5.94 - mapY).toFixed(2));
    } else {
      L.sub(s, rightX, 1.48, rightW, '지적도 · 용도지역');
    }

    s.addShape(input.pres.ShapeType.rect, {
      x: rightX,
      y: mapY,
      w: rightW,
      h: mapH,
      fill: { color: C.tint },
      line: { color: C.line, width: 0.75 },
    });

    // 지적도 위 본건 보조 지번·지목 라벨 산출 (예: '117 외 2필지 · 대' 또는 '11-47 · 대')
    const locRowVal = baseOverviewRows.find(([k]) => k === '소재지')?.[1] || '';
    const jimokRowVal = baseOverviewRows.find(([k]) => k === '지목')?.[1] || '';
    const lotNumMatch = String(locRowVal).match(/((?:산\s*)?\d+(?:-\d+)?(?:\s*외\s*\d+필지)?)\s*$/);
    const nativeLotBadge = lotNumMatch
      ? [lotNumMatch[1], jimokRowVal && jimokRowVal.length <= 6 ? jimokRowVal : ''].filter(Boolean).join(' · ')
      : '';

    const imgPlaced = preparedMapData
      ? await placeLandMapImage(s, preparedMapData.src, rightX, mapY, rightW, mapH, nativeLotBadge)
      : false;

    if (!imgPlaced) {
      L.fallbackCard(s, rightX, mapY, rightW, mapH, {
        badge: '위치 비공개 원칙',
        badgeKind: 'brass',
        title: '동 단위 위치 안내 · 필지 경계 비공개',
        leadText:
          '상세 지번과 필지 경계는 비공개 자료이며, 비밀유지계약 체결 후 담당 중개사가 지적도·토지대장 등 제공 가능한 서류를 안내합니다.',
        checklist: [
          '토지이용계획확인원 상 용도지역·지구 및 행위제한 정합성 대조',
          '지적공부(토지대장·지적도)상 지목·합산 면적 및 필지 구성 실사',
          '건축선 후퇴·도로접면 조건(진입로 폭원) 및 일조사선 규제 점검',
          '지구단위계획구역 여부 및 지자체 도시계획조례 완화 가능성 검토',
        ],
        icon: 'map',
      });
    } else if (preparedMapData?.isSynthetic) {
      s.addShape(input.pres.ShapeType.rect, {
        x: rightX + 0.14,
        y: mapY + 0.12,
        w: 3.30,
        h: 0.26,
        fill: { color: edSpec.surfaceHex },
        line: { color: C.line, width: 0.6 },
      });
      s.addText('위치 모식도 · 공적 지적도 원문은 실사 단계에서 확인', {
        x: rightX + 0.20,
        y: mapY + 0.13,
        w: 3.18,
        h: 0.24,
        fontFace: KR,
        fontSize: 9.0,
        bold: true,
        color: C.ink2,
        valign: 'middle',
        margin: 0,
        shrinkText: true,
      });
    }

    // 하단 용도지역 범례 스와치 (+α: 우측 여백에 접면도로·형상 요약 병기)
    const legendItems: ZoningLegendItem[] = Array.isArray(d.zoningLegend) ? d.zoningLegend : [];
    if (legendItems.length > 0 && imgPlaced) {
      const legendY = 6.02;
      const legendH = 0.34;
      s.addShape(input.pres.ShapeType.rect, {
        x: rightX,
        y: legendY,
        w: rightW,
        h: legendH,
        fill: { color: C.tint },
        line: { color: C.line, width: 0.6 },
      });

      let curX = rightX + 0.16;
      const maxLegendRight = rightX + rightW - 0.10;
      const isDenseLegend = legendItems.length >= 3;
      for (const item of legendItems.slice(0, 5)) {
        const swatchW = isDenseLegend ? 0.18 : 0.22;
        const swatchH = isDenseLegend ? 0.13 : 0.14;
        const swatchY = legendY + (legendH - swatchH) / 2;
        const labelW = isDenseLegend
          ? Math.max(0.84, item.label.length * 0.125 + 0.18)
          : Math.max(1.20, item.label.length * 0.145 + 0.25);
        const itemGap = isDenseLegend ? 0.12 : 0.18;
        const badgeW = swatchW + 0.06 + labelW;
        if (curX + badgeW > maxLegendRight) break;
        const isParcelBoundarySwatch = item.label === '본건 필지 경계';
        s.addShape(input.pres.ShapeType.rect, {
          x: curX,
          y: swatchY,
          w: swatchW,
          h: swatchH,
          fill: { color: isParcelBoundarySwatch ? 'FFFFFF' : item.fillColor },
          line: {
            color: isParcelBoundarySwatch ? 'DC2626' : (item.borderColor || C.line),
            width: isParcelBoundarySwatch ? 1.8 : 0.75,
          },
        });
        s.addText(item.label, {
          x: curX + swatchW + 0.06,
          y: legendY,
          w: labelW,
          h: legendH,
          fontFace: KR,
          fontSize: isDenseLegend ? (isComfort ? 9.8 : 9.4) : (isComfort ? 10.2 : 9.8),
          bold: true,
          color: C.ink2,
          valign: 'middle',
          shrinkText: true,
          wrap: false,
          margin: 0,
        });
        curX += swatchW + labelW + itemGap;
      }

      const roadAcc = String(d.enrichment?.landUsePlan?.roadAccess || d.ssot?.road_condition || '').trim();
      const landShape = String(d.enrichment?.landUsePlan?.landShape || '').trim();
      const sitePhysicalParts = [
        roadAcc && !['-', '지정되지않음'].includes(roadAcc) ? roadAcc : '',
        landShape && !['-', '지정되지않음'].includes(landShape) ? landShape : '',
      ].filter(Boolean);
      const remainLegendW = maxLegendRight - curX;
      if (sitePhysicalParts.length > 0 && remainLegendW >= 1.35) {
        s.addText(sitePhysicalParts.join(' · '), {
          x: curX,
          y: legendY,
          w: remainLegendW,
          h: legendH,
          fontFace: KR,
          fontSize: isComfort ? 9.8 : 9.4,
          bold: true,
          color: C.slate,
          align: 'right',
          valign: 'middle',
          shrinkText: true,
          wrap: false,
          margin: 0,
        });
      }
    }
  }

  if (input.watermarkText) L.watermark(s, input.watermarkText, false);
  L.foot(s, input.slideNum, input.docno);
  return { slide: s, warnings: [] };
}
