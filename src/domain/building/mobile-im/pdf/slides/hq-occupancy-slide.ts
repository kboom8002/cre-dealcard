/**
 * @file hq-occupancy-slide.ts
 * @description A28 — 사옥형(owner_occupied) 전용 점유·인도 및 공간 활용 Vector HTML 슬라이드 (Basic IM v2.5).
 */
import type { HqOccupancyVm } from '../../viewmodel/posture-v25/hq-occupancy-vm';
import { esc, renderSlideChrome } from './vector-shared';

export function renderHqOccupancySlide(
  slideNum: number,
  kicker: string,
  title: string,
  data: any,
  docno: string,
  wm?: string,
): string {
  const vm = data?.vm as HqOccupancyVm | undefined;

  if (!vm) {
    return renderSlideChrome(
      slideNum,
      kicker || 'HQ OCCUPANCY',
      title || '점유·인도 및 공간 활용',
      docno,
      `<div class="v25-empty-box">
        <div class="v25-empty-title">사옥 점유·인도 현황 확인 안내</div>
        <p>층별 점유자 및 매도인 명도 특약 조건을 실사 단계에서 확인하고 건축물대장 층별 면적과 대조하십시오.</p>
      </div>`,
      { watermarkText: wm },
    );
  }

  const rowsHtml =
    vm.rows.length > 0
      ? vm.rows
          .slice(0, 6)
          .map((r) => {
            const confirmed = r.bucket === 'vacated' || r.bucket === 'written_agreement';
            return `<tr>
              <td class="ctr"><b>${esc(r.floor)}</b></td>
              <td>${esc(r.use)}</td>
              <td class="num">${esc(r.areaDisplay)}</td>
              <td class="${confirmed ? 'v25-confirmed-cell' : ''}">${esc(r.handoverLabel)}</td>
              <td>${esc(r.planLabel)}</td>
            </tr>`;
          })
          .join('')
      : `<tr><td colspan="5" class="ctr">층별 점유·면적 세부 내역은 건축물대장 및 매도인 확인 서류 기준으로 별도 확정합니다.</td></tr>`;

  const chipsHtml = vm.suitabilityChips
    .slice(0, 4)
    .map(
      (c) => `<div class="v25-hq-chip">
        <span>${esc(c.label)}</span>
        <b>${esc(c.value)}</b>
      </div>`,
    )
    .join('');

  const bodyHtml = `<div class="v25-hq-occ">
    <div class="v25-hq-top">
      <div class="v25-hq-banner">
        <div class="v25-hq-headline">${esc(vm.bannerHeadline)}</div>
        <div class="v25-hq-subline">${esc(vm.bannerSubline)}</div>
      </div>
      <div class="v25-hq-usable-card">
        <span>${esc(vm.usableCardTitle || '입주 가능 면적')}</span>
        <b class="${vm.mode === 'numeric' ? 'accent' : ''}">${esc(vm.immediateUsableLabel)}</b>
        <small>${esc(vm.immediateUsableSub)}</small>
      </div>
    </div>
    <table class="rr-table v25-hq-table">
      <thead>
        <tr>
          <th style="width:11%;">층·호</th>
          <th style="width:20%;">대장 용도</th>
          <th style="width:21%;">면적</th>
          <th style="width:24%;">점유·인도 협의 상태</th>
          <th style="width:24%;">활용 계획</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <div class="v25-hq-chips">${chipsHtml}</div>
    ${vm.taxAndRiskFlags.length > 0 ? `<div class="v25-flag-strip">${esc(vm.taxAndRiskFlags.join(' · '))}</div>` : ''}
    <div class="v25-legal-line">${esc(vm.legalNotice)}</div>
  </div>`;

  return renderSlideChrome(
    slideNum,
    kicker || 'HQ OCCUPANCY',
    title || '점유·인도 및 공간 활용',
    docno,
    bodyHtml,
    { watermarkText: wm },
  );
}
