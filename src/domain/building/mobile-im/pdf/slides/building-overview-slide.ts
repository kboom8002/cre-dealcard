import { esc, renderSlideChrome } from './vector-shared';

export function renderBuildingOverviewSlide(
  slideNum: number,
  kicker: string,
  title: string,
  data: any,
  docno: string,
  wm?: string,
): string {
  const rows: Array<[string, string]> = Array.isArray(data.left?.rows) ? data.left.rows : [];
  const photoUri = data.resolvedPhotoUri || data.photoUrl || '';
  const priceMain = data.priceTable?.value || '';
  const priceLabel = data.priceTable?.label || '매매 희망가';
  const priceUnitVal = data.priceTable2?.value || '';
  const priceUnitLabel = data.priceTable2?.label || '평당 매매단가';

  const devPlanRows: Array<[string, string]> = Array.isArray(data.devPlanRows)
    ? data.devPlanRows.filter((r: any) => Array.isArray(r) && r.length >= 2 && r[0] && r[1])
    : [];

  const leftHtml = `<div class="bldg-left">
    <div class="sec-sub-label">${esc(data.left?.sub || '건축물 개요 및 물리 스펙')}</div>
    <table class="kv-clean${devPlanRows.length > 0 ? ' compact' : ''}">
      <tbody>
        ${rows
          .slice(0, 12)
          .map(
            ([k, v]) =>
              `<tr><th>${esc(k)}</th><td>${esc(String(v || '').replace(/\n/g, ' '))}</td></tr>`,
          )
          .join('')}
      </tbody>
    </table>
    ${
      priceMain || priceUnitVal
        ? `<div class="bldg-price-cards">
            ${
              priceMain
                ? `<div class="bp-card primary"><span>${esc(priceLabel)}</span><b>${esc(priceMain)}</b></div>`
                : ''
            }
            ${
              priceUnitVal
                ? `<div class="bp-card"><span>${esc(priceUnitLabel)}</span><b>${esc(priceUnitVal)}</b></div>`
                : ''
            }
          </div>`
        : ''
    }
    ${
      devPlanRows.length > 0
        ? `<div style="margin-top:8px;background:var(--tint);border:1px solid var(--line);border-left:4px solid var(--brass);border-radius:4px;padding:7px 11px;">
            <div style="font-size:11px;font-weight:900;color:var(--brassInk);margin-bottom:4px;">개발 검토안 (중개인 제공 · 미검증)</div>
            <table class="kv-clean compact" style="background:transparent;border:none;">
              <tbody>
                ${devPlanRows
                  .slice(0, 4)
                  .map(([dk, dv]) => `<tr><th style="background:transparent;width:128px;padding:4px 6px;">${esc(dk)}</th><td style="padding:4px 6px;">${esc(dv)}</td></tr>`)
                  .join('')}
              </tbody>
            </table>
          </div>`
        : ''
    }
  </div>`;

  const rightHtml = `<div class="bldg-right">
    <div class="bldg-photo-wrap">
      ${
        photoUri
          ? `<img src="${esc(photoUri)}" alt="${esc(data.photoCaption || '대상 자산 외관')}" />`
          : `<div class="photo-empty">현장 외관 이미지</div>`
      }
      <div class="photo-cap">${esc(data.photoCaption || (data.isV25 ? '대상 자산 외관 현황' : '대상 자산 외관 및 도로 접면 현황'))}</div>
    </div>
  </div>`;

  return renderSlideChrome(
    slideNum,
    kicker || 'PROPERTY OVERVIEW',
    title || '물건 개요',
    docno,
    `<div class="grid-7-5">${leftHtml}${rightHtml}</div>`,
    { watermarkText: wm },
  );
}
