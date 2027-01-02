import type PptxGenJS from 'pptxgenjs';
import * as L from '../imlib';
import { C, M, CW, W, KR, TITLE_KR, NUM, CD, THEME_META } from '../imlib';
import type { ProvenanceKind } from '../imlib';
import { optimizeImageForPptx, isNonPhotoGraphic } from '../utils/image-optimizer';
import { addImageFit } from '../utils/image-fit';
import { coverCropRatio, CROP_WARN_THRESHOLD } from '../utils/layout-physics';
import { sanitizeCoverTitleText } from '../pptx-renderer';
import { sanitizeCoverPhotoBadgeCaption } from '@/lib/im-lite/photo-caption-sanitize';
import { centerCropToAspect } from '@/lib/external/map-overlay-meta';

async function cropBase64ImageToSlot(
  rawBase64: string,
  slotW: number,
  slotH: number,
  keepPng = false,
): Promise<{ data: string; width?: number; height?: number }> {
  try {
    const sharpMod = (await import('sharp')).default;
    const stripped = rawBase64.includes(',') ? rawBase64.slice(rawBase64.indexOf(',') + 1) : rawBase64;
    const buf = Buffer.from(stripped, 'base64');
    const meta = await sharpMod(buf).metadata();
    if (meta.width && meta.height && meta.width > 0 && meta.height > 0) {
      const targetAspect = slotW / Math.max(0.1, slotH);
      const crop = centerCropToAspect(meta.width, meta.height, targetAspect);
      const pipeline = sharpMod(buf)
        .extract(crop)
        .resize({ width: Math.min(1800, crop.width), withoutEnlargement: true });
      if (keepPng || meta.format === 'png') {
        const out = await pipeline.png({ compressionLevel: 6 }).toBuffer();
        return { data: `image/png;base64,${out.toString('base64')}`, width: crop.width, height: crop.height };
      }
      const out = await pipeline.jpeg({ quality: 88 }).toBuffer();
      return { data: `image/jpeg;base64,${out.toString('base64')}`, width: crop.width, height: crop.height };
    }
  } catch {
    // graceful fallback to original buffer
  }
  return {
    data: rawBase64.startsWith('data:') ? rawBase64.replace(/^data:/, '') : rawBase64,
  };
}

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

// ═══════════════════════════════════════════════════════
// 커버 레이아웃 팩토리 — coverStyle에 따라 완전히 다른 시각 경험
// ═══════════════════════════════════════════════════════

function isBasicCoverMode(input: ArchetypeInput): boolean {
  return (
    THEME_META.presetId === 'credeal_basic' ||
    (input as any).preset === 'credeal_basic' ||
    input.data?.preset === 'credeal_basic' ||
    input.data?.templateId === 'credeal_basic'
  );
}

/** institutional_masses — 우상단 매스 3개 + 황동 액센트 (golden_institutional 기본 / Basic 하이브리드 건축 프레임) */
function coverInstitutionalMasses(slide: any, input: ArchetypeInput, imgAdded: boolean = false): void {
  const isBasic = isBasicCoverMode(input);
  // 사진 미부착 시에만 우상단 건축 매스 장식 배치 (사진 부착 시 사진 프레임을 가리지 않도록 생략)
  if (!imgAdded) {
    slide.addShape('rect', {
      x: 9.05, y: 0, w: 1.55, h: 4.42,
      fill: { color: isBasic ? C.ink : '1A2030' },
    });
    slide.addShape('rect', {
      x: 10.70, y: 0.95, w: 1.25, h: 3.47,
      fill: { color: isBasic ? C.ink2 : '161D2B' },
    });
    slide.addShape('rect', {
      x: 12.05, y: 1.85, w: 1.28, h: 2.57,
      fill: { color: isBasic ? C.ink3 : '2E2718' },
    });
    if (isBasic) {
      // 정밀 건축 루버/기준선 디테일 (사진 미보유 매물 시 기관급 건축 도면 무드 부여)
      slide.addShape('line', {
        x: 8.50, y: 4.42, w: 4.833, h: 0,
        line: { color: C.brass, width: 0.75 },
      });
      slide.addShape('line', {
        x: 10.65, y: 0.40, w: 0, h: 6.70,
        line: { color: CD.border || '2E6E82', width: 0.6 },
      });
    }
  }

  // 워드마크 (Pro IM 전용 — Basic IM은 하단 중개법인 브랜딩 블록에 집중)
  if (!isBasic) {
    slide.addText([
      { text: 'CRE', options: { color: 'FFFFFF', fontFace: NUM, fontSize: 15, bold: true } },
      { text: 'DEAL', options: { color: C.brass, fontFace: NUM, fontSize: 15, bold: true } },
    ], { x: M, y: 0.52, w: 3, h: 0.4, margin: 0 });
  }

  renderCommonCoverContent(slide, input, 2.22);
}

/** split — 좌 콘텐츠 / 우 컬러 패널 분할 (credeal_signature) */
function coverSplit(slide: any, input: ArchetypeInput, imgAdded: boolean = false): void {
  if (!imgAdded) {
    // 우측 액센트 패널 (전체 높이)
    slide.addShape('rect', {
      x: 8.50, y: 0, w: 4.833, h: 7.5,
      fill: { color: C.brass },
    });

    // 패널 내 대각 장식
    slide.addShape('rect', {
      x: 9.20, y: 0.60, w: 3.60, h: 6.30,
      fill: { color: C.ink, transparency: 88 },
      rotate: 2,
    });
  } else {
    // 이미지가 있는 경우: 태그라인 가독성을 위해 하단에만 반투명 보호 밴드 배치
    slide.addShape('rect', {
      x: 8.50, y: 5.50, w: 4.833, h: 1.20,
      fill: { color: C.ink, transparency: 40 },
    });
  }

  // 워드마크 (좌측, Pro IM 전용)
  if (!isBasicCoverMode(input)) {
    slide.addText([
      { text: 'CRE', options: { color: 'FFFFFF', fontFace: NUM, fontSize: 15, bold: true } },
      { text: 'DEAL', options: { color: C.brass, fontFace: NUM, fontSize: 15, bold: true } },
    ], { x: M, y: 0.52, w: 3, h: 0.4, margin: 0 });
  }

  // 우측 패널에 태그라인
  slide.addText(THEME_META.companyTagline, {
    x: 9.00, y: 5.80, w: 3.80, h: 0.4,
    fontSize: 10, color: imgAdded ? 'FFFFFF' : C.ink, fontFace: KR, margin: 0, align: 'center',
  });

  renderCommonCoverContent(slide, input, 2.22);
}

/** hero_dark — 전면 다크, 골드 라인 장식, 대형 타이포 (executive_gold) */
function coverHeroDark(slide: any, input: ArchetypeInput): void {
  // 상단 액센트 라인 (3px)
  slide.addShape('rect', {
    x: 0, y: 0, w: W, h: 0.05,
    fill: { color: C.brass },
  });

  // 하단 액센트 라인
  slide.addShape('rect', {
    x: 0, y: 7.45, w: W, h: 0.05,
    fill: { color: C.brass },
  });

  // 중앙 대형 액센트 프레임
  slide.addShape('rect', {
    x: M, y: 1.80, w: CW, h: 3.40,
    fill: { color: C.brass, transparency: 92 },
    line: { color: C.brass, width: 1.5 },
  });

  // 워드마크 (중앙 정렬, Pro IM 전용)
  if (!isBasicCoverMode(input)) {
    slide.addText([
      { text: 'CRE', options: { color: 'FFFFFF', fontFace: NUM, fontSize: 18, bold: true } },
      { text: 'DEAL', options: { color: C.brass, fontFace: NUM, fontSize: 18, bold: true } },
    ], { x: M, y: 0.40, w: CW, h: 0.5, margin: 0, align: 'center' });
  }

  renderCommonCoverContent(slide, input, 2.10, true);
}

/** corporate_card — 중앙 카드 위에 콘텐츠 (corporate_clean) */
function coverCorporateCard(slide: any, input: ArchetypeInput): void {
  // 중앙 카드 배경
  slide.addShape('roundRect', {
    x: 1.50, y: 1.20, w: 10.33, h: 5.10,
    rectRadius: 0.12,
    fill: { color: CD.card },
    line: { color: CD.border, width: 0.5 },
  });

  // 카드 상단 액센트 바
  slide.addShape('rect', {
    x: 1.50, y: 1.20, w: 10.33, h: 0.06,
    fill: { color: C.brass },
  });

  // 워드마크 (카드 밖 상단, Pro IM 전용)
  if (!isBasicCoverMode(input)) {
    slide.addText([
      { text: 'CRE', options: { color: 'FFFFFF', fontFace: NUM, fontSize: 13, bold: true } },
      { text: 'DEAL', options: { color: C.brass, fontFace: NUM, fontSize: 13, bold: true } },
    ], { x: M, y: 0.40, w: 3, h: 0.4, margin: 0 });
  }

  renderCommonCoverContent(slide, input, 1.70, false, 2.10);
}

/** obsidian_glow — 옵시디언 다크 + 글로우 원 (pro_dark_obsidian) */
function coverObsidianGlow(slide: any, input: ArchetypeInput): void {
  // 글로우 원 (중앙 우측)
  slide.addShape('ellipse', {
    x: 7.33, y: 0.50, w: 6.00, h: 6.00,
    fill: { color: '0C2A30' },
  });
  slide.addShape('ellipse', {
    x: 9.00, y: 1.50, w: 4.00, h: 4.00,
    fill: { color: '0E3640' },
  });
  slide.addShape('ellipse', {
    x: 9.80, y: 2.30, w: 2.40, h: 2.40,
    fill: { color: '134E5E' },
  });

  // 워드마크 (Pro IM 전용)
  if (!isBasicCoverMode(input)) {
    slide.addText([
      { text: 'CRE', options: { color: 'FFFFFF', fontFace: NUM, fontSize: 15, bold: true } },
      { text: 'DEAL', options: { color: C.brass, fontFace: NUM, fontSize: 15, bold: true } },
    ], { x: M, y: 0.52, w: 3, h: 0.4, margin: 0 });
  }

  renderCommonCoverContent(slide, input, 2.22);
}

// ═══════════════════════════════════════════════════════
// 공통 커버 콘텐츠 (kicker, title, subtitle, tags, priceBand, info)
// ═══════════════════════════════════════════════════════

function renderCommonCoverContent(
  slide: any,
  input: ArchetypeInput,
  kickerY: number,
  centerAlign = false,
  contentX?: number,
): void {
  const d = input.data ?? {};
  const x = contentX ?? M;
  const align = centerAlign ? 'center' as const : 'left' as const;
  const titleW = centerAlign ? CW : 8;
  const isBasicCover = isBasicCoverMode(input);

  const rawKicker = d.kicker && d.kicker !== '표지' ? d.kicker : 'INVESTMENT MEMORANDUM';
  const displayKicker =
    rawKicker === 'INVESTMENT MEMORANDUM'
      ? '매각 투자설명서  ·  INVESTMENT MEMORANDUM'
      : rawKicker;
  const kickerIsKorean = /[가-힣]/.test(displayKicker);
  const rawTitleCandidate = String(d.title || '투자설명서');
  const titleText = isBasicCover ? (sanitizeCoverTitleText(rawTitleCandidate) || rawTitleCandidate) : rawTitleCandidate;
  const titleLen = titleText.length;
  const fontSize = titleLen > 35 ? 20 : titleLen > 27 ? 22 : titleLen > 20 ? 25 : titleLen > 14 ? 30 : 38;
  const titleH = titleLen > 14 ? 1.15 : 0.80;

  // R1 + VIM-M01: Basic IM 표지 — 중복 행정구역 제거 및 괄호 제원 의도적 행 분리로 고립 음절('억)') 원천 차단
  if (isBasicCover) {
    const basicTitleW = centerAlign ? CW : 7.42;
    const basicKickerY = 2.32;
    const isBlindCover = Boolean(d.isBlind) || d.disclosureScopeLabel === '동 단위 비공개';
    if (isBlindCover) {
      slide.addShape('roundRect', {
        x, y: basicKickerY - 0.42, w: 1.55, h: 0.28, rectRadius: 0.06,
        fill: { color: C.brass, transparency: 82 },
        line: { color: C.brass, width: 0.8 },
      });
      slide.addText('동 단위 비공개', {
        x, y: basicKickerY - 0.42, w: 1.55, h: 0.28,
        fontSize: 9.5, bold: true, color: C.brass,
        fontFace: KR, margin: 0, align: 'center', valign: 'middle',
      });
    }
    slide.addText(displayKicker, {
      x, y: basicKickerY, w: basicTitleW, h: 0.28,
      fontSize: kickerIsKorean ? 10.0 : 9.5, bold: true, color: C.brass,
      fontFace: kickerIsKorean ? KR : NUM, charSpacing: kickerIsKorean ? 1.4 : 2.5, margin: 0, align,
    });

    slide.addShape('rect', {
      x: centerAlign ? (W - 1.10) / 2 : x, y: basicKickerY + 0.34, w: 1.10, h: 0.035,
      fill: { color: C.brass },
    });

    const parenMatch = titleText.match(/^(.*?)\s*(\([^()]+\))\s*$/);
    if (parenMatch && parenMatch[1].trim().length > 0) {
      const mainTitle = parenMatch[1].trim();
      const parenMeta = parenMatch[2].trim();
      const mainFs = mainTitle.length > 22 ? 23 : mainTitle.length > 16 ? 27 : 31;
      const metaFs = Math.max(16, mainFs - 8);
      slide.addText(
        [
          {
            text: `${mainTitle} `,
            options: { fontFace: TITLE_KR, fontSize: mainFs, bold: true, color: 'FFFFFF', breakLine: true },
          },
          {
            text: parenMeta,
            options: { fontFace: TITLE_KR, fontSize: metaFs, bold: true, color: CD.accentText || 'F6F1E4' },
          },
        ] as any,
        {
          x, y: basicKickerY + 0.48, w: basicTitleW, h: 1.38,
          margin: 0, align, valign: 'top', shrinkText: true, lineSpacingMultiple: 1.18,
        },
      );
    } else {
      slide.addText(titleText, {
        x, y: basicKickerY + 0.48, w: basicTitleW, h: 1.25,
        fontSize, bold: true, color: 'FFFFFF',
        fontFace: TITLE_KR, margin: 0, align, shrinkText: true, lineSpacingMultiple: 1.12,
      });
    }

    // Claude T2-06: Basic IM 표지에도 상세 공개 지번·외 N필지 소재지를 명시 (5면 주소 파리티)
    const basicCoverAddress = String(d.address || '').trim();
    if (!isBlindCover && basicCoverAddress && !titleText.includes(basicCoverAddress)) {
      slide.addText(basicCoverAddress, {
        x, y: basicKickerY + 1.94, w: basicTitleW, h: 0.36,
        fontSize: 12.5, bold: false, color: CD.body,
        fontFace: KR, margin: 0, align, shrinkText: true,
      });
    }

    // 하단 중개법인·담당자 브랜딩 블록 (y = 5.55)
    slide.addShape('rect', {
      x: M, y: 5.55, w: 1.80, h: 0.025,
      fill: { color: C.brass },
    });

    const DUMMY_BROKER_VALUES = new Set([
      '담당 공인중개사',
      '전담 부동산중개법인',
      '크리딜 파트너 중개법인',
      '11560-2023-00412',
      '02-558-7700',
      '-',
    ]);
    const cleanBrokerVal = (v: unknown) => {
      const s = String(v || '').trim();
      return !s || DUMMY_BROKER_VALUES.has(s) ? '' : s;
    };

    const companyName = cleanBrokerVal(d.companyName);
    const brokerName = cleanBrokerVal(d.brokerName);
    const representativeName = cleanBrokerVal(
      d.representativeName ||
        (d as Record<string, unknown>).representative_name ||
        (input.data?.brokerContact as Record<string, unknown> | undefined)?.representativeName ||
        (input.data?.brokerContact as Record<string, unknown> | undefined)?.representative_name ||
        (d as Record<string, any>)?.brokerOffice?.representativeName ||
        (d as Record<string, any>)?.brokerOffice?.representative
    );
    const isBlindNoBroker = !companyName && !brokerName;
    const primaryBrand = companyName || brokerName || '비공개 매각 · 상세 정보는 비밀유지계약(NDA) 체결 후 제공';
    slide.addText(primaryBrand, {
      x: M, y: 5.65, w: 7.50, h: 0.36,
      fontSize: isBlindNoBroker ? 12.5 : 16, bold: true, color: 'FFFFFF',
      fontFace: KR, margin: 0, shrinkText: true,
    });

    const brokerPhone = cleanBrokerVal(d.brokerPhone || d.phone);
    const registrationNo = cleanBrokerVal(
      d.registrationNo || input.data?.brokerContact?.registrationNo
    );
    const officeAddress = cleanBrokerVal(
      d.officeAddress ||
        (d as Record<string, unknown>).office_address ||
        (d as Record<string, unknown>).brokerOfficeAddress ||
        (input.data?.brokerContact as Record<string, unknown> | undefined)?.officeAddress ||
        (input.data?.brokerContact as Record<string, unknown> | undefined)?.office_address ||
        (d as Record<string, any>)?.brokerOffice?.officeAddress
    );
    const docDate = String(d.documentDate || '').trim();
    const cleanBrokerName = brokerName.replace(/^담당\s*(?:자)?\s*[:：]?\s*/, '').trim();
    const cleanRepName = representativeName.replace(/^대표\s*(?:자)?\s*[:：]?\s*/, '').trim();
    const repLabel =
      cleanRepName && !DUMMY_BROKER_VALUES.has(cleanRepName) ? `대표자 ${cleanRepName}` : '';
    const staffLabel =
      companyName &&
      cleanBrokerName &&
      !DUMMY_BROKER_VALUES.has(cleanBrokerName) &&
      cleanBrokerName !== cleanRepName
        ? `담당 ${cleanBrokerName}`
        : '';
    const secondaryMetaLine = [
      repLabel,
      staffLabel,
      docDate,
      brokerPhone,
      registrationNo ? `등록번호 ${String(registrationNo).replace(/^등록번호\s*[:：]?\s*/, '').trim()}` : '',
    ].filter(Boolean).join('  |  ');
    const secondaryAddrLine = officeAddress ? `사무소 소재지 ${officeAddress}` : '';
    const secondaryBlock = [secondaryMetaLine, secondaryAddrLine].filter(Boolean).join('\n');

    if (secondaryBlock) {
      slide.addText(secondaryBlock, {
        x: M, y: 6.02, w: Math.min(8.60, CW), h: 0.50,
        fontSize: 10.5, color: CD.body,
        fontFace: KR, margin: 0, shrinkText: true, lineSpacingMultiple: 1.22,
      });
    }
    return;
  }

  // kicker (Pro IM)
  slide.addText(displayKicker, {
    x, y: kickerY, w: titleW, h: 0.3,
    fontSize: kickerIsKorean ? 10.5 : 10, bold: true, color: C.brass,
    fontFace: kickerIsKorean ? KR : NUM, charSpacing: kickerIsKorean ? 1.2 : 2.5, margin: 0, align,
  });

  // 대제목 (Pro IM)
  slide.addText(titleText, {
    x, y: kickerY + 0.30, w: titleW, h: titleH,
    fontSize, bold: true, color: 'FFFFFF',
    fontFace: TITLE_KR, margin: 0, align, shrinkText: true, lineSpacingMultiple: 1.0,
  });

  // 부제 (대제목에 이미 포함된 용도/부제목 중복 표기 차단 — Rule 3 비중복 원칙)
  const rawSubtitle = String(d.subtitle || d.assetType || '').trim();
  const isSubtitleRedundant =
    !rawSubtitle ||
    titleText.includes(rawSubtitle) ||
    (titleText.includes('근생') && (rawSubtitle.includes('근생') || rawSubtitle.includes('근린생활'))) ||
    (titleText.includes('근린생활') && (rawSubtitle.includes('근생') || rawSubtitle.includes('근린생활'))) ||
    (titleText.includes('업무시설') && rawSubtitle.includes('업무시설')) ||
    (titleText.includes('오피스') && (rawSubtitle.includes('오피스') || rawSubtitle.includes('업무시설')));
  const subtitle = isSubtitleRedundant ? '' : rawSubtitle;
  let nextY = kickerY + 0.30 + titleH + 0.06;
  if (subtitle) {
    slide.addText(subtitle, {
      x, y: nextY, w: titleW, h: 0.36,
      fontSize: 14, color: CD.body,
      fontFace: KR, margin: 0, align,
    });
    nextY += 0.42;
  } else {
    nextY += 0.08;
  }

  if (d.address) {
    const rawAddr = String(d.address).slice(0, 42);
    const addrH = rawAddr.length > 28 ? 0.44 : 0.28;
    slide.addText(rawAddr, {
      x, y: nextY, w: titleW, h: addrH,
      fontSize: 12, color: C.slate,
      fontFace: KR, margin: 0, align, shrinkText: true,
    });
    nextY += addrH;
  }

  // 강조 박스 (가격대 - HP-04: 푸터 충돌 방지 클램핑)
  const rawAskingPrice = d.askingPrice;
  const safeAskingPrice = (rawAskingPrice && !String(rawAskingPrice).includes('Infinity') && !String(rawAskingPrice).includes('NaN')) ? rawAskingPrice : '';
  const rawPriceBand = d.priceBand;
  const safePriceBand = (rawPriceBand && !String(rawPriceBand).includes('Infinity') && !String(rawPriceBand).includes('NaN')) ? rawPriceBand : '';
  const priceBand = safeAskingPrice ? `매각 희망가 ${safeAskingPrice}` : safePriceBand;
  const priceBoxH = priceBand ? 1.15 : 0;
  const maxPriceBoxBottom = 6.45;

  // 태그 (최대 4개로 제한하여 경계 이탈 방지 - HP-03)
  let tagX = x;
  const rawTags = Array.isArray(d.tags) ? d.tags : [];
  const tags = rawTags
    .filter((tag: any) => typeof tag === 'string' && tag.trim().length > 0)
    .filter((tag: string) => {
      if (d.askingPrice && /\d+\s*억\s*대/.test(tag)) return false;
      return true;
    })
    .slice(0, 4);

  // 태그 Y: nextY와 kickerY 기준 동적 배치, 최대 허용 상한 클램핑
  const maxAllowedTagY = priceBand ? (maxPriceBoxBottom - priceBoxH - 0.48) : 5.50;
  const tagY = Math.min(Math.max(nextY + 0.18, kickerY + 1.40), maxAllowedTagY);

  // 긴 제목 등으로 수직 공간이 부족하면 태그 대신 핵심 가격 박스 우선 보존
  const canRenderTags = !priceBand || (tagY + 0.32 + 0.12 <= maxPriceBoxBottom - priceBoxH);
  if (canRenderTags && tags.length > 0) {
    tags.forEach((tag: string) => {
      const tw = Math.min(2.2, Math.max(1.1, tag.length * 0.16 + 0.4));
      if (tagX + tw <= x + titleW) {
        L.tag(slide, tagX, tagY, tw, 0.32, tag, 'FFFFFF', CD.block, 9.5);
        tagX += tw + 0.10;
      }
    });
  }

  if (priceBand) {
    const renderedTagBottom = (canRenderTags && tags.length > 0) ? (tagY + 0.32) : nextY;
    const priceBoxY = Math.min(Math.max(renderedTagBottom + 0.16, 4.30), maxPriceBoxBottom - priceBoxH);
    slide.addShape('roundRect', {
      x, y: priceBoxY, w: centerAlign ? CW : Math.min(7.5, CW), h: priceBoxH,
      rectRadius: 0.04,
      fill: { color: CD.accentBg },
      line: { color: CD.accentBorder, width: 1 },
    });
    slide.addText(priceBand, {
      x: x + 0.28, y: priceBoxY + 0.12, w: (centerAlign ? CW : Math.min(7.5, CW)) - 0.56, h: priceBoxH - 0.24,
      fontSize: 21, bold: true, color: CD.accentText,
      fontFace: KR, margin: 0, valign: 'middle', align,
    });
  }

  // G-01: 중개법인명 표시 — kicker 직상단에 법인명을 눈에 띄게 배치
  const companyName = d.companyName || '';
  if (companyName) {
    slide.addText(companyName, {
      x, y: kickerY - 0.36, w: titleW, h: 0.28,
      fontSize: 11, color: CD.body, fontFace: KR, margin: 0, align,
    });
  }

  const broker = String(d.brokerName || '')
    .replace(/^담당\s*(?:자)?\s*[:：]?\s*/, '')
    .trim();
  const proRepName = String(
    d.representativeName ||
      (d as Record<string, unknown>).representative_name ||
      (input.data?.brokerContact as Record<string, unknown> | undefined)?.representativeName ||
      (input.data?.brokerContact as Record<string, unknown> | undefined)?.representative_name ||
      ''
  )
    .replace(/^대표\s*(?:자)?\s*[:：]?\s*/, '')
    .trim();
  const proRegNo = String(
    d.registrationNo || (input.data?.brokerContact as Record<string, unknown> | undefined)?.registrationNo || ''
  ).trim();
  const proOfficeAddress = String(
    d.officeAddress ||
      (d as Record<string, unknown>).office_address ||
      (d as Record<string, unknown>).brokerOfficeAddress ||
      (input.data?.brokerContact as Record<string, unknown> | undefined)?.officeAddress ||
      (input.data?.brokerContact as Record<string, unknown> | undefined)?.office_address ||
      ''
  ).trim();
  const proPhone = String(d.brokerPhone || d.phone || '').trim();
  const proRepLabel = proRepName ? `대표자 ${proRepName}` : '';
  const proStaffLabel = broker && broker !== proRepName ? `담당 ${broker}` : '';
  const proMetaLine = [
    d.documentDate || '',
    companyName,
    proRepLabel,
    proStaffLabel,
    proRegNo ? `등록번호 ${String(proRegNo).replace(/^등록번호\s*[:：]?\s*/, '').trim()}` : '',
    proPhone,
  ]
    .filter(Boolean)
    .join('  |  ');
  const proAddrLine = proOfficeAddress ? `소재지 ${proOfficeAddress}` : '';
  const infoText = [proMetaLine, proAddrLine].filter(Boolean).join('\n');
  slide.addText(infoText, {
    x: M, y: proAddrLine ? 6.36 : 6.46, w: CW, h: proAddrLine ? 0.36 : 0.24,
    fontSize: 9, color: CD.faint, // D30 m-4: 최소 캡션 9pt
    fontFace: KR, margin: 0, shrinkText: true, lineSpacingMultiple: 1.18,
  });
}

// ═══════════════════════════════════════════════════════
// A1 — 표지 (dark) — coverStyle에 따라 레이아웃 분기
// ═══════════════════════════════════════════════════════

async function renderEditionBasicCover(
  input: ArchetypeInput,
  warnings: string[],
): Promise<ReturnType<PptxGenJS['addSlide']> | null> {
  const editionId = L.getEditionId();
  if (editionId === 'institutional_standard') return null;

  const d = input.data ?? {};
  const mx = L.getMarginX();
  const cw = L.getContentW();
  const edSpec = L.getEditionSpec();

  const DUMMY_BROKER_VALUES = new Set([
    '담당 공인중개사',
    '전담 부동산중개법인',
    '크리딜 파트너 중개법인',
    '11560-2023-00412',
    '02-558-7700',
    '-',
  ]);
  const cleanBrokerVal = (v: unknown) => {
    const s = String(v || '').trim();
    return !s || DUMMY_BROKER_VALUES.has(s) ? '' : s;
  };

  const rawTitleCandidate = String(d.title || '투자설명서');
  const titleText = sanitizeCoverTitleText(rawTitleCandidate) || rawTitleCandidate;
  const parenMatch = titleText.match(/^(.*?)\s*(\([^()]+\))\s*$/);
  const mainTitle = parenMatch && parenMatch[1].trim() ? parenMatch[1].trim() : titleText;
  const parenMeta = parenMatch && parenMatch[1].trim() ? parenMatch[2].trim() : '';

  const companyName = cleanBrokerVal(d.companyName);
  const brokerName = cleanBrokerVal(d.brokerName);
  const representativeName = cleanBrokerVal(
    d.representativeName ||
      (d as Record<string, unknown>).representative_name ||
      (input.data?.brokerContact as Record<string, unknown> | undefined)?.representativeName ||
      (input.data?.brokerContact as Record<string, unknown> | undefined)?.representative_name ||
      (d as Record<string, any>)?.brokerOffice?.representativeName ||
      (d as Record<string, any>)?.brokerOffice?.representative,
  );
  const brokerPhone = cleanBrokerVal(d.brokerPhone || d.phone);
  const registrationNo = cleanBrokerVal(d.registrationNo || input.data?.brokerContact?.registrationNo);
  const officeAddress = cleanBrokerVal(
    d.officeAddress ||
      (d as Record<string, unknown>).office_address ||
      (d as Record<string, unknown>).brokerOfficeAddress ||
      (input.data?.brokerContact as Record<string, unknown> | undefined)?.officeAddress ||
      (input.data?.brokerContact as Record<string, unknown> | undefined)?.office_address ||
      (d as Record<string, any>)?.brokerOffice?.officeAddress,
  );
  const docDate = String(d.documentDate || '').trim();
  const cleanBrokerName = brokerName.replace(/^담당\s*(?:자)?\s*[:：]?\s*/, '').trim();
  const cleanRepName = representativeName.replace(/^대표\s*(?:자)?\s*[:：]?\s*/, '').trim();
  const primaryBrand = companyName || brokerName || '비공개 매각 · 상세 정보는 비밀유지계약(NDA) 체결 후 제공';
  const summaryItems: Array<{ label: string; value: string }> = Array.isArray(d.coverSummaryItems)
    ? d.coverSummaryItems
    : [];

  const secondaryMetaParts = [
    cleanRepName && !DUMMY_BROKER_VALUES.has(cleanRepName) ? `대표자 ${cleanRepName}` : '',
    companyName && cleanBrokerName && !DUMMY_BROKER_VALUES.has(cleanBrokerName) && cleanBrokerName !== cleanRepName
      ? `담당 ${cleanBrokerName}`
      : '',
    docDate,
    brokerPhone,
    registrationNo ? `등록번호 ${String(registrationNo).replace(/^등록번호\s*[:：]?\s*/, '').trim()}` : '',
  ].filter(Boolean);
  const secondaryAddrLine = officeAddress ? `사무소 소재지 ${officeAddress}` : '';
  const formatSecondaryBlock = (sep: string): string =>
    [secondaryMetaParts.join(sep), secondaryAddrLine].filter(Boolean).join('\n');
  const hasSecondaryBlock = secondaryMetaParts.length > 0 || Boolean(secondaryAddrLine);

  let coverImg: Awaited<ReturnType<typeof optimizeImageForPptx>> | null = null;
  if (d.coverImageUrl) {
    try {
      const opt = await optimizeImageForPptx(String(d.coverImageUrl), 1800, 86, 900);
      if (opt && !isNonPhotoGraphic(opt)) {
        coverImg = opt;
      }
    } catch {
      warnings.push('에디션 표지 외관 사진 최적화 실패 — 그래픽 프레임 대체');
    }
  }

  const placeCoverPhoto = (
    slide: any,
    slot: { x: number; y: number; w: number; h: number },
    framedBg?: string,
  ) => {
    if (!coverImg) return false;
    if (framedBg) {
      slide.addShape('rect', {
        x: slot.x, y: slot.y, w: slot.w, h: slot.h,
        fill: { color: framedBg },
        line: { color: C.line, width: 0.7 },
      });
    }
    const isPortrait = coverImg.width && coverImg.height ? coverImg.height / coverImg.width > 1.38 : false;
    addImageFit(slide, coverImg.base64, slot, coverImg.width, coverImg.height, isPortrait ? 'contain' : 'cover');
    return true;
  };

  // ① 스위스 미니멀 모던: 밝은 알라바스터 50:50 프레임리스 모노그래프 스플릿 표지
  if (editionId === 'swiss_minimal_modern') {
    const slide = L.light(input.pres);
    const leftW = 5.80;
    const rightX = 6.95;
    const rightW = W - rightX;

    slide.addText('00  —  ARCHITECTURAL INVESTMENT MEMORANDUM', {
      x: mx, y: 0.68, w: leftW, h: 0.22,
      fontFace: NUM, fontSize: 9.0, bold: true, color: C.mute, charSpacing: 1.8, margin: 0,
    });
    slide.addShape('line', {
      x: mx, y: 0.96, w: leftW, h: 0,
      line: { color: C.ink, width: 0.75 },
    });

    const mainFs = mainTitle.length > 22 ? 23 : mainTitle.length > 16 ? 27 : 31;
    if (parenMeta) {
      slide.addText(
        [
          { text: `${mainTitle} `, options: { fontFace: TITLE_KR, fontSize: mainFs, bold: true, color: C.ink, breakLine: true } },
          { text: parenMeta, options: { fontFace: TITLE_KR, fontSize: Math.max(16, mainFs - 8), bold: false, color: C.mute } },
        ] as any,
        { x: mx, y: 2.05, w: leftW, h: 1.50, margin: 0, valign: 'top', shrinkText: true, lineSpacingMultiple: 1.16 },
      );
    } else {
      slide.addText(titleText, {
        x: mx, y: 2.05, w: leftW, h: 1.35,
        fontFace: TITLE_KR, fontSize: mainFs, bold: true, color: C.ink, margin: 0, shrinkText: true, lineSpacingMultiple: 1.14,
      });
    }
    slide.addShape('line', {
      x: mx, y: 3.72, w: 0.90, h: 0,
      line: { color: C.brass, width: 2.2 },
    });

    if (summaryItems.length > 0) {
      const colW = leftW / summaryItems.length;
      summaryItems.forEach((it, idx) => {
        const ix = mx + idx * colW;
        slide.addText(it.label, {
          x: ix, y: 4.18, w: colW - 0.14, h: 0.22,
          fontFace: KR, fontSize: 9.0, bold: true, color: C.mute, margin: 0,
        });
        slide.addText(it.value, {
          x: ix, y: 4.42, w: colW - 0.14, h: 0.34,
          fontFace: KR, fontSize: 13.5, bold: true, color: C.ink, margin: 0, shrinkText: true,
        });
      });
    }

    slide.addShape('line', {
      x: mx, y: 5.58, w: leftW, h: 0,
      line: { color: C.line, width: 0.6 },
    });
    slide.addText(primaryBrand, {
      x: mx, y: 5.70, w: leftW, h: 0.32,
      fontFace: KR, fontSize: 13.5, bold: true, color: C.ink, margin: 0,
    });
    if (hasSecondaryBlock) {
      slide.addText(formatSecondaryBlock('  ·  '), {
        x: mx, y: 6.04, w: leftW, h: 0.48,
        fontFace: KR, fontSize: 9.2, color: C.mute, margin: 0, shrinkText: true, lineSpacingMultiple: 1.24,
      });
    }

    if (!placeCoverPhoto(slide, { x: rightX, y: 0, w: rightW, h: 7.5 }, C.tint)) {
      slide.addShape('rect', { x: rightX, y: 0, w: rightW, h: 7.5, fill: { color: 'EFEFF1' } });
      slide.addShape('line', { x: rightX + 0.90, y: 0, w: 0, h: 7.5, line: { color: C.line, width: 0.6 } });
      slide.addShape('line', { x: rightX, y: 3.75, w: rightW, h: 0, line: { color: C.line, width: 0.6 } });
      slide.addShape('rect', { x: rightX + 0.90, y: 2.25, w: 3.60, h: 3.00, line: { color: C.ink, width: 1.0 } });
    }
    if (input.watermarkText) L.watermark(slide, input.watermarkText, false);
    L.foot(slide, input.slideNum, input.docno, false);
    return slide;
  }

  // ② 프레스티지 컴포트: 저눈부심 한지 아이보리(#FAF7F0) + 정통 명조 + 표지 3대 요약 원장 리본 (Rule 1 준수)
  if (editionId === 'heritage_comfort') {
    const slide = L.light(input.pres);
    // 이중 클래식 도시에 프레임
    slide.addShape('rect', {
      x: 0.38, y: 0.32, w: W - 0.76, h: 6.50,
      line: { color: C.brass, width: 1.2 },
    });
    slide.addShape('rect', {
      x: 0.45, y: 0.39, w: W - 0.90, h: 6.36,
      line: { color: C.line, width: 0.55 },
    });

    const hasPhoto = Boolean(coverImg);
    const leftX = 0.78;
    const leftW = hasPhoto ? 7.15 : W - 1.56;

    slide.addText('부동산 매각 투자설명서', {
      x: leftX, y: 0.82, w: leftW, h: 0.32,
      fontFace: KR, fontSize: 12.0, bold: true, color: C.brass, margin: 0,
    });
    slide.addShape('line', {
      x: leftX, y: 1.20, w: 1.60, h: 0,
      line: { color: C.brass, width: 1.8 },
    });

    const mainFs = mainTitle.length > 22 ? 24 : mainTitle.length > 16 ? 27 : 31;
    if (parenMeta) {
      slide.addText(
        [
          { text: `${mainTitle} `, options: { fontFace: TITLE_KR, fontSize: mainFs, bold: true, color: C.ink, breakLine: true } },
          { text: parenMeta, options: { fontFace: KR, fontSize: Math.max(16, mainFs - 8), bold: true, color: C.brass } },
        ] as any,
        { x: leftX, y: 1.48, w: leftW, h: 1.55, margin: 0, valign: 'top', shrinkText: true, lineSpacingMultiple: 1.22 },
      );
    } else {
      slide.addText(titleText, {
        x: leftX, y: 1.48, w: leftW, h: 1.45,
        fontFace: TITLE_KR, fontSize: mainFs, bold: true, color: C.ink, margin: 0, shrinkText: true, lineSpacingMultiple: 1.20,
      });
    }

    if (summaryItems.length > 0) {
      const boxY = 3.36;
      const boxH = 1.26;
      slide.addShape('rect', {
        x: leftX, y: boxY, w: leftW, h: boxH,
        fill: { color: edSpec.surfaceHex },
        line: { color: C.line, width: 0.85 },
      });
      slide.addShape('rect', {
        x: leftX, y: boxY, w: leftW, h: 0.05,
        fill: { color: C.brass },
      });
      const cellW = leftW / summaryItems.length;
      summaryItems.forEach((it, idx) => {
        const cx = leftX + idx * cellW;
        if (idx > 0) {
          slide.addShape('line', {
            x: cx, y: boxY + 0.16, w: 0, h: boxH - 0.32,
            line: { color: C.line, width: 0.6 },
          });
        }
        slide.addText(it.label, {
          x: cx + 0.16, y: boxY + 0.18, w: cellW - 0.32, h: 0.28,
          fontFace: KR, fontSize: 11.0, bold: true, color: C.slate, margin: 0, shrinkText: true,
        });
        slide.addText(it.value, {
          x: cx + 0.16, y: boxY + 0.54, w: cellW - 0.32, h: 0.50,
          fontFace: KR, fontSize: 15.5, bold: true, color: idx === 0 ? C.brass : C.ink, margin: 0, shrinkText: true,
        });
      });
    }

    slide.addShape('line', {
      x: leftX, y: 5.08, w: leftW, h: 0,
      line: { color: C.line, width: 0.7 },
    });
    slide.addText(primaryBrand, {
      x: leftX, y: 5.22, w: leftW, h: 0.40,
      fontFace: TITLE_KR, fontSize: 16.5, bold: true, color: C.ink, margin: 0,
    });
    if (hasSecondaryBlock) {
      slide.addText(formatSecondaryBlock('  ·  '), {
        x: leftX, y: 5.66, w: leftW, h: 0.62,
        fontFace: KR, fontSize: 11.0, bold: true, color: C.body, margin: 0, shrinkText: true, lineSpacingMultiple: 1.25,
      });
    }

    if (hasPhoto) {
      const fSlot = { x: 8.22, y: 0.78, w: 4.32, h: 5.56 };
      slide.addShape('rect', {
        x: fSlot.x - 0.08, y: fSlot.y - 0.08, w: fSlot.w + 0.16, h: fSlot.h + 0.16,
        fill: { color: edSpec.surfaceHex },
        line: { color: C.brass, width: 0.9 },
      });
      placeCoverPhoto(slide, fSlot);
    }

    if (input.watermarkText) L.watermark(slide, input.watermarkText, false);
    L.foot(slide, input.slideNum, input.docno, false);
    return slide;
  }

  // ③ 아키텍처 매거진: 웜 스톤(#F6F4EF) 브로드시트 마스트헤드 표지
  if (editionId === 'editorial_monograph') {
    const slide = L.light(input.pres);
    slide.addShape('line', { x: mx, y: 0.52, w: cw, h: 0, line: { color: C.ink, width: 1.4 } });
    slide.addShape('line', { x: mx, y: 0.57, w: cw, h: 0, line: { color: C.ink, width: 0.5 } });
    slide.addText('COMMERCIAL PROPERTY MONOGRAPH', {
      x: mx, y: 0.64, w: cw * 0.65, h: 0.24,
      fontFace: NUM, fontSize: 9.5, bold: true, color: C.brass, charSpacing: 2.2, margin: 0,
    });
    slide.addText(docDate || 'INVESTMENT EDITION', {
      x: mx + cw * 0.65, y: 0.64, w: cw * 0.35, h: 0.24,
      fontFace: NUM, fontSize: 9.0, bold: true, color: C.mute, align: 'right', margin: 0,
    });
    slide.addShape('line', { x: mx, y: 0.95, w: cw, h: 0, line: { color: C.line, width: 0.6 } });

    const leftW = 6.20;
    const rightX = mx + leftW + 0.42;
    const rightW = cw - leftW - 0.42;
    const mainFs = mainTitle.length > 22 ? 23 : mainTitle.length > 16 ? 27 : 31;

    if (parenMeta) {
      slide.addText(
        [
          { text: `${mainTitle} `, options: { fontFace: TITLE_KR, fontSize: mainFs, bold: true, color: C.ink, breakLine: true } },
          { text: parenMeta, options: { fontFace: KR, fontSize: Math.max(15, mainFs - 8), bold: true, color: C.brass } },
        ] as any,
        { x: mx, y: 1.48, w: leftW, h: 1.48, margin: 0, valign: 'top', shrinkText: true, lineSpacingMultiple: 1.24 },
      );
    } else {
      slide.addText(mainTitle, {
        x: mx, y: 1.48, w: leftW, h: 1.20,
        fontFace: TITLE_KR, fontSize: mainFs, bold: true, color: C.ink, margin: 0, shrinkText: true, lineSpacingMultiple: 1.20,
      });
    }

    if (summaryItems.length > 0) {
      let sy = 3.55;
      const ledgerW = Number((leftW * 0.92).toFixed(2));
      summaryItems.forEach((it) => {
        const valText = String(it.value || '');
        const valFs = valText.length > 26 ? 10.5 : valText.length > 20 ? 11.5 : 12.5;
        slide.addShape('line', { x: mx, y: sy, w: ledgerW, h: 0, line: { color: C.line, width: 0.55 } });
        slide.addText(it.label, {
          x: mx, y: sy + 0.06, w: ledgerW * 0.34, h: 0.34,
          fontFace: KR, fontSize: 10.0, bold: true, color: C.mute, valign: 'middle', margin: 0,
        });
        slide.addText(valText, {
          x: mx + ledgerW * 0.34, y: sy + 0.06, w: ledgerW * 0.66, h: 0.34,
          fontFace: KR, fontSize: valFs, bold: true, color: C.ink, align: 'right', valign: 'middle', margin: 0, shrinkText: true,
        });
        sy += 0.46;
      });
    }

    slide.addText(primaryBrand, {
      x: mx, y: 5.58, w: leftW, h: 0.34,
      fontFace: TITLE_KR, fontSize: 14.5, bold: true, color: C.ink, margin: 0,
    });
    if (hasSecondaryBlock) {
      slide.addText(formatSecondaryBlock('  ·  '), {
        x: mx, y: 5.94, w: leftW, h: 0.48,
        fontFace: KR, fontSize: 9.5, color: C.mute, margin: 0, shrinkText: true, lineSpacingMultiple: 1.24,
      });
    }

    if (!placeCoverPhoto(slide, { x: rightX, y: 1.24, w: rightW, h: 5.20 }, C.tint)) {
      slide.addShape('rect', {
        x: rightX, y: 1.24, w: rightW, h: 5.20,
        fill: { color: C.tint }, line: { color: C.line, width: 0.7 },
      });
      slide.addShape('rect', {
        x: rightX + 0.32, y: 1.56, w: rightW - 0.64, h: 4.56,
        line: { color: C.brass, width: 0.8 },
      });
    }
    if (input.watermarkText) L.watermark(slide, input.watermarkText, false);
    L.foot(slide, input.slideNum, input.docno, false);
    return slide;
  }

  // ④ 소버린 다크 프라이빗: 딥 옵시디언(#0B1120) 벤토 시네마틱 표지
  if (editionId === 'sovereign_dark_prestige') {
    const slide = L.light(input.pres);
    slide.addShape('rect', { x: 0, y: 0, w: W, h: 0.05, fill: { color: C.brass } });
    const leftW = coverImg ? 7.30 : cw;

    slide.addShape('roundRect', {
      x: mx, y: 0.72, w: 2.85, h: 0.30, rectRadius: 0.06,
      fill: { color: CD.accentBg || '262012' }, line: { color: C.brass, width: 0.7 },
    });
    slide.addText('PRIVATE INVESTMENT BRIEF', {
      x: mx, y: 0.72, w: 2.85, h: 0.30,
      fontFace: NUM, fontSize: 8.8, bold: true, color: C.brass, charSpacing: 1.6, align: 'center', valign: 'middle', margin: 0,
    });

    const mainFs = mainTitle.length > 22 ? 24 : mainTitle.length > 16 ? 28 : 32;
    slide.addText(mainTitle, {
      x: mx, y: 1.45, w: leftW, h: 1.35,
      fontFace: TITLE_KR, fontSize: mainFs, bold: true, color: 'F8FAFC', margin: 0, shrinkText: true, lineSpacingMultiple: 1.15,
    });
    if (parenMeta) {
      slide.addText(parenMeta, {
        x: mx, y: 2.82, w: leftW, h: 0.36,
        fontFace: KR, fontSize: 15, bold: true, color: C.brass, margin: 0,
      });
    }

    if (summaryItems.length > 0) {
      const tileGap = 0.16;
      const tileW = (leftW - tileGap * (summaryItems.length - 1)) / summaryItems.length;
      summaryItems.forEach((it, idx) => {
        const tx = mx + idx * (tileW + tileGap);
        slide.addShape('roundRect', {
          x: tx, y: 3.55, w: tileW, h: 1.18, rectRadius: 0.07,
          fill: { color: edSpec.surfaceHex }, line: { color: C.line, width: 0.75 },
        });
        slide.addText(it.label, {
          x: tx + 0.14, y: 3.70, w: tileW - 0.28, h: 0.24,
          fontFace: KR, fontSize: 9.2, bold: true, color: C.mute, margin: 0, shrinkText: true,
        });
        slide.addText(it.value, {
          x: tx + 0.14, y: 4.04, w: tileW - 0.28, h: 0.46,
          fontFace: KR, fontSize: 14.5, bold: true, color: idx === 0 ? C.brass : 'F8FAFC', margin: 0, shrinkText: true,
        });
      });
    }

    slide.addShape('line', { x: mx, y: 5.42, w: leftW, h: 0, line: { color: C.line, width: 0.65 } });
    slide.addText(primaryBrand, {
      x: mx, y: 5.56, w: leftW, h: 0.36,
      fontFace: KR, fontSize: 15, bold: true, color: 'F8FAFC', margin: 0,
    });
    if (hasSecondaryBlock) {
      slide.addText(formatSecondaryBlock('  |  '), {
        x: mx, y: 5.96, w: leftW, h: 0.50,
        fontFace: KR, fontSize: 9.8, color: C.mute, margin: 0, shrinkText: true, lineSpacingMultiple: 1.24,
      });
    }

    if (coverImg) {
      const pSlot = { x: 8.32, y: 0.72, w: 4.38, h: 5.75 };
      slide.addShape('roundRect', {
        x: pSlot.x - 0.06, y: pSlot.y - 0.06, w: pSlot.w + 0.12, h: pSlot.h + 0.12,
        rectRadius: 0.08, fill: { color: edSpec.surfaceHex }, line: { color: C.brass, width: 0.85 },
      });
      placeCoverPhoto(slide, pSlot);
    }
    if (input.watermarkText) L.watermark(slide, input.watermarkText, true);
    L.foot(slide, input.slideNum, input.docno, false);
    return slide;
  }

  // ⑤ 투자심의 팩트시트: 스틸 네이비 상단 배너 + 우측 IC Deal Ticket 요약 원장 표지
  if (editionId === 'deal_sheet_compact') {
    const slide = L.light(input.pres);
    slide.addShape('rect', { x: 0, y: 0, w: W, h: 1.08, fill: { color: C.ink } });
    slide.addShape('rect', { x: 0, y: 1.08, w: W, h: 0.05, fill: { color: C.brass } });
    slide.addText('DEAL FACT SHEET  ·  매각 요약서', {
      x: mx, y: 0.28, w: cw * 0.72, h: 0.24,
      fontFace: KR, fontSize: 10.0, bold: true, color: 'E0F2FE', charSpacing: 1.2, margin: 0,
    });
    slide.addText(input.docno || '', {
      x: mx + cw * 0.72, y: 0.28, w: cw * 0.28, h: 0.24,
      fontFace: NUM, fontSize: 9.5, bold: true, color: 'CBD5E1', align: 'right', margin: 0,
    });
    slide.addText(primaryBrand, {
      x: mx, y: 0.56, w: cw, h: 0.32,
      fontFace: KR, fontSize: 11.5, bold: true, color: 'FFFFFF', margin: 0,
    });

    const leftW = 7.10;
    const rightX = mx + leftW + 0.36;
    const rightW = cw - leftW - 0.36;
    const mainFs = mainTitle.length > 22 ? 22 : mainTitle.length > 16 ? 26 : 29;

    slide.addText('TARGET ASSET MEMORANDUM', {
      x: mx, y: 1.34, w: leftW, h: 0.22,
      fontFace: NUM, fontSize: 9.0, bold: true, color: C.brass, charSpacing: 1.6, margin: 0,
    });
    slide.addText(mainTitle, {
      x: mx, y: 1.60, w: leftW, h: 0.94,
      fontFace: TITLE_KR, fontSize: mainFs, bold: true, color: C.ink, margin: 0, shrinkText: true, lineSpacingMultiple: 1.15,
    });
    if (parenMeta) {
      slide.addText(parenMeta, {
        x: mx, y: 2.58, w: leftW, h: 0.34,
        fontFace: KR, fontSize: 14.0, bold: true, color: C.brass, margin: 0,
      });
    }

    if (summaryItems.length > 0) {
      const tblRows = [
        [
          { text: '핵심 항목', options: { fill: { color: C.ink }, color: 'FFFFFF', bold: true, fontSize: 9.8, fontFace: KR, margin: [4, 8, 4, 8] } },
          { text: '기준 수치', options: { fill: { color: C.ink }, color: 'FFFFFF', bold: true, fontSize: 9.8, fontFace: KR, align: 'right', margin: [4, 8, 4, 8] } },
        ],
        ...summaryItems.map((it, idx) => [
          {
            text: it.label,
            options: {
              fill: { color: idx % 2 === 0 ? 'FFFFFF' : 'F1F5F9' },
              color: C.slate, bold: true, fontSize: 10.0, fontFace: KR,
              border: { type: 'solid', color: C.line, pt: 0.5 }, margin: [4, 8, 4, 8],
            },
          },
          {
            text: it.value,
            options: {
              fill: { color: idx % 2 === 0 ? 'FFFFFF' : 'F1F5F9' },
              color: idx === 0 ? C.brass : C.ink, bold: true, fontSize: 11.5, fontFace: KR, align: 'right',
              border: { type: 'solid', color: C.line, pt: 0.5 }, margin: [4, 8, 4, 8],
            },
          },
        ]),
      ];
      slide.addTable(tblRows as any, {
        x: mx, y: 3.16, w: leftW, colW: [2.50, leftW - 2.50], rowH: 0.38,
      });
    }

    if (hasSecondaryBlock) {
      slide.addText(formatSecondaryBlock('  |  '), {
        x: mx, y: 5.86, w: leftW, h: 0.50,
        fontFace: KR, fontSize: 9.5, color: C.mute, margin: 0, shrinkText: true, lineSpacingMultiple: 1.24,
      });
    }

    if (!placeCoverPhoto(slide, { x: rightX, y: 1.56, w: rightW, h: 4.78 }, C.tint)) {
      slide.addShape('rect', {
        x: rightX, y: 1.56, w: rightW, h: 4.78,
        fill: { color: C.tint }, line: { color: C.line, width: 0.7 },
      });
      slide.addText('ASSET SNAPSHOT\n건축물대장 · 토지공부 기준', {
        x: rightX, y: 1.56, w: rightW, h: 4.78,
        fontFace: KR, fontSize: 10.5, bold: true, color: C.mute, align: 'center', valign: 'middle', margin: 0,
      });
    }
    if (input.watermarkText) L.watermark(slide, input.watermarkText, false);
    L.foot(slide, input.slideNum, input.docno, false);
    return slide;
  }

  return null;
}

export async function buildA01Cover(input: ArchetypeInput): Promise<ArchetypeOutput> {
  const warnings: string[] = [];
  if (isBasicCoverMode(input) && L.getEditionId() !== 'institutional_standard') {
    const editionCoverSlide = await renderEditionBasicCover(input, warnings);
    if (editionCoverSlide) {
      if (input.data?.logoUrl) {
        try {
          const logo = await optimizeImageForPptx(input.data.logoUrl as string, 200, 90);
          if (logo) {
            editionCoverSlide.addImage({
              data: logo.base64,
              x: L.getMarginX(), y: 0.32,
              w: 1.15, h: 0.36,
              sizing: { type: 'contain', w: 1.15, h: 0.36 },
            });
          }
        } catch {
          warnings.push('로고 이미지 로딩 실패');
        }
      }
      return { slide: editionCoverSlide, warnings };
    }
  }

  const slide = L.dark(input.pres);
  if (THEME_META.presetId === 'credeal_basic') {
    slide.background = { fill: CD.card || '0A1620' };
  }
  const style = THEME_META.coverStyle;

  // ── Step 1: Cover image attempt (determines fallback need) ──
  let imgAdded = false;
  // VIM-M06: Basic IM 조건부 하이브리드 건축 표지 — 유효 외관 실물 사진이 있으면 우측 건축 프레임에 정제 배치, 없으면 건축 기하학 폴백
  const isBasicPreset = isBasicCoverMode(input);

  if (isBasicPreset && input.data?.coverImageUrl) {
    try {
      const img = await optimizeImageForPptx(String(input.data.coverImageUrl), 1800, 88, 1200);
      if (img && !isNonPhotoGraphic(img)) {
        // 우측 건축 프레임 배경 패널 (3대 포스처 V4a·V4b·V4c 동일 기하 규격)
        slide.addShape('rect', {
          x: 8.32, y: 0, w: W - 8.32, h: 7.5,
          fill: { color: C.ink || '132A3A' },
        });
        slide.addShape('line', {
          x: 8.32, y: 0.44, w: 0, h: 6.62,
          line: { color: C.brass, width: 0.9 },
        });
        const frameX = 8.58;
        const frameY = 0.64;
        const frameW = 4.14;
        const frameH = 5.90;
        slide.addShape('rect', {
          x: frameX, y: frameY, w: frameW, h: frameH,
          fill: { color: '081119' },
          line: { color: C.brass, width: 0.85 },
        });

        const photoSlot = { x: frameX + 0.09, y: frameY + 0.09, w: frameW - 0.18, h: frameH - 0.48 };
        const cropped = await cropBase64ImageToSlot(img.base64, photoSlot.w, photoSlot.h, false);
        slide.addImage({
          data: cropped.data,
          x: photoSlot.x,
          y: photoSlot.y,
          w: photoSlot.w,
          h: photoSlot.h,
        });
        const rawCap = sanitizeCoverPhotoBadgeCaption(input.data?.coverPhotoCaption);
        const capLabel =
          rawCap && rawCap !== '건물 외관'
            ? `${rawCap}  |  PROPERTY EXTERIOR`
            : '대상 자산 외관 전경  |  PROPERTY EXTERIOR';
        slide.addText(capLabel, {
          x: frameX + 0.14, y: frameY + frameH - 0.35, w: frameW - 0.28, h: 0.28,
          fontFace: KR, fontSize: 9.4, bold: true, color: CD.body || 'E2E8F0',
          valign: 'middle', align: 'left', shrinkText: true, margin: 0,
        });
        imgAdded = true;
      }
    } catch {
      warnings.push('Basic 표지 외관 사진 최적화 실패, 건축 기하학 그래픽 폴백 사용');
    }
  }
  if (
    isBasicPreset &&
    !imgAdded &&
    input.data?.cadastralImage &&
    (input.data?.posture === 'development' || input.data?.posture === 'trading')
  ) {
    try {
      const cadSrc = String(input.data.cadastralImage);
      const isInlinePng = /^data:image\/png;base64,/i.test(cadSrc);
      const cadOpt = isInlinePng ? null : await optimizeImageForPptx(cadSrc, 1400, 90);
      let cadData = isInlinePng
        ? cadSrc.replace(/^data:/, '')
        : cadOpt?.base64;
      let cadWidth = cadOpt?.width;
      let cadHeight = cadOpt?.height;
      if (isInlinePng) {
        const rawB64 = cadSrc.replace(/^data:image\/png;base64,/i, '');
        const pngBuf = Buffer.from(rawB64, 'base64');
        if (pngBuf.length >= 24 && pngBuf[0] === 0x89 && pngBuf[1] === 0x50 && pngBuf[2] === 0x4e && pngBuf[3] === 0x47) {
          cadWidth = pngBuf.readUInt32BE(16);
          cadHeight = pngBuf.readUInt32BE(16 + 4);
        }
        try {
          const sharpMod = (await import('sharp')).default;
          const tonedBuf = await sharpMod(pngBuf)
            .modulate({ saturation: 0.72, brightness: 0.98 })
            .png()
            .toBuffer();
          cadData = `image/png;base64,${tonedBuf.toString('base64')}`;
        } catch {
          // keep original inline PNG buffer if sharp unavailable
        }
      }
      if (cadData) {
        slide.addShape('rect', {
          x: 8.32, y: 0, w: W - 8.32, h: 7.5,
          fill: { color: C.ink || '132A3A' },
        });
        slide.addShape('line', {
          x: 8.32, y: 0.44, w: 0, h: 6.62,
          line: { color: C.brass, width: 0.9 },
        });
        // V4a·V4b와 100% 동일한 외곽 프레임 규격(8.58, 0.64, 4.14, 5.90) + 상단 4:3 무왜곡 지적도 + 하단 다크 네이비 토지 핵심 제원 패널
        const frameX = 8.58;
        const frameY = 0.64;
        const frameW = 4.14;
        const frameH = 5.90;
        slide.addShape('rect', {
          x: frameX, y: frameY, w: frameW, h: frameH,
          fill: { color: '081119' },
          line: { color: C.brass, width: 0.85 },
        });
        const slotW = frameW - 0.18; // 3.96"
        const slotH = 2.97;          // 4:3 exact aspect lock (3.96 / 2.97 = 1.3333)
        const mapSlot = { x: frameX + 0.09, y: frameY + 0.09, w: slotW, h: slotH };
        addImageFit(slide, cadData, mapSlot, cadWidth || 1120, cadHeight || 840, 'contain');

        const metaTopY = frameY + 0.09 + slotH + 0.14;
        slide.addShape('line', {
          x: frameX + 0.14, y: metaTopY, w: frameW - 0.28, h: 0,
          line: { color: '2E4659', width: 0.75 },
        });
        slide.addText('PARCEL BRIEF  ·  토지 핵심 제원', {
          x: frameX + 0.16, y: metaTopY + 0.10, w: frameW - 0.32, h: 0.22,
          fontFace: KR, fontSize: 9.4, bold: true, color: C.brass, charSpacing: 1.0, margin: 0,
        });

        const ssotCov = (input.data?.ssot_summary || {}) as Record<string, any>;
        const summaryCov: Array<{ label: string; value: string }> = Array.isArray(input.data?.coverSummaryItems)
          ? input.data.coverSummaryItems
          : [];
        const landM2Cov = Number(ssotCov.land_area_sqm ?? 0);
        const landPyExactCov = landM2Cov > 0 ? Math.round((landM2Cov / 3.305785) * 100) / 100 : 0;
        const landPyCov = landPyExactCov > 0 ? Math.round(landPyExactCov) : 0;
        const askManCov = Number(ssotCov.asking_price_manwon ?? input.data?.asking_price_manwon ?? 0);
        const landUnitManCov = landPyExactCov > 0 && askManCov > 0 ? Math.round(askManCov / landPyExactCov) : 0;
        const zoningCov = String(ssotCov.zoning || input.data?.zoning || '').trim();
        const addrCov = String(ssotCov.address || input.data?.address || '')
          .replace(/^서울특별시\s*/, '')
          .trim();

        const parcelMetaRows: Array<[string, string]> = [];
        if (addrCov) parcelMetaRows.push(['대상 소재지', addrCov]);
        if (landM2Cov > 0) {
          parcelMetaRows.push(['대지면적', `${Number(landM2Cov.toFixed(1)).toLocaleString('ko-KR')}㎡ (약 ${landPyCov.toLocaleString('ko-KR')}평)`]);
        }
        if (zoningCov && !/확인\s*필요/.test(zoningCov)) {
          parcelMetaRows.push(['용도지역', zoningCov]);
        }
        if (landUnitManCov > 0) {
          parcelMetaRows.push(['대지 평당가', `${landUnitManCov.toLocaleString('ko-KR')}만 원/평`]);
        }
        for (const item of summaryCov) {
          if (parcelMetaRows.length >= 4) break;
          if (item?.label && item?.value && !parcelMetaRows.some(([k]) => k.includes(item.label))) {
            parcelMetaRows.push([String(item.label), String(item.value)]);
          }
        }

        const rowStart = metaTopY + 0.38;
        const rowPitch = 0.42;
        parcelMetaRows.slice(0, 4).forEach(([mk, mv], idx) => {
          const ry = rowStart + idx * rowPitch;
          slide.addText(mk, {
            x: frameX + 0.16, y: ry, w: 1.18, h: 0.34,
            fontFace: KR, fontSize: 10.0, bold: true, color: '94A3B8', valign: 'middle', margin: 0,
          });
          slide.addText(L.bindKoreanDisplayTokens(mv), {
            x: frameX + 1.36, y: ry, w: frameW - 1.52, h: 0.34,
            fontFace: KR, fontSize: 10.8, bold: true, color: idx === parcelMetaRows.length - 1 ? 'FDE68A' : 'F8FAFC',
            align: 'right', valign: 'middle', shrinkText: true, margin: 0,
          });
        });

        slide.addText('대상 토지 지적·경계 현황  |  CADASTRAL PARCEL MAP', {
          x: frameX + 0.14, y: frameY + frameH - 0.35, w: frameW - 0.28, h: 0.28,
          fontFace: KR, fontSize: 9.4, bold: true, color: CD.body || 'E2E8F0',
          valign: 'middle', align: 'left', shrinkText: true, margin: 0,
        });
        imgAdded = true;
      }
    } catch {
      // keep clean geometric fallback
    }
  } else if (!isBasicPreset) {
    if (input.data?.coverImageUrl) {
      try {
        const img = await optimizeImageForPptx(input.data.coverImageUrl as string, 2400 /* 13.333" × 180dpi */, 85);
        if (img) {
          const coverStyle = input.data?.coverStyle ?? THEME_META.coverStyle;
          if (coverStyle === 'split') {
            slide.addImage({
              data: img.base64,
              x: 8.50, y: 0, w: 4.833, h: 7.5,
              sizing: { type: 'cover', w: 4.833, h: 7.5 },
            });
          } else if (coverStyle === 'hero_dark') {
            slide.addImage({
              data: img.base64,
              x: 0, y: 0, w: 13.333, h: 7.5,
              sizing: { type: 'cover', w: 13.333, h: 7.5 },
            });
          } else {
            slide.addImage({
              data: img.base64,
              x: 8.50, y: 0, w: 4.833, h: 7.5,
              sizing: { type: 'cover', w: 4.833, h: 7.5 },
            });
          }
          imgAdded = true;
          // D31 BL-2: 표지 배경 예외 — cover-fit 허용하되 크로핑률 25% 초과 시 경고
          const cropR = coverCropRatio(img.width, img.height, 4.833, 7.5);
          if (cropR > CROP_WARN_THRESHOLD) {
            warnings.push(`표지 사진 크로핑률 ${(cropR * 100).toFixed(0)}% — 25% 초과 주의`);
          }
        }
      } catch {
        warnings.push('표지 이미지 최적화 실패, 기본 그래픽 폴백 사용');
      }
    }
  }

  // ── Step 2: Fallback decorative graphics (BEFORE text for correct z-order) ──
  if (!imgAdded && (style === 'split' || style === 'institutional_masses')) {
    // Basic 스킨(ink 가 기본 네이비와 다른 경우)만 토큰 사용 — 기본 스킨/Pro 는 기존 값 유지
    const skinned = THEME_META.presetId === 'credeal_basic' && C.ink !== '132A3A';
    // Primary panel — warm dark tone (avoids PptxGenJS transparency color shift)
    slide.addShape('rect', {
      x: 8.50, y: 0, w: 4.833, h: 7.5,
      fill: { color: skinned ? C.ink : '0D2233' },
    });
    // Accent block (upper) — subtle brass tint
    slide.addShape('rect', {
      x: 9.60, y: 0.80, w: 3.20, h: 2.60,
      fill: { color: skinned ? C.ink2 : '1A3A4A' },
    });
    // Accent block (lower) — slightly lighter warm tone
    slide.addShape('rect', {
      x: 8.90, y: 4.00, w: 3.80, h: 2.80,
      fill: { color: skinned ? C.ink3 : '132A3A' },
    });
    // Thin vertical accent line in brass
    slide.addShape('line', {
      x: 9.30, y: 0.40, w: 0, h: 6.70,
      line: { color: C.brass, width: 0.8 },
    });
  }

  if (!imgAdded && style === 'hero_dark') {
    // Full-width warm gradient-like layered panels
    slide.addShape('rect', {
      x: 0, y: 0, w: W, h: 7.5,
      fill: { color: '0A1620' },
    });
    slide.addShape('rect', {
      x: 2.0, y: 1.2, w: 9.333, h: 5.1,
      fill: { color: '0D2233' },
    });
  }

  // ── Step 3: Cover style content (text renders ON TOP of decorations) ──
  switch (style) {
    case 'split':
      coverSplit(slide, input, imgAdded);
      break;
    case 'hero_dark':
      coverHeroDark(slide, input);
      break;
    case 'corporate_card':
      coverCorporateCard(slide, input);
      break;
    case 'obsidian_glow':
      coverObsidianGlow(slide, input);
      break;
    case 'institutional_masses':
    default:
      coverInstitutionalMasses(slide, input, imgAdded);
      break;
  }

  if (input.watermarkText) L.watermark(slide, input.watermarkText, true);
  L.foot(slide, input.slideNum, input.docno, true);

  // ── Step 4: Logo (on top of everything) ──
  if (input.data?.logoUrl) {
    try {
      const logo = await optimizeImageForPptx(input.data.logoUrl as string, 200, 90);
      if (logo) {
        slide.addImage({
          data: logo.base64,
          x: M, y: 0.40,
          w: 1.20, h: 0.40,
          sizing: { type: 'contain', w: 1.20, h: 0.40 },
        });
      }
    } catch {
      warnings.push('로고 이미지 로딩 실패');
    }
  }

  return { slide, warnings };
}
