/**
 * @file a30-hotel-ops.ts
 * @description A30 — 운영형(operating) 전용 운영 실적 및 운영 구조 아키타입 (Basic IM v2.5).
 */
import * as L from '../imlib';
import { C, KR, NUM } from '../imlib';
import type { ArchetypeInput, ArchetypeOutput } from './a01-cover';
import type { HotelOpsVm } from '../../viewmodel/posture-v25/hotel-ops-vm';

export function buildA30HotelOps(input: ArchetypeInput): ArchetypeOutput {
  const slide = L.light(input.pres);
  const warnings: string[] = [];
  const d = input.data ?? {};
  const vm = d.vm as HotelOpsVm | undefined;

  L.head(slide, input.slideNum, d.kicker || 'OPERATING PERFORMANCE', d.title || '운영 실적 및 운영 구조');

  const edSpec = L.getEditionSpec();
  const isDark = edSpec.isDarkCanvas;
  const mx = L.getMarginX();
  const cw = L.getContentW();

  if (!vm) {
    L.callout(
      slide, mx, 1.60, cw, 1.80, 'info',
      '운영 실적 및 계약 확인 안내',
      '• 최근 3개년 결산 손익 및 월별 OCC·ADR 정산 내역을 확인합니다.\n• 운영 구조(직영·위탁·임대) 및 FF&E 적립·고용 승계 조건을 검토하십시오.',
    );
    if (input.watermarkText) L.watermark(slide, input.watermarkText, false);
    L.foot(slide, input.slideNum, input.docno);
    return { slide, warnings };
  }

  const cardBg = isDark ? (edSpec.surfaceHex || '141D2E') : (edSpec.surfaceHex || C.bg || 'FFFFFF');
  const softBg = isDark ? '18243E' : C.tint;

  // ── 상단 4 KPI ──
  const kpiGap = 0.16;
  const kpiW = (cw - kpiGap * 3) / 4;
  const kpiH = 1.10;
  vm.kpis.slice(0, 4).forEach((k, idx) => {
    const kx = mx + idx * (kpiW + kpiGap);
    slide.addShape('rect', {
      x: kx, y: 1.48, w: kpiW, h: kpiH,
      fill: { color: cardBg },
      line: { color: k.accent ? C.brass : C.line, width: k.accent ? 0.9 : 0.7 },
    });
    slide.addShape('rect', {
      x: kx, y: 1.48, w: kpiW, h: 0.04,
      fill: { color: k.accent ? C.brass : C.slate },
    });
    slide.addText(k.label, {
      x: kx + 0.12, y: 1.56, w: kpiW - 0.24, h: 0.22,
      fontFace: KR, fontSize: 8.6, bold: true, color: C.mute, margin: 0, shrinkText: true,
    });
    slide.addText(k.value, {
      x: kx + 0.12, y: 1.80, w: kpiW - 0.24, h: 0.36,
      fontFace: /[가-힣㎡]/.test(k.value) ? KR : NUM, fontSize: 12.2, bold: true,
      color: k.accent ? (isDark ? 'FBBF24' : C.brassD || C.brass) : C.ink,
      margin: 0, shrinkText: true,
    });
    slide.addText(k.sourceAndPeriod, {
      x: kx + 0.12, y: 2.20, w: kpiW - 0.24, h: 0.30,
      fontFace: KR, fontSize: 7.9, color: C.body, margin: 0, shrinkText: true,
    });
  });

  // ── 중단: 실적 미제출 시 요청 자료 목록 박스 ──
  let botY = 2.76;
  if (vm.mode === 'verification' && vm.verificationRequests.length > 0) {
    const reqH = 1.18;
    slide.addShape('rect', {
      x: mx, y: botY, w: cw, h: reqH,
      fill: { color: softBg }, line: { color: C.brass, width: 0.8 },
    });
    slide.addShape('rect', { x: mx, y: botY, w: 0.06, h: reqH, fill: { color: C.brass } });
    slide.addText('운영 실적 미제출 — 실사 시 요청 자료 목록', {
      x: mx + 0.16, y: botY + 0.08, w: cw - 0.32, h: 0.24,
      fontFace: KR, fontSize: 10.0, bold: true, color: C.ink, margin: 0,
    });
    slide.addText(vm.verificationRequests.map((r) => `• ${r}`).join('\n'), {
      x: mx + 0.16, y: botY + 0.34, w: cw - 0.32, h: reqH - 0.40,
      fontFace: KR, fontSize: 8.8, color: C.body, margin: 0, valign: 'top',
    });
    botY += reqH + 0.16;
  }

  // ── 하단 좌·우: 인허가·객실 / 운영 구조·계약 ──
  const botH = Math.max(1.80, 5.98 - botY);
  const halfW = Number(((cw - 0.24) / 2).toFixed(2));
  const panels = [
    { x: mx, title: '시설 인허가 · 객실 구성', rows: vm.facilityRows },
    { x: mx + halfW + 0.24, title: '운영 구조 · 계약 · 고용 승계', rows: vm.governanceRows },
  ];
  panels.forEach(({ x, title, rows }) => {
    slide.addShape('rect', {
      x, y: botY, w: halfW, h: botH,
      fill: { color: cardBg }, line: { color: C.line, width: 0.7 },
    });
    slide.addShape('rect', { x, y: botY, w: halfW, h: 0.04, fill: { color: C.brass } });
    slide.addText(title, {
      x: x + 0.16, y: botY + 0.10, w: halfW - 0.32, h: 0.26,
      fontFace: KR, fontSize: 10.2, bold: true, color: C.ink, margin: 0,
    });
    const rowStep = Math.min(0.62, (botH - 0.46) / Math.max(1, rows.length));
    rows.forEach((r, ri) => {
      const ry = botY + 0.42 + ri * rowStep;
      slide.addShape('line', {
        x: x + 0.16, y: ry, w: halfW - 0.32, h: 0, line: { color: C.line, width: 0.5 },
      });
      slide.addText(r.label, {
        x: x + 0.16, y: ry + 0.04, w: halfW * 0.36, h: rowStep - 0.08,
        fontFace: KR, fontSize: 8.8, bold: true, color: C.mute, margin: 0, valign: 'middle', shrinkText: true,
      });
      slide.addText(r.value, {
        x: x + 0.16 + halfW * 0.36, y: ry + 0.04, w: halfW * 0.64 - 0.32, h: rowStep - 0.08,
        fontFace: KR, fontSize: 9.0, bold: true, color: C.ink, align: 'right', valign: 'middle', margin: 0, shrinkText: true,
      });
    });
  });

  slide.addText(vm.gopNotice, {
    x: mx, y: 6.08, w: cw, h: 0.22,
    fontFace: KR, fontSize: 8.3, color: C.ink2, margin: 0, shrinkText: true,
  });
  slide.addText(vm.legalNotice, {
    x: mx, y: 6.38, w: cw, h: 0.24,
    fontFace: KR, fontSize: 8.2, color: C.mute, margin: 0, shrinkText: true,
  });

  if (input.watermarkText) L.watermark(slide, input.watermarkText, false);
  L.foot(slide, input.slideNum, input.docno);
  return { slide, warnings };
}
