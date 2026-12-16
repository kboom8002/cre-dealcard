import { esc, hex, renderSlideChrome } from './vector-shared';

export function renderLandSlide(
  slideNum: number,
  kicker: string,
  title: string,
  data: any,
  docno: string,
  wm?: string,
): string {
  const overviewRows: Array<[string, string]> = Array.isArray(data.overviewRows)
    ? data.overviewRows
    : [];
  const confirm = data.landUseConfirm || {};
  const bcrActual = Number(data.ssot?.bcr_pct ?? data.enrichment?.buildingRegister?.bcRat ?? 0) || 0;
  const farActual = Number(data.ssot?.far_pct ?? data.enrichment?.buildingRegister?.vlRat ?? 0) || 0;
  const bcrMax = Number(data.legalLimits?.bcrMax ?? 0) || 0;
  const farMax = Number(data.legalLimits?.farMax ?? 0) || 0;
  const cadUri = data.resolvedCadastralDataUri || data.cadastralImage || '';
  const legend: Array<{ label: string; fillColor: string; borderColor: string }> = Array.isArray(
    data.zoningLegend,
  )
    ? data.zoningLegend
    : [];
  const markerTarget = data.resolvedCadastralMarkerMeta?.target;
  const badgeLeftPct = markerTarget ? Math.max(14, Math.min(86, markerTarget.x * 100)) : 50;
  const badgeTopPct = markerTarget ? Math.max(16, Math.min(82, markerTarget.y * 100)) : 50;

  const leftHtml = `<div class="land-left">
    <div class="land-section">
      <div class="sec-sub-label">토지개요</div>
      <table class="kv-clean compact">
        <tbody>
          ${overviewRows
            .slice(0, 6)
            .map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`)
            .join('')}
        </tbody>
      </table>
    </div>
    <div class="land-section">
      <div class="sec-sub-label">토지이용계획</div>
      <table class="kv-clean compact">
        <tbody>
          <tr>
            <th>「국토의 계획 및 이용에 관한 법률」 지역·지구등</th>
            <td>${esc(confirm.nationalLaw || data.ssot?.zoning || '-')}</td>
          </tr>
          <tr>
            <th>다른 법령 등에 따른 지역·지구등</th>
            <td>
              ${esc(
                confirm.otherLaws ||
                  confirm.otherLawSummary ||
                  (data.brokerRegulationText
                    ? '공적장부 원문 대조 필요 (하단 중개인 확인 규제 참조)'
                    : confirm.source === 'vworld_api' || confirm.source === 'offline_snapshot'
                      ? '별도 지정 행위제한 없음 (공적장부 기준)'
                      : '다른 법령 지정 여부는 본 자료에서 미조회 — 실사 시 토지이용계획확인서 원문 확인'),
              )}
              ${
                confirm.otherLawsExtraNote
                  ? `<div class="sub-extra">${esc(confirm.otherLawsExtraNote)}</div>`
                  : ''
              }
            </td>
          </tr>
          ${
            data.brokerRegulationText
              ? `<tr><th>중개인 제공 규제 사항 (공적장부 대조 전)</th><td>${esc(String(data.brokerRegulationText))}</td></tr>`
              : ''
          }
        </tbody>
      </table>
    </div>
    ${
      typeof data.blindDensityLabel === 'string' && data.blindDensityLabel.trim()
        ? `<div class="land-density">
            <div class="sec-sub-label">건축 밀도 · 개략 안내</div>
            <div class="density-bars"><div style="font-size:12px;font-weight:700;color:var(--ink2);">${esc(data.blindDensityLabel.trim())}</div></div>
          </div>`
        : bcrActual > 0 || farActual > 0
          ? `<div class="land-density">
              <div class="sec-sub-label">건축 밀도 · 공법 한도 대비 현황</div>
              <div class="density-bars">
                ${
                  bcrActual > 0
                    ? `<div class="db-row">
                        <span class="db-lbl">건폐율</span>
                        <div class="db-track"><div class="db-fill" style="width:${Math.min(100, Math.round(bcrActual))}%"></div></div>
                        <span class="db-val">${bcrActual.toFixed(1)}%${bcrMax > 0 ? ` / ${bcrMax}%` : ''}</span>
                      </div>`
                    : ''
                }
                ${
                  farActual > 0
                    ? `<div class="db-row">
                        <span class="db-lbl">용적률</span>
                        <div class="db-track"><div class="db-fill brass" style="width:${Math.min(100, Math.round((farActual / (farMax > 0 ? farMax : Math.max(farActual, 500))) * 100))}%"></div></div>
                        <span class="db-val">${farActual.toFixed(1)}%${farMax > 0 ? ` / ${farMax}%` : ''}</span>
                      </div>`
                    : ''
                }
              </div>
            </div>`
          : ''
    }
    <div class="src-note">${esc(data.source || '출처: 토지이음(eum.go.kr) · V-World 공적장부')}</div>
  </div>`;

  const rightHtml = `<div class="land-right">
    <div class="cad-map-box">
      ${
        cadUri
          ? `<img src="${esc(cadUri)}" alt="다필지 지적도" />
             <div class="cad-pin" style="left:${badgeLeftPct.toFixed(1)}%;top:${badgeTopPct.toFixed(1)}%;">본건</div>
             ${!data.enrichment?.cadastralMapImage && !data.body?.cadastralImage ? '<div style="position:absolute;top:10px;left:10px;background:rgba(255,255,255,0.92);border:1px solid var(--line);border-radius:4px;padding:3px 8px;font-size:10.5px;font-weight:700;color:var(--ink2);">위치 모식도 · 공적 지적도 원문은 실사 단계에서 확인</div>' : ''}`
          : `<div class="photo-empty">※ 용도지역 개념도 (공적 지적도 원문 실사 확인 필요)</div>`
      }
    </div>
    ${
      legend.length > 0
        ? `<div class="cad-legend">
            ${legend
              .slice(0, 4)
              .map(
                (lg) =>
                  `<div class="cl-item"><span class="cl-swatch" style="background:${hex(lg.fillColor, 'FEE2E2')};border-color:${hex(lg.borderColor, 'EF4444')}"></span><span>${esc(lg.label)}</span></div>`,
              )
              .join('')}
          </div>`
        : ''
    }
  </div>`;

  return renderSlideChrome(
    slideNum,
    kicker || 'LAND & ZONING REGULATION',
    title || '토지 정보',
    docno,
    `<div class="grid-land">${leftHtml}${rightHtml}</div>`,
    { watermarkText: wm },
  );
}
