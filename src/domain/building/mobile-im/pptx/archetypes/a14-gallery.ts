import type PptxGenJS from 'pptxgenjs';
import * as L from '../imlib';
import { C, M, CW, KR } from '../imlib';
import type { ProvenanceKind } from '../imlib';
import { optimizeImagesForPptx, isNonPhotoGraphic, type OptimizedImage } from '../utils/image-optimizer';
import { addImageFit } from '../utils/image-fit';
import { centerCropToAspect } from '@/lib/external/map-overlay-meta';
import type { PhotoMeta } from '../../types';
import type { GalleryLayoutType } from '../gallery-planner';
import { PHOTO_CATEGORY_LABELS } from '../../photo-url-transformer';
import { sanitizePhotoCaption } from '@/lib/im-lite/photo-caption-sanitize';
import { buildGalleryFallbackViewModel } from '../../viewmodel';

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
      caption: sanitizePhotoCaption(p.caption),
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
    const headerY = 1.46;
    const isBlindFb = Boolean(input.data?.isBlind);
    const fbVm = buildGalleryFallbackViewModel({
      isBlind: isBlindFb,
      hasUploadedPhotos:
        typeof input.data?.hasUploadedPhotos === 'boolean'
          ? input.data.hasUploadedPhotos
          : Array.isArray(input.data?.photos) && input.data.photos.length > 0,
      elevatorCount: typeof input.data?.elevatorCount === 'number' ? input.data.elevatorCount : undefined,
      posture: typeof input.data?.posture === 'string' ? input.data.posture : undefined,
    });
    L.head(slide, input.slideNum, 'SITE INSPECTION', fbVm.slideTitle);
    slide.addShape('rect', {
      x: fbMx, y: headerY, w: 0.92, h: 0.045,
      fill: { color: C.brass }, line: { color: C.brass, width: 0 },
    });
    slide.addText(
      fbVm.eyebrow,
      {
        x: fbMx, y: headerY + 0.12, w: fbCw, h: 0.24,
        fontFace: KR, fontSize: 10.4, bold: true, color: C.brassD || C.brass, charSpacing: 1.3, margin: 0,
      },
    );
    slide.addText(
      fbVm.headline,
      {
        x: fbMx, y: headerY + 0.38, w: fbCw, h: 0.36,
        fontFace: KR, fontSize: 16.5, bold: true, color: C.ink, shrinkText: true, margin: 0,
      },
    );
    slide.addText(L.bindKoreanDisplayTokens(fbVm.subtitle), {
      x: fbMx, y: headerY + 0.76, w: fbCw, h: 0.26,
      fontFace: KR, fontSize: 11.8, color: C.body, shrinkText: true, margin: 0,
    });

    const cards = fbVm.cards;
    const gridGap = 0.24;
    const gridW = Number(((fbCw - gridGap) / 2).toFixed(3));
    const gridTop = headerY + 1.18;
    const gridH = Number(((6.44 - gridTop - gridGap) / 2).toFixed(3));
    cards.forEach((c, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const cx = fbMx + col * (gridW + gridGap);
      const cy = gridTop + row * (gridH + gridGap);
      slide.addShape('roundRect', {
        x: cx, y: cy, w: gridW, h: gridH,
        rectRadius: 0.05, fill: { color: C.tint }, line: { color: C.line, width: 0.7 },
      });
      slide.addShape('rect', {
        x: cx, y: cy + 0.10, w: 0.05, h: gridH - 0.20,
        fill: { color: C.brass }, line: { color: C.brass, width: 0 },
      });
      slide.addText(c.no, {
        x: cx + 0.24, y: cy + 0.16, w: gridW - 0.40, h: 0.24,
        fontFace: KR, fontSize: 11.6, bold: true, color: C.brassD || C.brass, margin: 0,
      });
      slide.addText(L.bindKoreanDisplayTokens(c.head), {
        x: cx + 0.24, y: cy + 0.44, w: gridW - 0.40, h: 0.36,
        fontFace: KR, fontSize: 15.0, bold: true, color: C.ink, shrinkText: true, margin: 0,
      });
      slide.addText(L.bindKoreanDisplayTokens(c.body), {
        x: cx + 0.24, y: cy + 0.84, w: gridW - 0.40, h: gridH - 0.98,
        fontFace: KR, fontSize: 12.0, color: C.body, valign: 'top', lineSpacingMultiple: 1.30, shrinkText: true, margin: 0,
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
    if (input.data.suppressOnEmpty) {
      renderPhotoCard(optimized[0], 0, mx, startY, cw, maxAvailableH);
    } else {
      // 단일 건물 사진 2단 브리핑 스프레드 (좌측 46% 무왜곡 외관 사진 + 하단 캡션 / 우측 51% 제원·실사 체크포인트)
      const colGap = 0.32;
      const leftPhotoW = Number((cw * 0.46).toFixed(2));
      const rightInfoX = Number((mx + leftPhotoW + colGap).toFixed(2));
      const rightInfoW = Number((cw - leftPhotoW - colGap).toFixed(2));
      const photoFrameH = Number((maxAvailableH - 0.34).toFixed(2));

      let croppedSinglePhoto: string | null = null;
      try {
        const sharpMod = (await import('sharp')).default;
        const rawB64 = optimized[0].base64.includes(',')
          ? optimized[0].base64.slice(optimized[0].base64.indexOf(',') + 1)
          : optimized[0].base64;
        const buf = Buffer.from(rawB64, 'base64');
        const md = await sharpMod(buf).metadata();
        if (md.width && md.height && md.width > 0 && md.height > 0) {
          const crop = centerCropToAspect(md.width, md.height, leftPhotoW / photoFrameH);
          const out = await sharpMod(buf)
            .extract(crop)
            .resize({ width: Math.min(1600, crop.width), withoutEnlargement: true })
            .jpeg({ quality: 88 })
            .toBuffer();
          croppedSinglePhoto = `image/jpeg;base64,${out.toString('base64')}`;
        }
      } catch {
        croppedSinglePhoto = null;
      }

      if (croppedSinglePhoto) {
        slide.addImage({
          data: croppedSinglePhoto,
          x: mx,
          y: startY,
          w: leftPhotoW,
          h: photoFrameH,
        });
      } else {
        addImageFit(
          slide,
          optimized[0].base64,
          { x: mx, y: startY, w: leftPhotoW, h: photoFrameH },
          optimized[0].width,
          optimized[0].height,
          'contain',
        );
      }
      slide.addShape('rect', {
        x: mx,
        y: startY,
        w: leftPhotoW,
        h: photoFrameH,
        line: { color: C.line, width: 0.7 },
      });

      const meta0 = matchedMetas[0] || {};
      const singleCaption =
        (hasRealCaption(meta0.caption, meta0.label) ? String(meta0.caption).trim() : '') ||
        (meta0.label ? String(meta0.label).trim() : '본건 외관 및 전면 접도 현황');
      slide.addText(L.bindKoreanDisplayTokens(singleCaption), {
        x: mx,
        y: startY + photoFrameH + 0.06,
        w: leftPhotoW,
        h: 0.24,
        fontFace: KR,
        fontSize: 10.5,
        bold: true,
        color: C.slate,
        valign: 'middle',
        margin: 0,
      });

      const rawSpecRows: Array<[string, string]> = Array.isArray(input.data.specRows)
        ? input.data.specRows
            .filter(
              (r: any) =>
                Array.isArray(r) &&
                r[0] &&
                r[1] &&
                !/확인\s*필요|확인\s*중|^-$|^—$/.test(String(r[1]).trim()),
            )
            .slice(0, 5)
            .map((r: [string, string]) => [String(r[0]), L.bindKoreanDisplayTokens(String(r[1]))])
        : [];

      let checkStartY = startY;
      if (rawSpecRows.length > 0) {
        L.sub(slide, rightInfoX, startY, rightInfoW, '외관·건물 개요 요약');
        const specRowH = 0.39;
        L.rows(slide, rightInfoX, startY + 0.34, rightInfoW, rawSpecRows, {
          labRatio: 0.29,
          rh: specRowH,
          fs: 11.6,
        });
        checkStartY = Number((startY + 0.34 + rawSpecRows.length * specRowH + 0.24).toFixed(2));
      }

      const isOwnerPosture = /owner/i.test(String(input.data.posture || ''));
      const noElevator =
        input.data.elevatorCount === 0 ||
        rawSpecRows.some((r) => /승강기/.test(String(r?.[0] ?? '')) && /없음|^0/.test(String(r?.[1] ?? '')));
      const checkpoints = isOwnerPosture
        ? [
            ['01  전면 가시성 · 출입 동선', '주출입구 로비 동선, 기업 사인물 설치 위치 및 방문객 진입 여건 확인'],
            [
              '02  주차장 진·출입 및 설비',
              noElevator
                ? '자주식·기계식 주차 실제 수용 차종, 계단실 동선 및 공조 설비 점검'
                : '자주식·기계식 주차 실제 수용 차종, 승강기 운행 상태 및 공조 설비 점검',
            ],
            ['03  전 층 명도 · 인테리어 상태', '잔금일 전 층 인도 일정, 천장고·바닥 하중 및 원상복구 범위 현장 대조'],
          ]
        : [
            ['01  1층 전면 가시성 · 접도', '전면 도로 보행 유동 동선, 1층 상가 전면 폭 및 간판 노출 각도 확인'],
            [
              '02  외벽 · 공용부 유지관리',
              noElevator
                ? '외장재 마감 상태, 출입구·계단실 공용부 상태 및 최근 수선 이력 점검 (승강기 미설치)'
                : '외장재 마감 상태, 로비·계단실·승강기 노후도 및 최근 수선 이력 점검',
            ],
            ['03  임차 업종 · 주차 운영', '층별 실제 영업 현황, 주차 대수 배분 및 추가 시설 투자(CAPEX) 필요 여부'],
          ];

      const remainH = Number((startY + maxAvailableH - checkStartY).toFixed(2));
      if (remainH >= 1.35) {
        L.sub(slide, rightInfoX, checkStartY, rightInfoW, '현장 실사 체크포인트');
        const listY = checkStartY + 0.34;
        const availListH = Math.max(0.95, remainH - 0.36);
        const itemGap = 0.12;
        const maxItems = availListH >= 2.15 ? 3 : 2;
        const visibleChecks = checkpoints.slice(0, maxItems);
        const itemH = Number(((availListH - itemGap * (visibleChecks.length - 1)) / visibleChecks.length).toFixed(2));

        visibleChecks.forEach(([head, desc], cIdx) => {
          const iy = Number((listY + cIdx * (itemH + itemGap)).toFixed(2));
          slide.addShape('rect', {
            x: rightInfoX,
            y: iy,
            w: rightInfoW,
            h: itemH,
            fill: { color: C.tint },
            line: { color: C.line, width: 0.6 },
          });
          slide.addShape('rect', {
            x: rightInfoX,
            y: iy,
            w: 0.045,
            h: itemH,
            fill: { color: cIdx === 0 ? C.brass : C.ink },
            line: { color: cIdx === 0 ? C.brass : C.ink, width: 0 },
          });
          slide.addText(
            [
              {
                text: `${L.bindKoreanDisplayTokens(head)}\n`,
                options: { fontFace: KR, fontSize: 12.2, bold: true, color: C.ink },
              },
              {
                text: L.bindKoreanDisplayTokens(desc),
                options: { fontFace: KR, fontSize: 11.2, bold: false, color: C.body },
              },
            ],
            {
              x: rightInfoX + 0.18,
              y: iy + 0.05,
              w: rightInfoW - 0.28,
              h: itemH - 0.10,
              valign: 'middle',
              lineSpacingMultiple: 1.24,
              shrinkText: true,
              margin: 0,
            },
          );
        });
      }
    }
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

