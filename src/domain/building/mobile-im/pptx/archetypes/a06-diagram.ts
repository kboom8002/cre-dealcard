import type PptxGenJS from 'pptxgenjs';
import * as L from '../imlib';
import { C, M, CW, KR } from '../imlib';
import type { ProvenanceKind, RowEntry } from '../imlib';
import { stripMarkdown } from '../data-binder';
import { fetchKakaoMapImage, generateStaticMapPlaceholder, optimizeImageForPptx, type OptimizedImage, type MapPoiSpot, type LocationMapOverlayMeta } from '../utils/image-optimizer';
import { poiMarkerFill } from '../utils/location-map-overlay';
import {
  resolveSafeMacroTransitDistrict,
  hasMismatchedYeouidoLabels,
} from '../utils/safe-macro-transit-district';
import { readMapMarkerMeta, centerCropToAspect, normToSlot } from '@/lib/external/map-overlay-meta';
import { addImageFit } from '../utils/image-fit';
import { fitSingleLine } from './a24-rentroll-stacking';
import type { MacroTransitLabel } from '@/services/macro-transit-engine';
import sharp from 'sharp';

import { createModuleLogger } from '@/lib/logger';
const log = createModuleLogger('a06-diagram');


export interface ArchetypeInput {
  pres: PptxGenJS;
  slideNum: number;
  docno: string;
  watermarkText?: string;
  data: Record<string, any>;
  grade: 'A' | 'B' | 'C';
  provenance: Record<string, ProvenanceKind>;
}

export interface ArchetypeOutput {
  slide: ReturnType<PptxGenJS['addSlide']>;
  warnings: string[];
  suppress?: boolean;
}

/** 좌측 지도 슬롯 (인치) — 하단 3행 POI 범례와 위치 개념도 캡션이 겹침 없이 SAFE_BOTTOM(6.65") 이내에 안착하도록 4.08" 적용 */
const MAP_Y = 1.56;
const MAP_H = 4.08;

/** 범례 행에서 제거할 keySpots 파생 랜드마크 라벨 (지도 번호 범례로 대체 — Rule 4 중복 방지) */
const POI_DERIVED_ROW_LABELS = new Set(['의료시설', '교육시설', '상업시설', '주요시설', '공공기관']);

/**
 * [Rule 66] 지도 위 '본건' 네이티브 라벨 (PptxGenJS 텍스트 — 서버리스 CJK 두부 원천 차단).
 * markerTopY(마커 상단) 바로 위에 말풍선형 라벨을 배치하고, 슬롯 밖으로 나가지 않도록 클램프한다.
 */
function addTargetLabel(
  slide: ReturnType<PptxGenJS['addSlide']>,
  cx: number,
  markerTopY: number,
  markerBottomY: number,
  slot: { x: number; y: number; w: number; h: number },
  color: string,
): void {
  const w = 0.52;
  const h = 0.24;
  const tip = 0.07;
  let above = true;
  let y = markerTopY - tip - h;
  if (y < slot.y + 0.04) {
    above = false;
    y = markerBottomY + tip;
  }
  const x = Math.max(slot.x + 0.04, Math.min(slot.x + slot.w - w - 0.04, cx - w / 2));
  const tipX = Math.max(x + 0.06, Math.min(x + w - 0.18, cx - 0.06));
  slide.addShape('roundRect', {
    x, y, w, h,
    fill: { color },
    line: { color: 'FFFFFF', width: 1 },
    rectRadius: 0.05,
  });
  slide.addShape('triangle', {
    x: tipX, y: above ? y + h - 0.01 : y - tip + 0.01, w: 0.12, h: tip,
    fill: { color },
    line: { color, width: 0 },
    rotate: above ? 180 : 0,
  });
  const labelFs = L.getEditionId() === 'heritage_comfort' ? 9.8 : 9.5;
  slide.addText('본건', {
    x, y, w, h,
    fontSize: labelFs, bold: true, color: 'FFFFFF', align: 'center', valign: 'middle', fontFace: KR, margin: 0,
  });
}

/**
 * 지적도 이미지 배치: 슬롯 종횡비로 중앙 크롭(늘이기 왜곡 제거) 후 삽입하고,
 * PNG tEXt에 기록된 본건 마커 위치에 네이티브 '본건' 라벨을 얹는다.
 */
async function placeCadastralImage(
  slide: ReturnType<PptxGenJS['addSlide']>,
  image: string,
  slot: { x: number; y: number; w: number; h: number },
): Promise<void> {
  const meta = readMapMarkerMeta(image);
  let data: string | null = null;
  let crop: { left: number; top: number; width: number; height: number } | null = null;
  let imgW = meta?.imgW ?? 0;
  let imgH = meta?.imgH ?? 0;
  try {
    const b64 = image.includes(',') ? image.slice(image.indexOf(',') + 1) : image;
    const buf = Buffer.from(b64, 'base64');
    const md = await sharp(buf).metadata();
    if (md.width && md.height) {
      imgW = md.width;
      imgH = md.height;
      crop = centerCropToAspect(imgW, imgH, slot.w / slot.h);
      const out = await sharp(buf)
        .extract(crop)
        .resize({ width: Math.min(1200, crop.width), withoutEnlargement: true })
        .jpeg({ quality: 85 })
        .toBuffer();
      data = `image/jpeg;base64,${out.toString('base64')}`;
    }
  } catch (err) {
    log.warn('[a06-diagram] cadastral crop failed — 원본 비율로 배치:', err);
    crop = null;
  }
  if (!data) {
    const optimizedCadastral = await optimizeImageForPptx(image, 1200, 80);
    data = optimizedCadastral?.base64 || (/^(?:data:)?image\/(?:png|jpeg|jpg);base64,/i.test(image) ? image : null);
  }
  if (!data) return;
  slide.addImage({ data, ...slot });

  if (meta?.target && imgW > 0 && imgH > 0) {
    const pt = normToSlot(meta.target, { w: imgW, h: imgH }, slot, crop);
    if (pt) {
      // 마커 반경 11px(+테두리) → 인치 환산
      const pxToIn = slot.w / (crop?.width ?? imgW);
      const r = 14 * pxToIn;
      addTargetLabel(slide, pt.x, pt.y - r, pt.y + r, slot, 'DC2626');
    }
  }
}

/**
 * POI 범례 한 줄 압축기: 소수점 거리("북동 0.6km")·도보시간("도보 4분") 접미사를 끝까지 보존해
 * "북동 0." 같은 중간 절단과 지번 오탐을 원천 차단한다.
 */
export function formatPoiLegendLabel(
  raw: string,
  maxWIn: number,
  maxFs: number,
  minFs: number,
): { text: string; fontSize: number } {
  const cleaned = String(raw || '').replace(/\s+/g, ' ').trim();
  const initial = fitSingleLine(cleaned, maxWIn, maxFs, minFs, false);
  if (!initial.text.endsWith('…')) {
    return { text: initial.text, fontSize: Math.max(minFs, initial.fontSize) };
  }

  const suffixMatch = cleaned.match(
    /^(.*?)\s+(도보\s*\d+\s*분(?:\s*이내)?(?:\s*·\s*[^\s]+\s+(?:도보\s*)?\d+\s*분)?|(?:(?:동|서|남|북|북동|북서|남동|남서)\s+)?\d+(?:\.\d+)?\s*(?:km|m))$/,
  );
  if (suffixMatch) {
    const [, prefix, suffix] = suffixMatch;
    const compactPrefix = prefix
      .replace(/\(([^)]*)\)/g, (full, inner: string) => {
        let next = inner
          .replace(/경의중앙선/g, '경의')
          .replace(/경의중앙/g, '경의')
          .replace(/공항철도/g, '공항')
          .replace(/신분당선/g, '신분당')
          .replace(/수인분당선/g, '수인분당')
          .replace(/우이신설선/g, '우이')
          .replace(/신림선/g, '신림');
        if (next.includes('·')) {
          next = next.replace(/(\d+)호선/g, '$1');
        }
        return `(${next})`;
      })
      .trim();
    const compactFit = fitSingleLine(`${compactPrefix} ${suffix}`, maxWIn, maxFs, minFs, false);
    if (!compactFit.text.endsWith('…')) {
      return { text: compactFit.text, fontSize: Math.max(minFs, compactFit.fontSize) };
    }

    const noParenPrefix = prefix.replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
    const noParenFit = fitSingleLine(`${noParenPrefix} ${suffix}`, maxWIn, maxFs, minFs, false);
    if (!noParenFit.text.endsWith('…')) {
      return { text: noParenFit.text, fontSize: Math.max(minFs, noParenFit.fontSize) };
    }

    const suffixW = Math.min(maxWIn * 0.68, ((suffix.length + 1) * minFs * 0.62) / 72);
    const prefixFit = fitSingleLine(noParenPrefix, Math.max(0.5, maxWIn - suffixW), minFs, minFs, false);
    const trimmedPrefix = prefixFit.text.replace(/[…·,.\-\s]+$/u, '').trim();
    return {
      text: `${trimmedPrefix} ${suffix}`.trim(),
      fontSize: minFs,
    };
  }

  return {
    text: initial.text
      .replace(/…$/u, '')
      .replace(/\s+(?:[동서남북]{1,2}\s+)?\d+\.$/, '')
      .trim(),
    fontSize: Math.max(minFs, initial.fontSize),
  };
}

/** 입지 지도 하단 번호 범례 (지도 마커 번호 = 범례 번호, 한글 명칭은 네이티브 텍스트) */
function addPoiLegend(
  slide: ReturnType<PptxGenJS['addSlide']>,
  meta: LocationMapOverlayMeta,
  x: number,
  y: number,
  w: number,
): void {
  type Cell = { kind: 'poi'; n: number; fill: string; text: string } | { kind: 'walk'; text: string };
  const cells: Cell[] = meta.pois.map(p => ({
    kind: 'poi' as const,
    n: p.index,
    fill: poiMarkerFill(p.poi.kind, p.poi.poiClass).replace('#', ''),
    text: p.poi.label,
  }));
  if (meta.walkCircle) {
    cells.push({ kind: 'walk', text: `도보 ${meta.walkCircle.minutes}분 반경 (약 ${meta.walkCircle.radiusM}m)` });
  }
  if (cells.length === 0) return;
  const isHeritage = L.getEditionId() === 'heritage_comfort';
  const isDarkCanvas = L.isDarkCanvasEdition();
  const minPoiFs = isHeritage ? 10.2 : 9.8;
  const maxPoiFs = isHeritage ? 10.8 : 10.5;
  const cols = 2;
  const colW = w / cols;
  const rowH = isHeritage ? 0.25 : 0.24;
  cells.slice(0, 6).forEach((cell, i) => {
    const cx = x + (i % cols) * colW;
    const cy = y + Math.floor(i / cols) * rowH;
    if (cell.kind === 'poi') {
      slide.addShape('ellipse', {
        x: cx, y: cy + 0.025, w: 0.19, h: 0.19,
        fill: { color: cell.fill },
        line: { color: 'FFFFFF', width: 0.75 },
      });
      slide.addText(String(cell.n), {
        x: cx, y: cy + 0.025, w: 0.19, h: 0.19,
        fontSize: minPoiFs, bold: true, color: 'FFFFFF', align: 'center', valign: 'middle', fontFace: KR, margin: 0,
      });
    } else {
      slide.addText('╌', {
        x: cx, y: cy, w: 0.19, h: rowH,
        fontSize: 10, bold: true, color: C.brass, align: 'center', valign: 'middle', fontFace: KR, margin: 0,
      });
    }
    const poiFitted = formatPoiLegendLabel(cell.text, colW - 0.26, maxPoiFs, minPoiFs);
    slide.addText(poiFitted.text, {
      x: cx + 0.23, y: cy, w: colW - 0.26, h: rowH,
      fontSize: Math.max(minPoiFs, poiFitted.fontSize),
      color: isDarkCanvas ? C.body : '1E293B',
      valign: 'middle', fontFace: KR, margin: 0, wrap: false, shrinkText: true,
    });
  });
}

/** [Rule 66] Macro Transit 벡터 다이어그램 위 네이티브 PptxGenJS 한글 라벨 오버레이 */
function addMacroTransitLabels(
  slide: ReturnType<PptxGenJS['addSlide']>,
  labels: MacroTransitLabel[],
  slot: { x: number; y: number; w: number; h: number },
): void {
  if (!Array.isArray(labels) || labels.length === 0) return;
  const minMacroFs = L.getEditionId() === 'heritage_comfort' ? 9.6 : 8.0;
  for (const lbl of labels) {
    if (!lbl?.text) continue;
    const fs = Math.max(minMacroFs, lbl.fontSizePt || minMacroFs);
    const minSingleLineW = (lbl.text.length * fs * 0.62) / 72 + 0.14;
    const w = Math.min(
      slot.w - 0.08,
      Math.max(lbl.wPct ? lbl.wPct * slot.w : 0.72, minSingleLineW),
    );
    const charsPerLine = Math.max(1, Math.floor((w * 72) / (fs * 0.6)));
    const estLines = Math.max(1, Math.ceil(lbl.text.length / charsPerLine));
    const h = Math.min(0.46, Math.max(0.18, estLines * (fs / 72) * 1.35 + 0.02));

    const anchorX = slot.x + lbl.xPct * slot.w;
    const rawX =
      lbl.align === 'center'
        ? anchorX - w / 2
        : lbl.align === 'right'
        ? anchorX - w
        : anchorX;
    const x = Math.max(slot.x + 0.02, Math.min(slot.x + slot.w - w - 0.02, rawX));

    const anchorY = slot.y + lbl.yPct * slot.h;
    const rawY = anchorY - h * 0.65;
    const y = Math.max(slot.y + 0.02, Math.min(slot.y + slot.h - h - 0.02, rawY));

    const rawLblColor = String(lbl.color || 'FFFFFF').replace(/^#/, '').toUpperCase();
    const safeMacroColor = rawLblColor === '64748B' ? '94A3B8' : rawLblColor;
    slide.addText(lbl.text, {
      x,
      y,
      w,
      h,
      fontSize: fs,
      color: safeMacroColor,
      bold: Boolean(lbl.bold),
      align: lbl.align || 'left',
      valign: 'middle',
      fontFace: KR,
      margin: 0,
      shrinkText: true,
    });
  }
}

export async function buildA06Diagram(input: ArchetypeInput): Promise<ArchetypeOutput> {
  const slide = L.light(input.pres);
  const warnings: string[] = [];
  const editionId = L.getEditionId();
  const edSpec = L.getEditionSpec();
  const scale = L.getEditorialScale();
  const mx = L.getMarginX();
  const cw = L.getContentW();
  const layoutVariant = String(input.data?.layoutVariant || '').trim();
  const isTransitFocus = layoutVariant === 'transit_focus';

  L.head(slide, input.slideNum, input.data.kicker || 'SECTION', input.data.title || '제목');

  const gap = editionId === 'deal_sheet_compact' ? 0.28 : 0.36;
  const mapW =
    editionId === 'institutional_standard'
      ? (isTransitFocus ? 6.25 : 5.66)
      : isTransitFocus
        ? Math.round((cw - gap) * 0.54 * 1000) / 1000
        : editionId === 'swiss_minimal_modern' || editionId === 'editorial_monograph'
          ? 5.75
          : editionId === 'deal_sheet_compact'
            ? 5.35
            : 5.66;
  let textX = Math.round((mx + mapW + gap) * 1000) / 1000;
  let textW = Math.round((cw - mapW - gap) * 1000) / 1000;
  const mapX = mx;
  let useSingleColEditorialFallback = false;
  let hasDrawnLeftMap = false;

  // ── 좌측: 지도 ──
  let poiLegendRendered = false;
  const isBlindLocation = Boolean(input.data?.isBlind);
  const coords = isBlindLocation ? null : (input.data?.coordinates ?? null);
  const mapImageUrl = isBlindLocation ? null : (input.data?.mapImageUrl ?? null);
  const areaOrAddress = input.data?.left?.source || input.data?.areaSignal || '서울';
  const poiSpots: MapPoiSpot[] = isBlindLocation ? [] : (input.data?.poiSpots ?? []);

  // 0-1차: 광역 대중교통망 벡터 다이어그램 (최우선 벡터 맵)
  const targetAddrForDistrict = String(
    input.data?.address || input.data?.resolved_address || input.data?.areaSignal || areaOrAddress || '',
  );
  const safeMacroDistrict =
    (input.data?.district as 'GBD' | 'YBD' | 'CBD' | 'generic' | undefined) ||
    resolveSafeMacroTransitDistrict(targetAddrForDistrict, String(input.data?.stationName || ''));
  const macroTransitRaw = input.data?.macroTransitImage;
  const rawExplicitMacroLabels: MacroTransitLabel[] | null =
    Array.isArray(input.data?.macroTransitLabels)
      ? input.data.macroTransitLabels
      : (typeof macroTransitRaw === 'object' && macroTransitRaw !== null && Array.isArray(macroTransitRaw.labels)
        ? macroTransitRaw.labels
        : null);
  const rejectMismatchedPrebakedMacro = hasMismatchedYeouidoLabels(
    rawExplicitMacroLabels,
    safeMacroDistrict,
  );
  const macroTransitImg = rejectMismatchedPrebakedMacro
    ? null
    : typeof macroTransitRaw === 'object' && macroTransitRaw !== null
      ? (macroTransitRaw.base64 ?? macroTransitRaw.data ?? (Buffer.isBuffer(macroTransitRaw) ? `image/png;base64,${macroTransitRaw.toString('base64')}` : null))
      : (typeof macroTransitRaw === 'string' ? macroTransitRaw : null);
  const explicitMacroLabels: MacroTransitLabel[] | null = rejectMismatchedPrebakedMacro
    ? null
    : rawExplicitMacroLabels;

  // D4: 중개인 제공 위치도(location_map) — 있으면 자동 생성 지도 대신 좌측 슬롯에 비율 보존 배치 (비공개 모드에서는 차단)
  let brokerMapDrawn = false;
  let usedSyntheticDiagram = Boolean(macroTransitImg);
  const brokerMapUrl = isBlindLocation
    ? ''
    : (typeof input.data?.brokerMapImage === 'string' ? input.data.brokerMapImage : '');
  if (brokerMapUrl) {
    const optBroker = await optimizeImageForPptx(brokerMapUrl, 1600, 85);
    if (optBroker) {
      const slot = { x: mapX, y: MAP_Y, w: mapW, h: MAP_H };
      slide.addShape('rect', { ...slot, fill: { color: edSpec.isDarkCanvas ? '131C31' : 'F3F1EC' }, line: { color: C.line, width: 0.75 } });
      addImageFit(slide, optBroker.base64, slot, optBroker.width, optBroker.height, 'contain');
      slide.addText(String(input.data?.brokerMapCaption || '● 위치도 (중개인 제공)'), {
        x: mapX, y: MAP_Y + MAP_H + 0.06, w: mapW, h: 0.24,
        fontFace: KR, fontSize: editionId === 'heritage_comfort' ? 9.6 : 9, color: C.mute, margin: 0, valign: 'middle',
      });
      brokerMapDrawn = true;
      hasDrawnLeftMap = true;
    } else {
      warnings.push('[D4] 중개인 위치도 이미지 로딩 실패 — 자동 지도로 대체');
    }
  }

  if (brokerMapDrawn) {
    // 중개인 위치도 배치 완료 — 아래 자동 지도 체인 생략
  } else if (macroTransitImg) {
    const optimizedMacro = await optimizeImageForPptx(macroTransitImg, 1200, 80);
    const safeMacroData =
      optimizedMacro?.base64 ||
      (/^(?:data:)?image\/(?:png|jpeg|jpg);base64,/i.test(macroTransitImg) ? macroTransitImg : null);
    if (safeMacroData) {
      const slot = { x: mapX, y: MAP_Y, w: mapW, h: MAP_H };
      slide.addImage({ data: safeMacroData, ...slot });
      hasDrawnLeftMap = true;
      let labelsToDraw = explicitMacroLabels;
      if (!labelsToDraw) {
        try {
          const { generateMacroTransitSvg } = await import('@/services/macro-transit-engine');
          labelsToDraw = generateMacroTransitSvg({
            address: input.data?.address || input.data?.resolved_address || areaOrAddress,
            propertyName: input.data?.propertyName || input.data?.buildingName || '본건 자산',
            district: safeMacroDistrict,
            subDistrict: input.data?.subDistrict,
          }).labels;
        } catch {
          labelsToDraw = null;
        }
      }
      if (labelsToDraw && labelsToDraw.length > 0) {
        addMacroTransitLabels(slide, labelsToDraw, slot);
      }
    }
  } else if (input.data?.cadastralImage) {
    await placeCadastralImage(slide, String(input.data.cadastralImage), { x: mapX, y: MAP_Y, w: mapW, h: MAP_H });
    hasDrawnLeftMap = true;
  } else if (input.data.title?.includes('토지') || input.data.kicker?.includes('토지') || input.data.title?.includes('지적도')) {
    useSingleColEditorialFallback = true;
    textX = mx;
    textW = Number(((cw - gap) * 0.52).toFixed(3));
    warnings.push('[BL-2] 지적도 API 연동 실패로 대체 실사 카드 삽입됨');
  } else {
    let mapImg: { base64: string; overlayMeta?: LocationMapOverlayMeta } | null = null;

    if (coords) {
      try {
        mapImg = await generateStaticMapPlaceholder(
          areaOrAddress, 1120, 840, coords, poiSpots,
          {
            posture: input.data?.posture ?? null,
            assetType: input.data?.assetType ?? null,
            candidates: Array.isArray(input.data?.poiCandidates) ? input.data.poiCandidates : null,
            mentionTexts: Array.isArray(input.data?.mentionTexts) ? input.data.mentionTexts : null,
          },
        );
        if (mapImg) {
          // 카카오맵/정적 타일과 축척 막대가 포함된 지도는 '자체 작성 · 축척 없음'으로 오표기하지 않는다 (P01 F-23).
          usedSyntheticDiagram = !mapImg.overlayMeta;
        }
      } catch (err) {
        log.warn('[a06-diagram] generateStaticMapPlaceholder failed:', err);
      }
    }

    if (!mapImg && mapImageUrl) {
      mapImg = await fetchKakaoMapImage(mapImageUrl, 1120, 840);
    }

    const targetAddress = input.data?.address || input.data?.resolved_address || areaOrAddress;
    const hasLocationSignal = Boolean(coords || (targetAddress && targetAddress !== '서울'));
    let autoTransitLabels: MacroTransitLabel[] | null = null;
    if (!mapImg && isBlindLocation) {
      slide.addShape('roundRect', {
        x: mapX, y: MAP_Y, w: mapW, h: MAP_H,
        rectRadius: 0.06,
        fill: { color: C.tint },
        line: { color: C.line, width: 0.8 },
      });
      slide.addShape('rect', {
        x: mapX, y: MAP_Y, w: mapW, h: 0.06,
        fill: { color: C.brass },
        line: { color: C.brass, width: 0 },
      });
      slide.addText('AREA ACCESS OVERVIEW', {
        x: mapX + 0.24, y: MAP_Y + 0.16, w: mapW - 0.48, h: 0.22,
        fontFace: KR, fontSize: 10, bold: true, color: C.brassD || C.brass, charSpacing: 1.0, margin: 0,
      });
      const dongMatch = String(targetAddress || '').match(/([가-힣0-9]{1,8}(?:동\d*가?|읍|면|가))(?=\s|$)/);
      const guMatch = String(targetAddress || '').match(/([가-힣]{1,6}(?:구|군|시))(?=\s|$)/);
      const safeDongLabel = dongMatch?.[1] || guMatch?.[1] || '대상 권역';
      slide.addText(`${safeDongLabel} 일대 교통 · 접근성 안내`, {
        x: mapX + 0.24, y: MAP_Y + 0.40, w: mapW - 0.48, h: 0.34,
        fontFace: KR, fontSize: 15.5, bold: true, color: C.ink, shrinkText: true, margin: 0,
      });
      slide.addText('정확한 위치와 필지 핀·상세 지도는 비밀유지계약 체결 후 별도 제공합니다.', {
        x: mapX + 0.24, y: MAP_Y + 0.78, w: mapW - 0.48, h: 0.38,
        fontFace: KR, fontSize: 10.5, color: C.body, valign: 'top', lineSpacingMultiple: 1.25, shrinkText: true, margin: 0,
      });
      const blindChecklist: Array<[string, string]> = [
        ['01 · 역세권 실측 도보 동선', '최근접 지하철역 출구부터 주출입구까지 실제 보행 시간·횡단보도·경사도 확인'],
        ['02 · 전면 접도 · 차량 진출입', '전면·측면 도로 폭원, 보차 분리 여부 및 주차장 입출차 회전 반경 점검'],
        ['03 · 앵커 시설 · 상권 유동 수요', '주변 주요 업무·상업·의료시설 집객 동선과 평일·주말 시간대별 수요 대조'],
        ['04 · 주변 개발 · 교통망 변화', '인근 역세권 정비사업, 가로 활성화 계획 및 광역 교통망 확충 일정 확인'],
      ];
      const gridTop = MAP_Y + 1.28;
      const gridPadX = 0.24;
      const gridGapX = 0.14;
      const gridGapY = 0.14;
      const cellW = Number(((mapW - gridPadX * 2 - gridGapX) / 2).toFixed(3));
      const cellH = Number(((MAP_H - 1.28 - 0.16 - gridGapY) / 2).toFixed(3));
      blindChecklist.forEach(([head, desc], idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const cx = Number((mapX + gridPadX + col * (cellW + gridGapX)).toFixed(3));
        const cy = Number((gridTop + row * (cellH + gridGapY)).toFixed(3));
        slide.addShape('roundRect', {
          x: cx, y: cy, w: cellW, h: cellH,
          rectRadius: 0.04,
          fill: { color: C.bg || 'FFFFFF' },
          line: { color: C.line, width: 0.65 },
        });
        slide.addShape('rect', {
          x: cx, y: cy + 0.06, w: 0.045, h: Math.max(0.2, cellH - 0.12),
          fill: { color: C.brass },
          line: { color: C.brass, width: 0 },
        });
        slide.addText(
          [
            {
              text: `${L.bindKoreanDisplayTokens(head)}\n`,
              options: { fontFace: KR, fontSize: 10.0, bold: true, color: C.brassD || C.brass },
            },
            {
              text: L.bindKoreanDisplayTokens(desc),
              options: { fontFace: KR, fontSize: 9.6, bold: false, color: C.body },
            },
          ],
          {
            x: cx + 0.14,
            y: cy + 0.06,
            w: cellW - 0.22,
            h: cellH - 0.12,
            valign: 'middle',
            lineSpacingMultiple: 1.25,
            shrinkText: true,
            margin: 0,
          },
        );
      });
      hasDrawnLeftMap = true;
    } else if (!mapImg && hasLocationSignal && L.THEME_META.presetId !== 'credeal_basic') {
      try {
        const { generateMacroTransitDiagram } = await import('@/services/macro-transit-engine');
        const transitResult = await generateMacroTransitDiagram({
          address: targetAddress,
          propertyName: input.data?.propertyName || input.data?.buildingName || '본건 자산',
          district: resolveSafeMacroTransitDistrict(targetAddress, String(input.data?.areaSignal || '')),
          coordinates: coords,
        });
        if (transitResult?.base64) {
          autoTransitLabels = transitResult.labels ?? null;
          const opt = await optimizeImageForPptx(transitResult.base64, 1200, 80);
          mapImg =
            opt ||
            (/^(?:data:)?image\/(?:png|jpeg|jpg);base64,/i.test(transitResult.base64)
              ? { base64: transitResult.base64 }
              : null);
          if (mapImg) {
            usedSyntheticDiagram = true;
          }
        }
      } catch (err) {
        log.warn('[a06-diagram] Auto-generation of macro transit diagram failed:', err);
      }
    }

    if (mapImg) {
      const slot = { x: mapX, y: MAP_Y, w: mapW, h: MAP_H };
      // P01 F-23: 원본 4:3(1.333) 이미지가 1.387 슬롯에서 가로 4% 늘어나지 않도록 종횡비 보존 배치
      addImageFit(slide, mapImg.base64, slot, 1120, 840, 'contain');
      hasDrawnLeftMap = true;

      const isLocationSlide = Boolean(
        input.data.title?.includes('입지') ||
        input.data.kicker?.includes('입지') ||
        input.data.kicker?.includes('Location') ||
        input.data.kicker?.includes('SECTION')
      );
      const overlayMeta = mapImg.overlayMeta;
      const pinColor = edSpec.isDarkCanvas ? '1E293B' : C.ink;
      if (autoTransitLabels && autoTransitLabels.length > 0) {
        addMacroTransitLabels(slide, autoTransitLabels, slot);
      } else if (isLocationSlide && overlayMeta) {
        const tx = mapX + overlayMeta.target.x * mapW;
        const ty = MAP_Y + overlayMeta.target.y * MAP_H;
        const topY = MAP_Y + overlayMeta.targetTopY * MAP_H;
        addTargetLabel(slide, tx, topY, ty + 0.05, slot, pinColor);
        addPoiLegend(slide, overlayMeta, mapX, MAP_Y + MAP_H + 0.06, mapW);
        poiLegendRendered = overlayMeta.pois.length > 0;
      } else if (isLocationSlide) {
        const legFs = editionId === 'heritage_comfort' ? 9.6 : 8.5;
        slide.addShape('roundRect', {
          x: mapX + 0.15, y: MAP_Y + MAP_H - 0.45, w: 3.65, h: 0.36,
          fill: { color: 'FFFFFF', transparency: 10 },
          line: { color: 'CBD5E1', width: 0.8 },
          rectRadius: 0.04
        });
        slide.addText([
          { text: '★ ', options: { color: 'B45309', fontSize: legFs, bold: true } },
          { text: '대상 자산(본건)   ', options: { color: '1E293B', fontSize: legFs, bold: true } },
          { text: '╌ ', options: { color: 'B45309', fontSize: legFs + 0.5, bold: true } },
          { text: '도보 5분 반경 (약 400m)', options: { color: '475569', fontSize: legFs } }
        ], {
          x: mapX + 0.20, y: MAP_Y + MAP_H - 0.43, w: 3.55, h: 0.32,
          fontFace: KR, valign: 'middle'
        });

        const pinBadgeW = 0.92;
        const pinBadgeH = 0.25;
        const pinBadgeX = mapX + (mapW - pinBadgeW) / 2;
        const pinBadgeY = MAP_Y + (MAP_H / 2) + 0.22;
        slide.addShape('roundRect', {
          x: pinBadgeX, y: pinBadgeY, w: pinBadgeW, h: pinBadgeH,
          fill: { color: pinColor },
          line: { color: 'FFFFFF', width: 1 },
          rectRadius: 0.04
        });
        slide.addText('★ 본건', {
          x: pinBadgeX, y: pinBadgeY, w: pinBadgeW, h: pinBadgeH,
          fontSize: editionId === 'heritage_comfort' ? 9.6 : 9, bold: true, color: 'FFFFFF', align: 'center', valign: 'middle', fontFace: KR
        });
      }
    } else if (!hasDrawnLeftMap) {
      useSingleColEditorialFallback = true;
      textX = mx;
      textW = Number(((cw - gap) * 0.52).toFixed(3));
      warnings.push('[BL-E] 지도 미확보 — 입지 실사 대체 카드 삽입');
    }
  }

  // D33 BL-E: 지도 4조건 경고 (suppress하지 않은 경우에만 도달)
  if (!coords && !mapImageUrl && !input.data?.cadastralImage && !macroTransitImg && !brokerMapDrawn) {
    warnings.push('[BL-2] 지도 좌표와 이미지 URL 모두 없음');
  }

  // ── 우측: 텍스트 데이터 (상단 = 객관 실측 오픈보더 표, 하단 요약 = 4단계 시장·입지 시그널 단추 2×2) ──
  let y = 1.50;
  const left = input.data.left || {};
  const right = input.data.right || {};

  const subText = right.sub || left.sub;
  const cleanSub = subText ? stripMarkdown(subText).trim() : '';
  if (cleanSub && !/^입지\s*요약$/.test(cleanSub)) {
    L.sub(slide, textX, y, textW, cleanSub);
    y += 0.34;
  }

  const locationGrades: Array<{ key?: string; label: string; grade: string; basis?: string }> =
    Array.isArray(right.locationGrades) && right.locationGrades.length === 4 ? right.locationGrades : [];
  const hasFourSignalButtons = locationGrades.length === 4;

  let rightRows = (right.rows ?? [])
    // 지도 번호 범례에 랜드마크가 표시되면 keySpots 파생 랜드마크 행은 제거 (Rule 4 비중복)
    .filter((r: any) => !(poiLegendRendered && Array.isArray(r) && POI_DERIVED_ROW_LABELS.has(String(r[0] ?? ''))))
    .slice(0, hasFourSignalButtons ? 5 : 7);
  if (rightRows.length === 0 && input.data.content) {
    // 마크다운 콘텐츠에서 키-값 불릿을 동적 추출 (Rule 26: 특정 지역명 하드코딩 금지)
    const contentText = String(input.data.content);
    const autoRows: RowEntry[] = [];
    const kvMatches = contentText.match(/(?:^|\n)\s*[-•*]\s*(.+?)[:：]\s*(.+)/g);
    if (kvMatches) {
      for (const m of kvMatches.slice(0, hasFourSignalButtons ? 5 : 7)) {
        const parts = m.replace(/^\s*[-•*]\s*/, '').split(/[:：]\s*/);
        if (parts.length >= 2 && parts[0].length <= 20 && parts[1].length >= 5) {
          autoRows.push([parts[0].trim(), parts[1].trim().substring(0, 60)]);
        }
      }
    }
    if (autoRows.length < 2) {
      const sentences = contentText.split(/[.。\n]/).filter(s => s.trim().length >= 10 && s.trim().length <= 60);
      for (const s of sentences.slice(0, 3)) {
        const clean = s.replace(/^#{1,6}\s*/, '').replace(/\*\*/g, '').trim();
        if (clean.length >= 10) autoRows.push(['입지 특성', clean]);
      }
    }
    if (autoRows.length >= 2) {
      rightRows = autoRows;
    }
  }

  if (rightRows.length > 0) {
    function cleanMarkdownDeep(text: string): string {
      return text
        .replace(/^#{1,6}\s*/gm, '')
        .replace(/\[([^\]]*)\]/g, '$1')
        .replace(/\*\*([^*]*)\*\*/g, '$1')
        .replace(/\*([^*]*)\*/g, '$1')
        .replace(/`([^`]*)`/g, '$1')
        .trim();
    }

    const LABEL_SYNONYM_MAP: Record<string, string> = {
      '철도 교통망': '대중교통',
      '가로·편의성': '도로·접근성',
      '상권·배후지': '배후·상권',
    };

    const safeRows = rightRows.map(([label, value, ...rest]: any[]) => {
      const origLabel = String(label || '');
      const origValue = String(value || '');
      let l = cleanMarkdownDeep(stripMarkdown(origLabel)).replace(/^[•·\-*]\s*/, '').trim();
      if (LABEL_SYNONYM_MAP[l]) l = LABEL_SYNONYM_MAP[l];
      let v = cleanMarkdownDeep(stripMarkdown(origValue));
      v = L.bindKoreanDisplayTokens(
        v
          .replace(/…|\.{2,}$/g, '')
          .replace(/\s+\)/g, ')')
          .trim(),
      );
      return [l, v, ...rest];
    }) as RowEntry[];

    const numRows = safeRows.length;
    const hasBottomBlock = hasFourSignalButtons || Boolean(right.callout);
    let rowH = editionId === 'heritage_comfort' ? 0.46 : 0.46;
    const fs = scale.L4_SPEC_VALUE;
    if (numRows >= 6 || (numRows >= 5 && hasBottomBlock)) {
      rowH = 0.39;
    } else if (numRows >= 4 && hasBottomBlock) {
      rowH = 0.45;
    }

    y = L.rows(slide, textX, y, textW, safeRows, {
      rh: useSingleColEditorialFallback ? Math.max(rowH, 0.50) : rowH,
      fs: useSingleColEditorialFallback ? Math.max(11.6, fs) : fs,
      labRatio: useSingleColEditorialFallback ? 0.24 : 0.24,
      openTableStyle: true,
    });
    y += 0.20;
  }

  if (rightRows.length === 0) {
    // Fallback: default location attributes (Rule 37: 회피성 문구 차단)
    const areaOrAddress = input.data.address || input.data.area || input.data.location || '도심 핵심 권역';
    const defaultRows: RowEntry[] = [
      ['소재 권역', areaOrAddress],
      ['대중교통', '지하철 및 간선버스 노선 인접'],
      ['주변 인프라', '업무 및 상업 편의시설 밀집'],
    ];
    y = L.rows(slide, textX, y, textW, defaultRows, { rh: 0.38, fs: scale.L4_SPEC_VALUE, openTableStyle: true });
    y += 0.18;
    warnings.push('입지 데이터 없음 — 기본 프레임 표시');
  }

  // ── 우측 하단 요약 지면: 합의된 4단계 시장·입지 시그널 단추 ──
  if (hasFourSignalButtons && y <= 4.75) {
    const unconfirmedGrades = locationGrades.filter((g) => String(g.grade || '').trim() === '확인 필요');
    const confirmedGrades = unconfirmedGrades.length >= 2
      ? locationGrades.filter((g) => String(g.grade || '').trim() !== '확인 필요')
      : locationGrades;
    const renderGrades = confirmedGrades.length > 0 ? confirmedGrades : locationGrades;
    const rowsCount = Math.max(1, Math.ceil(renderGrades.length / 2));
    const gGapX = 0.16;
    const gGapY = 0.12;
    const cardW = (textW - gGapX) / 2;
    const maxBottomForSignals = left.source ? 6.02 : 6.28;
    const availSignalH = Math.max(rowsCount === 1 ? 0.72 : 1.44, maxBottomForSignals - y - 0.24);
    const cardH = Math.min(0.80, Math.max(0.64, (availSignalH - gGapY * (rowsCount - 1)) / rowsCount));

    const signalStyles: Record<
      string,
      { bg: string; border: string; bar: string; pillBg: string; pillFg: string; dots: string; ratio: number }
    > = edSpec.isDarkCanvas
      ? {
          우수: { bg: '112928', border: '2A6F68', bar: '34D399', pillBg: '0F5248', pillFg: 'F8FAFC', dots: '●●●●', ratio: 1.0 },
          양호: { bg: '13243A', border: '315B8A', bar: '60A5FA', pillBg: '1E3A5F', pillFg: 'F8FAFC', dots: '●●●○', ratio: 0.75 },
          보통: { bg: '262012', border: '785D1F', bar: 'FBBF24', pillBg: '6B4E12', pillFg: 'F8FAFC', dots: '●●○○', ratio: 0.50 },
          '보완 필요': { bg: '2C171B', border: '7F343D', bar: 'F87171', pillBg: '7F2626', pillFg: 'F8FAFC', dots: '●○○○', ratio: 0.25 },
          '확인 필요': { bg: '182032', border: '475569', bar: '94A3B8', pillBg: '334155', pillFg: 'F8FAFC', dots: '—', ratio: 0.0 },
        }
      : editionId === 'heritage_comfort'
        ? {
            우수: { bg: 'FFFDF9', border: '8EA89E', bar: '1B4D3E', pillBg: '1B4D3E', pillFg: 'FFFFFF', dots: '●●●●', ratio: 1.0 },
            양호: { bg: 'FFFDF9', border: '9AAEC4', bar: '1E3A5F', pillBg: '1E3A5F', pillFg: 'FFFFFF', dots: '●●●○', ratio: 0.75 },
            보통: { bg: 'FFFDF9', border: 'C8B48A', bar: '6B4415', pillBg: '6B4415', pillFg: 'FFFFFF', dots: '●●○○', ratio: 0.50 },
            '보완 필요': { bg: 'FFFDF9', border: 'CFA29A', bar: '8B2626', pillBg: '8B2626', pillFg: 'FFFFFF', dots: '●○○○', ratio: 0.25 },
            '확인 필요': { bg: 'FFFDF9', border: '94A3B8', bar: '64748B', pillBg: '475569', pillFg: 'FFFFFF', dots: '—', ratio: 0.0 },
          }
        : {
            우수: { bg: 'F2F9F8', border: '92C5BF', bar: '0F766E', pillBg: '0F4C5C', pillFg: 'FFFFFF', dots: '●●●●', ratio: 1.0 },
            양호: { bg: 'F4F8FC', border: 'ADC5DE', bar: '2B5B84', pillBg: '1E3A5F', pillFg: 'FFFFFF', dots: '●●●○', ratio: 0.75 },
            보통: { bg: 'FBF8F1', border: 'DFC98B', bar: 'B8860B', pillBg: '8B6508', pillFg: 'FFFFFF', dots: '●●○○', ratio: 0.50 },
            '보완 필요': { bg: 'FDF6F3', border: 'E0B5A2', bar: 'B05A2E', pillBg: '9B3B24', pillFg: 'FFFFFF', dots: '●○○○', ratio: 0.25 },
            '확인 필요': { bg: 'F8FAFC', border: 'CBD5E1', bar: '64748B', pillBg: '475569', pillFg: 'FFFFFF', dots: '—', ratio: 0.0 },
          };

    const axisTitleFs = editionId === 'heritage_comfort' ? 11.2 : 10.6;
    const pillFs = editionId === 'heritage_comfort' ? 10.0 : 9.8;
    const dotFs = editionId === 'heritage_comfort' ? 9.8 : 9.2;
    const basisFs = editionId === 'heritage_comfort' ? 10.2 : 10.0;

    renderGrades.forEach((item, idx) => {
      const colIdx = idx % 2;
      const rowIdx = Math.floor(idx / 2);
      const gx = textX + colIdx * (cardW + gGapX);
      const gy = y + rowIdx * (cardH + gGapY);
      const gradeLabel = String(item.grade || '확인 필요').trim();
      const st = signalStyles[gradeLabel] ?? signalStyles['확인 필요'];
      const pillW = gradeLabel.length >= 4 ? 0.94 : 0.68;
      const pillH = 0.25;
      const basisRaw = String(item.basis || '').replace(/…/g, '').trim();

      if (editionId === 'swiss_minimal_modern') {
        // 무박스 스위스 리니어 게이지 바 + 4단계 도트 정합 유지
        slide.addShape('line', { x: gx, y: gy, w: cardW, h: 0, line: { color: C.line, width: 0.55 } });
        slide.addText(String(item.label || ''), {
          x: gx, y: gy + 0.06, w: cardW - 0.85, h: 0.24,
          fontFace: KR, fontSize: 10.0, bold: true, color: C.ink, valign: 'middle', shrinkText: true, margin: 0,
        });
        slide.addText(gradeLabel, {
          x: gx + cardW - 0.82, y: gy + 0.06, w: 0.82, h: 0.24,
          fontFace: KR, fontSize: 9.5, bold: true, color: C.brass, align: 'right', valign: 'middle', margin: 0,
        });
        slide.addShape('rect', { x: gx, y: gy + 0.34, w: cardW, h: 0.05, fill: { color: C.line2 } });
        slide.addShape('rect', { x: gx, y: gy + 0.34, w: cardW * st.ratio, h: 0.05, fill: { color: C.brass } });
        slide.addText(
          [
            { text: `${st.dots} `, options: { fontFace: KR, fontSize: 8.8, bold: true, color: C.brass } },
            { text: basisRaw, options: { fontFace: KR, fontSize: 9.5, bold: false, color: C.body } },
          ],
          { x: gx, y: gy + 0.42, w: cardW, h: 0.26, valign: 'middle', shrinkText: true, margin: 0 },
        );
        return;
      }

      if (editionId === 'heritage_comfort' || editionId === 'deal_sheet_compact') {
        slide.addShape('rect', {
          x: gx, y: gy, w: cardW, h: cardH,
          fill: { color: st.bg }, line: { color: st.border, width: 0.8 },
        });
      } else {
        slide.addShape('roundRect', {
          x: gx, y: gy, w: cardW, h: cardH,
          fill: { color: st.bg }, line: { color: st.border, width: 0.75 }, rectRadius: 0.05,
        });
      }
      slide.addShape('rect', {
        x: gx, y: gy + 0.06, w: 0.05, h: Math.max(0.20, cardH - 0.12),
        fill: { color: st.bar }, line: { color: st.bar, width: 0 },
      });

      const topRowH = 0.25;
      const botRowH = 0.25;
      const innerRowGap = 0.05;
      const contentBlockH = topRowH + innerRowGap + botRowH;
      const topRowY = gy + Math.max(0.06, Number(((cardH - contentBlockH) / 2).toFixed(3)));
      const botRowY = topRowY + topRowH + innerRowGap;

      slide.addText(String(item.label || ''), {
        x: gx + 0.16, y: topRowY, w: Math.max(0.80, cardW - pillW - 0.32), h: topRowH,
        fontFace: KR, fontSize: axisTitleFs, bold: true, color: C.ink, valign: 'middle', shrinkText: true, margin: 0,
      });

      slide.addShape('roundRect', {
        x: gx + cardW - pillW - 0.12, y: topRowY, w: pillW, h: pillH,
        fill: { color: st.pillBg }, line: { color: st.pillBg, width: 0 }, rectRadius: 0.12,
      });
      slide.addText(gradeLabel, {
        x: gx + cardW - pillW - 0.12, y: topRowY, w: pillW, h: pillH,
        fontFace: KR, fontSize: pillFs, bold: true, color: st.pillFg,
        align: 'center', valign: 'middle', shrinkText: true, margin: 0,
      });

      slide.addText(
        [
          { text: `${st.dots} `, options: { fontFace: KR, fontSize: dotFs, bold: true, color: st.bar } },
          { text: basisRaw, options: { fontFace: KR, fontSize: basisFs, bold: false, color: C.body } },
        ],
        {
          x: gx + 0.16, y: botRowY, w: cardW - 0.28, h: botRowH,
          valign: 'middle', shrinkText: true, margin: 0,
        },
      );
    });

    y += cardH * rowsCount + gGapY * Math.max(0, rowsCount - 1) + 0.06;
    const hasCriteriaGrade = renderGrades.some((g) => {
      const gr = String(g.grade || '').trim();
      return gr === '우수' || gr === '양호';
    });
    const footerNotes: string[] = [];
    if (unconfirmedGrades.length >= 2) {
      footerNotes.push(`※ ${unconfirmedGrades.map((g) => String(g.label || '').split(' · ')[0]).join('·')} 통계 미확보 — 실사 시 현장·개별공시지가 확인`);
    }
    if (hasCriteriaGrade) {
      const ruleTokens: string[] = [];
      const keys = new Set(renderGrades.map((g) => String(g.key || '').trim()));
      if (keys.has('walk') || renderGrades.some((g) => String(g.label || '').includes('역세권'))) ruleTokens.push('역세권 도보 5분 이내');
      if (keys.has('transit') || renderGrades.some((g) => String(g.label || '').includes('도로'))) ruleTokens.push('도로 20m 이상·4차선·각지 중 해당');
      if (keys.has('commercial') || renderGrades.some((g) => String(g.label || '').includes('상권'))) ruleTokens.push('배후 상권 120곳 이상');
      if (keys.has('amenity') || renderGrades.some((g) => String(g.label || '').includes('지가'))) ruleTokens.push('지가·공시지가 연 +4.0% 이상');
      if (ruleTokens.length > 0) {
        footerNotes.push(`※ 자체 평가 기준(우수): ${ruleTokens.join(' · ')}`);
      }
    }
    if (typeof input.data.lodgingDemandNote === 'string' && input.data.lodgingDemandNote.trim()) {
      footerNotes.push(input.data.lodgingDemandNote.trim());
    }
    if (footerNotes.length > 0 && y <= 6.20) {
      const noteBlockH = Math.min(0.48, footerNotes.length * (editionId === 'heritage_comfort' ? 0.23 : 0.21));
      slide.addText(footerNotes.join('\n'), {
        x: textX, y, w: textW, h: noteBlockH,
        fontFace: KR, fontSize: editionId === 'heritage_comfort' ? 9.8 : 9.2, color: C.body, margin: 0, valign: 'top', lineSpacingMultiple: 1.18, shrinkText: true,
      });
      y += noteBlockH + 0.04;
    }
  } else if (right.callout && y < 5.75) {
    // Pro IM 등 비-4단계 시그널 슬라이드: 어절·숫자 토큰 중복률(>35%) 기반 동어 반복 완전 차단
    const c = right.callout;
    const rawBody = String(c.body ?? '').trim();
    const tokenizeMeaningful = (txt: string): string[] =>
      (txt.match(/[가-힣A-Za-z0-9]{2,}/g) ?? []).filter((t) => !/^(역세권|접면|인접|형성|기준|약)$/.test(t));
    const rowTokenSet = new Set<string>(
      (right.rows ?? []).flatMap((r: any) => tokenizeMeaningful(String(r?.[1] ?? ''))),
    );
    const bodyLinesArr = rawBody
      .split('\n')
      .map((l) =>
        l
          .trim()
          .replace(/^([•·\-*]\s*)(?:철도\s*교통망|가로·편의성|상권·배후지|대중교통|도로·접근성|배후·상권)[:：]\s*/, '$1'),
      )
      .filter(Boolean);
    const nonDuplicateLines = bodyLinesArr.filter((line) => {
      const toks = tokenizeMeaningful(line);
      if (toks.length === 0) return false;
      const overlap = toks.filter((t) => rowTokenSet.has(t)).length / toks.length;
      return overlap <= 0.35;
    });

    if (nonDuplicateLines.length > 0) {
      const body = nonDuplicateLines.join('\n');
      const rawCalloutTitle = String(c.title ?? '').trim();
      const effectiveCalloutTitle = /^입지\s*요약$/.test(rawCalloutTitle) ? '' : rawCalloutTitle;
      const effectiveW = textW - 0.36;
      const cjkCharsPerLine = Math.max(10, Math.floor(effectiveW / 0.19));
      const bodyLines = Math.max(1, Math.ceil(body.length / cjkCharsPerLine));
      const calloutH = Math.min(1.85, Math.max(0.62, (effectiveCalloutTitle ? 0.36 : 0.14) + bodyLines * 0.24 + 0.12));
      const maxAvailable = (left.source ? 6.04 : 6.32) - y;
      if (maxAvailable >= 0.62) {
        const finalH = Math.min(calloutH, maxAvailable);
        L.callout(slide, textX, y, textW, finalH, c.kind ?? 'info', effectiveCalloutTitle, body);
        y += finalH + 0.08;
      }
    }
  }

  if (useSingleColEditorialFallback) {
    // 지도 부재 시: 좌측 열 하단 잔여 여백(y < 5.05)을 실사 요약 패널로 균형 마감하여 좌·우 하단 기준선(y=6.14) 정합
    const isLandFb = Boolean(input.data.title?.includes('토지') || input.data.kicker?.includes('토지') || input.data.title?.includes('지적도'));
    if (y + 0.12 <= 5.10) {
      const leftPadY = Number((y + 0.12).toFixed(3));
      const leftPadH = Number((6.14 - leftPadY).toFixed(3));
      slide.addShape('roundRect', {
        x: textX,
        y: leftPadY,
        w: textW,
        h: leftPadH,
        rectRadius: 0.05,
        fill: { color: C.tint },
        line: { color: C.line, width: 0.65 },
      });
      slide.addShape('rect', {
        x: textX,
        y: leftPadY + 0.08,
        w: 0.045,
        h: Math.max(0.20, leftPadH - 0.16),
        fill: { color: C.brass },
        line: { color: C.brass, width: 0 },
      });
      const leftSummaryTitle = isLandFb ? '공부 원문 대조 안내' : '입지 · 접근성 검토 기준';
      const leftSummaryLines = isLandFb
        ? [
            '• 본 면은 공적장부 원장 연동 전 확보된 소재지·면적 기준 요약입니다.',
            '• 매수 의향 검토 시 토지이용계획확인원·지적도 등본으로 경계와 행위제한을 최종 대조합니다.',
          ]
        : [
            '• 본 면은 확보된 소재지·역세권 정보를 기준으로 정리한 입지 요약입니다.',
            '• 현장 방문 시 주출입구 보행 동선, 전면 도로 차량 진·출입 여건 및 시간대별 유동 수요를 함께 점검하시기 바랍니다.',
          ];
      slide.addText(
        [
          {
            text: `${leftSummaryTitle}\n`,
            options: { fontFace: KR, fontSize: 11.4, bold: true, color: C.ink },
          },
          {
            text: L.bindKoreanDisplayTokens(leftSummaryLines.join('\n')),
            options: { fontFace: KR, fontSize: 10.2, bold: false, color: C.body },
          },
        ],
        {
          x: textX + 0.18,
          y: leftPadY + 0.08,
          w: textW - 0.30,
          h: leftPadH - 0.16,
          valign: 'middle',
          lineSpacingMultiple: 1.28,
          shrinkText: true,
          margin: 0,
        },
      );
      y = 6.16;
    }

    // 좌(52% 제원·시그널·검토 기준) : 우(48% 현장 실사 체크포인트 4단 카드) 균형 2단 레이아웃으로 y=1.50~6.14 밀도 완성
    const rightFbX = Number((mx + textW + gap).toFixed(3));
    const rightFbW = Number((cw - textW - gap).toFixed(3));
    const fbTitle = isLandFb ? '공적장부 · 필지 경계 현장 확인 항목' : '현장 입지 · 교통 접근성 실사 체크포인트';
    const fbCards: Array<[string, string]> = isLandFb
      ? [
          ['01  토지이용계획확인원 원문 대조', '용도지역·지구 및 개별 법령에 따른 행위제한·지구단위계획 여부 확인'],
          ['02  지적공부 · 합산 면적 확인', '토지대장·지적도상 지목, 필지 구성 및 실제 경계선 측량 정합성 점검'],
          ['03  도로 접면 · 건축선 후퇴', '전면·측면 도로 폭원, 막다른 도로 여부 및 일조사선 적용 범위 확인'],
          ['04  지자체 도시계획조례 한도', '해당 자치구 조례상 건폐율·용적률 상한 및 주차장 설치 기준 대조'],
        ]
      : [
          ['01  역세권 실측 도보 동선', '최근접 지하철역 출구부터 주출입구까지 실제 보행 시간·횡단보도·경사도 확인'],
          ['02  전면 접도 · 차량 진출입', '전면·측면 도로 폭원, 보차 분리 여부 및 주차장 입출차 회전 반경 점검'],
          ['03  앵커 시설 · 상권 유동 수요', '주변 주요 업무·상업·의료시설 집객 동선과 평일·주말 시간대별 수요 대조'],
          ['04  주변 개발 · 교통망 변화', '인근 역세권 정비사업, 가로 활성화 계획 및 광역 교통망 확충 일정 확인'],
        ];
    L.sub(slide, rightFbX, 1.50, rightFbW, fbTitle);
    const listTop = 1.84;
    const listBottom = 6.14;
    const cardGap = 0.14;
    const cardH = Number(((listBottom - listTop - cardGap * (fbCards.length - 1)) / fbCards.length).toFixed(3));
    fbCards.forEach(([head, desc], idx) => {
      const cy = Number((listTop + idx * (cardH + cardGap)).toFixed(3));
      slide.addShape('roundRect', {
        x: rightFbX, y: cy, w: rightFbW, h: cardH,
        rectRadius: 0.05, fill: { color: C.tint }, line: { color: C.line, width: 0.65 },
      });
      slide.addShape('rect', {
        x: rightFbX, y: cy + 0.08, w: 0.045, h: cardH - 0.16,
        fill: { color: idx === 0 ? C.brass : C.ink },
        line: { color: idx === 0 ? C.brass : C.ink, width: 0 },
      });
      slide.addText(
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
          x: rightFbX + 0.18,
          y: cy + 0.05,
          w: rightFbW - 0.28,
          h: cardH - 0.10,
          valign: 'middle',
          lineSpacingMultiple: 1.24,
          shrinkText: true,
          margin: 0,
        },
      );
    });
  }

  const rawLocSource = String(left.source || '').trim();
  const locSourceOut =
    isBlindLocation
      ? rawLocSource || '※ 정확한 위치는 비밀유지계약 체결 후 안내합니다.'
      : !usedSyntheticDiagram && hasDrawnLeftMap && !brokerMapDrawn && !input.data?.cadastralImage
        ? '※ 위치 안내도 (카카오맵 기반 · 반경 약 300m · 거리는 직선거리 추정치)'
        : (usedSyntheticDiagram || Boolean(macroTransitImg)) && !brokerMapDrawn && !/^※\s*비식별/.test(rawLocSource)
          ? '※ 위치 개념도(자체 작성 · 축척 없음)'
          : left.source;
  if (locSourceOut) {
    if (hasDrawnLeftMap) {
      const leftNoteY = poiLegendRendered ? 6.46 : MAP_Y + MAP_H + 0.10;
      slide.addText(locSourceOut, {
        x: mapX, y: Math.min(6.50, leftNoteY), w: mapW, h: 0.22,
        fontFace: KR, fontSize: editionId === 'heritage_comfort' ? 9.6 : 9.2, color: C.mute, valign: 'middle', margin: 0,
      });
    } else if (y <= 6.40) {
      const noteY = Math.max(y + 0.04, 6.18);
      if (noteY <= 6.45) {
        L.note(slide, textX, noteY, textW, locSourceOut);
      }
    }
  }

  if (input.watermarkText) L.watermark(slide, input.watermarkText, false);
  L.foot(slide, input.slideNum, input.docno);
  return { slide, warnings };
}
