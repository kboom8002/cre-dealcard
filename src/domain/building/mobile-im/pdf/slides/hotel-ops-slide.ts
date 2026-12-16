/**
 * @file hotel-ops-slide.ts
 * @description A30 — 운영형(operating) 전용 운영 실적 및 운영 구조 Vector HTML 슬라이드 (Basic IM v2.5).
 */
import type { HotelOpsVm } from '../../viewmodel/posture-v25/hotel-ops-vm';
import { esc, renderSlideChrome } from './vector-shared';

export function renderHotelOpsSlide(
  slideNum: number,
  kicker: string,
  title: string,
  data: any,
  docno: string,
  wm?: string,
): string {
  const vm = data?.vm as HotelOpsVm | undefined;

  if (!vm) {
    return renderSlideChrome(
      slideNum,
      kicker || 'OPERATING PERFORMANCE',
      title || '운영 실적 및 운영 구조',
      docno,
      `<div class="v25-empty-box">
        <div class="v25-empty-title">운영 실적 및 계약 확인 안내</div>
        <p>최근 3개년 결산 손익·월별 OCC·ADR 내역과 운영 구조(직영·위탁·임대) 및 FF&amp;E·고용 승계 조건을 확인하십시오.</p>
      </div>`,
      { watermarkText: wm },
    );
  }

  const kpisHtml = vm.kpis
    .slice(0, 4)
    .map(
      (k) => `<div class="v25-kpi-card${k.accent ? ' accent' : ''}">
        <span>${esc(k.label)}</span>
        <b class="${k.accent ? 'accent' : ''}">${esc(k.value)}</b>
        <small>${esc(k.sourceAndPeriod)}</small>
      </div>`,
    )
    .join('');

  const reqBoxHtml =
    vm.mode === 'verification' && vm.verificationRequests.length > 0
      ? `<div class="v25-req-box">
          <div class="v25-panel-head">운영 실적 미제출 — 실사 시 요청 자료 목록</div>
          <ul>${vm.verificationRequests.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
        </div>`
      : '';

  const bodyHtml = `<div class="v25-hotel-wrap">
    <div class="v25-kpi-4">${kpisHtml}</div>
    ${reqBoxHtml}
    <div class="v25-split-grid">
      <div class="v25-panel-card accent-top">
        <div class="v25-panel-head">시설 인허가 · 객실 구성</div>
        <table class="v25-sc-table">
          <tbody>${vm.facilityRows.map((r) => `<tr><th>${esc(r.label)}</th><td>${esc(r.value)}</td></tr>`).join('')}</tbody>
        </table>
      </div>
      <div class="v25-panel-card accent-top">
        <div class="v25-panel-head">운영 구조 · 계약 · 고용 승계</div>
        <table class="v25-sc-table">
          <tbody>${vm.governanceRows.map((r) => `<tr><th>${esc(r.label)}</th><td>${esc(r.value)}</td></tr>`).join('')}</tbody>
        </table>
      </div>
    </div>
    <div class="v25-flag-strip">${esc(vm.gopNotice)}</div>
    <div class="v25-legal-line">${esc(vm.legalNotice)}</div>
  </div>`;

  return renderSlideChrome(
    slideNum,
    kicker || 'OPERATING PERFORMANCE',
    title || '운영 실적 및 운영 구조',
    docno,
    bodyHtml,
    { watermarkText: wm },
  );
}
