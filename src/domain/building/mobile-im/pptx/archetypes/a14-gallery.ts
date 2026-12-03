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
    L.head(slide, input.slideNum, input.data.kicker || 'Gallery', input.data.title || '현장 사진');
    L.fallbackCard(slide, fbMx, 1.50, fbCw, 5.00, {
      badge: '현장 실사 예정',
      badgeKind: 'info',
      title: '건축물 현황 및 물리적 실사 점검 안내',
      leadText: '본 자산의 내·외관 상태 및 주요 설비 사양은 매수 실사 절차 진행 시 현장 방문 조사를 통해 상세 확인 및 촬영이 진행됩니다.',
      checklist: [
        '외관 파사드 마감재 보존 상태 및 균열·누수 흔적 정밀 점검',
        '승강기, 기계식 주차설비, 수배전반 등 핵심 설비 내구연한 및 정기검사 이력',
        '옥상 방수 상태, 지하층 결로/누수 여부 및 공용부(계단실·화장실) 관리 컨디션',
        '법정 주차대수 확보 여부, 주차장 진입로 회전반경 및 층고 실측 검증',
      ],
      icon: 'building',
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

