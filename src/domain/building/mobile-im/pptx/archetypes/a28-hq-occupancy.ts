/**
 * @file a28-hq-occupancy.ts
 * @description A28 — 사옥형(owner_occupied) 전용 점유·인도 및 공간 활용 아키타입 (Basic IM v2.5).
 * 18:58:24 3단 수직 계층 + 12.10" × 5.40" 고정 거터 그리드.
 */
import * as L from '../imlib';
import { C, KR, NUM } from '../imlib';
import type { ArchetypeInput, ArchetypeOutput } from './a01-cover';
import type { HqOccupancyVm } from '../../viewmodel/posture-v25/hq-occupancy-vm';

export function buildA28HqOccupancy(input: ArchetypeInput): ArchetypeOutput {
  const slide = L.light(input.pres);
  const warnings: string[] = [];
  const d = input.data ?? {};
  const vm = d.vm as HqOccupancyVm | undefined;

  L.head(slide, input.slideNum, d.kicker || 'HQ OCCUPANCY', d.title || '점유·인도 및 공간 활용');

  const edSpec = L.getEditionSpec();
  const isDark = edSpec.isDarkCanvas;
  const mx = L.getMarginX();
  const cw = L.getContentW();

  if (!vm) {
    L.callout(
      slide,
      mx,
      1.60,
      cw,
      1.80,
      'info',
      '사옥 점유·인도 현황 확인 안내',
      '• 층별 점유자 및 매도인 명도 특약 조건을 실사 단계에서 확인합니다.\n• 건축물대장 층별 면적과 실제 사용 가능 공간을 대조하십시오.',
    );
    if (input.watermarkText) L.watermark(slide, input.watermarkText, false);
    L.foot(slide, input.slideNum, input.docno);
    return { slide, warnings };
  }

  const cardBg = isDark ? (edSpec.surfaceHex || '141D2E') : (edSpec.surfaceHex || C.bg || 'FFFFFF');
  const softBg = isDark ? '18243E' : C.tint;
  const gutterV = 0.16;

  // ── 1단 (18%): 인도 상태 결론 배너 + 즉시 사용 면적 카드 ──
  const topY = 1.48;
  const topH = 0.88;
  const rightCardW = Math.min(3.85, cw * 0.31);
  const leftBannerW = cw - rightCardW - 0.18;

  slide.addShape('rect', {
    x: mx,
    y: topY,
    w: leftBannerW,
    h: topH,
    fill: { color: softBg },
    line: { color: C.line, width: 0.7 },
  });
  slide.addShape('rect', {
    x: mx,
    y: topY,
    w: 0.06,
    h: topH,
    fill: { color: C.brass },
  });
  slide.addText(vm.bannerHeadline, {
    x: mx + 0.18,
    y: topY + 0.10,
    w: leftBannerW - 0.28,
    h: 0.34,
    fontFace: KR,
    fontSize: 13.0,
    bold: true,
    color: C.ink,
    margin: 0,
    valign: 'middle',
    shrinkText: true,
  });
  slide.addText(vm.bannerSubline, {
    x: mx + 0.18,
    y: topY + 0.46,
    w: leftBannerW - 0.28,
    h: 0.32,
    fontFace: KR,
    fontSize: 9.2,
    color: C.body,
    margin: 0,
    valign: 'middle',
    shrinkText: true,
  });

  const rightX = mx + leftBannerW + 0.18;
  slide.addShape('rect', {
    x: rightX,
    y: topY,
    w: rightCardW,
    h: topH,
    fill: { color: cardBg },
    line: { color: C.brass, width: 0.85 },
  });
  slide.addText(vm.usableCardTitle || '입주 가능 면적', {
    x: rightX + 0.14,
    y: topY + 0.08,
    w: rightCardW - 0.28,
    h: 0.20,
    fontFace: KR,
    fontSize: 8.8,
    bold: true,
    color: C.mute,
    margin: 0,
  });
  slide.addText(vm.immediateUsableLabel, {
    x: rightX + 0.14,
    y: topY + 0.29,
    w: rightCardW - 0.28,
    h: 0.32,
    fontFace: /[가-힣㎡]/.test(vm.immediateUsableLabel) ? KR : NUM,
    fontSize: 14.5,
    bold: true,
    color: vm.mode === 'numeric' ? (isDark ? 'FBBF24' : C.brassD || C.brass) : C.ink,
    margin: 0,
    shrinkText: true,
  });
  slide.addText(vm.immediateUsableSub, {
    x: rightX + 0.14,
    y: topY + 0.62,
    w: rightCardW - 0.28,
    h: 0.20,
    fontFace: KR,
    fontSize: 8.2,
    color: C.mute,
    margin: 0,
    shrinkText: true,
  });

  // ── 2단 (58%): 층별 5열 점유·인도 및 활용 계획 표 ──
  const tableY = topY + topH + gutterV;
  const colW = [
    cw * 0.11,
    cw * 0.20,
    cw * 0.21,
    cw * 0.24,
    cw * 0.24,
  ];
  const headers = ['층·호', '대장 용도', '면적', '점유·인도 협의 상태', '활용 계획'];
  const headerCellOpts = (text: string) => ({
    text,
    options: {
      fill: { color: edSpec.tableHeaderBg || C.navy || '132A3A' },
      color: edSpec.tableHeaderFg || 'FFFFFF',
      fontSize: 9.2,
      bold: true,
      fontFace: KR,
      align: 'center' as const,
      valign: 'middle' as const,
      margin: [0.03, 0.05, 0.03, 0.05] as [number, number, number, number],
    },
  });

  const displayRows = vm.rows.slice(0, 6);
  const rowH = displayRows.length <= 4 ? 0.42 : 0.36;
  const hdrH = 0.34;
  const tableRows: any[][] = [headers.map(headerCellOpts)];

  displayRows.forEach((r, idx) => {
    const bg = idx % 2 === 0 ? (edSpec.tableEvenRowBg || cardBg) : (edSpec.tableOddRowBg || C.tint);
    const isConfirmed = r.bucket === 'vacated' || r.bucket === 'written_agreement';
    const cells = [r.floor, r.use, r.areaDisplay, r.handoverLabel, r.planLabel];
    tableRows.push(
      cells.map((val, cIdx) => ({
        text: val,
        options: {
          fill: { color: bg },
          color: cIdx === 3 && isConfirmed ? (isDark ? 'FBBF24' : C.brassD || C.brass) : C.ink,
          fontSize: 9.0,
          bold: cIdx === 0 || (cIdx === 3 && isConfirmed),
          fontFace: cIdx === 2 && !/[가-힣㎡]/.test(val) ? NUM : KR,
          align: cIdx === 0 ? ('center' as const) : ('left' as const),
          valign: 'middle' as const,
          border: { type: 'solid' as const, color: C.line, pt: 0.5 },
          margin: [0.02, 0.05, 0.02, 0.05] as [number, number, number, number],
        },
      })),
    );
  });

  if (displayRows.length === 0) {
    tableRows.push([
      {
        text: '층별 점유·면적 세부 내역은 건축물대장·매도인 확인 서류 기준으로 별도 확정합니다.',
        options: {
          colspan: 5,
          fill: { color: cardBg },
          color: C.body,
          fontSize: 9.5,
          fontFace: KR,
          align: 'center' as const,
          valign: 'middle' as const,
        },
      },
    ]);
  }

  const totalTableH = hdrH + Math.max(1, displayRows.length) * rowH;
  slide.addTable(tableRows, {
    x: mx,
    y: tableY,
    w: cw,
    h: totalTableH,
    colW,
    rowH: [hdrH, ...Array(Math.max(1, displayRows.length)).fill(rowH)],
    valign: 'middle',
    autoPage: false,
  });

  // ── 3단 (24%): 사옥 적합성 4칩 + 세무·위험 플래그 ──
  const chipsY = Math.max(tableY + totalTableH + 0.14, 5.26);
  const chipGap = 0.14;
  const chipW = (cw - chipGap * 3) / 4;
  const chipH = 0.66;

  vm.suitabilityChips.slice(0, 4).forEach((chip, ci) => {
    const cx = mx + ci * (chipW + chipGap);
    slide.addShape('rect', {
      x: cx,
      y: chipsY,
      w: chipW,
      h: chipH,
      fill: { color: cardBg },
      line: { color: C.line, width: 0.7 },
    });
    slide.addShape('rect', {
      x: cx,
      y: chipsY,
      w: chipW,
      h: 0.035,
      fill: { color: C.brass },
    });
    slide.addText(chip.label, {
      x: cx + 0.10,
      y: chipsY + 0.08,
      w: chipW - 0.20,
      h: 0.20,
      fontFace: KR,
      fontSize: 8.2,
      bold: true,
      color: C.mute,
      margin: 0,
      shrinkText: true,
    });
    slide.addText(chip.value, {
      x: cx + 0.10,
      y: chipsY + 0.30,
      w: chipW - 0.20,
      h: 0.28,
      fontFace: KR,
      fontSize: 9.8,
      bold: true,
      color: C.ink,
      margin: 0,
      shrinkText: true,
    });
  });

  const flagText = vm.taxAndRiskFlags.join(' · ');
  const flagY = chipsY + chipH + 0.08;
  if (flagText && flagY <= 6.26) {
    slide.addText(flagText, {
      x: mx,
      y: flagY,
      w: cw,
      h: 0.22,
      fontFace: KR,
      fontSize: 8.5,
      color: C.body,
      margin: 0,
      shrinkText: true,
    });
  }

  slide.addText(vm.legalNotice, {
    x: mx,
    y: 6.40,
    w: cw,
    h: 0.22,
    fontFace: KR,
    fontSize: 8.2,
    color: C.mute,
    margin: 0,
    shrinkText: true,
  });

  if (input.watermarkText) L.watermark(slide, input.watermarkText, false);
  L.foot(slide, input.slideNum, input.docno);
  return { slide, warnings };
}
