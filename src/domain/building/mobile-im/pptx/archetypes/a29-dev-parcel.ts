/**
 * @file a29-dev-parcel.ts
 * @description A29 — 신축·개발부지형(development) 개발 규모·필지 및 명도 검토 아키타입 (Basic IM v2.5).
 */
import * as L from '../imlib';
import { C, KR, NUM } from '../imlib';
import type { ArchetypeInput, ArchetypeOutput } from './a01-cover';
import type { DevLandParcelVm } from '../../viewmodel/posture-v25/dev-land-parcel-vm';

export function buildA29DevParcel(input: ArchetypeInput): ArchetypeOutput {
  const slide = L.light(input.pres);
  const warnings: string[] = [];
  const d = input.data ?? {};
  const vm = d.vm as DevLandParcelVm | undefined;

  L.head(slide, input.slideNum, d.kicker || 'DEVELOPMENT SCALE', d.title || '개발 규모·필지 및 명도 검토');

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
      '개발 규모 및 필지 검토 안내',
      '• 토지이용계획확인원 기준 조례 용적률과 가설계안을 대조 확인합니다.\n• 접면도로 폭원, 일조사선 및 기존 임차인 명도 조건을 실사 단계에서 확정하십시오.',
    );
    if (input.watermarkText) L.watermark(slide, input.watermarkText, false);
    L.foot(slide, input.slideNum, input.docno);
    return { slide, warnings };
  }

  const cardBg = isDark ? (edSpec.surfaceHex || '141D2E') : (edSpec.surfaceHex || C.bg || 'FFFFFF');
  const softBg = isDark ? '18243E' : C.tint;

  // ── 상단 4 KPI 스트립 (y=1.48, h=1.08) ──
  const kpiGap = 0.16;
  const kpiW = (cw - kpiGap * 3) / 4;
  const kpiH = 1.06;
  vm.kpis.slice(0, 4).forEach((k, idx) => {
    const kx = mx + idx * (kpiW + kpiGap);
    slide.addShape('rect', {
      x: kx, y: 1.48, w: kpiW, h: kpiH,
      fill: { color: cardBg },
      line: { color: k.accent ? C.brass : C.line, width: k.accent ? 1.0 : 0.7 },
    });
    slide.addShape('rect', {
      x: kx, y: 1.48, w: kpiW, h: 0.04,
      fill: { color: k.accent ? C.brass : C.slate },
    });
    slide.addText(k.label, {
      x: kx + 0.12, y: 1.56, w: kpiW - 0.24, h: 0.20,
      fontFace: KR, fontSize: 8.6, bold: true, color: C.mute, margin: 0, shrinkText: true,
    });
    slide.addText(k.value, {
      x: kx + 0.12, y: 1.78, w: kpiW - 0.24, h: 0.36,
      fontFace: /[가-힣㎡]/.test(k.value) ? KR : NUM, fontSize: 12.2, bold: true,
      color: k.accent ? (isDark ? 'FBBF24' : C.brassD || C.brass) : C.ink,
      margin: 0, shrinkText: true,
    });
    slide.addText(k.sub, {
      x: kx + 0.12, y: 2.16, w: kpiW - 0.24, h: 0.32,
      fontFace: KR, fontSize: 8.0, color: C.body, margin: 0, shrinkText: true,
    });
  });

  // ── 하단 좌·우 분할 (y=2.72..6.26) ──
  const splitY = 2.70;
  const splitH = 3.54;
  const gapH = 0.24;
  const leftW = Number(((cw - gapH) * 0.52).toFixed(2));
  const rightX = Number((mx + leftW + gapH).toFixed(2));
  const rightW = Number((cw - leftW - gapH).toFixed(2));

  // 좌측: 필지 구성 + 제84조/규제 요약
  slide.addShape('rect', {
    x: mx, y: splitY, w: leftW, h: splitH,
    fill: { color: cardBg }, line: { color: C.line, width: 0.7 },
  });
  slide.addText(vm.parcelHeaderNote ? `필지 및 용도지역 현황 (${vm.parcelHeaderNote})` : '필지 및 용도지역 현황', {
    x: mx + 0.14, y: splitY + 0.10, w: leftW - 0.28, h: 0.24,
    fontFace: KR, fontSize: 10.2, bold: true, color: C.ink, margin: 0, shrinkText: true,
  });

  const pRows = vm.parcels.slice(0, 5);
  const tblHeaders = ['지번/구획', '지목', '면적', '용도지역'];
  const hasTotal = Boolean(pRows.length > 0 && vm.parcelTotalRow);
  const totalRowCells = vm.parcelTotalRow
    ? [vm.parcelTotalRow.countLabel, '-', vm.parcelTotalRow.areaDisplay, vm.parcelTotalRow.zoningSummary].map((cell, ci) => ({
        text: cell,
        options: {
          fill: { color: isDark ? '1F2E4D' : C.tint },
          color: C.ink, fontSize: 8.4, bold: true,
          fontFace: ci === 2 && !/[가-힣㎡]/.test(cell) ? NUM : KR,
          align: ci === 1 ? ('center' as const) : ('left' as const), valign: 'middle' as const,
          border: { type: 'solid' as const, color: C.line, pt: 0.6 },
        },
      }))
    : [];
  const tblData: any[][] = [
    tblHeaders.map((h) => ({
      text: h,
      options: {
        fill: { color: edSpec.tableHeaderBg || C.navy || '132A3A' },
        color: edSpec.tableHeaderFg || 'FFFFFF',
        fontSize: 8.8, bold: true, fontFace: KR, align: 'center' as const, valign: 'middle' as const,
      },
    })),
    ...(pRows.length > 0
      ? pRows.map((p, idx) => [p.jibun, p.jimok, p.areaDisplay, p.zoning].map((cell, ci) => ({
          text: cell,
          options: {
            fill: { color: idx % 2 === 0 ? (edSpec.tableEvenRowBg || cardBg) : (edSpec.tableOddRowBg || C.tint) },
            color: C.ink, fontSize: 8.6, fontFace: ci === 2 && !/[가-힣㎡]/.test(cell) ? NUM : KR,
            align: ci === 1 ? ('center' as const) : ('left' as const), valign: 'middle' as const,
            border: { type: 'solid' as const, color: C.line, pt: 0.5 },
          },
        })))
      : [[{
          text: '필지별 상세는 토지이용계획확인원 및 지적도 기준 확인',
          options: { colspan: 4, fill: { color: softBg }, color: C.body, fontSize: 8.8, fontFace: KR, align: 'center' as const },
        }]]),
    ...(hasTotal ? [totalRowCells] : []),
  ];

  const dataRowsCount = Math.max(1, pRows.length) + (hasTotal ? 1 : 0);
  const dataRowH = hasTotal ? 0.30 : 0.34;
  const pTblH = 0.30 + dataRowsCount * dataRowH;
  slide.addTable(tblData, {
    x: mx + 0.14, y: splitY + 0.40, w: leftW - 0.28, h: pTblH,
    colW: [leftW * 0.24, leftW * 0.13, leftW * 0.27, leftW * 0.36 - 0.28],
    rowH: [0.30, ...Array(dataRowsCount).fill(dataRowH)],
    valign: 'middle', autoPage: false,
  });

  const leftFootNotes = [vm.parcelSumMismatchNote, vm.article84Summary, vm.otherLawsNote].filter(Boolean) as string[];
  if (leftFootNotes.length > 0) {
    const noteY = Math.min(splitY + 0.48 + pTblH + 0.12, splitY + splitH - 0.92);
    slide.addText(leftFootNotes.join('\n'), {
      x: mx + 0.14, y: noteY, w: leftW - 0.28, h: Math.max(0.30, splitY + splitH - noteY - 0.08),
      fontFace: KR, fontSize: 8.2, color: C.body, margin: 0, valign: 'top', shrinkText: true,
    });
  }

  // 우측: 명도 · 도로 · 인허가 실사 체크리스트
  slide.addShape('rect', {
    x: rightX, y: splitY, w: rightW, h: splitH,
    fill: { color: softBg }, line: { color: C.line, width: 0.7 },
  });
  slide.addShape('rect', {
    x: rightX, y: splitY, w: rightW, h: 0.04, fill: { color: C.brass },
  });
  slide.addText('명도 · 접도 · 인허가 핵심 검토', {
    x: rightX + 0.16, y: splitY + 0.12, w: rightW - 0.32, h: 0.26,
    fontFace: KR, fontSize: 10.4, bold: true, color: C.ink, margin: 0,
  });

  vm.checklistRows.slice(0, 4).forEach((cr, ci) => {
    const cy = splitY + 0.48 + ci * 0.72;
    slide.addShape('line', {
      x: rightX + 0.16, y: cy, w: rightW - 0.32, h: 0, line: { color: C.line, width: 0.5 },
    });
    slide.addText(cr.label, {
      x: rightX + 0.16, y: cy + 0.06, w: rightW - 0.32, h: 0.20,
      fontFace: KR, fontSize: 8.8, bold: true, color: isDark ? 'FBBF24' : (C.brassD || C.brass), margin: 0,
    });
    slide.addText(cr.value, {
      x: rightX + 0.16, y: cy + 0.28, w: rightW - 0.32, h: 0.38,
      fontFace: KR, fontSize: 9.0, color: C.ink, margin: 0, valign: 'top', shrinkText: true,
    });
  });

  slide.addText(vm.legalNotice, {
    x: mx, y: 6.38, w: cw, h: 0.24,
    fontFace: KR, fontSize: 8.2, color: C.mute, margin: 0, shrinkText: true,
  });

  if (input.watermarkText) L.watermark(slide, input.watermarkText, false);
  L.foot(slide, input.slideNum, input.docno);
  return { slide, warnings };
}
