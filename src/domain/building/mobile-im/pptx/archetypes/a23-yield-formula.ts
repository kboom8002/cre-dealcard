import type PptxGenJS from 'pptxgenjs';
import * as L from '../imlib';
import { C, M, CW, KR, NUM, SAFE_BOTTOM } from '../imlib';
import type { ProvenanceKind } from '../imlib';
import { SQM_RATIO, formatPyeong } from '@/lib/utils/area-conversion';
import { fmtFixed } from '@/lib/format/safe-number';
import {
  YIELD_LABELS,
  stabilizedReserveLabel,
  yieldFootnote,
  type YieldSet,
} from '../../yield-set';
import {
  computeLandPriceRateStats,
  getRegionalLandPriceRateSeries,
  type RegionalLandPriceRateSeries,
} from '@/lib/external/rone-api';
import { buildYieldSharedLabels } from '../../viewmodel';
import { computeDisplayedLandPriceMetrics, fmtSignedPct } from '../../land-price-metrics';
import type { VacancySplitVm } from '../../viewmodel/posture-v25/vacancy-split-vm';
import type { HqCostCompareVm } from '../../viewmodel/posture-v25/hq-cost-compare-vm';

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

/** 하단 각주 높이 (8pt 1~2줄) — 콜아웃/밴드는 이 위에서 끝난다 */
const FOOTNOTE_H = 0.24;

/**
 * 연도별 수평 막대 차트 행 높이·막대 두께·세로 시작 좌표 산출.
 * 데이터 연도 수가 적을 때(예: 4개년) 상단에 다닥다닥 몰리지 않도록 가용 영역 내에서 균등 분배한다.
 */
export function computeHorizontalBarLayout(
  count: number,
  barAreaY: number,
  barAreaH: number,
): {
  rowPitch: number;
  visualBarH: number;
  startY: number;
  fontSize: number;
} {
  const safeCount = Math.max(1, count);
  const rowPitch = Math.min(0.46, barAreaH / safeCount);
  const visualBarH = Math.max(0.08, Math.min(0.22, rowPitch * 0.54));
  const totalBarsH = rowPitch * safeCount;
  const startY = barAreaY + Math.max(0, (barAreaH - totalBarsH) / 2);
  const fontSize = safeCount <= 5 ? 9.0 : 8.0;
  return { rowPitch, visualBarH, startY, fontSize };
}

/**
 * X축=연도 세로 막대 차트 렌더러 (네이티브 PPTX 도형+텍스트 — Rule 66 Sharp CJK 금지 준수)
 */
export function renderVerticalLandPriceChart(
  slide: ReturnType<PptxGenJS['addSlide']>,
  params: {
    x: number;
    y: number;
    w: number;
    h: number;
    points: Array<{ year: string | number; value: number; formattedLabel: string; isNegative?: boolean }>;
    title: string;
    sourceText: string;
  },
): void {
  const { x, y, w, h, title, sourceText } = params;
  const isComfort = L.getEditionId() === 'heritage_comfort';
  const pts = params.points.slice(-10);
  const isDense = pts.length > 6;
  const axisSuffixMatch = title.match(/^(.*?)(\s*\(X축=연도\))$/);
  if (axisSuffixMatch) {
    slide.addText(
      [
        { text: axisSuffixMatch[1], options: { fontFace: KR, fontSize: isComfort ? 11.6 : 11.2, bold: true, color: C.ink } },
        { text: axisSuffixMatch[2], options: { fontFace: KR, fontSize: 9.0, bold: false, color: C.mute } },
      ],
      { x, y, w, h: 0.26, valign: 'middle', shrinkText: true, margin: 0 },
    );
  } else {
    slide.addText(title, {
      x, y, w, h: 0.26,
      fontFace: KR, fontSize: isComfort ? 11.6 : 11.2, bold: true, color: C.ink, valign: 'middle', shrinkText: true, margin: 0,
    });
  }

  const footerH = isComfort ? 0.26 : 0.24;
  const xLabelH = 0.25;
  const valLabelH = 0.25;
  const barLabelGap = 0.11;
  const plotTop = y + 0.28 + valLabelH + barLabelGap;
  const plotBottom = y + h - footerH - xLabelH - 0.08;
  const plotH = Math.max(0.68, plotBottom - plotTop);

  // 기준선 (X축)
  slide.addShape('line', {
    x, y: plotBottom, w, h: 0,
    line: { color: C.line, width: 0.8 },
  });

  if (pts.length === 0) return;

  const maxAbs = Math.max(0.5, ...pts.map((p) => Math.abs(p.value)));
  const slotW = w / pts.length;
  const barW = Math.min(0.60, slotW * (isDense ? 0.52 : 0.46));
  const valFontSize = isDense ? 9.0 : isComfort ? 10.8 : 10.4;
  const yrFontSize = isDense ? 9.0 : isComfort ? 10.8 : 10.4;
  const cellPad = isDense ? 0.01 : 0.02;

  pts.forEach((pt, idx) => {
    const slotX = x + idx * slotW;
    const barX = slotX + (slotW - barW) / 2;
    const ratio = Math.max(0.10, Math.abs(pt.value) / maxAbs);
    const barH = Math.max(0.16, plotH * ratio);
    const barY = plotBottom - barH;
    const isLatest = idx === pts.length - 1;
    const barColor = pt.isNegative
      ? '94A3B8'
      : isLatest
        ? (L.isDarkCanvasEdition() ? '60A5FA' : '1E3A5F')
        : '94A3B8';

    slide.addShape('roundRect', {
      x: barX, y: barY, w: barW, h: barH,
      fill: { color: barColor },
      line: { color: barColor, width: 0 },
      rectRadius: 0.03,
    });

    slide.addText(pt.formattedLabel, {
      x: slotX + cellPad, y: Math.max(y + 0.24, barY - valLabelH - barLabelGap), w: Math.max(0.18, slotW - cellPad * 2), h: valLabelH,
      fontFace: NUM, fontSize: valFontSize, bold: true, color: isLatest ? C.ink : C.slate,
      align: 'center', valign: 'bottom', shrinkText: true, margin: 0,
    });

    slide.addText(String(pt.year), {
      x: slotX + cellPad, y: plotBottom + 0.03, w: Math.max(0.18, slotW - cellPad * 2), h: xLabelH,
      fontFace: NUM, fontSize: yrFontSize, bold: isLatest, color: isLatest ? C.ink : C.mute,
      align: 'center', valign: 'top', shrinkText: true, margin: 0,
    });
  });

  slide.addText(sourceText, {
    x, y: y + h - footerH, w, h: footerH,
    fontSize: isComfort ? 10.0 : 9.4, color: C.mute, fontFace: KR, valign: 'middle', shrinkText: true, margin: 0,
  });
}

/**
 * A23 — 투자수익률 분석 슬라이드 (Basic IM v2.2 — Round 2)
 *
 *  - Cap Rate (NOI 기준), 공시지가 비교, 단순 합산 기대수익률 완전 배제
 *  - 좌측 패널: 기대수익률(추정수익률) (공실 100% 매물 포함) / 현행 임대수익률 + 핵심 재무 지표
 *  - 우측 패널: 대지 평당 매매가 · R-ONE 지가상승률 KPI + 최근 5개년 X축=연도 세로 막대 차트
 */
export function buildA23YieldFormula(input: ArchetypeInput): ArchetypeOutput {
  const slide = L.light(input.pres);
  const warnings: string[] = [];

  L.head(slide, input.slideNum, input.data.kicker || 'YIELD', input.data.title || '투자수익률 분석');

  const d = input.data;
  const v25VacSplit = d.v25VacancySplit as VacancySplitVm | undefined;
  const v25HqCompare = d.v25HqCostCompare as HqCostCompareVm | undefined;
  const edSpecEarly = L.getEditionSpec();
  const isDarkEarly = edSpecEarly.isDarkCanvas;
  const mxEarly = L.getMarginX();
  const cwEarly = L.getContentW();
  if (v25VacSplit) {
    const cardBg = isDarkEarly ? (edSpecEarly.surfaceHex || '141D2E') : (edSpecEarly.surfaceHex || C.bg || 'FFFFFF');
    const softBg = isDarkEarly ? '18243E' : C.tint;
    slide.addShape('rect', {
      x: mxEarly, y: 1.48, w: cwEarly, h: 0.72,
      fill: { color: softBg }, line: { color: C.line, width: 0.7 },
    });
    slide.addShape('rect', {
      x: mxEarly, y: 1.48, w: 0.08, h: 0.72, fill: { color: C.brass },
    });
    slide.addText(v25VacSplit.bannerHeadline, {
      x: mxEarly + 0.16, y: 1.54, w: cwEarly - 0.30, h: 0.28,
      fontFace: KR, fontSize: 12.2, bold: true, color: C.ink, margin: 0, shrinkText: true,
    });
    slide.addText(v25VacSplit.bannerDetail, {
      x: mxEarly + 0.16, y: 1.84, w: cwEarly - 0.30, h: 0.26,
      fontFace: KR, fontSize: 9.0, color: C.body, margin: 0, shrinkText: true,
    });

    const halfW = Number(((cwEarly - 0.24) / 2).toFixed(2));
    const cards = [
      { x: mxEarly, c: v25VacSplit.leftCard, borderColor: C.line, topBar: C.slate },
      { x: mxEarly + halfW + 0.24, c: v25VacSplit.rightCard, borderColor: C.brass, topBar: C.brass },
    ];
    cards.forEach(({ x, c, borderColor, topBar }) => {
      slide.addShape('rect', {
        x, y: 2.36, w: halfW, h: 3.88,
        fill: { color: cardBg }, line: { color: borderColor, width: borderColor === C.brass && isDarkEarly ? 1.4 : 0.8 },
      });
      slide.addShape('rect', {
        x, y: 2.36, w: halfW, h: 0.045, fill: { color: topBar },
      });
      slide.addText(c.title, {
        x: x + 0.18, y: 2.48, w: halfW - 0.36, h: 0.28,
        fontFace: KR, fontSize: 11.2, bold: true, color: C.ink, margin: 0,
      });
      slide.addText(c.heroLabel, {
        x: x + 0.18, y: 2.82, w: halfW - 0.36, h: 0.22,
        fontFace: KR, fontSize: 8.8, color: C.mute, margin: 0,
      });
      slide.addText(c.heroValue, {
        x: x + 0.18, y: 3.06, w: halfW - 0.36, h: 0.36,
        fontFace: /[가-힣㎡]/.test(c.heroValue) ? KR : NUM, fontSize: 16.0, bold: true,
        color: c.mode === 'numeric' ? (isDarkEarly ? 'FBBF24' : C.brassD || C.brass) : C.ink,
        margin: 0, shrinkText: true,
      });
      c.rows.slice(0, 4).forEach((r, ri) => {
        const ry = 3.56 + ri * 0.54;
        slide.addShape('line', {
          x: x + 0.18, y: ry, w: halfW - 0.36, h: 0, line: { color: C.line, width: 0.5 },
        });
        slide.addText(r.label, {
          x: x + 0.18, y: ry + 0.06, w: halfW * 0.42, h: 0.40,
          fontFace: KR, fontSize: 9.0, bold: true, color: C.mute, margin: 0, valign: 'middle', shrinkText: true,
        });
        slide.addText(r.value, {
          x: x + 0.18 + halfW * 0.42, y: ry + 0.06, w: halfW * 0.58 - 0.36, h: 0.40,
          fontFace: KR, fontSize: 9.4, bold: true, color: C.ink, align: 'right', valign: 'middle', margin: 0, shrinkText: true,
        });
      });
      slide.addText(c.footnote, {
        x: x + 0.18, y: 5.88, w: halfW - 0.36, h: 0.26,
        fontFace: KR, fontSize: 9.0, color: isDarkEarly ? 'E2E8F0' : C.mute, margin: 0, shrinkText: true,
      });
    });

    slide.addText(v25VacSplit.legalNotice, {
      x: mxEarly, y: 6.36, w: cwEarly, h: 0.26,
      fontFace: KR, fontSize: 9.0, color: isDarkEarly ? 'E2E8F0' : C.mute, margin: 0, shrinkText: true,
    });
    if (input.watermarkText) L.watermark(slide, input.watermarkText, false);
    L.foot(slide, input.slideNum, input.docno);
    return { slide, warnings };
  }

  if (v25HqCompare) {
    const cardBg = isDarkEarly ? (edSpecEarly.surfaceHex || '141D2E') : (edSpecEarly.surfaceHex || C.bg || 'FFFFFF');
    const softBg = isDarkEarly ? '18243E' : C.tint;
    slide.addShape('rect', {
      x: mxEarly, y: 1.48, w: cwEarly, h: 0.52,
      fill: { color: softBg }, line: { color: C.line, width: 0.7 },
    });
    slide.addText(v25HqCompare.scopeLabel, {
      x: mxEarly + 0.16, y: 1.54, w: cwEarly - 0.32, h: 0.38,
      fontFace: KR, fontSize: 10.8, bold: true, color: C.ink, margin: 0, valign: 'middle',
    });

    const halfW = Number(((cwEarly - 0.24) / 2).toFixed(2));
    const cardH = 2.40;
    const cardY = 2.14;
    slide.addShape('rect', {
      x: mxEarly, y: cardY, w: halfW, h: cardH,
      fill: { color: cardBg }, line: { color: C.line, width: 0.8 },
    });
    slide.addShape('rect', { x: mxEarly, y: cardY, w: halfW, h: 0.055, fill: { color: C.navy || C.ink || '1E293B' } });
    slide.addText(v25HqCompare.leaseCard.title, {
      x: mxEarly + 0.20, y: cardY + 0.14, w: halfW - 0.40, h: 0.26,
      fontFace: KR, fontSize: 11.0, bold: true, color: C.ink, margin: 0, shrinkText: true,
    });
    slide.addText(v25HqCompare.leaseCard.annualRentLabel, {
      x: mxEarly + 0.20, y: cardY + 0.48, w: halfW - 0.40, h: 0.42,
      fontFace: /[가-힣㎡]/.test(v25HqCompare.leaseCard.annualRentLabel) ? KR : NUM, fontSize: 20.0, bold: true, color: C.ink, margin: 0, shrinkText: true,
    });
    slide.addText(v25HqCompare.leaseCard.monthlyRentLabel, {
      x: mxEarly + 0.20, y: cardY + 0.96, w: halfW - 0.40, h: 0.26,
      fontFace: KR, fontSize: 9.4, bold: true, color: C.body, margin: 0, shrinkText: true,
    });
    slide.addText(`${v25HqCompare.leaseCard.basisLine}\n${v25HqCompare.leaseCard.sourceLine}`, {
      x: mxEarly + 0.20, y: cardY + 1.32, w: halfW - 0.40, h: 0.94,
      fontFace: KR, fontSize: 8.8, color: C.mute, margin: 0, valign: 'top', shrinkText: true,
    });

    const rx = mxEarly + halfW + 0.24;
    slide.addShape('rect', {
      x: rx, y: cardY, w: halfW, h: cardH,
      fill: { color: cardBg }, line: { color: C.brass, width: 0.85 },
    });
    slide.addShape('rect', { x: rx, y: cardY, w: halfW, h: 0.055, fill: { color: C.brass } });
    slide.addText(v25HqCompare.ownershipCard.title, {
      x: rx + 0.20, y: cardY + 0.14, w: halfW - 0.40, h: 0.26,
      fontFace: KR, fontSize: 11.0, bold: true, color: C.ink, margin: 0, shrinkText: true,
    });
    slide.addText(v25HqCompare.ownershipCard.annualCostLabel, {
      x: rx + 0.20, y: cardY + 0.48, w: halfW - 0.40, h: 0.42,
      fontFace: /[가-힣㎡]/.test(v25HqCompare.ownershipCard.annualCostLabel) ? KR : NUM, fontSize: v25HqCompare.ownershipCard.mode === 'numeric' ? 20.0 : 13.5, bold: true,
      color: v25HqCompare.ownershipCard.mode === 'numeric' ? (isDarkEarly ? 'FBBF24' : C.brassD || C.brass) : C.ink,
      margin: 0, shrinkText: true,
    });
    slide.addText(`${v25HqCompare.ownershipCard.askingPriceLabel} · ${v25HqCompare.ownershipCard.diffLine}`, {
      x: rx + 0.20, y: cardY + 0.94, w: halfW - 0.40, h: 0.42,
      fontFace: KR, fontSize: 8.8, bold: true, color: C.body, margin: 0, valign: 'top', shrinkText: true,
    });
    slide.addText(v25HqCompare.ownershipCard.noteLine, {
      x: rx + 0.20, y: cardY + 1.40, w: halfW - 0.40, h: 0.86,
      fontFace: KR, fontSize: 8.6, color: C.mute, margin: 0, valign: 'top', shrinkText: true,
    });

    const checks = Array.isArray(v25HqCompare.checklistItems) ? v25HqCompare.checklistItems.slice(0, 4) : [];
    if (checks.length > 0) {
      slide.addText('매입 · 임차 비용 대조 실사 확인 항목 (조건 확정 시 재산정)', {
        x: mxEarly, y: 4.70, w: cwEarly, h: 0.22,
        fontFace: KR, fontSize: 9.2, bold: true, color: C.ink2, margin: 0,
      });
      const chkGap = 0.16;
      const chkW = Number(((cwEarly - chkGap * (checks.length - 1)) / checks.length).toFixed(2));
      checks.forEach((chk, ci) => {
        const cx = mxEarly + ci * (chkW + chkGap);
        slide.addShape('rect', {
          x: cx, y: 4.96, w: chkW, h: 1.24,
          fill: { color: softBg }, line: { color: C.line, width: 0.65 },
        });
        slide.addShape('rect', { x: cx, y: 4.96, w: chkW, h: 0.035, fill: { color: C.brass } });
        slide.addText(chk.label, {
          x: cx + 0.12, y: 5.06, w: chkW - 0.24, h: 0.22,
          fontFace: KR, fontSize: 8.6, bold: true, color: isDarkEarly ? 'FBBF24' : (C.brassD || C.brass), margin: 0, shrinkText: true,
        });
        slide.addText(chk.value, {
          x: cx + 0.12, y: 5.32, w: chkW - 0.24, h: 0.80,
          fontFace: KR, fontSize: 8.6, color: C.body, margin: 0, valign: 'top', shrinkText: true,
        });
      });
    }

    slide.addText(v25HqCompare.legalNotice, {
      x: mxEarly, y: 6.36, w: cwEarly, h: 0.24,
      fontFace: KR, fontSize: 8.2, color: C.mute, margin: 0, shrinkText: true,
    });
    if (input.watermarkText) L.watermark(slide, input.watermarkText, false);
    L.foot(slide, input.slideNum, input.docno);
    return { slide, warnings };
  }
  const annualRent = d.annualRent ?? 0;
  const totalDeposit = d.totalDeposit ?? 0;
  const askingPrice = d.askingPrice ?? 0;
  const vacancyPct = d.vacancyPct ?? 0;
  const capRateAsIs = d.capRateAsIs ?? 0;
  const capRateStabilized = d.capRateStabilized ?? d.yieldSet?.stabilized?.value;
  const callerAssumption: string | undefined = typeof d.stabilizedAssumption === 'string' && d.stabilizedAssumption.trim()
    ? d.stabilizedAssumption.trim()
    : undefined;
  const yieldSet: YieldSet | undefined = d.yieldSet && typeof d.yieldSet === 'object' ? d.yieldSet : undefined;
  const landPriceHistory = d.landPriceHistory;
  const landAreaSqm = d.landAreaSqm ?? 0;
  const areaSignal = d.areaSignal ?? '';
  void vacancyPct;

  // ── 한국부동산원(R-ONE) 지역 10년 지가변동률 조회 ──
  const roneSeries: RegionalLandPriceRateSeries | null =
    (d.regionalLandPriceRates as RegionalLandPriceRateSeries | null | undefined) ??
    getRegionalLandPriceRateSeries({
      pnu: d.pnu,
      sigunguCode: d.sigunguCode,
      address: d.address || areaSignal,
    });

  // ── 금액 포맷터 ──
  const hasExplicitUserNoi =
    yieldSet?.assumptions.opexSource === 'user' &&
    yieldSet.noiCapRate != null &&
    Number.isFinite(yieldSet.noiCapRate) &&
    yieldSet.noiCapRate > 0;
  const userNoiCapRate = hasExplicitUserNoi ? Number(yieldSet!.noiCapRate) : 0;
  const userNoiBaseKrw =
    hasExplicitUserNoi && yieldSet?.noiBaseKrw != null && Number.isFinite(yieldSet.noiBaseKrw)
      ? Number(yieldSet.noiBaseKrw)
      : 0;

  const fmtManwon = (v: number) => {
    if (!isFinite(v) || isNaN(v)) return '0원';
    if (v === 0 && hasExplicitUserNoi) return '0원';
    const man = Math.round(v / 10_000);
    if (man >= 10_000) {
      const eok = Math.floor(man / 10_000);
      const rem = man % 10_000;
      return rem > 0
        ? `${eok.toLocaleString('ko-KR')}억 ${rem.toLocaleString('ko-KR')}만 원`
        : `${eok.toLocaleString('ko-KR')}억 원`;
    }
    return `${man.toLocaleString('ko-KR')}만 원`;
  };

  // ── 0으로 나누기 방어 ──
  if (askingPrice > 0 && totalDeposit >= askingPrice) {
    warnings.push('[A23] 승계 보증금이 매매가 이상입니다 (실질 투자금 <= 0)');
  }

  const netInvestment = askingPrice - totalDeposit;
  const hasLandHistory = Boolean(landPriceHistory?.history && landPriceHistory.history.length >= 2);
  const explicitOfficialSqm = Number(d.officialLandPricePerSqm ?? 0);
  const latestHistorySqm = hasLandHistory ? Number(landPriceHistory.latestPricePerSqm ?? 0) : 0;
  const effectiveOfficialPricePerSqm =
    Number.isFinite(latestHistorySqm) && latestHistorySqm > 0
      ? latestHistorySqm
      : Number.isFinite(explicitOfficialSqm) && explicitOfficialSqm > 0
      ? explicitOfficialSqm
      : 0;

  const editionId = L.getEditionId();
  const edSpec = L.getEditionSpec();
  const isComfort = editionId === 'heritage_comfort';
  const isSwiss = editionId === 'swiss_minimal_modern';
  const isDark = edSpec.isDarkCanvas;
  const mx = L.getMarginX();
  const cw = L.getContentW();
  const layoutVariant = String(d.layoutVariant || '').trim();
  const isDualYield = layoutVariant === 'dual_yield' || layoutVariant === 'A23_DUAL_YIELD';

  // ── 좌우 패널 분할 (좌측 본건 수익·현금흐름 56% 주역, 우측 권역 지가 참고 44% 보조) ──
  const gap = editionId === 'deal_sheet_compact' ? 0.24 : 0.28;
  const leftW =
    editionId === 'institutional_standard' && !isDualYield
      ? 6.56
      : isDualYield
        ? Number(((cw - gap) * 0.54).toFixed(2))
        : Number(((cw - gap) * 0.55).toFixed(2));
  const rightX = Number((mx + leftW + gap).toFixed(2));
  const rightW = Number((cw - leftW - gap).toFixed(2));

  const rawCap = typeof capRateAsIs === 'number' ? capRateAsIs : parseFloat(String(capRateAsIs));
  const numCapRate = Number.isFinite(rawCap) && rawCap > 0
    ? rawCap
    : (yieldSet?.grossYieldNetOfDeposit != null && yieldSet.grossYieldNetOfDeposit > 0 ? yieldSet.grossYieldNetOfDeposit : 0);

  // V05 — 기타수입이 있을 때만(YieldSet이 null 이면 줄 자체를 만들지 않는다)
  const inclOther = yieldSet?.grossYieldInclOtherIncome != null && Number.isFinite(yieldSet.grossYieldInclOtherIncome) && yieldSet.grossYieldInclOtherIncome > 0
    ? yieldSet.grossYieldInclOtherIncome
    : null;

  const rawStab = typeof capRateStabilized === 'number' ? capRateStabilized : parseFloat(String(capRateStabilized));
  const stabVal = Number.isFinite(rawStab) && rawStab > 0 ? rawStab : 0;
  const hasStabilized = stabVal > 0;
  if (!hasStabilized) warnings.push('안정화 수익률 데이터 없음');

  const ysStab = yieldSet?.stabilized && Math.abs(yieldSet.stabilized.value - stabVal) < 0.02
    ? yieldSet.stabilized
    : yieldSet?.stabilized ?? null;
  let stabLabel = '';
  let stabCaption: string | null = null;
  let hasTrueStabilized = false;
  if (hasStabilized) {
    if (ysStab && ysStab.kind !== 'reserve_excluded') {
      stabLabel = ysStab.label || YIELD_LABELS.stabilizedBrokerPlan;
      stabCaption = ysStab.caption ?? callerAssumption ?? null;
      hasTrueStabilized = true;
    } else if (!ysStab && callerAssumption) {
      stabLabel = YIELD_LABELS.stabilizedTargetRent;
      stabCaption = callerAssumption;
      hasTrueStabilized = true;
    } else if (numCapRate <= 0) {
      // 공실 100% 또는 현행 임대수입 0원 물건은 기대수익률을 히어로 카드로 승격
      stabLabel = YIELD_LABELS.stabilizedBrokerPlan;
      stabCaption = ysStab?.caption ?? callerAssumption ?? '공실 임대 전환 가정 기준 기대수익률';
      hasTrueStabilized = true;
    } else {
      stabLabel = ysStab?.label ?? stabilizedReserveLabel(yieldSet?.assumptions.vacancyReservePct);
      stabCaption = null;
      hasTrueStabilized = false;
    }
  }

  // ── 좌측 KPI 행 산출 (토지 공시지가 / 매매가 대비 토지 비중 비교 제거) ──
  const planSummary = ysStab?.kind === 'broker_plan' ? ysStab.planSummary : undefined;
  const grossFloorAreaSqm = Number(d.grossFloorAreaSqm ?? d.ssot?.total_gross_area_sqm ?? 0);
  const vacantCountInit = Number(d.vacantUnitCount ?? 0);
  const isAskingPriceMissing = askingPrice <= 0;
  const hasUnconfirmedRent = Boolean(d.hasUnconfirmedRent) && Number(d.missingRentCount ?? 0) > 0;
  const missingRentCount = Number(d.missingRentCount ?? 0) || 0;
  const confirmedAnnualRentKrw = Number(d.confirmedAnnualRentKrw ?? 0) || 0;
  const isNoIncomeNoDepositInit = annualRent <= 0 && totalDeposit <= 0 && !hasTrueStabilized;
  const zeroStr = '0원';
  const isV25Deck = Boolean(d.isV25);
  const netInvestRowLabel = isV25Deck
    ? '보증금 승계 후 실투입액 (매매가−보증금)'
    : '보증금 차감 매입가 (매매가−보증금)';
  const annualRentKpiValue = hasUnconfirmedRent
    ? confirmedAnnualRentKrw > 0
      ? `${fmtManwon(confirmedAnnualRentKrw)} (미입력 ${missingRentCount}건 제외)`
      : '임대료 미입력'
    : annualRent <= 0 && isNoIncomeNoDepositInit
      ? zeroStr
      : fmtManwon(annualRent);
  const askingPriceKpiValue = isAskingPriceMissing ? '협의(미정)' : fmtManwon(askingPrice);
  const netInvestKpiValue = isAskingPriceMissing ? '매매가 확인 후 산출' : fmtManwon(netInvestment);
  const loan60RequiredKrw = !isAskingPriceMissing && askingPrice > 0 ? Math.round(askingPrice * 0.4) : 0;
  const loan60AfterDepKrw = loan60RequiredKrw > 0 && totalDeposit > 0 ? Math.max(0, loan60RequiredKrw - totalDeposit) : 0;
  const loan60ValueStr =
    loan60AfterDepKrw > 0
      ? `${fmtManwon(loan60RequiredKrw)} (보증금 승계 시 ${fmtManwon(loan60AfterDepKrw)})`
      : fmtManwon(loan60RequiredKrw);
  const kpiRows: Array<[string, string, boolean]> = planSummary
    ? [
        ['연간 임대수입 (현행 → 기대)', `${annualRentKpiValue} → ${fmtManwon(planSummary.newAnnualRentKrw)}`, false],
        ...(userNoiBaseKrw > 0 ? ([['연간 순영업소득', fmtManwon(userNoiBaseKrw), false]] as Array<[string, string, boolean]>) : []),
        ['임대보증금 총액 (현행 → 기대)', `${fmtManwon(totalDeposit)} → ${fmtManwon(planSummary.newDepositKrw)}`, false],
        ['매매 희망가', askingPriceKpiValue, false],
        ...(loan60RequiredKrw > 0
          ? ([['대출 60% 가정 시 필요 자금 (부대비용 별도)', loan60ValueStr, false]] as Array<[string, string, boolean]>)
          : []),
        ['실투자금 (매매가−보증금)', isAskingPriceMissing ? '매매가 확인 후 산출' : `${fmtManwon(netInvestment)} → ${fmtManwon(planSummary.newNetPurchaseKrw)}`, true],
      ]
    : [
        ['연간 임대수입', annualRentKpiValue],
        ...(userNoiBaseKrw > 0 ? ([['연간 순영업소득', fmtManwon(userNoiBaseKrw), false]] as Array<[string, string, boolean]>) : []),
        ['승계 보증금', totalDeposit <= 0 && isNoIncomeNoDepositInit ? zeroStr : fmtManwon(totalDeposit)],
        ['매매 희망가', askingPriceKpiValue],
        ...(loan60RequiredKrw > 0 && !isNoIncomeNoDepositInit
          ? ([['대출 60% 가정 시 필요 자금 (부대비용 별도)', loan60ValueStr, false]] as Array<[string, string, boolean]>)
          : []),
        [
          isNoIncomeNoDepositInit ? '임대 가능 규모' : netInvestRowLabel,
          isNoIncomeNoDepositInit
            ? (grossFloorAreaSqm > 0
                ? `${Math.round(grossFloorAreaSqm).toLocaleString('ko-KR')}㎡ (${vacantCountInit > 0 ? `${vacantCountInit}개 호실` : '전 층'})`
                : '전 층')
            : netInvestKpiValue,
          true,
        ],
      ].map((r) => (r.length === 2 ? [r[0], r[1], false] as [string, string, boolean] : r as [string, string, boolean]));

  // ── 세로 레이아웃 예산 (SAFE_BOTTOM = 6.75 엄수) ──
  const footY = 6.42; // 6.42 + 0.24 = 6.66 <= SAFE_BOTTOM(6.75)
  const bandY = 5.40;
  const bandH = 0.94; // 5.40 + 0.94 = 6.34 <= footY(6.42) — 기존 0.62 대비 +51.6% 확대
  const cardY = 1.45;
  const cardH = 3.86; // 1.45 + 3.86 = 5.31 <= bandY(5.40)

  const padTop = 0.16;
  const afterYield = 0.12;
  const padBottom = 0.12;
  const boxPad = 0.09;
  const primaryRowH = 0.50;
  const formulaSubH = planSummary ? 0.22 : 0;
  const secondaryRowH = 0.28;
  const captionH = stabCaption ? 0.34 : 0;
  const rawRentFreePct = Number(d.rentFreeEffectiveYieldPct ?? 0);
  const hasRentFreeYield =
    !isDualYield &&
    !hasTrueStabilized &&
    Number.isFinite(rawRentFreePct) &&
    rawRentFreePct > 0 &&
    numCapRate > 0 &&
    Math.abs(rawRentFreePct - numCapRate) >= 0.01;
  const rentFreePrimaryRowH = 0.40;
  const heroCostSubH = !isDualYield && !hasTrueStabilized ? 0.20 : 0;
  const yieldBgH =
    boxPad * 2 +
    primaryRowH +
    formulaSubH +
    (hasRentFreeYield ? rentFreePrimaryRowH : 0) +
    heroCostSubH +
    (hasExplicitUserNoi ? secondaryRowH : 0) +
    (inclOther != null ? secondaryRowH : 0) +
    (hasStabilized ? secondaryRowH + captionH : 0);

  const reservedBottomStripH = 0.86;
  const availForKpi = Math.max(
    0.96,
    cardH - (padTop + yieldBgH + afterYield + padBottom + reservedBottomStripH),
  );
  const rowH = Math.max(0.24, Math.min(0.36, availForKpi / Math.max(1, kpiRows.length)));

  // ══════════════════════════════════════════════════════════════
  // 좌측 패널: 수익률 히어로 + 핵심 재무 지표 카드
  // ══════════════════════════════════════════════════════════════
  const cardSurfaceHex = edSpec.surfaceHex;
  const heroBoxFill = isDark ? '1E2D4A' : '18202C';
  const heroGoldOnDark = isDark
    ? C.brass
    : editionId === 'swiss_minimal_modern'
      ? '60A5FA'
      : editionId === 'heritage_comfort'
        ? 'F3C969'
        : editionId === 'editorial_monograph'
          ? 'F4A261'
          : editionId === 'deal_sheet_compact'
            ? 'FBBF24'
            : C.brass;

  slide.addShape(isSwiss || isComfort ? 'rect' : 'roundRect', {
    x: mx, y: cardY, w: leftW, h: cardH,
    fill: { color: cardSurfaceHex },
    line: { color: C.line, width: isComfort ? 0.9 : 0.75 },
    ...(isSwiss || isComfort ? {} : { rectRadius: 0.08 }),
  });

  const yieldBgY = cardY + padTop;
  const boxX = mx + 0.22;
  const boxW = leftW - 0.44;
  slide.addShape(isSwiss ? 'rect' : 'roundRect', {
    x: boxX, y: yieldBgY, w: boxW, h: yieldBgH,
    fill: { color: editionId === 'institutional_standard' ? C.ink : heroBoxFill },
    ...(isDark ? { line: { color: C.brass, width: 0.9 } } : {}),
    ...(isSwiss ? {} : { rectRadius: 0.08 }),
  });

  const yLabelX = boxX + 0.18;
  const yValW = 1.72;
  const yValX = boxX + boxW - yValW - 0.14;
  const yLabelW = yValX - yLabelX - 0.05;
  let yRowY = yieldBgY + boxPad;
  const heroSubFs = isComfort ? 9.6 : 8.0;

  if (isDualYield && (hasStabilized || inclOther != null)) {
    // ── Dual Yield 변형 (A23_DUAL_YIELD): 현행 vs 안정화/기타포함 수익률 좌우 병렬 비교 히어로 ──
    const halfBoxW = (boxW - 0.36) / 2;
    const secondaryYieldVal = hasStabilized ? stabVal : (inclOther ?? numCapRate);
    const secondaryYieldLbl = hasStabilized ? (stabLabel || YIELD_LABELS.stabilizedBrokerPlan) : YIELD_LABELS.grossInclOtherIncome;
    slide.addText('현행 임대수익률', {
      x: yLabelX, y: yRowY, w: halfBoxW, h: 0.22,
      color: 'E2E8F0', fontFace: KR, fontSize: isComfort ? 9.8 : 9.2, bold: true, valign: 'middle', margin: 0,
    });
    slide.addText(fmtFixed(numCapRate, 2, '%'), {
      x: yLabelX, y: yRowY + 0.22, w: halfBoxW, h: Math.max(0.34, yieldBgH - boxPad * 2 - 0.24),
      color: 'FFFFFF', fontFace: NUM, fontSize: 21, bold: true, valign: 'middle', margin: 0,
    });
    slide.addShape('line', {
      x: boxX + boxW / 2, y: yRowY + 0.04, w: 0, h: Math.max(0.32, yieldBgH - boxPad * 2 - 0.08),
      line: { color: '475569', width: 0.75 },
    });
    slide.addText(secondaryYieldLbl, {
      x: boxX + boxW / 2 + 0.14, y: yRowY, w: halfBoxW, h: 0.22,
      color: heroGoldOnDark, fontFace: KR, fontSize: isComfort ? 9.8 : 9.2, bold: true, valign: 'middle', shrinkText: true, margin: 0,
    });
    slide.addText(fmtFixed(secondaryYieldVal, 2, '%'), {
      x: boxX + boxW / 2 + 0.14, y: yRowY + 0.22, w: halfBoxW, h: Math.max(0.34, yieldBgH - boxPad * 2 - 0.24),
      color: heroGoldOnDark, fontFace: NUM, fontSize: 22, bold: true, valign: 'middle', margin: 0,
    });
  } else if (hasTrueStabilized) {
    // ① 히어로: 안정화 기대수익률 (broker_plan / market_rent / target_rent)
    slide.addText(stabLabel, {
      x: yLabelX, y: yRowY, w: yLabelW, h: primaryRowH,
      color: 'FFFFFF', fontFace: KR, fontSize: isComfort ? 11.2 : 11, bold: true, valign: 'middle', shrinkText: true, margin: 0,
    });
    slide.addText(fmtFixed(stabVal, 2, '%'), {
      x: yValX, y: yRowY, w: yValW, h: primaryRowH,
      color: heroGoldOnDark, fontFace: NUM, fontSize: 24, bold: true,
      align: 'right', valign: 'middle', margin: 0,
    });
    yRowY += primaryRowH;

    if (planSummary) {
      const addedRentMan = Math.round(planSummary.addedMonthlyRentKrw / 10_000);
      const newAnnualMan = Math.round(planSummary.newAnnualRentKrw / 10_000);
      const newDepBil = Number((planSummary.newDepositKrw / 1e8).toFixed(1)).toLocaleString(
        'ko-KR',
        { minimumFractionDigits: 1, maximumFractionDigits: 1 },
      );
      const formulaLine = planSummary.units.length > 0
        ? `산식: (현행 연임대료 + 전환 월세 ${addedRentMan.toLocaleString()}만×12) ÷ (매매가 − 전환후 보증금 ${newDepBil}억)`
        : `산식: 기대 연임대료 ${newAnnualMan.toLocaleString()}만 ÷ (매매가 − 기대 보증금 ${newDepBil}억)`;
      slide.addText(formulaLine, {
        x: yLabelX, y: yRowY, w: boxW - 0.34, h: formulaSubH,
        color: 'CBD5E1', fontFace: KR, fontSize: heroSubFs, valign: 'middle', shrinkText: true, margin: 0,
      });
      yRowY += formulaSubH;
    }

    // ② 보조: 현행 임대수익률 (매매가−보증금 대비)
    slide.addText(`현행 ${YIELD_LABELS.grossNetOfDeposit}`, {
      x: yLabelX, y: yRowY, w: yLabelW, h: secondaryRowH,
      color: 'E2E8F0', fontFace: KR, fontSize: isComfort ? 9.8 : 9.5, valign: 'middle', shrinkText: true, margin: 0,
    });
    slide.addText(fmtFixed(numCapRate, 2, '%'), {
      x: yValX, y: yRowY, w: yValW, h: secondaryRowH,
      color: 'FFFFFF', fontFace: NUM, fontSize: 14, bold: true,
      align: 'right', valign: 'middle', margin: 0,
    });
    yRowY += secondaryRowH;

    if (inclOther != null) {
      slide.addText(YIELD_LABELS.grossInclOtherIncome, {
        x: yLabelX, y: yRowY, w: yLabelW, h: secondaryRowH,
        color: 'E2E8F0', fontFace: KR, fontSize: isComfort ? 9.8 : 9.5, valign: 'middle', shrinkText: true, margin: 0,
      });
      slide.addText(fmtFixed(inclOther, 2, '%'), {
        x: yValX, y: yRowY, w: yValW, h: secondaryRowH,
        color: heroGoldOnDark, fontFace: NUM, fontSize: 13.5, bold: true,
        align: 'right', valign: 'middle', margin: 0,
      });
      yRowY += secondaryRowH;
    }

    if (stabCaption) {
      slide.addText(`◇ 분석가정: ${stabCaption}`, {
        x: yLabelX, y: yRowY, w: boxW - 0.34, h: captionH,
        color: 'E8E0C8', fontFace: KR, fontSize: heroSubFs, valign: 'top', shrinkText: true, margin: 0,
      });
    }
  } else {
    // ① 히어로: 현행 임대수익률 (매매가−보증금 대비)
    const isGenuineVacantNoIncome =
      isNoIncomeNoDepositInit &&
      askingPrice > 0 &&
      (vacantCountInit > 0 || Number(d.vacancyPct ?? 0) >= 100);
    const heroLabelText = isAskingPriceMissing
      ? '현행 임대수익률 (매매가 미정)'
      : hasUnconfirmedRent
        ? '현행 임대수익률 (미입력 호실 포함)'
        : isGenuineVacantNoIncome
          ? '현행 임대수익률 (전 층 공실)'
          : YIELD_LABELS.grossNetOfDeposit;
    const isTextHeroVal = isAskingPriceMissing || hasUnconfirmedRent || isGenuineVacantNoIncome;
    const heroValText = isAskingPriceMissing
      ? '매매가 미정'
      : hasUnconfirmedRent
        ? '확인 후 산출'
        : isGenuineVacantNoIncome
          ? '임대수입 없음'
          : fmtFixed(numCapRate, 2, '%');
    slide.addText(heroLabelText, {
      x: yLabelX, y: yRowY, w: yLabelW, h: primaryRowH,
      color: 'FFFFFF', fontFace: KR, fontSize: isComfort ? 13.0 : 12.6, bold: true, valign: 'middle', shrinkText: true, margin: 0,
    });
    slide.addText(heroValText, {
      x: yValX, y: yRowY, w: yValW, h: primaryRowH,
      color: heroGoldOnDark, fontFace: isTextHeroVal ? KR : NUM, fontSize: isTextHeroVal ? 18 : 29, bold: true,
      align: 'right', valign: 'middle', shrinkText: true, margin: 0,
    });
    yRowY += primaryRowH;

    if (hasRentFreeYield) {
      slide.addShape('line', {
        x: yLabelX, y: yRowY, w: boxW - 0.34, h: 0,
        line: { color: '334155', width: 0.6 },
      });
      const rfYieldLbl = String(d.rentFreeYieldLabel || '렌트프리 반영 시');
      const rawSteadyPct = Number(d.rentFreeSteadyStateYieldPct ?? 0);
      const hasSteadyPct =
        Number.isFinite(rawSteadyPct) &&
        rawSteadyPct > 0 &&
        Math.abs(rawSteadyPct - rawRentFreePct) >= 0.01;
      const rfCombinedLabel = hasSteadyPct
        ? `${rfYieldLbl} (2년차부터 ${fmtFixed(rawSteadyPct, 2, '%')})`
        : rfYieldLbl;
      slide.addText(rfCombinedLabel, {
        x: yLabelX, y: yRowY + 0.02, w: yLabelW, h: rentFreePrimaryRowH - 0.02,
        color: 'FDE68A', fontFace: KR, fontSize: hasSteadyPct ? 10.8 : (isComfort ? 12.4 : 12.0), bold: true, valign: 'middle', shrinkText: true, margin: 0,
      });
      slide.addText(fmtFixed(rawRentFreePct, 2, '%'), {
        x: yValX, y: yRowY + 0.02, w: yValW, h: rentFreePrimaryRowH - 0.02,
        color: 'F8FAFC', fontFace: NUM, fontSize: 21.5, bold: true,
        align: 'right', valign: 'middle', margin: 0,
      });
      yRowY += rentFreePrimaryRowH;
    }

    if (heroCostSubH > 0) {
      const denomNote = typeof d.yieldDenominatorNote === 'string' && d.yieldDenominatorNote.trim()
        ? ` · ${d.yieldDenominatorNote.trim()}`
        : '';
      const heroCostSubText = isAskingPriceMissing
        ? '매매 희망가 확정 시 수익률 산출'
        : hasUnconfirmedRent
          ? '미입력 호실 임대료 확인 후 확정'
          : isGenuineVacantNoIncome
            ? '현행 임대수입 없음 · 승계 보증금 0원'
            : `운영비·제세공과금·금융비용 차감 전 (보증금 승계 기준)${denomNote}`;
      slide.addText(heroCostSubText, {
        x: yLabelX, y: yRowY, w: boxW - 0.34, h: heroCostSubH,
        color: 'CBD5E1', fontFace: KR, fontSize: isComfort ? 9.8 : 9.2, valign: 'middle', shrinkText: true, margin: 0,
      });
      yRowY += heroCostSubH;
    }

    if (hasExplicitUserNoi) {
      slide.addText('순영업소득 환원율 (운영비 차감)', {
        x: yLabelX, y: yRowY, w: yLabelW, h: secondaryRowH,
        color: 'E2E8F0', fontFace: KR, fontSize: isComfort ? 9.8 : 9.5, valign: 'middle', shrinkText: true, margin: 0,
      });
      slide.addText(fmtFixed(userNoiCapRate, 2, '%'), {
        x: yValX, y: yRowY, w: yValW, h: secondaryRowH,
        color: heroGoldOnDark, fontFace: NUM, fontSize: 14, bold: true,
        align: 'right', valign: 'middle', margin: 0,
      });
      yRowY += secondaryRowH;
    }

    if (inclOther != null) {
      slide.addText(YIELD_LABELS.grossInclOtherIncome, {
        x: yLabelX, y: yRowY, w: yLabelW, h: secondaryRowH,
        color: 'FFFFFF', fontFace: KR, fontSize: isComfort ? 9.8 : 9.5, valign: 'middle', shrinkText: true, margin: 0,
      });
      slide.addText(fmtFixed(inclOther, 2, '%'), {
        x: yValX, y: yRowY, w: yValW, h: secondaryRowH,
        color: heroGoldOnDark, fontFace: NUM, fontSize: 14, bold: true,
        align: 'right', valign: 'middle', margin: 0,
      });
      yRowY += secondaryRowH;
    }

    if (hasStabilized) {
      slide.addText(stabLabel, {
        x: yLabelX, y: yRowY, w: yLabelW, h: secondaryRowH,
        color: 'FFFFFF', fontFace: KR, fontSize: isComfort ? 9.8 : 9.5, valign: 'middle', shrinkText: true, margin: 0,
      });
      slide.addText(fmtFixed(stabVal, 2, '%'), {
        x: yValX, y: yRowY, w: yValW, h: secondaryRowH,
        color: heroGoldOnDark, fontFace: NUM, fontSize: 14, bold: true,
        align: 'right', valign: 'middle', margin: 0,
      });
    }
  }

  // ── 핵심 재무 지표 행 ──
  let rowY = yieldBgY + yieldBgH + afterYield;
  const labelX = mx + 0.24;
  const valueW = 2.74;
  const valueX = mx + leftW - 0.22 - valueW;
  const labelW = Math.max(2.0, valueX - labelX - 0.08);
  const rowFs = isComfort ? 11.4 : rowH < 0.27 ? 10.2 : 11.0;

  for (let rowIdx = 0; rowIdx < kpiRows.length; rowIdx++) {
    const [lbl, value, highlight] = kpiRows[rowIdx];
    slide.addText(lbl, {
      x: labelX, y: rowY, w: labelW, h: rowH,
      color: C.mute, fontFace: KR, fontSize: lbl.length >= 22 ? Math.max(9.0, rowFs - 1.0) : rowFs, valign: 'middle', shrinkText: true, margin: 0,
    });
    const hasKoreanGlyph = /[가-힣㎡]/.test(value);
    const valFs = value.length >= 22 ? Math.max(9.2, rowFs - 0.6) : rowFs + 0.6;
    slide.addText(value, {
      x: valueX, y: rowY, w: valueW, h: rowH,
      color: highlight ? C.brass : C.ink, fontFace: hasKoreanGlyph ? KR : NUM, fontSize: valFs, bold: highlight || true,
      align: 'right', valign: 'middle', shrinkText: true, margin: 0,
    });
    if (rowIdx < kpiRows.length - 1) {
      slide.addShape('line', {
        x: mx + 0.22, y: rowY + rowH, w: leftW - 0.44, h: 0,
        line: { color: C.line, width: 0.55 },
      });
    }
    rowY += rowH;
  }

  // ══════════════════════════════════════════════════════════════
  // 우측 패널 (Top 1, 2, 3 ONLY): 평당 단가 · 공시지가 배율 KPI + 10개년 추이 바 차트
  // ══════════════════════════════════════════════════════════════
  const fmtPyeongPrice = (wonPerPyeong: number): string => {
    if (!Number.isFinite(wonPerPyeong) || wonPerPyeong <= 0) return '-';
    const manPerPy = Math.round(wonPerPyeong / 10_000);
    if (manPerPy >= 10_000) {
      const eok = Math.floor(manPerPy / 10_000);
      const rem = manPerPy % 10_000;
      return rem > 0
        ? `${eok.toLocaleString('ko-KR')}억 ${rem.toLocaleString('ko-KR')}만 원/평`
        : `${eok.toLocaleString('ko-KR')}억 원/평`;
    }
    return `${manPerPy.toLocaleString('ko-KR')}만 원/평`;
  };

  // ── 좌측 카드 하단 요약 스트립: 실투자금 비중 · 연면적 평당가/회수배수 (좌·우 카드 내부 밀도 완벽 균형) ──
  const leftStripY = Math.max(rowY + 0.10, 4.30);
  const leftStripH = Math.max(0.68, Math.min(0.86, cardY + cardH - 0.14 - leftStripY));
  if (leftStripY + leftStripH <= cardY + cardH - 0.08) {
    const sGap = 0.12;
    const sCellW = (boxW - sGap) / 2;
    const eqSharePct = askingPrice > 0 && netInvestment > 0 ? (netInvestment / askingPrice) * 100 : null;
    const depSharePct = askingPrice > 0 && totalDeposit >= 0 ? (totalDeposit / askingPrice) * 100 : null;
    const gfaPerPyWon = grossFloorAreaSqm > 0 && askingPrice > 0 ? (askingPrice / grossFloorAreaSqm) * SQM_RATIO : 0;
    const grmMultiple = annualRent > 0 && netInvestment > 0 ? netInvestment / annualRent : 0;
    const blindGfaDisp = typeof d.blindGfaUnitLabel === 'string' && d.blindGfaUnitLabel.trim() ? d.blindGfaUnitLabel.trim() : '';
    const blindGfaSub = typeof d.blindGfaSubLabel === 'string' && d.blindGfaSubLabel.trim() ? d.blindGfaSubLabel.trim() : '';

    const depEokStr = totalDeposit > 0 ? `${(totalDeposit / 1e8).toFixed(1)}억 원` : '0원';
    const netEokStr = netInvestment > 0 ? `${(netInvestment / 1e8).toFixed(1)}억 원` : '-';
    const leftStripCells: Array<{ label: string; value: string; sub: string }> = [
      isNoIncomeNoDepositInit
        ? {
            label: '임대 가능 면적',
            value: grossFloorAreaSqm > 0 ? `${formatPyeong(grossFloorAreaSqm, 1)}평 (${Math.round(grossFloorAreaSqm).toLocaleString('ko-KR')}㎡)` : '전체 미임대',
            sub: vacantCountInit > 0 ? `${vacantCountInit}개 호실 · 즉시 입주 가능` : '신규 임대 구성 가능',
          }
        : askingPrice > 0 && annualRent > 0
          ? {
              label: '총수익률',
              value: `연 ${((annualRent / askingPrice) * 100).toFixed(2)}%`,
              sub: '보증금 미차감 · 운영비 차감 전',
            }
          : {
              label: '승계 보증금',
              value: totalDeposit > 0 ? depEokStr : '0원 (승계 없음)',
              sub: totalDeposit > 0 ? `${isV25Deck ? '실투입액' : '차감 매입가'} ${netEokStr}` : '매매가 전액 기준',
            },
      gfaPerPyWon > 0
        ? {
            label: '연면적 평당 매매가',
            value: blindGfaDisp || fmtPyeongPrice(gfaPerPyWon),
            sub: blindGfaSub || `연면적 ${formatPyeong(grossFloorAreaSqm, 1)}평 기준`,
          }
        : grmMultiple > 0
          ? {
              label: '실투자금 회수배수',
              value: `${grmMultiple.toFixed(1)}배`,
              sub: '연간 임대수입 대비',
            }
          : hasUnconfirmedRent || Number(d.leasedUnitCount ?? 0) > 0
            ? {
                label: '임대 운용 구조',
                value: '현행 임대차 확인 중',
                sub:
                  confirmedAnnualRentKrw > 0
                    ? `확인 월세 연 ${fmtManwon(confirmedAnnualRentKrw)}`
                    : '미확인 호실 임대료 보완 필요',
              }
            : {
                label: '임대 운용 구조',
                value: '신규 임차 구성 가능',
                sub: '즉시 입주 · 리포지셔닝',
              },
    ];

    // 보조 지표 2칸: 중첩 테두리 상자를 없애고 1px 상단 구분선 + 세로 구분선으로 여백 확보
    slide.addShape('line', {
      x: boxX, y: leftStripY, w: boxW, h: 0,
      line: { color: C.line, width: 0.7 },
    });
    slide.addShape('line', {
      x: boxX + sCellW + sGap / 2, y: leftStripY + 0.08, w: 0, h: leftStripH - 0.14,
      line: { color: C.line, width: 0.6 },
    });
    leftStripCells.forEach((sc, idx) => {
      const scX = boxX + idx * (sCellW + sGap);
      slide.addText(sc.label, {
        x: scX + 0.04,
        y: leftStripY + 0.05,
        w: sCellW - 0.08,
        h: 0.20,
        fontFace: KR,
        fontSize: isComfort ? 9.8 : 9.2,
        bold: true,
        color: C.slate,
        valign: 'middle',
        shrinkText: true,
        margin: 0,
      });
      slide.addText(sc.value, {
        x: scX + 0.04,
        y: leftStripY + 0.26,
        w: sCellW - 0.08,
        h: 0.28,
        fontFace: KR,
        fontSize: isComfort ? 11.8 : 11.5,
        bold: true,
        color: C.ink,
        valign: 'middle',
        shrinkText: true,
        margin: 0,
      });
      slide.addText(sc.sub, {
        x: scX + 0.04,
        y: leftStripY + leftStripH - 0.23,
        w: sCellW - 0.08,
        h: 0.20,
        fontFace: KR,
        fontSize: isComfort ? 9.8 : 9.0,
        color: C.mute,
        valign: 'middle',
        shrinkText: true,
        margin: 0,
      });
    });
  }

  const hasRoneSeries = Boolean(roneSeries && roneSeries.points && roneSeries.points.length >= 2);
  const showRichRightCard = hasRoneSeries || hasLandHistory;
  void effectiveOfficialPricePerSqm;

  if (!showRichRightCard) {
    const chartY = cardY;
    const chartH = cardH;
    const canonLandPyFallback =
      landAreaSqm > 0 ? Math.round((landAreaSqm / SQM_RATIO) * 100) / 100 : 0;
    const askPerLandPy = canonLandPyFallback > 0 && askingPrice > 0 ? askingPrice / canonLandPyFallback : 0;
    const landUnitLine = askPerLandPy > 0 ? `토지 평당가 ${fmtPyeongPrice(askPerLandPy)} 기준 · ` : '';
    L.fallbackCard(slide, rightX, chartY, rightW, chartH, {
      badge: '단가 기준',
      badgeKind: 'brass',
      title: '임대 구성 및 실사 확인 항목',
      leadText: `${landUnitLine}개별공시지가 추이 및 인근 거래사례는 실사 단계에서 제공합니다.`,
      checklist: [
        '임대 개시 시점·렌트프리(무상 임대 기간)·임차인 시설 지원금(TI)·공실 유지비 실사 확인',
        '인근 유사 연식·규모 자산의 임대 시세 반영 기대수익률 별도 산출',
      ],
      icon: 'chart',
    });
    warnings.push('[A23] 권역 지가동향 미제공 — 수익성 참고 대체 카드 삽입');
  } else {
    const chartY = cardY;
    const chartH = cardH;
    const innerX = rightX + 0.20;
    const innerW = rightW - 0.40;

    slide.addShape(isSwiss || isComfort ? 'rect' : 'roundRect', {
      x: rightX, y: chartY, w: rightW, h: chartH,
      fill: { color: cardSurfaceHex },
      line: { color: C.line, width: isComfort ? 0.9 : 0.75 },
      ...(isSwiss || isComfort ? {} : { rectRadius: 0.08 }),
    });

    const lphMetrics = computeDisplayedLandPriceMetrics(hasLandHistory ? landPriceHistory : null, { maxYears: 10 });
    const landHistoryPoints = lphMetrics.displayedPoints;
    const headerTitle = hasRoneSeries
      ? `${roneSeries!.regionName} 지가동향 및 토지 평당 매매가`
      : lphMetrics.panelHeaderTitle;
    slide.addText(headerTitle, {
      x: innerX, y: chartY + 0.09, w: innerW - 1.55, h: 0.26,
      color: C.ink, fontFace: KR, fontSize: isComfort ? 11.8 : 11.5, bold: true, valign: 'middle', shrinkText: true, margin: 0,
    });
    const roneBadgeFill = isDark
      ? '1E2D4A'
      : hasRoneSeries
        ? 'EFF6FF'
        : 'FEF3C7';
    const roneBadgeColor = isDark
      ? (hasRoneSeries ? '93C5FD' : C.brass)
      : hasRoneSeries
        ? C.navy
        : C.brass;
    slide.addShape('roundRect', {
      x: rightX + rightW - 1.68, y: chartY + 0.11, w: 1.48, h: isComfort ? 0.25 : 0.22,
      fill: { color: roneBadgeFill },
      line: { color: roneBadgeColor, width: 0.55 },
      rectRadius: 0.04,
    });
    const isSyntheticLph = Boolean(d.isSyntheticSample) || String((d.landPriceHistory as any)?.source ?? '') === 'synthetic_sample';
    const rightCardLabels = buildYieldSharedLabels({
      hasRoneSeries,
      isFullyVacant: false,
      isSyntheticSample: isSyntheticLph,
    });
    slide.addText(rightCardLabels.rightBadgeText, {
      x: rightX + rightW - 1.68, y: chartY + 0.11, w: 1.48, h: isComfort ? 0.25 : 0.22,
      color: roneBadgeColor, fontFace: KR, fontSize: isComfort ? 9.6 : 8.0, bold: true,
      align: 'center', valign: 'middle', shrinkText: true, margin: 0,
    });

    // ── 상단 KPI 2셀: 대지 평당 매매가 + 권역 최근 5년 지가변동률 ──
    const resolvedLandSqmForStrip =
      landAreaSqm > 0
        ? landAreaSqm
        : Number(
            d.land_area_sqm ??
              d.overviewLandAreaSqm ??
              d.ssot?.land_area_sqm ??
              d.ssot?.plat_area_sqm ??
              d.body?.ssot_summary?.land_area_sqm ??
              d.building?.land_area_sqm ??
              d.building?.plat_area_sqm ??
              0,
          );
    const canonLandPyForStrip =
      resolvedLandSqmForStrip > 0
        ? Math.round((resolvedLandSqmForStrip / SQM_RATIO) * 100) / 100
        : 0;
    const askingPerLandPyeong =
      canonLandPyForStrip > 0 && askingPrice > 0
        ? Math.round(askingPrice / canonLandPyForStrip)
        : 0;
    const blindLandDisp = typeof d.blindLandUnitLabel === 'string' && d.blindLandUnitLabel.trim() ? d.blindLandUnitLabel.trim() : '';
    const stripY = chartY + 0.40;
    const stripH = 0.56;
    const stripGap = 0.12;
    const stripCellW = (innerW - stripGap) / 2;
    const last5Points = hasRoneSeries && roneSeries ? roneSeries.points.slice(-5) : [];
    const last5Stats = last5Points.length > 0 ? computeLandPriceRateStats(last5Points) : null;

    const kpiStripCells: Array<{ label: string; value: string; accent: boolean }> = [
      {
        label: rightCardLabels.askingLandUnitLabel,
        value:
          blindLandDisp ||
          (askingPerLandPyeong > 0
            ? fmtPyeongPrice(askingPerLandPyeong)
            : isAskingPriceMissing
              ? '-'
              : '대지면적 확인 중'),
        accent: false,
      },
      hasRoneSeries && roneSeries && last5Stats
        ? {
            label: `${roneSeries.regionName} 최근 ${last5Points.length}년 연평균 지가변동률`,
            value: `${fmtSignedPct(last5Stats.geometricMeanPct, 2)} (${last5Points.length}년 누적 ${fmtSignedPct(last5Stats.cumulativePct, 1)})`,
            accent: true,
          }
        : {
            label: lphMetrics.kpiLabel,
            value: lphMetrics.kpiValue,
            accent: true,
          },
    ];

    // 우측 상단 보조 KPI 2칸: 좌측 매물 수익률(골드)과 경쟁하던 중첩 골드 박스를 걷어내고 차분한 슬레이트 헤어라인 2열로 정돈
    slide.addShape('line', {
      x: innerX, y: stripY, w: innerW, h: 0,
      line: { color: C.line, width: 0.7 },
    });
    slide.addShape('line', {
      x: innerX + stripCellW + stripGap / 2, y: stripY + 0.08, w: 0, h: stripH - 0.16,
      line: { color: C.line, width: 0.6 },
    });
    slide.addShape('line', {
      x: innerX, y: stripY + stripH, w: innerW, h: 0,
      line: { color: C.line, width: 0.7 },
    });
    kpiStripCells.forEach((cell, idx) => {
      const cx = innerX + idx * (stripCellW + stripGap);
      const cellValColor = isDark ? 'F8FAFC' : C.ink;
      slide.addText(cell.label, {
        x: cx + 0.04, y: stripY + 0.06, w: stripCellW - 0.08, h: 0.18,
        fontFace: KR, fontSize: isComfort ? 9.8 : 9.4, bold: true, color: C.slate, align: 'left', valign: 'middle', shrinkText: true, margin: 0,
      });
      slide.addText(cell.value, {
        x: cx + 0.04, y: stripY + 0.25, w: stripCellW - 0.08, h: 0.26,
        fontFace: KR, fontSize: isComfort ? 11.5 : 11.0, bold: true, color: cellValColor,
        align: 'left', valign: 'middle', shrinkText: true, margin: 0,
      });
    });

    // ── X축=연도 세로 막대 차트 (최근 5개년) ──
    const verticalChartY = chartY + 1.06;
    const verticalChartH = chartH - 1.12;
    if (hasRoneSeries && roneSeries) {
      const vPoints = last5Points.map((pt) => ({
        year: pt.year,
        value: pt.ratePct,
        formattedLabel: `${pt.ratePct >= 0 ? '+' : ''}${pt.ratePct.toFixed(2)}%`,
        isNegative: pt.ratePct < 0,
      }));
      renderVerticalLandPriceChart(slide, {
        x: innerX,
        y: verticalChartY,
        w: innerW,
        h: verticalChartH,
        points: vPoints,
        title: `${roneSeries.regionName} 연간 지가변동률 최근 ${vPoints.length}개년`,
        sourceText: `※ 출처: 한국부동산원 전국지가변동률조사 (${last5Points[0]?.year ?? '2021'}~${last5Points[last5Points.length - 1]?.year ?? '2025'})`,
      });
    } else if (hasLandHistory && landHistoryPoints.length > 0) {
      const isBlindChart = Boolean(d.isBlind);
      const isV25Bar = Boolean(d.isV25);
      const isDenseHistory = landHistoryPoints.length > 6;
      const firstPx = Number(landHistoryPoints[0]?.pricePerSqm ?? 0) || 0;
      const vPoints = landHistoryPoints.map((item) => {
        const idxVal = isBlindChart && firstPx > 0 ? (item.pricePerSqm / firstPx) * 100 : item.pricePerSqm;
        const manRounded = Math.round(item.pricePerSqm / 10_000);
        return {
          year: item.year,
          value: idxVal,
          formattedLabel: isBlindChart && firstPx > 0
            ? idxVal.toFixed(1)
            : isV25Bar || isDenseHistory
              ? manRounded.toLocaleString()
              : `${manRounded.toLocaleString()}만`,
        };
      });
      const firstYrStr = String(vPoints[0]?.year || '2022');
      const lastYrStr = String(vPoints[vPoints.length - 1]?.year || '2026');
      const chartTitle = isBlindChart
        ? `개별공시지가 지수 추이 (${firstYrStr}=100, ${firstYrStr}~${lastYrStr}년)`
        : `개별공시지가 추이 (${firstYrStr}~${lastYrStr}, 만 원/㎡)`;
      const lphSrc = String((d.landPriceHistory as any)?.source ?? '');
      const lphIsOfficial = lphSrc === 'vworld_official' || lphSrc === 'data_go_kr_official';
      const lphIsSynthetic = lphSrc === 'synthetic_sample';
      renderVerticalLandPriceChart(slide, {
        x: innerX,
        y: verticalChartY,
        w: innerW,
        h: verticalChartH,
        points: vPoints,
        title: chartTitle,
        sourceText: lphIsOfficial
          ? '※ 출처: 국토교통부 개별공시지가 (PNU 실측)'
          : lphIsSynthetic
            ? '※ 출처: 가상 시뮬레이션 공시지가 추이 예시 (실측 시 PNU 조회)'
            : '※ 출처: 국토교통부 공표 개별공시지가 기준 (참고 자료)',
      });
    }
  }

  // ══════════════════════════════════════════════════════════════
  // 하단 브리핑 밴드: 상단 수치 단순 복붙을 배제하고 '월 현금흐름 · 밸류업' ↔ '실투자가치 · 권역 시장성' 해석 제공
  // ══════════════════════════════════════════════════════════════
  if (hasStabilized || numCapRate > 0 || askingPrice > 0) {
    slide.addShape('rect', {
      x: mx, y: bandY, w: cw, h: bandH,
      fill: { color: C.tint },
    });
    slide.addShape('rect', {
      x: mx, y: bandY, w: 0.05, h: bandH,
      fill: { color: isDark ? C.brass : C.ink },
      line: { color: isDark ? C.brass : C.ink, width: 0 },
    });

    const leftBoxW = Number(((cw - 0.53) * 0.48).toFixed(2));
    const rightBoxX = mx + leftBoxW + 0.35;
    const rightBoxW = cw - leftBoxW - 0.53;
    const bandSubFs = isComfort ? 10.4 : 10.0;

    slide.addShape('line', {
      x: mx + leftBoxW + 0.17, y: bandY + 0.14, w: 0, h: bandH - 0.28,
      line: { color: C.line, width: 0.75 },
    });

    const monthlyRentMan = annualRent > 0 ? Math.round(annualRent / 12 / 10_000) : 0;
    const yieldDelta = hasTrueStabilized && numCapRate > 0 && stabVal > numCapRate ? stabVal - numCapRate : 0;

    if (hasTrueStabilized && stabVal > 0) {
      slide.addText('임대 정상화 밸류업 브리핑', {
        x: mx + 0.20, y: bandY + 0.09, w: leftBoxW - 0.24, h: 0.24,
        fontFace: KR, fontSize: 10.2, bold: true, color: isDark ? C.brass : (C.brassD || C.brass), valign: 'middle', shrinkText: true, margin: 0,
      });
      const upsideHeadline =
        yieldDelta > 0
          ? `전환 후 수익률 +${yieldDelta.toFixed(2)}%p 개선 여력`
          : monthlyRentMan > 0
            ? `현행 월 ${monthlyRentMan.toLocaleString('ko-KR')}만원 현금흐름 + 전환 업사이드`
            : '공실·자가사용분 신규 우량 임차 재구성 가능';
      const upsideSub = '공실·자가사용 호실 임대 정상화 반영 시 연간 현금흐름 확대 기대';
      slide.addText(upsideHeadline, {
        x: mx + 0.20, y: bandY + 0.34, w: leftBoxW - 0.24, h: 0.28,
        fontFace: KR, fontSize: 12.5, bold: true, color: C.ink, valign: 'middle', shrinkText: true, margin: 0,
      });
      slide.addText(upsideSub, {
        x: mx + 0.20, y: bandY + 0.62, w: leftBoxW - 0.24, h: 0.24,
        fontFace: KR, fontSize: bandSubFs, bold: false, color: C.body, valign: 'middle', shrinkText: true, margin: 0,
      });
    } else {
      const vacNum = Number(d.vacancyPct ?? 0);
      const leasedUnits = Number(d.leasedUnitCount ?? 0);
      const isFullyVacant = vacNum >= 100 || (monthlyRentMan <= 0 && leasedUnits === 0 && vacNum > 0);
      const leftBandLabels = buildYieldSharedLabels({ hasRoneSeries, isFullyVacant });
      slide.addText(leftBandLabels.bottomLeftTitle, {
        x: mx + 0.20, y: bandY + 0.09, w: leftBoxW - 0.24, h: 0.24,
        fontFace: KR, fontSize: 10.2, bold: true, color: C.ink2, valign: 'middle', shrinkText: true, margin: 0,
      });
      const cashHeadline =
        monthlyRentMan > 0
          ? `월 임대료 합계 ${monthlyRentMan.toLocaleString('ko-KR')}만 원 (임대차 명부 기준)`
          : isFullyVacant
            ? `신규 임차 구성 대상 (${vacantCountInit > 0 ? `${vacantCountInit}개 호실` : '미임대'})`
            : leasedUnits > 0
              ? `현행 ${leasedUnits}개 호실 임차 중 · 상세 임대료 실사 확인`
              : '사옥 실사용 · 신규 임대 구성 협의 가능';
      const cashSub =
        monthlyRentMan > 0 && vacNum > 0
          ? '공실 호실은 별도 임차 조건 협의 후 현행 임대수익에 합산 검토'
          : monthlyRentMan > 0
            ? (netInvestment > 0 && annualRent > 0 && numCapRate > 0
                ? `연 ${fmtManwon(annualRent)} ÷ ${isV25Deck ? '실투입액' : '보증금 차감 매입가'} ${fmtManwon(netInvestment)} = ${numCapRate.toFixed(2)}% · 운영비·제세 차감 전`
                : `${isV25Deck ? '보증금 승계 후 실투입액' : '승계 보증금 차감 매입가'} 기준 현행 임대수익 구조`)
            : isFullyVacant
              ? leftBandLabels.vacantCashSub
              : leasedUnits > 0
                ? '현 임대차 승계 및 실사 확인 후 운용 계획 검토'
                : '사옥 실사용·명도 조건 및 실사 확인 후 운용 계획 검토';
      slide.addText(cashHeadline, {
        x: mx + 0.20, y: bandY + 0.34, w: leftBoxW - 0.24, h: 0.28,
        fontFace: KR, fontSize: 13.0, bold: true, color: C.ink, valign: 'middle', shrinkText: true, margin: 0,
      });
      slide.addText(cashSub, {
        x: mx + 0.20, y: bandY + 0.62, w: leftBoxW - 0.24, h: 0.24,
        fontFace: KR, fontSize: bandSubFs, bold: false, color: C.body, valign: 'middle', shrinkText: true, margin: 0,
      });
    }

    const canonLandPyForNet =
      landAreaSqm > 0
        ? Math.round((landAreaSqm / SQM_RATIO) * 100) / 100
        : 0;
    const netLandPyeongPrice =
      canonLandPyForNet > 0 && netInvestment > 0 ? Math.round(netInvestment / canonLandPyForNet) : 0;
    const gfaSqmVal = Number(d.gfaSqm ?? d.totalGrossAreaSqm ?? d.ssot?.total_gross_area_sqm ?? 0);
    const canonGfaPyForStrip =
      gfaSqmVal > 0 ? Math.round((gfaSqmVal / SQM_RATIO) * 100) / 100 : 0;
    const gfaPyeongPrice =
      canonGfaPyForStrip > 0 && askingPrice > 0 ? Math.round(askingPrice / canonGfaPyForStrip) : 0;

    const isEmptyRentNoDepBand = annualRent <= 0 && totalDeposit <= 0 && !hasTrueStabilized;
    const rightBandLabels = buildYieldSharedLabels({ hasRoneSeries, isFullyVacant: isEmptyRentNoDepBand });
    slide.addText(
      rightBandLabels.bottomRightTitle,
      {
        x: rightBoxX, y: bandY + 0.09, w: rightBoxW, h: 0.24,
        fontFace: KR, fontSize: 10.2, bold: true, color: isDark ? C.brass : (C.navy || C.ink2), valign: 'middle', shrinkText: true, margin: 0,
      },
    );

    if (roneSeries && roneSeries.points.length >= 2) {
      const bandLast5 = roneSeries.points.slice(-5);
      const posCount = bandLast5.filter((p) => p.ratePct > 0).length;
      const trendLabel =
        posCount === bandLast5.length
          ? `${bandLast5.length}년 연속 지가 상승 권역`
          : `최근 ${bandLast5.length}년 중 ${posCount}개년 상승 권역`;
      const capitalHeadline = `승계 보증금 ${fmtManwon(totalDeposit)} · 보증금 차감 매입가 ${fmtManwon(netInvestment)}`;
      slide.addText(capitalHeadline, {
        x: rightBoxX, y: bandY + 0.34, w: rightBoxW, h: 0.28,
        fontFace: KR, fontSize: 11.4, bold: true, color: C.ink, valign: 'middle', shrinkText: true, margin: 0,
      });
      const expiredCnt = Number(d.expiredLeaseCount ?? 0);
      const expirySub =
        expiredCnt > 0
          ? ` · 만기 경과 ${expiredCnt}건 갱신 확인 필요`
          : '';
      const bottomRightSub = d.isBlind
        ? `${trendLabel} · 정밀 단가는 NDA 체결 후 안내${expirySub}`
        : `${netLandPyeongPrice > 0 ? `보증금 차감 토지 ${fmtPyeongPrice(netLandPyeongPrice)} · ` : ''}${trendLabel}${expirySub || ' · 임대차 명부 기준'}`;
      slide.addText(bottomRightSub, {
        x: rightBoxX, y: bandY + 0.62, w: rightBoxW, h: 0.24,
        fontFace: KR, fontSize: bandSubFs, bold: false, color: C.body, valign: 'middle', shrinkText: true, margin: 0,
      });
    } else {
      const isNoIncomeNoDeposit = annualRent <= 0 && totalDeposit <= 0 && !hasTrueStabilized;
      const askEokBand = askingPrice > 0 ? `${(askingPrice / 1e8).toFixed(1)}억` : '-';
      const depEokBand = totalDeposit > 0 ? `${(totalDeposit / 1e8).toFixed(1)}억` : '0억';
      const netEokBand = netInvestment > 0 ? `${(netInvestment / 1e8).toFixed(1)}억 원` : '-';
      const fallbackHeadline = isNoIncomeNoDeposit
        ? rightBandLabels.vacantFallbackHeadline
        : isAskingPriceMissing
          ? `매매 희망가 협의(미정) · 승계 보증금 ${depEokBand} 원`
          : `초기 지급액 ${netEokBand} (매매가 ${askEokBand} − 보증금 ${depEokBand})`;
      const fallbackSub = isNoIncomeNoDeposit
        ? (askingPrice > 0
            ? `보증금 0원 기준 매매가 ${askEokBand} 원 투입 · 기대 임대료 별도 산정`
            : '보증금 0원 기준 매매가 전액 투입 · 기대 임대료 별도 산정')
        : `※ 보증금 ${depEokBand} 원은 향후 반환의무가 존속하는 승계 채무 (취득세·금융비용 별도)`;
      slide.addText(fallbackHeadline, {
        x: rightBoxX, y: bandY + 0.34, w: rightBoxW, h: 0.28,
        fontFace: KR, fontSize: 12.0, bold: true, color: C.ink, valign: 'middle', shrinkText: true, margin: 0,
      });
      slide.addText(fallbackSub, {
        x: rightBoxX, y: bandY + 0.62, w: rightBoxW, h: 0.24,
        fontFace: KR, fontSize: bandSubFs, bold: false, color: C.body, valign: 'middle', shrinkText: true, margin: 0,
      });
    }
  }

  // ── 각주: 보증금 승계 및 산출 기준 (고대비 보장, Cap Rate 문구 배제) ──
  const rawFootNote = yieldSet
    ? yieldFootnote(yieldSet.assumptions)
    : '※ 보증금 승계 가정. 임대수익률은 운영비 차감 전(제세공과금 포함) 기준, 기대수익률은 공실·자가사용 임대 전환 가정치입니다.';
  const isNoIncomeNoDepFoot = annualRent <= 0 && totalDeposit <= 0 && !hasTrueStabilized;
  const footnoteText =
    isNoIncomeNoDepFoot
      ? '※ 현행 전 층 공실 기준(승계 보증금 0원)이며, 신규 임대 조건 및 운영비·제세공과금은 실사 후 별도 산정합니다.'
      : !hasTrueStabilized
        ? '※ 보증금 승계 가정. 실투자 수익률은 운영비·제세공과금·금융비용 차감 전 기준입니다.'
        : rawFootNote;
  slide.addText(footnoteText, {
    x: mx, y: footY, w: cw, h: FOOTNOTE_H,
    fontSize: isComfort ? 9.8 : 9.2, color: C.mute, fontFace: KR, valign: 'middle', shrinkText: true, margin: 0,
  });

  if (input.watermarkText) L.watermark(slide, input.watermarkText, false);
  L.foot(slide, input.slideNum, input.docno);

  return { slide, warnings };
}

