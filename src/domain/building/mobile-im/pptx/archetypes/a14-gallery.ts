import type PptxGenJS from 'pptxgenjs';
import * as L from '../imlib';
import { C, M, CW, KR } from '../imlib';
import type { ProvenanceKind } from '../imlib';
import { optimizeImagesForPptx, isNonPhotoGraphic, type OptimizedImage } from '../utils/image-optimizer';
import { addImageFit } from '../utils/image-fit';
import type { PhotoMeta } from '../../types';
import type { GalleryLayoutType } from '../gallery-planner';
import { PHOTO_CATEGORY_LABELS } from '../../photo-url-transformer';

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

/** 비교용 정규화: 숫자·공백·괄호·구두점 제거 ('주변 도로/환경 2' → '주변도로환경') */
export function normalizeCaptionForCompare(s: string | undefined | null): string {
  return String(s ?? '').replace(/[\d\s()（）\[\]{}·ㆍ.,:;!?/\\\-_~]+/g, '');
}

/** 캡션이 칩 라벨과 동일하거나 라벨의 단순 부분 문자열(예: '외관' ⊂ '건물 외관')이면 중복.
 *  단, 캡션이 라벨보다 구체적인 설명(예: '지하 자주식 주차장', '1층 로비·승강기 홀')을 담고 있으면 보존한다. */
export function isCaptionRedundantWithLabel(caption: string | undefined | null, label: string | undefined | null): boolean {
  const nc = normalizeCaptionForCompare(caption);
  const nl = normalizeCaptionForCompare(label);
  if (!nc || !nl) return false;
  if (nc === nl) return true;
  return nl.includes(nc);
}

/** 칩과 구분되는 실제 정보를 담은 캡션인지 */
export function hasRealCaption(caption: string | undefined | null, label: string | undefined | null): boolean {
  if (!caption || caption.trim().length === 0) return false;
  if (/^(외관|내부)\s*\d+/.test(caption.trim())) return true;
  return !isCaptionRedundantWithLabel(caption, label);
}


/**
 * A14 — 건물 사진 갤러리 (v0.6.0 고도화)
 * 1~4장의 사진을 최적 레이아웃(FULL_WIDE, DUAL, 1+2, GRID_2X2)으로 정밀 렌더링
 */
export async function buildA14Gallery(input: ArchetypeInput): Promise<ArchetypeOutput> {
  const warnings: string[] = [];
  const kicker = input.data.kicker || 'GALLERY';
  const title = input.data.title || '건물 주요 사진';

  const rawPhotos: PhotoMeta[] = input.data.photos || [];
  const photoUrls: string[] = input.data.photoUrls || [];

  // URLs & 메타 추출
  let targetPhotos: Array<{ url: string; caption?: string; label?: string; category?: string }> = [];

  if (rawPhotos.length > 0) {
    targetPhotos = rawPhotos.map(p => ({
      url: typeof p === 'string' ? p : p.url,
      caption: p.caption || '',
      label: (p.category && PHOTO_CATEGORY_LABELS[p.category as keyof typeof PHOTO_CATEGORY_LABELS])
        ? PHOTO_CATEGORY_LABELS[p.category as keyof typeof PHOTO_CATEGORY_LABELS]
        : (p.type && PHOTO_CATEGORY_LABELS[p.type as keyof typeof PHOTO_CATEGORY_LABELS])
          ? PHOTO_CATEGORY_LABELS[p.type as keyof typeof PHOTO_CATEGORY_LABELS]
          : undefined,
      category: p.category || p.type,
    }));
  } else if (photoUrls.length > 0) {
    targetPhotos = photoUrls.map(url => ({ url }));
  }

  const POSITIONAL_TEMPLATE_CAPTIONS = new Set([
    '건물 외관 전경',
    '주변 도로 및 접근로',
    '1층 로비 및 공용부',
    '실내 전용 공간',
  ]);
  const nonEmptyCaps = targetPhotos.map(p => (p.caption || '').trim()).filter(Boolean);
  const hasLegacyPositionalCaptions =
    (targetPhotos.length >= 3 &&
      targetPhotos[0]?.caption === '건물 외관 전경' &&
      targetPhotos[1]?.caption === '주변 도로 및 접근로' &&
      targetPhotos[2]?.caption === '1층 로비 및 공용부') ||
    (nonEmptyCaps.length >= 2 && nonEmptyCaps.every(c => POSITIONAL_TEMPLATE_CAPTIONS.has(c)));
  if (hasLegacyPositionalCaptions) {
    targetPhotos = targetPhotos.map((p) =>
      p.caption && POSITIONAL_TEMPLATE_CAPTIONS.has(p.caption.trim())
        ? { ...p, caption: '', label: undefined, category: undefined }
        : p,
    );
  }

  const validPhotos = targetPhotos.filter(p => !!p.url);

  const renderFallbackGallery = (): ArchetypeOutput => {
    // D4 / Rule 45: 중개인 도면 면(suppressOnEmpty)은 L.light(input.pres) 호출 전에 억제하여 빈 슬라이드가 pres에 추가되지 않게 한다
    if (input.data.suppressOnEmpty) {
      warnings.push('도면 이미지 로딩 실패 — 지구단위계획·도면 면 생략');
      return { slide: undefined as any, warnings, suppress: true };
    }
    const fbMx = L.getMarginX();
    const fbCw = L.getContentW();
    const slide = L.light(input.pres);
    L.head(slide, input.slideNum, 'SITE INSPECTION', '현장 실사 안내');
    const panelY = 1.48;
    const panelH = 5.02;
    slide.addShape('roundRect', {
      x: fbMx, y: panelY, w: fbCw, h: panelH,
      rectRadius: 0.06, fill: { color: C.bg }, line: { color: C.line, width: 0.8 },
    });
    slide.addShape('rect', {
      x: fbMx, y: panelY, w: fbCw, h: 0.06,
      fill: { color: C.brass }, line: { color: C.brass, width: 0 },
    });
    const isBlindFb = Boolean(input.data?.isBlind);
    slide.addText(
      isBlindFb
        ? 'NON-DISCLOSURE INSPECTION · 4대 실사 점검 항목'
        : 'INSPECTION CHECKLIST · 4대 핵심 점검 항목',
      {
        x: fbMx + 0.30, y: panelY + 0.22, w: fbCw - 0.60, h: 0.24,
        fontFace: L.NUM, fontSize: 9.5, bold: true, color: C.brass, charSpacing: 1.4, margin: 0,
      },
    );
    slide.addText(
      isBlindFb
        ? '비공개 매각 원칙에 따라 현장 사진은 NDA 체결 후 별도 제공됩니다'
        : '현장 사진은 실사 단계에서 확인하며, 아래 4대 핵심 항목을 우선 점검합니다',
      {
        x: fbMx + 0.30, y: panelY + 0.48, w: fbCw - 0.60, h: 0.34,
        fontFace: KR, fontSize: 15.0, bold: true, color: C.ink, shrinkText: true, margin: 0,
      },
    );
    slide.addText('내·외관 마감 및 주요 설비 사양은 현장 방문 실사를 통해 직접 확인하시기 바랍니다.', {
      x: fbMx + 0.30, y: panelY + 0.84, w: fbCw - 0.60, h: 0.24,
      fontFace: KR, fontSize: 10.5, color: C.body, shrinkText: true, margin: 0,
    });

    const cards = [
      { no: '01 · 외벽 · 진입 동선', head: '전면 도로 접면 및 외벽 마감 상태', body: '외벽 마감재 상태, 균열·누수 흔적 및 차량 진출입 동선 정밀 점검', accent: C.brass },
      { no: '02 · 승강기 · 기계설비', head: '설비 내구연한 및 정기검사 이력', body: '승강기·기계식 주차설비·수배전반·냉난방 설비 유지관리 이력 및 교체 주기 확인', accent: C.ink },
      { no: '03 · 방수 · 공용부', head: '옥상·지하층 결로 및 공용부 관리', body: '옥상 방수층 상태, 지하층 결로·누수 여부 및 로비·계단실·화장실 관리 수준 확인', accent: C.ink },
      { no: '04 · 주차 · 층고 실측', head: '법정 주차대수 및 유효 층고 검증', body: '주차대수·회전반경·층별 유효 층고 실측 검증 및 주요 설비 운영 상태 점검', accent: C.brass },
    ];
    const gridGap = 0.20;
    const gridW = (fbCw - 0.60 - gridGap) / 2;
    const gridTop = panelY + 1.26;
    const gridH = (panelH - 1.54 - gridGap) / 2;
    cards.forEach((c, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const cx = fbMx + 0.30 + col * (gridW + gridGap);
      const cy = gridTop + row * (gridH + gridGap);
      slide.addShape('roundRect', {
        x: cx, y: cy, w: gridW, h: gridH,
        rectRadius: 0.05, fill: { color: C.tint }, line: { color: C.line, width: 0.65 },
      });
      slide.addShape('rect', {
        x: cx, y: cy + 0.08, w: 0.06, h: gridH - 0.16,
        fill: { color: c.accent }, line: { color: c.accent, width: 0 },
      });
      slide.addText(c.no, {
        x: cx + 0.22, y: cy + 0.16, w: gridW - 0.36, h: 0.24,
        fontFace: KR, fontSize: 10.0, bold: true, color: c.accent, margin: 0,
      });
      slide.addText(c.head, {
        x: cx + 0.22, y: cy + 0.42, w: gridW - 0.36, h: 0.32,
        fontFace: KR, fontSize: 12.0, bold: true, color: C.ink, shrinkText: true, margin: 0,
      });
      slide.addText(c.body, {
        x: cx + 0.22, y: cy + 0.78, w: gridW - 0.36, h: gridH - 0.92,
        fontFace: KR, fontSize: 10.2, color: C.body, valign: 'top', lineSpacingMultiple: 1.24, shrinkText: true, margin: 0,
      });
    });
    if (input.watermarkText) L.watermark(slide, input.watermarkText, false);
    L.foot(slide, input.slideNum, input.docno);
    return { slide, warnings };
  };

  if (validPhotos.length === 0) {
    warnings.push('갤러리 사진 없음 — 건축물 현황 실사 대체 카드 삽입');
    return renderFallbackGallery();
  }

  // B3 Fix: 이미지 최적화를 슬라이드 생성 전에 수행
  const candidatePhotos = validPhotos.slice(0, 6);
  const urlsToOptimize = candidatePhotos.map(p => p.url);
  let optimized: OptimizedImage[] = [];
  try {
    optimized = await optimizeImagesForPptx(urlsToOptimize, 6, 2000, 85, 1000);
  } catch (err) {
    warnings.push(`갤러리 이미지 최적화 실패: ${err instanceof Error ? err.message : String(err)}`);
    return renderFallbackGallery();
  }

  if (optimized.length === 0) {
    warnings.push('갤러리 사진 로딩 실패 — 건축물 현황 실사 대체 카드 삽입');
    return renderFallbackGallery();
  }

  // 일부 이미지 URL이 깨져 스킵된 경우, 성공한 이미지와 원본 메타데이터를 정확히 매칭
  const remainingCandidates = [...candidatePhotos];
  let matchedMetas = optimized.map((opt, idx) => {
    if (opt.sourceUrl) {
      const foundIdx = remainingCandidates.findIndex(c => c.url === opt.sourceUrl);
      if (foundIdx >= 0) {
        return remainingCandidates.splice(foundIdx, 1)[0];
      }
    }
    return candidatePhotos[idx] || {};
  });

  // 투명 배너·로고·UI 캡처·극단적 띠 이미지 필터 (일반 사진 갤러리에 한해 적용, 도면 면 제외)
  if (!input.data.suppressOnEmpty) {
    const keptOptimized: OptimizedImage[] = [];
    const keptMetas: typeof matchedMetas = [];
    optimized.forEach((opt, i) => {
      if (isNonPhotoGraphic(opt)) {
        warnings.push(`비사진 배너·로고 이미지 제외: ${opt.sourceUrl || `#${i + 1}`}`);
        return;
      }
      keptOptimized.push(opt);
      keptMetas.push(matchedMetas[i] || { url: opt.sourceUrl || '' });
    });
    optimized = keptOptimized;
    matchedMetas = keptMetas;
    if (optimized.length === 0) {
      warnings.push('유효 현장 사진 없음 — 건축물 현황 실사 대체 카드 삽입');
      return renderFallbackGallery();
    }
  }

  // 검증 통과 후에만 슬라이드 생성
  const slide = L.light(input.pres);
  L.head(slide, input.slideNum, kicker, title);

  const editionId = L.getEditionId();
  const isComfort = editionId === 'heritage_comfort';
  const mx = L.getMarginX();
  const cw = L.getContentW();
  const count = optimized.length;
  const startY = editionId === 'swiss_minimal_modern' || editionId === 'editorial_monograph' ? 1.44 : 1.35;
  const maxAvailableH = editionId === 'swiss_minimal_modern' || editionId === 'editorial_monograph' ? 5.04 : 5.15;
  const gap = editionId === 'swiss_minimal_modern' ? 0.22 : 0.14;

  const fallbackLayoutForCount: GalleryLayoutType =
    count === 1 ? 'FULL_WIDE' :
    count === 2 ? 'DUAL_LANDSCAPE' :
    count === 3 ? 'ONE_LARGE_TWO_SMALL_H' :
    count === 4 ? 'GRID_2X2' : 'GRID_2X3';

  // 일부 URL 로딩 실패로 사진 수가 줄어든 경우 실제 로드된 사진 수(count)에 맞춰 레이아웃 자동 재조정
  const layout: GalleryLayoutType =
    count < candidatePhotos.length
      ? fallbackLayoutForCount
      : (input.data.layout || fallbackLayoutForCount);

  // D11a: 2장 이상이면서 전 사진이 같은 분류면 칩은 정보가 없으므로 생략
  const renderedCats = matchedMetas.map(p => p.category || '');
  const allSameCategory = renderedCats.length >= 2 && renderedCats.every(c => c === renderedCats[0]);

  /** 사진 카드 렌더링 헬퍼 (이미지 실렌더링 영역(drawn) 기준 테두리 + 카테고리 배지 + 캡션 바 — 세로형 사진 레터박스 및 배지 부유 현상 원천 차단) */
  const renderPhotoCard = (
    optImg: OptimizedImage,
    metaIdx: number,
    x: number,
    y: number,
    w: number,
    h: number,
  ) => {
    // 1. 이미지 (contain 모드 — D31 BL-2: 원본 비율 100% 보존, 크로핑·왜곡 0)
    const fitPlan = addImageFit(slide, optImg.base64, { x, y, w, h }, optImg.width, optImg.height, 'contain');
    const dx = fitPlan.drawn.x;
    const dy = fitPlan.drawn.y;
    const dw = fitPlan.drawn.w;
    const dh = fitPlan.drawn.h;

    // 2. 실제 그려진 사진 외곽에만 깔끔한 헤어라인 테두리 마감 (회색 레터박스 여백 제거)
    slide.addShape('rect', {
      x: dx, y: dy, w: dw, h: dh,
      line: { color: C.line, width: 0.6 },
    });

    const meta = matchedMetas[metaIdx] || {};

    // 모든 사진 설명 위치를 하단 오버레이 바로 100% 일원화 (좌상단·좌하단 위치 파편화 원천 제거)
    const realCaption = hasRealCaption(meta.caption, meta.label);
    const bottomCaptionText = realCaption
      ? String(meta.caption).trim()
      : (!allSameCategory && meta.label ? String(meta.label).trim() : '');

    if (bottomCaptionText) {
      const capFs = isComfort ? 10.0 : 9;
      const capTextW = Math.max(0.4, dw - 0.24);
      const estCharsPerLine = Math.max(4, Math.floor((capTextW * 72) / (capFs * 1.05)));
      const estLines = Math.ceil(bottomCaptionText.length / estCharsPerLine);
      const captionH = estLines >= 2 ? 0.46 : isComfort ? 0.36 : 0.32;
      const safeCapText =
        estLines > 2
          ? `${bottomCaptionText.slice(0, Math.max(4, estCharsPerLine * 2 - 2))}`
          : bottomCaptionText;
      slide.addShape('rect', {
        x: dx, y: dy + dh - captionH, w: dw, h: captionH,
        fill: { color: isComfort ? '18202C' : '000000', transparency: isComfort ? 14 : 40 },
      });
      slide.addText(safeCapText, {
        x: dx + 0.12, y: dy + dh - captionH, w: capTextW, h: captionH,
        fontFace: KR, fontSize: capFs, bold: isComfort, color: 'FFFFFF',
        valign: 'middle', margin: 0,
      });
    }
  };

  // ── 레이아웃 분기 렌더링 ──
  if (layout === 'FULL_WIDE' || count === 1) {
    const imgW = cw;
    const imgH = maxAvailableH;
    renderPhotoCard(optimized[0], 0, mx, startY, imgW, imgH);
  } else if (layout === 'DUAL_LANDSCAPE' || layout === 'DUAL_PORTRAIT' || count === 2) {
    const imgW = (cw - gap) / 2;
    const imgH = maxAvailableH;
    optimized.forEach((img, i) => {
      const x = mx + i * (imgW + gap);
      renderPhotoCard(img, i, x, startY, imgW, imgH);
    });
  } else if (layout === 'ONE_LARGE_TWO_SMALL_H' || count === 3) {
    const leftW = (cw - gap) * 0.60;
    const rightW = (cw - gap) * 0.40;
    const smallH = (maxAvailableH - gap) / 2;

    renderPhotoCard(optimized[0], 0, mx, startY, leftW, maxAvailableH);
    renderPhotoCard(optimized[1], 1, mx + leftW + gap, startY, rightW, smallH);
    if (optimized[2]) {
      renderPhotoCard(optimized[2], 2, mx + leftW + gap, startY + smallH + gap, rightW, smallH);
    }
  } else if (layout === 'GRID_2X3' || count >= 5) {
    const cols = 3;
    const rows = 2;
    const imgW = (cw - gap * 2) / cols;
    const imgH = (maxAvailableH - gap) / rows;
    const row1CenteredStartX = mx + (cw - (imgW * 2 + gap)) / 2;

    optimized.forEach((img, i) => {
      if (i >= 6) return;
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = (count === 5 && row === 1)
        ? row1CenteredStartX + (i - 3) * (imgW + gap)
        : mx + col * (imgW + gap);
      const y = startY + row * (imgH + gap);
      renderPhotoCard(img, i, x, y, imgW, imgH);
    });
  } else {
    const cols = 2;
    const rows = 2;
    const imgW = (cw - gap) / cols;
    const imgH = (maxAvailableH - gap) / rows;

    optimized.forEach((img, i) => {
      if (i >= 4) return;
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = mx + col * (imgW + gap);
      const y = startY + row * (imgH + gap);
      renderPhotoCard(img, i, x, y, imgW, imgH);
    });
  }

  if (input.watermarkText) L.watermark(slide, input.watermarkText, false);
  L.foot(slide, input.slideNum, input.docno);
  return { slide, warnings };
}

