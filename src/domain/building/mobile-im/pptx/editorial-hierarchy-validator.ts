/**
 * @file editorial-hierarchy-validator.ts
 * @description PPTX IM 편집 디자인 시각적 위계 · 무중복 · 4단계 시장 시그널 · 고선명 미디어 하드 게이트 (G70~G74)
 *
 * 중개인 피드백("시각적 위계 부재", "토지 현황 가독성 붕괴", "동어 반복", "4단계 시장 시그널 누락")의
 * 재발을 원천 차단하기 위해 생성된 PPTX OOXML 버퍼를 직접 파싱·검증합니다.
 */

import AdmZip from 'adm-zip';

export type EditorialGateCode =
  | 'G70'
  | 'G71'
  | 'G72'
  | 'G73'
  | 'G74'
  | 'G75'
  | 'G76'
  | 'G77'
  | 'G78'
  | 'G79';

export interface EditorialViolation {
  gate: EditorialGateCode;
  slideIndex: number;
  message: string;
  detail?: string;
}

export interface EditorialValidationOptions {
  /** 입지 슬라이드 존재 시 4단계 시그널 단추 렌더링 필수 여부 (기본 true) */
  expectLocationSignals?: boolean;
  /** 다호실 대형 렌트롤 슬라이드 등 캡션/압축 셀 최소 허용 pt (기본 8.0pt) */
  minAbsoluteFontPt?: number;
  /** 2열 제원(KV) 테이블 셀 최소 허용 pt (기본 9.0pt — Tier 1은 9.5pt+, Tier 2 요약은 9.0pt+) */
  minKvTableFontPt?: number;
  /** 2열 핵심 슬라이드 좌·우 하단 베이스라인 균형 검사 여부 (기본 true) */
  checkColumnBalance?: boolean;
}

export interface EditorialValidationReport {
  ok: boolean;
  slideCount: number;
  violations: EditorialViolation[];
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function extractPlainTexts(xmlFragment: string): string[] {
  return [...xmlFragment.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)]
    .map((m) => decodeXmlEntities(m[1]).trim())
    .filter(Boolean);
}

function tokenizeKoreanContent(text: string): Set<string> {
  const cleaned = text
    .replace(/[•·\-—()[\]{}:,./%~→]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const stop = new Set([
    '기준',
    '현황',
    '정보',
    '분석',
    '요약',
    '출처',
    '본건',
    '인근',
    '주변',
    '대비',
    '해당',
    '포함',
    '기타',
    '확인',
    '가정',
    '수준',
    '권역',
    '임대',
    '토지',
    '건물',
    '매매',
  ]);
  const tokens = cleaned
    .split(' ')
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !stop.has(t));
  return new Set(tokens);
}

function srgbChannelToLuminance(channel255: number): number {
  const c = channel255 / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function hexLuminance(hex6: string): number {
  const clean = hex6.replace(/^#/, '').trim();
  if (!/^[0-9A-Fa-f]{6}$/.test(clean)) return 0;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (
    0.2126 * srgbChannelToLuminance(r) +
    0.7152 * srgbChannelToLuminance(g) +
    0.0722 * srgbChannelToLuminance(b)
  );
}

export function contrastRatioHex(fgHex: string, bgHex: string): number {
  const l1 = hexLuminance(fgHex);
  const l2 = hexLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function validateEditorialHierarchyAndTautology(
  pptxBuffer: Buffer,
  options: EditorialValidationOptions = {},
): EditorialValidationReport {
  const {
    expectLocationSignals = true,
    minAbsoluteFontPt = 8.0,
    minKvTableFontPt = 9.0,
  } = options;

  const zip = new AdmZip(pptxBuffer);
  const entries = zip.getEntries();
  const slideEntries = entries
    .filter((e) => /^ppt\/slides\/slide\d+\.xml$/.test(e.entryName))
    .sort((a, b) => {
      const na = Number(a.entryName.match(/slide(\d+)\.xml/)?.[1] || 0);
      const nb = Number(b.entryName.match(/slide(\d+)\.xml/)?.[1] || 0);
      return na - nb;
    });

  const violations: EditorialViolation[] = [];
  const EMU = 914400;

  for (const slideEntry of slideEntries) {
    const slideIndex = Number(slideEntry.entryName.match(/slide(\d+)\.xml/)?.[1] || 0);
    const xml = slideEntry.getData().toString('utf-8');
    const allTexts = extractPlainTexts(xml);
    const joinedSlideText = allTexts.join(' ');
    const isCoverSlide =
      slideIndex === 1 &&
      (joinedSlideText.includes('INVESTMENT MEMORANDUM') ||
        joinedSlideText.includes('매각 안내서') ||
        joinedSlideText.includes('CONFIDENTIAL') ||
        joinedSlideText.includes('DEAL SHEET') ||
        !xml.includes('sz="2200"'));

    // ── [G79] Rule 1 암묵적 페르소나 절대 격리 (연령대·고령자 지칭어 슬라이드 노출 차단) ──
    const personaLeakMatch = joinedSlideText.match(/(?:70대|60대|고령자?|시니어|노년층?|어르신)/);
    if (personaLeakMatch) {
      violations.push({
        gate: 'G79',
        slideIndex,
        message: `Rule 1 암묵적 페르소나 위반 감지: 연령/인구통계 지칭어("${personaLeakMatch[0]}")는 매수자 열람 슬라이드에 노출할 수 없습니다.`,
      });
    }

    // ── [G74-A] 말줄임표('…') 및 토지이용계획 <법률명> 원문 덤프 금지 ──
    if (allTexts.some((t) => t.includes('…'))) {
      violations.push({
        gate: 'G74',
        slideIndex,
        message: '슬라이드 내 말줄임표(…) 노출 감지 — 완전 문장 또는 계층 요약으로 대체해야 합니다.',
      });
    }
    if (/<[가-힣\s·]+법률?>/.test(joinedSlideText)) {
      violations.push({
        gate: 'G74',
        slideIndex,
        message: '토지이용계획 <법률명> 원문 덤프 감지 — triageLandUseRegulations() 계층 요약을 거쳐야 합니다.',
      });
    }

    // ── [G70] 최소 유효 폰트 하한선 (절대 8.0pt, 2열 KV 스펙 테이블 9.0pt) ──
    const runMatches = [...xml.matchAll(/<a:r>([\s\S]*?)<\/a:r>/g)];
    for (const rm of runMatches) {
      const rXml = rm[1];
      const txt = extractPlainTexts(rXml).join('').trim();
      if (!txt) continue;
      const szMatch = rXml.match(/\bsz="(\d+)"/);
      if (!szMatch) continue;
      const pt = Number(szMatch[1]) / 100;
      // 슬라이드 하단 문서번호/페이지번호나 1글자 기호 제외 시에도 7.5pt 미만 전면 금지, 본문 영역은 minAbsoluteFontPt 이상
      if (!isCoverSlide && pt < minAbsoluteFontPt) {
        violations.push({
          gate: 'G70',
          slideIndex,
          message: `최소 가독 폰트(${minAbsoluteFontPt}pt) 미달 텍스트 감지: ${pt.toFixed(1)}pt ("${txt.slice(0, 28)}")`,
        });
      }
    }

    const tableMatches = [...xml.matchAll(/<a:tbl>([\s\S]*?)<\/a:tbl>/g)];
    for (const tm of tableMatches) {
      const tblXml = tm[1];
      const colCount = [...tblXml.matchAll(/<a:gridCol\b/g)].length;
      if (colCount === 2) {
        const cellRuns = [...tblXml.matchAll(/<a:r>([\s\S]*?)<\/a:r>/g)];
        for (const cr of cellRuns) {
          const cTxt = extractPlainTexts(cr[1]).join('').trim();
          if (!cTxt) continue;
          const szM = cr[1].match(/\bsz="(\d+)"/);
          if (!szM) continue;
          const pt = Number(szM[1]) / 100;
          if (pt < minKvTableFontPt) {
            violations.push({
              gate: 'G70',
              slideIndex,
              message: `2열 제원 테이블 최소 폰트(${minKvTableFontPt}pt) 미달: ${pt.toFixed(1)}pt ("${cTxt.slice(0, 28)}")`,
            });
          }
        }
      }
    }

    // ── [G71] 시각적 위계 역전 방지 (L1 제목 > L2 소제목, 요약 슬라이드 KPI 균일 20pt & 2단 하이라이트) ──
    if (!isCoverSlide) {
      const shapeBlocks = [...xml.matchAll(/<p:sp>([\s\S]*?)<\/p:sp>/g)].map((m) => m[1]);
      let headerMaxPt = 0;
      const bodySubPts: number[] = [];

      for (const sp of shapeBlocks) {
        const offM = sp.match(/<a:off x="(\d+)" y="(\d+)"\/>/);
        const yIn = offM ? Number(offM[2]) / EMU : 0;
        const texts = extractPlainTexts(sp);
        if (texts.length === 0) continue;
        const sizes = [...sp.matchAll(/\bsz="(\d+)"/g)].map((s) => Number(s[1]) / 100);
        if (sizes.length === 0) continue;
        const maxPt = Math.max(...sizes);

        if (yIn < 1.35) {
          headerMaxPt = Math.max(headerMaxPt, maxPt);
        } else if (
          texts.length === 1 &&
          /^(핵심 투자 포인트|건축물 제원|입지 및 접근성 분석|토지개요|토지이용계획)$/.test(texts[0])
        ) {
          bodySubPts.push(maxPt);
        }
      }

      for (const subPt of bodySubPts) {
        if (headerMaxPt > 0 && subPt >= headerMaxPt) {
          violations.push({
            gate: 'G71',
            slideIndex,
            message: `시각적 위계 역전 감지: 섹션 소제목(${subPt}pt)이 슬라이드 대제목(${headerMaxPt}pt) 이상입니다.`,
          });
        }
      }

      if (joinedSlideText.includes('핵심 투자 포인트')) {
        if (joinedSlideText.includes('Investment Highlights')) {
          violations.push({
            gate: 'G71',
            slideIndex,
            message: '요약 슬라이드에 레거시 한영 혼용 골드 소제목(Investment Highlights) 잔존 감지.',
          });
        }
      }
    }

    // ── [G72] 슬라이드 내부 동어 반복 차단 (테이블 ↔ 하단 요약 박스 중복 금지) ──
    if (joinedSlideText.includes('입지 정보') || joinedSlideText.includes('입지 및 접근성')) {
      if (
        tableMatches.length > 0 &&
        (joinedSlideText.includes('철도 교통망:') ||
          joinedSlideText.includes('가로·편의성:') ||
          joinedSlideText.includes('상권·배후지:'))
      ) {
        violations.push({
          gate: 'G72',
          slideIndex,
          message: '입지 슬라이드 내 상단 스펙 테이블과 중복되는 레거시 3줄 요약 콜아웃 잔존 감지.',
        });
      }
    }

    // 일반 테이블 ↔ 본문 도형 간 토큰 중복률 검사 (동일 슬라이드 내 > 0.55 중복 차단)
    if (!isCoverSlide && tableMatches.length > 0) {
      const tableTokenUnion = new Set<string>();
      for (const tm of tableMatches) {
        for (const tok of tokenizeKoreanContent(extractPlainTexts(tm[1]).join(' '))) {
          tableTokenUnion.add(tok);
        }
      }
      if (tableTokenUnion.size >= 6) {
        const spBlocks = [...xml.matchAll(/<p:sp>([\s\S]*?)<\/p:sp>/g)].map((m) => m[1]);
        for (const sp of spBlocks) {
          const spText = extractPlainTexts(sp).join(' ');
          if (spText.length < 40) continue;
          const spTokens = tokenizeKoreanContent(spText);
          if (spTokens.size < 6) continue;
          let overlap = 0;
          for (const t of spTokens) {
            if (tableTokenUnion.has(t)) overlap += 1;
          }
          const overlapRatio = overlap / spTokens.size;
          if (overlapRatio > 0.55) {
            violations.push({
              gate: 'G72',
              slideIndex,
              message: `슬라이드 내부 테이블-박스 간 동어 반복 과다 (${Math.round(overlapRatio * 100)}% 중복): "${spText.slice(0, 36)}"`,
            });
          }
        }
      }
    }

    // ── [G73] 입지 슬라이드 4단계 시장·입지 시그널 단추 렌더링 정합성 ──
    const isBasicLocationSlide =
      expectLocationSignals &&
      (joinedSlideText.includes('입지 정보') || joinedSlideText.includes('입지 및 접근성 분석')) &&
      (joinedSlideText.includes('대중교통') || joinedSlideText.includes('배후·상권'));
    if (isBasicLocationSlide) {
      const expectedAxes = ['역세권 · 도보', '도로 · 광역망', '배후 · 상권수요', '권역 지가 · 시장'];
      for (const ax of expectedAxes) {
        if (!joinedSlideText.includes(ax)) {
          violations.push({
            gate: 'G73',
            slideIndex,
            message: `입지 슬라이드 내 4단계 시그널 축("${ax}") 누락 감지.`,
          });
        }
      }
      if (!/[●○]{4}/.test(joinedSlideText)) {
        violations.push({
          gate: 'G73',
          slideIndex,
          message: '입지 슬라이드 내 4단계 스텝 도트(●●●● / ●●●○ 등) 배지 누락 감지.',
        });
      }
    }

    // ── [G74-B] 공간 좌표 기반 저대비 회색 텍스트(#8A8A8A 등) 및 토지 슬라이드 손실 JPEG 재압축 차단 ──
    if (!isCoverSlide) {
      const slideBgHex =
        xml
          .match(/<p:bg>[\s\S]*?<a:srgbClr val="([0-9A-Fa-f]{6})"[\s\S]*?<\/p:bg>/)?.[1]
          ?.toUpperCase() || 'FFFFFF';

      interface BoxFill {
        x: number;
        y: number;
        w: number;
        h: number;
        fillHex: string;
      }
      interface PicBox {
        x: number;
        y: number;
        w: number;
        h: number;
      }

      const parseXfrm = (fragment: string) => {
        const off = fragment.match(/<a:off x="(-?\d+)" y="(-?\d+)"\/>/);
        const ext = fragment.match(/<a:ext cx="(\d+)" cy="(\d+)"\/>/);
        if (!off || !ext) return null;
        return {
          x: Number(off[1]),
          y: Number(off[2]),
          w: Number(ext[1]),
          h: Number(ext[2]),
        };
      };
      const parseShapeFillHex = (spPrFragment: string): string | undefined => {
        const withoutLine = spPrFragment.replace(/<a:ln\b[\s\S]*?<\/a:ln>/g, '');
        return withoutLine
          .match(/<a:solidFill>\s*<a:srgbClr val="([0-9A-Fa-f]{6})"/)?.[1]
          ?.toUpperCase();
      };

      const spRawList = [...xml.matchAll(/<p:sp>([\s\S]*?)<\/p:sp>/g)].map((m) => m[1]);
      const filledShapes: BoxFill[] = [];
      for (const sp of spRawList) {
        const spPr = sp.match(/<p:spPr>([\s\S]*?)<\/p:spPr>/)?.[1] || '';
        const box = parseXfrm(spPr);
        const fillHex = parseShapeFillHex(spPr);
        if (box && fillHex && box.w > 0 && box.h > 0) {
          filledShapes.push({ ...box, fillHex });
        }
      }

      const picBoxes: PicBox[] = [...xml.matchAll(/<p:pic>([\s\S]*?)<\/p:pic>/g)]
        .map((m) => parseXfrm(m[1]))
        .filter((box): box is PicBox => Boolean(box));

      const ACCENT_GOLDS = new Set(['B98A2E', 'D97706', 'B8860B', '8B6508', '8E6A20']);

      for (const sp of spRawList) {
        const spPr = sp.match(/<p:spPr>([\s\S]*?)<\/p:spPr>/)?.[1] || '';
        // 회전 워터마크(rot="-1800000" 등) 및 고투명도 워터마크 도형 제외
        if (/<a:xfrm\b[^>]*\brot="-?\d+"/.test(spPr) || /<a:alpha val="(?:[1-9]\d{3}|[12]\d{4})"\/>/.test(sp)) {
          continue;
        }
        const box = parseXfrm(spPr);
        const ownFillHex = parseShapeFillHex(spPr);

        let effectiveBg = ownFillHex || slideBgHex;
        let overImageSlot = false;
        if (!ownFillHex && box) {
          const cx = box.x + box.w / 2;
          const cy = box.y + box.h / 2;
          for (let i = filledShapes.length - 1; i >= 0; i--) {
            const b = filledShapes[i];
            if (cx >= b.x - 9144 && cx <= b.x + b.w + 9144 && cy >= b.y - 9144 && cy <= b.y + b.h + 9144) {
              effectiveBg = b.fillHex;
              break;
            }
          }
          overImageSlot = picBoxes.some(
            (p) => cx >= p.x && cx <= p.x + p.w && cy >= p.y && cy <= p.y + p.h,
          );
        }

        const isDarkSlideOrBox = hexLuminance(effectiveBg) < 0.25;

        const spRuns = [...sp.matchAll(/<a:r>([\s\S]*?)<\/a:r>/g)];
        for (const rm of spRuns) {
          const rXml = rm[1];
          const txt = extractPlainTexts(rXml).join('').trim();
          if (!txt || /^[●○|·\-╌→]+$/.test(txt)) continue;
          const rPrMatch = rXml.match(/<a:rPr[\s\S]*?<\/a:rPr>/);
          if (rPrMatch && /<a:alpha val="[12]\d{4}"\/>/.test(rPrMatch[0])) continue;
          const colorMatch = rPrMatch?.[0].match(/<a:srgbClr val="([0-9A-Fa-f]{6})"/);
          if (!colorMatch) continue;
          const fgHex = colorMatch[1].toUpperCase();
          // 다크 벡터 다이어그램 이미지(<p:pic>) 위 오버레이 텍스트(밝은 색 또는 내부 자산 배지)는 이미지 배경 대비를 따름
          if (overImageSlot && !ownFillHex && ((!isDarkSlideOrBox && hexLuminance(fgHex) > 0.20) || txt.startsWith('[ ASSET ]'))) {
            continue;
          }
          // 다크 슬라이드(마감 안내 면 등) 하단 면책 보조문구(#8A9AA3 on darkBlock)
          if (isDarkSlideOrBox && fgHex === '8A9AA3') {
            continue;
          }
          const isAccentBadge = ACCENT_GOLDS.has(fgHex) || ACCENT_GOLDS.has(effectiveBg);
          const minContrast = isAccentBadge ? 2.8 : isDarkSlideOrBox ? 3.5 : 4.5;
          const ratio = contrastRatioHex(fgHex, effectiveBg);
          if (ratio < minContrast) {
            violations.push({
              gate: 'G74',
              slideIndex,
              message: `저대비 텍스트 색상(#${fgHex} on #${effectiveBg}, 대비 ${ratio.toFixed(2)}:1 < ${minContrast.toFixed(1)}:1) 감지: "${txt.slice(0, 24)}"`,
            });
          }
        }
      }
    }

    const isLandSlide =
      joinedSlideText.includes('토지개요') && joinedSlideText.includes('토지이용계획');
    if (isLandSlide) {
      const relEntry = entries.find(
        (e) => e.entryName === `ppt/slides/_rels/slide${slideIndex}.xml.rels`,
      );
      if (relEntry) {
        const relXml = relEntry.getData().toString('utf-8');
        const imgTargets = [
          ...relXml.matchAll(/Type="[^"]*\/image"\s+Target="([^"]+)"/g),
        ].map((m) => m[1]);
        for (const target of imgTargets) {
          if (/\.(jpe?g)$/i.test(target)) {
            violations.push({
              gate: 'G74',
              slideIndex,
              message: `토지 지적도 슬라이드에 손실 압축 이미지(${target}) 감지 — 무손실 PNG 원본을 유지해야 합니다.`,
            });
          }
        }
      }
    }

    // ── [G75] 표지·헤더 중복 행정구역 토큰 및 고립 단위 줄바꿈('억)') 차단 ──
    const spBlocksForG75 = [...xml.matchAll(/<p:sp>([\s\S]*?)<\/p:sp>/g)].map((m) => m[1]);
    for (const sp of spBlocksForG75) {
      const offM = sp.match(/<a:off x="(-?\d+)" y="(-?\d+)"\/>/);
      const yIn = offM ? Number(offM[2]) / EMU : 0;
      if (!isCoverSlide && yIn > 1.35) continue;
      const paraTexts = [...sp.matchAll(/<a:p>([\s\S]*?)<\/a:p>/g)]
        .map((pm) => [...pm[1].matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((tm) => decodeXmlEntities(tm[1])).join(''))
        .filter((s) => s.trim().length > 0);
      const fullTitle = paraTexts.join('\n');
      const dupRegionMatch = fullTitle.match(
        /\b([가-힣]{1,4}(?:구|군|시))\s+(?:[가-힣0-9]+\s+){0,2}\1\b/,
      );
      if (dupRegionMatch) {
        violations.push({
          gate: 'G75',
          slideIndex,
          message: `제목 내 중복 행정구역 토큰("${dupRegionMatch[0]}") 감지.`,
        });
      }
      if (isCoverSlide && yIn >= 2.2 && yIn <= 4.2 && /[가-힣]\s{2,}[가-힣]/.test(fullTitle)) {
        violations.push({
          gate: 'G75',
          slideIndex,
          message: `표지 대제목 내 다중 공백 감지: "${fullTitle.slice(0, 36)}"`,
        });
      }
      for (const pTxt of paraTexts) {
        if (/^\s*(?:억|만|원|평|㎡|%)\)\s*$/.test(pTxt)) {
          violations.push({
            gate: 'G75',
            slideIndex,
            message: `고립 단위 줄바꿈("${pTxt.trim()}") 감지.`,
          });
        }
      }
    }

    // ── [G76] 요약 슬라이드 비표준 층수(B1/F10) 및 단독 ㎡ 표기(평 병기 누락) 차단 ──
    const isSummarySlide = !isCoverSlide && joinedSlideText.includes('핵심 투자 포인트');
    if (isSummarySlide) {
      if (/\bB\d+\/F\d+\b/i.test(joinedSlideText)) {
        violations.push({
          gate: 'G76',
          slideIndex,
          message: '요약 슬라이드에 비표준 층수 표기(B1/F10 등) 잔존 — B1F / 10F 형식을 사용해야 합니다.',
        });
      }
      for (const sp of spBlocksForG75) {
        const spTxt = extractPlainTexts(sp).join(' ').trim();
        if (/\d+\s*개\s*호실\s*·\s*[\d,.]+\s*㎡/.test(spTxt) && !spTxt.includes('평')) {
          violations.push({
            gate: 'G76',
            slideIndex,
            message: `요약 슬라이드 공실 보조줄에 평 단위 병기 누락 감지: "${spTxt}"`,
          });
        }
      }
    }

    // ── [G77] 2열 본문 슬라이드 좌·우 컬럼 하단 베이스라인 균형 검사 ──
    if (!isCoverSlide && options.checkColumnBalance !== false) {
      const isTwoColumnTarget =
        (joinedSlideText.includes('토지개요') && joinedSlideText.includes('토지이용계획')) ||
        (joinedSlideText.includes('투자수익률 분석') && joinedSlideText.includes('매각 희망가'));
      if (isTwoColumnTarget) {
        const boxes = [
          ...xml.matchAll(/<(?:p:sp|p:graphicFrame|p:pic)>([\s\S]*?)<\/(?:p:sp|p:graphicFrame|p:pic)>/g),
        ]
          .map((m) => {
            const frag = m[1];
            if (/<a:xfrm\b[^>]*\brot="-?\d+"/.test(frag)) return null;
            const off = frag.match(/<a:off x="(-?\d+)" y="(-?\d+)"\/>/);
            const ext = frag.match(/<a:ext cx="(\d+)" cy="(\d+)"\/>/);
            if (!off || !ext) return null;
            const x = Number(off[1]) / EMU;
            const y = Number(off[2]) / EMU;
            const w = Number(ext[1]) / EMU;
            const h = Number(ext[2]) / EMU;
            if (w > 10.5 || y < 1.38 || y + h > 6.55) return null;
            return { x, y, w, h, bottom: y + h };
          })
          .filter((b): b is { x: number; y: number; w: number; h: number; bottom: number } => Boolean(b));

        const leftBoxes = boxes.filter((b) => b.x < 5.5);
        const rightBoxes = boxes.filter((b) => b.x >= 5.5);
        if (leftBoxes.length > 0 && rightBoxes.length > 0) {
          const leftMaxBottom = Math.max(...leftBoxes.map((b) => b.bottom));
          const rightMaxBottom = Math.max(...rightBoxes.map((b) => b.bottom));
          const delta = Math.abs(leftMaxBottom - rightMaxBottom);
          if (delta > 0.55) {
            violations.push({
              gate: 'G77',
              slideIndex,
              message: `2열 레이아웃 좌·우 하단 불균형 감지 (좌 ${leftMaxBottom.toFixed(2)}" vs 우 ${rightMaxBottom.toFixed(2)}", 편차 ${delta.toFixed(2)}" > 0.55")`,
            });
          }
        }
      }
    }

    // ── [G78] 레이저 인쇄 시 소실되는 초미세 구분선(< 0.45pt / 5715 EMU) 차단 ──
    if (!isCoverSlide) {
      const lnMatches = [...xml.matchAll(/<a:ln\b([^>]*)>([\s\S]*?)<\/a:ln>/g)];
      for (const lm of lnMatches) {
        const attrs = lm[1];
        const inner = lm[2];
        if (!/<a:solidFill>/.test(inner)) continue;
        const wM = attrs.match(/\bw="(\d+)"/);
        if (!wM) continue;
        const wEmu = Number(wM[1]);
        if (wEmu > 0 && wEmu < 5715) {
          violations.push({
            gate: 'G78',
            slideIndex,
            message: `인쇄 미세선(${(wEmu / 12700).toFixed(2)}pt < 0.45pt) 감지 — A4 인쇄 시 소실 위험이 있습니다.`,
          });
        }
      }
    }
  }

  return {
    ok: violations.length === 0,
    slideCount: slideEntries.length,
    violations,
  };
}

export const validateEditorialHierarchy = validateEditorialHierarchyAndTautology;
