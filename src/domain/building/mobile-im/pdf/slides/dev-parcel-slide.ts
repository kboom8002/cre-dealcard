/**
 * @file dev-parcel-slide.ts
 * @description A29 — 신축·개발부지형(development) 개발 규모·필지 및 명도 검토 Vector HTML 슬라이드 (Basic IM v2.5).
 */
import type { DevLandParcelVm } from '../../viewmodel/posture-v25/dev-land-parcel-vm';
import { esc, renderSlideChrome } from './vector-shared';

export function renderDevParcelSlide(
  slideNum: number,
  kicker: string,
  title: string,
  data: any,
  docno: string,
  wm?: string,
): string {
  const vm = data?.vm as DevLandParcelVm | undefined;

  if (!vm) {
    return renderSlideChrome(
      slideNum,
      kicker || 'DEVELOPMENT SCALE',
      title || '개발 규모·필지 및 명도 검토',
      docno,
      `<div class="v25-empty-box">
        <div class="v25-empty-title">개발 규모 및 필지 검토 안내</div>
        <p>토지이용계획확인원 기준 조례 용적률과 가설계안, 접면도로·명도 조건을 실사 단계에서 확인하십시오.</p>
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
        <small>${esc(k.sub)}</small>
      </div>`,
    )
    .join('');

  const totalRowHtml =
    vm.parcels.length > 0 && vm.parcelTotalRow
      ? `<tr class="rr-total">
          <td><b>${esc(vm.parcelTotalRow.countLabel)}</b></td>
          <td class="ctr">-</td>
          <td class="num"><b>${esc(vm.parcelTotalRow.areaDisplay)}</b></td>
          <td><b>${esc(vm.parcelTotalRow.zoningSummary)}</b></td>
        </tr>`
      : '';

  const parcelRowsHtml =
    vm.parcels.length > 0
      ? vm.parcels
          .slice(0, 5)
          .map(
            (p) => `<tr>
              <td><b>${esc(p.jibun)}</b></td>
              <td class="ctr">${esc(p.jimok)}</td>
              <td class="num">${esc(p.areaDisplay)}</td>
              <td>${esc(p.zoning)}</td>
            </tr>`,
          )
          .join('') + totalRowHtml
      : `<tr><td colspan="4" class="ctr">필지별 상세는 토지이용계획확인원 및 지적도 기준 확인</td></tr>`;

  const leftFootNotes = [vm.parcelSumMismatchNote, vm.article84Summary, vm.otherLawsNote].filter(Boolean) as string[];

  const bodyHtml = `<div class="v25-dev-wrap">
    <div class="v25-kpi-4">${kpisHtml}</div>
    <div class="v25-dev-split">
      <div class="v25-panel-card">
        <div class="v25-panel-head">${esc(vm.parcelHeaderNote ? `필지 및 용도지역 현황 (${vm.parcelHeaderNote})` : '필지 및 용도지역 현황')}</div>
        <table class="rr-table v25-compact-table">
          <thead>
            <tr>
              <th>지번/구획</th>
              <th>지목</th>
              <th>면적</th>
              <th>용도지역</th>
            </tr>
          </thead>
          <tbody>${parcelRowsHtml}</tbody>
        </table>
        ${
          leftFootNotes.length > 0
            ? `<div class="v25-panel-notes">${leftFootNotes.map((n) => `<div>${esc(n)}</div>`).join('')}</div>`
            : ''
        }
      </div>
      <div class="v25-panel-card tint accent-top">
        <div class="v25-panel-head">명도 · 접도 · 인허가 핵심 검토</div>
        <div class="v25-chk-list">
          ${vm.checklistRows
            .slice(0, 4)
            .map(
              (c) => `<div class="v25-chk-item">
                <span>${esc(c.label)}</span>
                <p>${esc(c.value)}</p>
              </div>`,
            )
            .join('')}
        </div>
      </div>
    </div>
    <div class="v25-legal-line">${esc(vm.legalNotice)}</div>
  </div>`;

  return renderSlideChrome(
    slideNum,
    kicker || 'DEVELOPMENT SCALE',
    title || '개발 규모·필지 및 명도 검토',
    docno,
    bodyHtml,
    { watermarkText: wm },
  );
}
