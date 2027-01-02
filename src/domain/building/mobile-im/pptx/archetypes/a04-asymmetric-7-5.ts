import type PptxGenJS from 'pptxgenjs';
import * as L from '../imlib';
import { C, M, CW, KR, THEME_META } from '../imlib';
import type { ProvenanceKind } from '../imlib';
import { stripMarkdown } from '../data-binder';
import { generateStaticMapPlaceholder, optimizeImageForPptx, isNonPhotoGraphic, type OptimizedImage } from '../utils/image-optimizer';
import { addImageFit, planImageFit } from '../utils/image-fit';
import { centerCropToAspect } from '@/lib/external/map-overlay-meta';
import { prioritizeSpecRows } from '../spec-row-priority';
import { verifiedLegalLimitsFromSsot } from '../binder/legal-limits';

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
}

export async function buildA04Asymmetric75(input: ArchetypeInput): Promise<ArchetypeOutput> {
  const slide = L.light(input.pres);
  const warnings: string[] = [];
  const editionId = L.getEditionId();
  const edSpec = L.getEditionSpec();
  const scale = L.getEditorialScale();
  const mx = L.getMarginX();
  const cw = L.getContentW();
  const layoutVariant = String(input.data?.layoutVariant || '').trim();

  L.head(slide, input.slideNum, input.data.kicker || 'SECTION', input.data.title || '제목');

  const isWideSpec = layoutVariant === 'wide_spec';
  const photoOnLeft =
    !isWideSpec &&
    (editionId === 'swiss_minimal_modern' || editionId === 'editorial_monograph');

  const gap = editionId === 'deal_sheet_compact' ? 0.30 : 0.393;
  const lw =
    editionId === 'institutional_standard'
      ? (isWideSpec ? 8.35 : 7.5)
      : isWideSpec
        ? Math.round((cw - gap) * 0.69 * 1000) / 1000
        : photoOnLeft
          ? Math.round((cw - gap) * 0.54 * 1000) / 1000
          : editionId === 'deal_sheet_compact'
            ? 7.85
            : 7.45;
  const rw = Math.round((cw - lw - gap) * 1000) / 1000;
  const specX = photoOnLeft ? Math.round((mx + rw + gap) * 1000) / 1000 : mx;
  const rx = photoOnLeft ? mx : Math.round((mx + lw + gap) * 1000) / 1000;
  const dividerX = photoOnLeft ? mx + rw + gap / 2 : mx + lw + gap / 2;
  
  const left = input.data.left || {};
  const right = input.data.right || {};
  
  // 좌측(또는 스펙 컬럼): 부제
  if (left.sub) {
    L.sub(slide, specX, 1.50, lw, left.sub);
  }
  
  // D2 Fix: right.rows(용도지역, 건폐율/용적률, 주차/승강기, 도로 등)가 있으면 left.rows와 통합 렌더링
  const rawSourceRows: any[] = [...(left.rows || [])];
  if (Array.isArray(right.rows) && right.rows.length > 0) {
    for (const r of right.rows) {
      if (Array.isArray(r) && r.length >= 2) {
        const k = stripMarkdown(String(r[0] || '')).trim();
        if (k && !rawSourceRows.some(sr => Array.isArray(sr) && stripMarkdown(String(sr[0] || '')).trim() === k)) {
          rawSourceRows.push(r);
        }
      }
    }
  }

  // 스펙 컬럼: rows → L.rows() (key-value 쌍)
  let leftContentBottom = 1.80;
  if (rawSourceRows.length > 0) {
    const rowEntries: [string, string][] = (rawSourceRows.map((r: any[]) => {
      if (Array.isArray(r) && r.length >= 2) {
        const k = stripMarkdown(String(r[0] || '')).replace(/^[|:\s]+|[|:\s]+$/g, '').trim();
        let v = String(r[1] || '')
          .split('\n')
          .map(line => stripMarkdown(line).replace(/^[|:\s]+|[|:\s]+$/g, '').trim())
          .filter(Boolean)
          .join('\n');
        if (k === v) v = '';
        return [k, v] as [string, string];
      }
      return [stripMarkdown(String(r[0] || '')), ''] as [string, string];
    }) as [string, string][]).filter(([k]: [string, string]) => {
      if (!k || k.includes('항목') || k.includes('내용')) return false;
      if (input.data.priceTable && (k.includes('매매') || k.includes('매각') || k.includes('희망가'))) return false;
      return true;
    });

    const devPlanRows: Array<[string, string]> = Array.isArray(input.data.devPlanRows)
      ? input.data.devPlanRows.filter((r: any) => Array.isArray(r) && r.length >= 2 && r[0] && r[1])
      : [];

    if (rowEntries.length > 0) {
      const maxRows = editionId === 'heritage_comfort' ? 9 : 11;
      const curated = prioritizeSpecRows(rowEntries, maxRows);
      const rowHeight =
        devPlanRows.length > 0
          ? 0.295
          : editionId === 'heritage_comfort'
            ? (curated.length <= 7 ? 0.44 : 0.38)
            : (curated.length <= 6 ? 0.44 : curated.length <= 8 ? 0.40 : curated.length <= 9 ? 0.36 : 0.31);
      const fontSize = devPlanRows.length > 0 ? Math.min(scale.L4_SPEC_VALUE, 10.5) : scale.L4_SPEC_VALUE;
      leftContentBottom = L.rows(slide, specX, 1.82, lw, curated, {
        rh: rowHeight,
        fs: fontSize,
        openTableStyle: true,
      });
      if (devPlanRows.length > 0) {
        const dpY = leftContentBottom + 0.08;
        const dpRowH = 0.235;
        const dpBoxH = 0.26 + devPlanRows.slice(0, 4).length * dpRowH + 0.06;
        if (dpY + dpBoxH <= 5.42) {
          slide.addShape('rect', {
            x: specX, y: dpY, w: lw, h: dpBoxH,
            fill: { color: edSpec.isDarkCanvas ? '18243E' : 'F8FAFC' },
            line: { color: C.line, width: 0.65 },
          });
          slide.addShape('rect', {
            x: specX, y: dpY, w: 0.05, h: dpBoxH,
            fill: { color: C.brass },
          });
          slide.addText('개발 검토안 (중개인 제공 · 미검증)', {
            x: specX + 0.14, y: dpY + 0.04, w: lw - 0.22, h: 0.20,
            fontFace: KR, fontSize: 9.0, bold: true, color: C.brassD || C.brass, margin: 0, valign: 'middle',
          });
          devPlanRows.slice(0, 4).forEach(([dk, dv], di) => {
            const ry = dpY + 0.25 + di * dpRowH;
            slide.addText(dk, {
              x: specX + 0.14, y: ry, w: lw * 0.34, h: dpRowH,
              fontFace: KR, fontSize: 8.8, bold: true, color: C.mute, margin: 0, valign: 'middle', shrinkText: true,
            });
            slide.addText(dv, {
              x: specX + 0.14 + lw * 0.35, y: ry, w: lw * 0.62 - 0.18, h: dpRowH,
              fontFace: KR, fontSize: 9.0, bold: false, color: C.ink, margin: 0, valign: 'middle', shrinkText: true,
            });
          });
          leftContentBottom = dpY + dpBoxH;
        }
      }
    } else {
      const fallbackTitle = `${input.data.title || left.sub || '세부 정보'} 요약`;
      L.callout(slide, specX, 1.80, lw, 1.8, 'info', fallbackTitle,
        '• 등기부등본 갑구·을구 권리관계 공적장부 대조\n• 건축물대장 주요 용도 및 위반건축물 여부 확인\n• 현장 실사를 통한 물리적 하자 및 하자보수 이력 점검');
      leftContentBottom = 1.80 + 1.8;
    }
  } else if (input.data.content) {
    const lines = String(input.data.content).split('\n')
      .map((l: string) => l.trim())
      .filter((l: string) => l.length > 0 && !l.startsWith('#') && !l.startsWith('|')
        && !(/^\{["\s]/.test(l) && /"[^"]+"\s*:/.test(l))); // D-JSON-LEAK
    const contentRows: [string, string][] = [];
    for (const line of lines) {
      const stripped = stripMarkdown(line).replace(/[`\[\]]/g, '');
      const parts = stripped.split(/[：:]/);
      if (parts.length >= 2) {
        const k = parts[0].trim();
        if (input.data.priceTable && (k.includes('매매') || k.includes('매각') || k.includes('희망가'))) continue;
        contentRows.push([k, parts.slice(1).join(':').trim()]);
      } else if (stripped.startsWith('-') || stripped.startsWith('•')) {
        const k = stripped.replace(/^[-•·]\s*/, '');
        if (input.data.priceTable && (k.includes('매매') || k.includes('매각') || k.includes('희망가'))) continue;
        contentRows.push([k, '']);
      }
    }
    if (contentRows.length > 0) {
      const maxRows = input.data.priceTable ? (input.data.priceTable2 ? 8 : 9) : 11;
      const count = Math.min(contentRows.length, maxRows);
      const rowHeight = contentRows.length <= 6 ? 0.42 : contentRows.length <= 9 ? 0.36 : 0.30;
      const fontSize = contentRows.length <= 6 ? 13.5 : contentRows.length <= 9 ? 12 : 11;
      L.rows(slide, specX, 1.80, lw, contentRows.slice(0, maxRows), { rh: rowHeight, fs: fontSize });
      leftContentBottom = 1.80 + count * rowHeight;
    } else {
      const fallbackTitle = `${input.data.title || left.sub || '세부 정보'} 요약`;
      L.callout(slide, specX, 1.80, lw, 1.8, 'info', fallbackTitle,
        '• 등기부등본 갑구·을구 권리관계 공적장부 대조\n• 건축물대장 주요 용도 및 위반건축물 여부 확인\n• 현장 실사를 통한 물리적 하자 및 하자보수 이력 점검');
      leftContentBottom = 1.80 + 1.8;
    }
  } else {
    const fallbackTitle = `${input.data.title || left.sub || '세부 정보'} 요약`;
    L.callout(slide, specX, 1.80, lw, 1.8, 'info', fallbackTitle,
      '• 등기부등본 갑구·을구 권리관계 공적장부 대조\n• 건축물대장 주요 용도 및 위반건축물 여부 확인\n• 현장 실사를 통한 물리적 하자 및 하자보수 이력 점검');
    leftContentBottom = 1.80 + 1.8;
  }
  
  // 스펙 컬럼 실제 하단
  let leftColumnBottom = leftContentBottom;
  let drawPriceBox: ((alignBottom?: number) => void) | null = null;
  if (input.data.priceTable) {
    const hasPrice2 = !!input.data.priceTable2;
    const priceBoxH = hasPrice2 ? 1.06 : 0.58;
    const pyDefault = Math.min(Math.max(leftContentBottom + 0.12, 4.40), 6.52 - priceBoxH);
    leftColumnBottom = pyDefault + priceBoxH;
    drawPriceBox = (alignBottom?: number) => {
    const py = alignBottom != null
      ? Math.min(6.52 - priceBoxH, Math.max(pyDefault, alignBottom - priceBoxH))
      : pyDefault;

    if (editionId === 'swiss_minimal_modern') {
      slide.addShape('line', { x: specX, y: py, w: lw, h: 0, line: { color: C.brass, width: 1.5 } });
      slide.addShape('line', { x: specX, y: py + priceBoxH, w: lw, h: 0, line: { color: C.ink, width: 0.8 } });
    } else {
      slide.addShape('rect', {
        x: specX, y: py, w: lw, h: priceBoxH,
        fill: { color: edSpec.isDarkCanvas ? '18243E' : C.brassT },
        line: { color: C.brass, width: 1.2 }
      });
    }

    const padX = editionId === 'swiss_minimal_modern' ? 0.04 : 0.20;
    const innerW = lw - padX * 2;
    const labW = innerW * 0.34;
    const valW = innerW * 0.66;
    const labX = specX + padX;
    const valX = labX + labW;
    const valAccentColor = edSpec.isDarkCanvas ? C.brass : (C.brassD || C.brass);

    // 첫 번째 행: 매각가
    slide.addText(input.data.priceTable.label, {
      x: labX, y: py, w: labW, h: 0.55,
      fontFace: KR, fontSize: editionId === 'heritage_comfort' ? 12.0 : 11.5, bold: true, color: C.ink, valign: 'middle', align: 'left', margin: 0
    });
    slide.addText(input.data.priceTable.value, {
      x: valX, y: py, w: valW, h: 0.55,
      fontFace: KR, fontSize: editionId === 'heritage_comfort' ? 16.5 : 15.5, bold: true, color: valAccentColor, valign: 'middle', align: 'right', shrinkText: true, margin: 0
    });

    // 두 번째 행: 토지·연면적 평당단가 (있을 경우)
    if (input.data.priceTable2) {
      const py2 = py + 0.55;
      const p2Val = String(input.data.priceTable2.value || '');
      const p2Fs =
        editionId === 'heritage_comfort'
          ? (p2Val.length > 26 ? 11.2 : 12.0)
          : (p2Val.length > 26 ? 10.8 : p2Val.length > 20 ? 11.5 : 12.5);
      slide.addShape('line', {
        x: specX + (editionId === 'swiss_minimal_modern' ? 0 : 0.15),
        y: py2,
        w: lw - (editionId === 'swiss_minimal_modern' ? 0 : 0.30),
        h: 0,
        line: { color: edSpec.isDarkCanvas ? C.line : C.brassS, width: 0.6 }
      });
      slide.addText(input.data.priceTable2.label, {
        x: labX, y: py2, w: labW, h: 0.50,
        fontFace: KR, fontSize: editionId === 'heritage_comfort' ? 11.2 : 10.5, bold: true, color: C.ink2 || C.ink, valign: 'middle', align: 'left', margin: 0
      });
      slide.addText(p2Val, {
        x: valX, y: py2, w: valW, h: 0.50,
        fontFace: KR, fontSize: p2Fs, bold: true, color: valAccentColor, valign: 'middle', align: 'right', shrinkText: true, margin: 0
      });
    }
    };
  }
  let rightBottomForAlign: number | undefined;
  let actualLeftPriceBottom = leftColumnBottom;
  if (drawPriceBox) {
    const origDrawPriceBox = drawPriceBox;
    drawPriceBox = (alignBottom?: number) => {
      const hasPrice2 = !!input.data.priceTable2;
      const priceBoxH = hasPrice2 ? 1.06 : 0.58;
      const pyDefault = Math.min(Math.max(leftContentBottom + 0.12, 4.40), 6.52 - priceBoxH);
      const py = alignBottom != null
        ? Math.min(6.52 - priceBoxH, Math.max(pyDefault, alignBottom - priceBoxH))
        : pyDefault;
      actualLeftPriceBottom = py + priceBoxH;
      origDrawPriceBox(alignBottom);
    };
  }

  // ── 우측: 사진 + 콜아웃 (사진 우선) ──
  const isSafePptxBase64 = (s: unknown): s is string =>
    typeof s === 'string' && /^(?:data:)?image\/(?:png|jpeg|jpg);base64,/i.test(s);
  const photoCandidate = input.data.photoUrl || right.photoUrl;
  const usedSynthesizedCoordFallback = !photoCandidate && Boolean((input.data as any).fallbackLocationCoords);
  let photoImg: { base64: string; width?: number; height?: number } | null = null;
  const candidateUrls: string[] = [];
  const pushCandidateUrl = (u: unknown) => {
    if (typeof u === 'string' && u.trim() && !candidateUrls.includes(u)) candidateUrls.push(u);
  };
  pushCandidateUrl(photoCandidate);
  if (Array.isArray(input.data.candidatePhotoUrls)) {
    for (const u of input.data.candidatePhotoUrls) pushCandidateUrl(u);
  }
  if (candidateUrls.length > 0) {
    let firstValid: OptimizedImage | null = null;
    for (const url of candidateUrls) {
      const opt = await optimizeImageForPptx(url, 1200, 85, 850);
      if (!opt) continue;
      if (!firstValid) firstValid = opt;
      if (!isNonPhotoGraphic(opt) || input.data.allowMapFallbackPhoto) {
        photoImg = opt;
        break;
      }
    }
    if (!photoImg && firstValid && (candidateUrls.length === 1 || input.data.allowMapFallbackPhoto)) {
      photoImg = firstValid;
    }
    if (!photoImg && photoCandidate && candidateUrls.length === 1 && isSafePptxBase64(photoCandidate)) {
      photoImg = { base64: photoCandidate };
    }
  }
  if (!photoImg && (input.data as any).fallbackLocationCoords) {
    // 0-사진 개발형·토지 매물(명시적 photoUrl 없음): 03면 위치도와 동일한 지도를 중복 합성하지 않고 플레이스홀더 마커만 두어 우측 '부지·개발 밀도 요약' 패널로 분기
    photoImg = { base64: '', width: 1120, height: 840 };
  }
  if (!photoImg && Array.isArray(input.data.photos) && input.data.photos.length > 0) {
    const kickerLower = (input.data.kicker || '').toLowerCase();
    const titleLower = (input.data.title || '').toLowerCase();
    const isEviction = kickerLower.includes('eviction') || titleLower.includes('명도') || titleLower.includes('철거');
    const isLand = kickerLower.includes('land') || titleLower.includes('부지') || titleLower.includes('도로') || titleLower.includes('접면');

    let selectedPhoto = input.data.photos[0];
    if (isEviction) {
      selectedPhoto = input.data.photos.find((p: any) =>
        p.caption?.includes('구옥') || p.caption?.includes('철거') || p.caption?.includes('현황')
      ) || input.data.photos[2] || input.data.photos[0];
    } else if (isLand) {
      selectedPhoto = input.data.photos.find((p: any) =>
        p.caption?.includes('도로') || p.caption?.includes('접면')
      ) || input.data.photos[1] || input.data.photos[0];
    }

    const url = typeof selectedPhoto === 'string' ? selectedPhoto : selectedPhoto?.url;
    if (url) {
      const opt = await optimizeImageForPptx(url, 1200, 85, 850);
      if (opt && !isNonPhotoGraphic(opt)) {
        photoImg = opt;
      } else if (!candidateUrls.length && (opt || isSafePptxBase64(url))) {
        photoImg = opt || { base64: url };
      }
    }
  }

  if (photoImg) {
    const kickerLower = (input.data.kicker || '').toLowerCase();
    const titleLower = (input.data.title || '').toLowerCase();
    const isEviction = kickerLower.includes('eviction') || titleLower.includes('명도') || titleLower.includes('철거');
    const isLand = kickerLower.includes('land') || titleLower.includes('부지') || titleLower.includes('도로') || titleLower.includes('인허가');
    const suppressBasicHighlight =
      !isEviction &&
      !isLand &&
      Boolean(
        input.data.suppressAssetHighlight ||
          input.data.isBasicPreset ||
          THEME_META.presetId === 'credeal_basic',
      );

    // 우측 하단: 핵심 강점 콜아웃 문구 결정 (Basic IM 물건개요는 하이라이트 삭제 후 사진 풀사이즈 확장)
    let calloutLines: string[] = [];
    if (suppressBasicHighlight) {
      calloutLines = [];
    } else if (Array.isArray(input.data.assetHighlights) && input.data.assetHighlights.length > 0) {
      // 2026-10-05: 렌더러가 실데이터(역·임대·대지)로 합성한 짧은 하이라이트 우선
      calloutLines = input.data.assetHighlights.map((s: unknown) => String(s ?? '').trim()).filter(Boolean).slice(0, 3);
    } else {
      let calloutText = stripMarkdown(right.callouts?.[0]?.body || '');
      if (!calloutText || calloutText.length < 15) {
        if (isEviction) {
          calloutText = '• 매도인/임차인 명도 현황 및 퇴거 확약 조건 확인 필요\n• 임차인 권리금·명도 분쟁 리스크 사전 실사 권고\n• 명도 완료 시 즉시 철거·착공 가능 여부 일정 확인';
        } else if (isLand) {
          calloutText = '• 필지 도로 접면 현황 및 차량 진출입 여건 현장 확인 필요\n• 건축법상 일조권·사선제한 영향 사전 검토 권고\n• 필지 결합 개발 시 대지 이용 효율 및 용적률 최적화 검토';
        } else {
          const keyPoint = input.data.keyInvestmentPoint
            || input.data.heroCard?.keyInvestmentPoint
            || input.data.keyPoint;
          if (keyPoint) {
            const parts = String(keyPoint).split(/(?:\s+·\s+|\s*[•\n]\s*)/).filter(Boolean);
            calloutText = parts.map(p => `• ${p}`).join('\n');
          } else {
            // D42 RCA / 2026-10-05: 데이터 근거 없는 일반론 문구("핵심 입지 자산", "안정적 임대수익 기반 투자 매물" 등)는
            // 출력하지 않는다 (Rule 34/37). 하이라이트가 없으면 사진이 우측 컬럼 전체를 사용한다.
            calloutText = '';
          }
        }
      }
      calloutLines = calloutText.split('\n').map(l => l.replace(/^[•·\-*]\s*/, '').trim()).filter(Boolean).slice(0, 4);
    }
    const calloutTitle = (input.data.kicker || '').includes('Eviction') || (input.data.title || '').includes('명도') ? '명도 리스크 관리' : '자산 하이라이트';

    // ── 레이아웃: 좌측 제원표·가격박스 상하단(1.50" ~ leftColumnBottom)과 우측 외관 사진 프레임 1:1 정렬 ──
    const photoTop = 1.50;
    const lineH = 0.28;
    const boxH = calloutLines.length > 0 ? 0.14 + 0.26 + 0.06 + calloutLines.length * lineH + 0.10 : 0;
    const minPhotoH = 2.60;
    const boxBottom = Math.min(6.48, Math.max(leftColumnBottom, photoTop + minPhotoH + (boxH > 0 ? 0.15 + boxH : 0)));
    const boxY = boxBottom - boxH;
    const photoH = (boxH > 0 ? boxY - 0.15 : boxBottom) - photoTop;
    rightBottomForAlign = boxBottom;

    // 우측 컬럼 전체 높이 기준 건축 매트 프레임 (필러박스·레터박스 0px 및 프레임 100% 폭 캡션 바 정합)
    const effectivePhotoCaption =
      typeof input.data.photoCaption === 'string' && input.data.photoCaption.trim()
        ? input.data.photoCaption.trim()
        : THEME_META.presetId === 'credeal_basic'
          ? '건물 외관'
          : '';
    const capBarH = effectivePhotoCaption ? 0.34 : 0;
    const isMapFallbackMedia = Boolean(input.data.allowMapFallbackPhoto);
    const naturalAspect =
      photoImg.width && photoImg.height && photoImg.width > 0 && photoImg.height > 0
        ? photoImg.width / photoImg.height
        : isMapFallbackMedia
          ? 4 / 3
          : rw / Math.max(1.8, photoH - capBarH);

    if (usedSynthesizedCoordFallback && calloutLines.length === 0) {
      // 0-사진 개발형·토지 매물: 03면(위치도)·04면(지적도)과의 도면 중복을 제거하고,
      // 좌측 제원표·가격박스와 상하단(1.50" ~ boxBottom)이 1:1 정렬되는 '부지 · 개발 밀도 요약 + 현장 실사 체크리스트' 배치
      const ssotRight = (input.data.ssot_summary ?? input.data.heroCard ?? {}) as Record<string, any>;
      const leftRowsForRight: Array<[string, string]> = Array.isArray(input.data.left?.rows)
        ? (input.data.left.rows as Array<[string, string]>)
        : [];
      const parseSqmFromLeftRow = (labelRe: RegExp): number => {
        const hit = leftRowsForRight.find(([k]) => labelRe.test(String(k ?? '')));
        if (!hit) return 0;
        const m = String(hit[1] ?? '').match(/([\d,.]+)\s*㎡/);
        const v = m ? Number(m[1].replace(/,/g, '')) : 0;
        return Number.isFinite(v) && v > 0 ? v : 0;
      };
      const landM2R =
        Number(ssotRight.land_area_sqm ?? ssotRight.landAreaM2 ?? 0) ||
        parseSqmFromLeftRow(/대지면적/);
      const landPyR2Dec =
        landM2R > 0
          ? (Math.round((landM2R / 3.305785) * 100) / 100).toLocaleString('ko-KR', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })
          : '';
      const gfaM2R =
        Number(ssotRight.total_gross_area_sqm ?? ssotRight.totalArea ?? 0) ||
        parseSqmFromLeftRow(/연면적/);
      const zoningFromLeft =
        leftRowsForRight.find(([k]) => /용도지역/.test(String(k ?? '')))?.[1] ?? '';
      const zoningR = String(ssotRight.zoning ?? input.data.zoning ?? zoningFromLeft ?? '').trim();
      const bcrR = Number(ssotRight.bcr_pct ?? 0);
      const farR = Number(ssotRight.far_pct ?? 0);
      const flAboveR = Number(ssotRight.floors_above ?? 0);
      const flBelowR = Number(ssotRight.floors_below ?? 0);
      const isUnverifiedLedgerRight =
        Boolean((input.data as any).hasLedgerMismatch) || (input.data as any).hasVerifiedLedger === false;

      const postureStrR = String(ssotRight.investment_posture ?? input.data.posture ?? '').toLowerCase();
      const isDevPostureR = /development|value_add/.test(postureStrR);
      const isOwnerPostureR = /owner/.test(postureStrR);
      L.sub(
        slide,
        rx,
        photoTop,
        rw,
        isDevPostureR
          ? '대상 부지 · 개발 밀도 요약'
          : isOwnerPostureR
            ? '대상 사옥 · 규모 및 실사 요약'
            : '대상 건물 · 운영 현황 요약',
      );
      const tileTop = photoTop + 0.34;
      const tileGap = 0.14;
      const tileW = Number(((rw - tileGap) / 2).toFixed(3));
      const tileH = 0.94;
      const summaryTiles: Array<{ label: string; val: string; sub: string }> = [
        {
          label: '대지 규모',
          val: landPyR2Dec ? `${landPyR2Dec}평` : '실사 확인',
          sub:
            landM2R > 0
              ? `${landM2R.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}㎡${isUnverifiedLedgerRight ? ' · 대장 대조 전' : ''}`
              : '토지대장 확인 전',
        },
        {
          label: '용도지역',
          val: zoningR && !/확인\s*필요/.test(zoningR) ? zoningR.replace(/지역$/, '') : '토지이음 확인 전',
          sub: bcrR > 0 && farR > 0 ? `법정 상한 건폐율 ${bcrR}% · 용적률 ${farR}%` : '조례 상한 실사 대조',
        },
        {
          label: isDevPostureR ? '기축 건축물 현황' : '건축물 규모',
          val: flAboveR > 0 ? (flBelowR > 0 ? `B${flBelowR}F / ${flAboveR}F` : `지상 ${flAboveR}층`) : '현황 확인',
          sub:
            gfaM2R > 0
              ? `연면적 ${gfaM2R.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}㎡`
              : isDevPostureR
                ? '철거·리모델링 검토'
                : '건축물대장 연면적 확인',
        },
        {
          label: isDevPostureR ? '검토 방향' : '실사 핵심 항목',
          val: isDevPostureR
            ? '신축 · 밸류애드'
            : isOwnerPostureR
              ? '입주 · 명도 확인'
              : '임대차 승계 확인',
          sub: isDevPostureR
            ? '명도·철거 및 인허가 일정 점검'
            : isOwnerPostureR
              ? '명도 일정·층별 레이아웃·주차 점검'
              : '임대차 계약서·보증금·관리비 정산 점검',
        },
      ];
      summaryTiles.forEach((t, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const tx = Number((rx + col * (tileW + tileGap)).toFixed(3));
        const ty = Number((tileTop + row * (tileH + tileGap)).toFixed(3));
        slide.addShape('rect', {
          x: tx, y: ty, w: tileW, h: tileH,
          fill: { color: C.tint },
          line: { color: C.line, width: 0.7 },
        });
        slide.addShape('rect', {
          x: tx, y: ty, w: tileW, h: 0.04,
          fill: { color: idx === 0 ? C.brass : C.ink },
          line: { color: idx === 0 ? C.brass : C.ink, width: 0 },
        });
        slide.addText(t.label, {
          x: tx + 0.14, y: ty + 0.10, w: tileW - 0.28, h: 0.20,
          fontFace: KR, fontSize: 10.0, bold: true, color: C.slate, valign: 'middle', margin: 0,
        });
        slide.addText(L.bindKoreanDisplayTokens(t.val), {
          x: tx + 0.14, y: ty + 0.32, w: tileW - 0.28, h: 0.32,
          fontFace: KR, fontSize: 13.8, bold: true, color: C.ink, valign: 'middle', shrinkText: true, margin: 0,
        });
        slide.addText(L.bindKoreanDisplayTokens(t.sub), {
          x: tx + 0.14, y: ty + 0.65, w: tileW - 0.28, h: 0.22,
          fontFace: KR, fontSize: 9.8, color: C.mute, valign: 'middle', shrinkText: true, margin: 0,
        });
      });

      const remainY = Number((tileTop + tileH * 2 + tileGap + 0.20).toFixed(2));
      const targetBot = Math.max(boxBottom, remainY + 1.50);
      rightBottomForAlign = Math.min(6.48, targetBot);
      const remainH = Number((rightBottomForAlign - remainY).toFixed(2));
      if (remainH >= 1.10) {
        slide.addShape('rect', {
          x: rx, y: remainY, w: rw, h: remainH,
          fill: { color: C.bg },
          line: { color: C.line, width: 0.75 },
        });
        slide.addShape('rect', {
          x: rx, y: remainY, w: 0.05, h: remainH,
          fill: { color: C.brass },
          line: { color: C.brass, width: 0 },
        });
        slide.addText(
          isDevPostureR
            ? '현장 접도 · 신축 여건 실사 체크리스트'
            : isOwnerPostureR
              ? '사옥 입주 실사 확인 항목'
              : '현장 실사 확인 항목',
          {
            x: rx + 0.18, y: remainY + 0.12, w: rw - 0.30, h: 0.26,
            fontFace: KR, fontSize: 11.6, bold: true, color: C.ink, valign: 'middle', margin: 0,
          },
        );
        const checkText = isDevPostureR
          ? '• 전면·측면 도로 접면 폭원, 가각전제 및 차량 진출입 동선 현장 대조\n' +
            '• 인접 필지 고저차·정북 일조사선 및 대지 경계 현황측량 필요 여부 점검\n' +
            '• 기존 건축물 명도·철거 범위와 지구단위계획·건축심의 대상 여부 확인'
          : isOwnerPostureR
            ? '• 잔금·인도 일정 및 기존 임차인 보증금 정산 조건 사전 확인\n' +
              '• 층별 전용면적·천장고·레이아웃 및 냉난방·승강기·주차 실측 대조\n' +
              '• 건축물대장·등기부등본 권리관계 및 위반건축물 여부 점검'
            : '• 외관·옥상·기계실 등 주요 설비 상태 및 장기수선 소요 점검\n' +
              '• 호실별 임대차계약서 원본, 보증금·월세·관리비 정산 내역 대조\n' +
              '• 주차 대수·승강기·도로 접근성 및 주변 공실·임대료 시세 확인';
        slide.addText(checkText, {
          x: rx + 0.18, y: remainY + 0.44, w: rw - 0.30, h: Math.max(0.50, remainH - 0.54),
          fontFace: KR, fontSize: 10.8, color: C.body, valign: 'top', lineSpacingMultiple: 1.32, shrinkText: true, margin: 0,
        });
      }
    } else if (isMapFallbackMedia && calloutLines.length === 0) {
      // 명시적 위치도/지적도 대체 이미지(photoUrl 직접 지정 시): 4:3 도면 프레임 + 캡션 바 + 하단 실사 요약
      const tightImgH = Math.min(Math.max(2.20, photoH - capBarH), Number((rw / naturalAspect).toFixed(2)));
      const tightFrameH = tightImgH + capBarH;
      slide.addShape('rect', {
        x: rx, y: photoTop, w: rw, h: tightFrameH,
        fill: { color: C.bg }, line: { color: C.line, width: 0.75 },
      });
      addImageFit(
        slide,
        photoImg.base64,
        { x: rx, y: photoTop, w: rw, h: tightImgH },
        photoImg.width || 1120,
        photoImg.height || 840,
        'cover',
      );
      if (effectivePhotoCaption) {
        const capFs = editionId === 'heritage_comfort' ? 10.2 : 9.6;
        slide.addShape('rect', {
          x: rx, y: photoTop + tightImgH, w: rw, h: capBarH,
          fill: { color: '0F172A' },
        });
        slide.addText(effectivePhotoCaption, {
          x: rx + 0.14, y: photoTop + tightImgH, w: Math.max(0.5, rw - 0.28), h: capBarH,
          fontFace: KR, fontSize: capFs, bold: true, color: 'FFFFFF', valign: 'middle', shrinkText: true, margin: 0,
        });
      }
      const remainY = photoTop + tightFrameH + 0.14;
      const remainH = boxBottom - remainY;
      if (remainH >= 0.86) {
        slide.addShape('rect', {
          x: rx, y: remainY, w: rw, h: remainH,
          fill: { color: C.tint }, line: { color: C.line, width: 0.7 },
        });
        slide.addShape('rect', {
          x: rx, y: remainY, w: 0.05, h: remainH,
          fill: { color: C.brass }, line: { color: C.brass, width: 0 },
        });
        slide.addText('현장 접도 · 건축 여건 실사 확인 포인트', {
          x: rx + 0.18, y: remainY + 0.10, w: rw - 0.30, h: 0.24,
          fontFace: KR, fontSize: 10.8, bold: true, color: C.ink, valign: 'middle', margin: 0,
        });
        const checkText =
          '• 전면·측면 도로 접면 폭원 및 차량 진출입 동선 현장 대조\n' +
          '• 인접 대지 고저차·일조사선 및 기존 건축물 철거·명도 여건 점검';
        slide.addText(checkText, {
          x: rx + 0.18, y: remainY + 0.38, w: rw - 0.30, h: Math.max(0.36, remainH - 0.46),
          fontFace: KR, fontSize: 10.2, color: C.body, valign: 'top', lineSpacingMultiple: 1.25, shrinkText: true, margin: 0,
        });
      }
    } else {
      const photoBox = { x: rx, y: photoTop, w: rw, h: photoH };
      slide.addShape('rect', {
        x: photoBox.x,
        y: photoBox.y,
        w: photoBox.w,
        h: photoBox.h,
        fill: { color: C.tint },
        line: { color: C.line, width: 0.75 },
      });
      const imgSlot = {
        x: photoBox.x,
        y: photoBox.y,
        w: photoBox.w,
        h: Math.max(1.8, photoBox.h - capBarH),
      };
      let croppedOverviewPhoto: string | null = null;
      try {
        const sharpMod = (await import('sharp')).default;
        const rawB64 = photoImg.base64.includes(',')
          ? photoImg.base64.slice(photoImg.base64.indexOf(',') + 1)
          : photoImg.base64;
        const buf = Buffer.from(rawB64, 'base64');
        const md = await sharpMod(buf).metadata();
        if (md.width && md.height && md.width > 0 && md.height > 0) {
          const crop = centerCropToAspect(md.width, md.height, imgSlot.w / imgSlot.h);
          const out = await sharpMod(buf)
            .extract(crop)
            .resize({ width: Math.min(1400, crop.width), withoutEnlargement: true })
            .jpeg({ quality: 88 })
            .toBuffer();
          croppedOverviewPhoto = `image/jpeg;base64,${out.toString('base64')}`;
        }
      } catch {
        croppedOverviewPhoto = null;
      }
      if (croppedOverviewPhoto) {
        slide.addImage({
          data: croppedOverviewPhoto,
          x: imgSlot.x,
          y: imgSlot.y,
          w: imgSlot.w,
          h: imgSlot.h,
        });
      } else {
        addImageFit(
          slide,
          photoImg.base64,
          imgSlot,
          photoImg.width,
          photoImg.height,
          'contain',
        );
      }
      slide.addShape('rect', {
        x: photoBox.x,
        y: photoBox.y,
        w: photoBox.w,
        h: photoBox.h,
        line: { color: C.line, width: 0.75 },
      });
      if (effectivePhotoCaption) {
        const capFs = editionId === 'heritage_comfort' ? 10.2 : 9.8;
        const capY = photoBox.y + photoBox.h - capBarH;
        slide.addShape('rect', {
          x: photoBox.x,
          y: capY,
          w: photoBox.w,
          h: capBarH,
          fill: { color: '0F172A' },
        });
        slide.addText(effectivePhotoCaption, {
          x: photoBox.x + 0.14,
          y: capY,
          w: Math.max(0.5, photoBox.w - 0.28),
          h: capBarH,
          fontFace: KR, fontSize: capFs, bold: true, color: 'FFFFFF', valign: 'middle', shrinkText: true, margin: 0,
        });
      }
    }

    if (boxH > 0) {
      // 매각가 박스와 같은 브라스 톤 팔레트 (F6F1E4 / B8860B)
      slide.addShape('roundRect', {
        x: rx, y: boxY, w: rw, h: boxH,
        rectRadius: 0.05,
        fill: { color: C.brassT },
        line: { color: C.brassS, width: 0.75 },
      });
      slide.addShape('rect', { x: rx, y: boxY + 0.08, w: 0.05, h: boxH - 0.16, fill: { color: C.brass }, line: { color: C.brass, width: 0 } });
      slide.addText(calloutTitle, {
        x: rx + 0.20, y: boxY + 0.12, w: rw - 0.32, h: 0.26,
        fontFace: KR, fontSize: 11, bold: true, color: C.brassD || '8A6A1F', margin: 0, valign: 'middle',
      });
      calloutLines.forEach((line, i) => {
        const ly = boxY + 0.14 + 0.26 + 0.06 + i * lineH;
        const fit = L.fitTextToBox(line, (rw - 0.50) * 0.90, lineH, { minFontSize: 8, maxFontSize: 10.5, targetLines: 1, allowTruncate: false });
        slide.addShape('rect', { x: rx + 0.22, y: ly + lineH / 2 - 0.03, w: 0.06, h: 0.06, fill: { color: C.brass }, line: { color: C.brass, width: 0 } });
        slide.addText(line, {
          x: rx + 0.36, y: ly, w: rw - 0.50, h: lineH,
          fontFace: KR, fontSize: fit.fontSize, color: C.ink, margin: 0, valign: 'middle', shrinkText: true,
        });
      });
    }
  } else {
    // 사진이 없을 때: 2개 카드로 꽉 찬 렌더링
    let cy = 1.80;
    const rightCallouts = input.data.right?.callouts ?? [];
    if (rightCallouts.length > 0) {
      rightCallouts.slice(0, 2).forEach((c: any) => {
        let ch = Math.max(1.8, 0.7 + Math.ceil((c.body?.length ?? 0) / 25) * 0.32);
        if (cy + ch > 6.80) ch = Math.max(1.0, 6.80 - cy);
        if (cy < 6.80) {
          const safeKind = (['info', 'good', 'warn', 'bad', 'brass'] as const).includes(c.kind) ? c.kind : 'info';
          L.callout(slide, rx, cy, rw, ch, safeKind, c.title ?? '자산 평가 포인트', c.body ?? '');
          cy += ch + 0.22;
        }
      });
    } else {
      const addr2 = input.data.address || input.data.resolved_address || '';
      const area2 = input.data.areaSignal || input.data.heroCard?.areaSignal || '도심 비즈니스 권역';
      const kicker = (input.data.kicker || '').toLowerCase();
      const isLandSlide = kicker.includes('land') || (input.data.title || '').includes('토지');
      if (isLandSlide) {
        // Phase 4: SSoT 데이터 기반 동적 토지 규제 콜아웃 합성
        const ssot = input.data.ssot_summary ?? input.data.heroCard ?? {};
        const bldg = input.data.building ?? {};
        const bcr = Number(ssot.bcr_pct ?? bldg.bcr_pct ?? ssot.bcrPct);
        const far = Number(ssot.far_pct ?? bldg.far_pct ?? ssot.farPct);
        // 법정 상한: 공식 출처만 (legal-limits.ts — 용도지역명 추정치 숨김)
        const { bcrMax: maxBcr = NaN, farMax: maxFar = NaN } = verifiedLegalLimitsFromSsot(ssot);
        const zoning = ssot.zoning ?? bldg.zoning ?? input.data.zoning ?? '';
        const road = ssot.road_condition ?? bldg.road_condition ?? '';
        const landCat = ssot.land_category ?? bldg.land_category ?? '';
        const landM2 = Number(ssot.land_area_sqm ?? 0);
        const landPy = landM2 > 0 ? (landM2 * 0.3025).toFixed(1) : '';

        // 토지 및 건축 규제 동적 불릿
        const regBullets: string[] = [];
        if (Number.isFinite(bcr) && bcr > 0 && Number.isFinite(far) && far > 0) {
          let line = `\u2022 현행 건폐율 ${bcr}%, 용적률 ${far}%`;
          if (Number.isFinite(maxBcr) && maxBcr > 0 && Number.isFinite(maxFar) && maxFar > 0) {
            line += ` (법정 상한: ${maxBcr}% / ${maxFar}%)`;
            const farGap = maxFar - far;
            if (farGap > 5) {
              line += `\n  \u2192 잔여 용적률 ${farGap.toFixed(1)}%p`;
            }
          }
          regBullets.push(line);
        }
        if (zoning) regBullets.push(`\u2022 용도지역: ${zoning}`);
        if (landCat) regBullets.push(`\u2022 지목: ${landCat}`);
        if (road) regBullets.push(`\u2022 도로접면: ${road}`);
        if (landM2 > 0 && landPy) regBullets.push(`\u2022 대지면적: ${landM2.toLocaleString()}\u33a1 (${landPy}평)`);
        // 폴백: SSoT 데이터가 전무할 때만
        if (regBullets.length === 0) {
          regBullets.push('\u2022 토지이용계획 열람 및 건축 규제 확인 필요');
        }

        L.callout(slide, rx, 1.80, rw, 2.3, 'info', '토지 및 건축 규제',
          regBullets.join('\n'));

        // 권리관계 동적 불릿 (이 부분은 공적장부 API 없이는 일반적 실무 항목)
        L.callout(slide, rx, 4.35, rw, 2.35, 'info', '권리관계 및 공적장부',
          '\u2022 등기부등본 갑구 소유권 확인\n\u2022 건축물대장 기재 사항 실물 대조\n\u2022 개별공시지가 및 실거래가 비교');
      } else if (Boolean(input.data.isBlind)) {
        const noUploadedPhotos = input.data.hasUploadedPhotos === false;
        L.callout(
          slide,
          rx,
          1.80,
          rw,
          2.3,
          'info',
          noUploadedPhotos ? '현장 실사 안내' : '외관 사진 · 세부 도면 비공개',
          noUploadedPhotos
            ? '• 등록된 현장 사진이 없습니다.\n• 현장 실사를 통해 외관 및 공용부 상태를 확인해 주세요.\n• 건축물 주요 제원은 좌측 개략 범위를 참고하시기 바랍니다.'
            : '• 외관 사진과 도면은 비공개 자료이며, 비밀유지계약 체결 후 담당 중개사가 제공 범위를 안내합니다.\n• 건축물 주요 제원은 좌측 개략 범위를 참고하시기 바랍니다.',
        );
        L.callout(slide, rx, 4.35, rw, 2.35, 'info', '비밀유지계약 체결 후 제공 자료',
          '• 건축물대장·등기부등본·토지이용계획확인서 원문\n• 호실별 임대차 계약서 및 관리비 정산 내역\n• 시설물·주차 설비 유지관리 이력');
      } else {
        const ssotB = (input.data.ssot_summary ?? {}) as Record<string, any>;
        const bcrV = Number(ssotB.bcr_pct ?? 0);
        const farV = Number(ssotB.far_pct ?? 0);
        const builtYr = Number(ssotB.completion_year ?? 0);
        const factBullets: string[] = [
          bcrV > 0 && farV > 0 ? `• 건축 밀도 현황: 건폐율 ${bcrV}% / 용적률 ${farV}%` : '',
          builtYr > 0 ? `• 사용승인연도: ${builtYr}년` : '',
          '• 외관·실내 사진 및 세부 도면 비공개 (열람 절차는 문의 및 유의사항 참조)',
        ].filter(Boolean);
        L.callout(slide, rx, 1.80, rw, 2.3, 'info', '비공개 자산 제원 및 자료 안내', factBullets.join('\n'));
        L.callout(slide, rx, 4.35, rw, 2.35, 'info', '실사 및 추가 제공 자료 범위',
          '• 건축물대장·등기부등본·토지이용계획확인서 원문\n• 호실별 임대차 계약서 및 관리비 정산 내역\n• 시설물·승강기·주차 설비 정기점검 이력서');
      }
    }
  }
  
  if (drawPriceBox) drawPriceBox(rightBottomForAlign);

  const dividerEnd = Math.min(
    6.52,
    Math.max(
      drawPriceBox ? actualLeftPriceBottom : leftColumnBottom,
      rightBottomForAlign ?? leftColumnBottom,
      4.20,
    ),
  );
  slide.addShape('line', {
    x: dividerX,
    y: 1.50,
    w: 0,
    h: Math.max(2.40, Number((dividerEnd - 1.50).toFixed(2))),
    line: { color: editionId === 'swiss_minimal_modern' ? C.line : C.brass, width: 0.75 },
  });

  if (input.watermarkText) L.watermark(slide, input.watermarkText, false);
  L.foot(slide, input.slideNum, input.docno);
  return { slide, warnings };
}
