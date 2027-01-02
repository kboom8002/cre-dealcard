import { triageLandUseRegulations } from '@/lib/external/land-use-api';
import { formatPyeong } from '@/lib/utils/area-conversion';
import { esc, hex, renderSlideChrome } from './vector-shared';
import { LIVE_LAND_SOURCE_LABEL } from '../../pptx/binder/data-provenance';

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
  const isStatutoryLimitOnly = Boolean(data.ssot?.bcr_far_is_statutory_limit === true) && !(Number(data.enrichment?.buildingRegister?.bcRat ?? 0) > 0);
  const bcrActual = isStatutoryLimitOnly ? 0 : (Number(data.ssot?.bcr_pct ?? data.enrichment?.buildingRegister?.bcRat ?? 0) || 0);
  const farActual = isStatutoryLimitOnly ? 0 : (Number(data.ssot?.far_pct ?? data.enrichment?.buildingRegister?.vlRat ?? 0) || 0);
  const bcrMax = Number(data.legalLimits?.bcrMax ?? (isStatutoryLimitOnly ? (data.ssot?.bcr_max_pct ?? data.ssot?.bcr_pct ?? 0) : 0)) || 0;
  const farMax = Number(data.legalLimits?.farMax ?? (isStatutoryLimitOnly ? (data.ssot?.far_max_pct ?? data.ssot?.far_pct ?? 0) : 0)) || 0;
  const isBlindLand = Boolean(data.isBlind);
  const cadUri = isBlindLand ? '' : (data.resolvedCadastralDataUri || data.cadastralImage || '');
  const legend: Array<{ label: string; fillColor: string; borderColor: string }> = Array.isArray(
    data.zoningLegend,
  )
    ? data.zoningLegend
    : [];
  const markerTarget = data.resolvedCadastralMarkerMeta?.target;
  const badgeLeftPct = markerTarget ? Math.max(14, Math.min(86, markerTarget.x * 100)) : 50;
  const badgeTopPct = markerTarget ? Math.max(16, Math.min(82, markerTarget.y * 100)) : 50;

  const triagedOther = triageLandUseRegulations(confirm);
  const otherLawsHtml =
    triagedOther.primaryText || triagedOther.secondaryText
      ? `${triagedOther.tier1Items
          .map(
            (item, idx) =>
              `${idx > 0 ? '<span style="color:var(--mute);font-weight:400;"> · </span>' : ''}<strong${item.isCritical ? ' class="crit"' : ''}>${esc(item.text)}</strong>`,
          )
          .join('')}${triagedOther.secondaryText ? `<div class="sub-extra">${esc(triagedOther.secondaryText)}</div>` : ''}`
      : esc(
          data.brokerRegulationText
            ? '공적장부 원문 대조 필요 (하단 중개인 확인 규제 참조)'
            : confirm.source === 'vworld_api' || confirm.source === 'offline_snapshot'
              ? '별도 지정 행위제한 없음 (공적장부 기준)'
              : '국토계획법 외 다른 법령상 지역·지구 지정사항은 실사 단계에서 토지이용계획확인서 원문으로 확인합니다.',
        );

  const ordRefLabel =
    !bcrMax && !farMax && !data.blindDensityLabel && data.ordinanceReference?.referenceLabel
      ? String(data.ordinanceReference.referenceLabel)
      : '';
  const ordCapMatch = ordRefLabel.match(/(\d+(?:\.\d+)?)\s*%\s*\/\s*(\d+(?:\.\d+)?)\s*%/);
  const effectiveBcrMax =
    bcrMax > 0
      ? bcrMax
      : Number(data.ordinanceReference?.bcrMax ?? (ordCapMatch ? ordCapMatch[1] : 0)) || 0;
  const effectiveFarMax =
    farMax > 0
      ? farMax
      : Number(data.ordinanceReference?.farMax ?? (ordCapMatch ? ordCapMatch[2] : 0)) || 0;

  const zoningShares: Array<{ zone: string; areaSqm?: number; totalAreaSqm?: number; sharePct: number }> =
    Array.isArray(data.zoningShares) && data.zoningShares.length >= 2 ? data.zoningShares : [];
  const nativeLotBadge = String(data.nativeLotBadge || '').trim();
  const sitePhysicalSummary = String(data.sitePhysicalSummary || '').trim();

  const parcelRows: Array<{ jibun?: string; landCategory?: string; areaSqm?: number; zoning?: string }> =
    Array.isArray(data.parcelRows)
      ? data.parcelRows
      : Array.isArray(data.body?.parcels)
        ? data.body.parcels
        : [];
  const parcelTableHtml =
    !isBlindLand && parcelRows.length >= 2
      ? `<div class="land-section">
          <div class="sec-sub-label">구성 필지 (${parcelRows.length}필지)</div>
          <table class="kv-clean compact">
            <tbody>
              ${parcelRows
                .slice(0, 6)
                .map((p, idx) => {
                  const preformattedArea = String((p as any).areaText || '').trim();
                  const pArea = Number(p.areaSqm ?? (p as any).area_sqm ?? (p as any).areaM2 ?? 0);
                  const pJibun = String(p.jibun ?? (p as any).address ?? `필지 ${idx + 1}`).trim();
                  const pCat = String(p.landCategory ?? (p as any).jimok ?? (p as any).land_category ?? '대').trim();
                  const areaTxt =
                    preformattedArea && preformattedArea !== '-'
                      ? preformattedArea
                      : pArea > 0
                        ? `${pArea.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}㎡ (${formatPyeong(pArea, 2)}평)`
                        : '확인 중';
                  return `<tr><th>${esc(pJibun)} (${esc(pCat)})</th><td>${esc(areaTxt)}</td></tr>`;
                })
                .join('')}
            </tbody>
          </table>
        </div>`
      : '';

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
    ${parcelTableHtml}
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
              ${otherLawsHtml}
              ${
                /토지거래(?:계약에관한)?허가/.test(`${triagedOther.primaryText} ${triagedOther.secondaryText} ${String(confirm.otherLaws || '')}`)
                  ? `<div class="sub-extra">※ 비주택(근린생활시설 등) 매매의 허가 대상 여부는 관할 구청 확인 필요</div>`
                  : ''
              }
              ${
                confirm.otherLawsExtraNote
                  ? `<div class="sub-extra">${esc(confirm.otherLawsExtraNote)}</div>`
                  : ''
              }
            </td>
          </tr>
          ${
            data.brokerRegulationText
              ? `<tr><th>${data.isV25 ? '실사 확인 대상 규제 항목 (중개인 제기 · 공부 대조 전)' : '중개인 제공 규제 사항 (공적장부 대조 전)'}</th><td>${esc(String(data.brokerRegulationText))}</td></tr>`
              : ''
          }
        </tbody>
      </table>
    </div>
    ${
      typeof data.blindDensityLabel === 'string' && data.blindDensityLabel.trim()
        ? `<div class="land-density">
            <div class="sec-sub-label">건축 밀도 (개략)</div>
            <div class="density-bars"><div style="font-size:12px;font-weight:700;color:var(--ink2);">${esc(data.blindDensityLabel.trim())}</div></div>
          </div>`
        : bcrActual > 0 || farActual > 0
          ? `<div class="land-density">
              <div class="sec-sub-label">${bcrMax > 0 || farMax > 0 ? '건축 밀도 · 공법 한도 대비 현황' : '건축 밀도 · 건축물대장 현황'}</div>
              <div class="density-bars">
                ${
                  bcrActual > 0
                    ? `<div class="db-row">
                        <span class="db-lbl">건폐율</span>
                        <div class="db-track"><div class="db-fill" style="width:${Math.min(100, Math.round((bcrActual / (effectiveBcrMax > 0 ? effectiveBcrMax : 100)) * 100))}%"></div></div>
                        <span class="db-val">${bcrActual.toFixed(2)}%${effectiveBcrMax > 0 ? ` / 상한 ${effectiveBcrMax}%` : ''}</span>
                      </div>`
                    : ''
                }
                ${
                  farActual > 0
                    ? `<div class="db-row">
                        <span class="db-lbl">용적률</span>
                        <div class="db-track"><div class="db-fill brass" style="width:${Math.min(100, Math.round((farActual / (effectiveFarMax > 0 ? effectiveFarMax : Math.max(farActual, 500))) * 100))}%"></div></div>
                        <span class="db-val">${farActual.toFixed(2)}%${effectiveFarMax > 0 ? ` / 상한 ${effectiveFarMax}%` : ''}</span>
                      </div>`
                    : ''
                }
                ${ordRefLabel ? `<div class="ord-note">※ ${esc(ordRefLabel)}</div>` : ''}
              </div>
            </div>`
          : bcrMax > 0 || farMax > 0
            ? `<div class="land-density">
                <div class="sec-sub-label">건축 밀도 · 용도지역 법정 상한</div>
                <div class="density-bars">
                  <div style="font-size:12px;font-weight:700;color:var(--ink);">건폐율 ${bcrMax > 0 ? `${bcrMax}% 이하` : '확인 필요'} · 용적률 ${farMax > 0 ? `${farMax}% 이하` : '확인 필요'}</div>
                  <div class="ord-note">※ 서울시 도시계획조례 기준 법정 상한 · 건축물대장 기재값 및 지구단위계획 별도 확인</div>
                </div>
              </div>`
          : ordRefLabel
            ? `<div class="land-density">
                <div class="sec-sub-label">건축 밀도 · 조례 참고</div>
                <div class="density-bars"><div class="ord-note" style="margin-top:0;">※ ${esc(ordRefLabel)}</div></div>
              </div>`
            : ''
    }
    <div class="src-note">${esc(data.source || LIVE_LAND_SOURCE_LABEL)}</div>
  </div>`;

  const calloutHtml =
    zoningShares.length >= 2
      ? `<div class="cad-callout">
          ${zoningShares
            .slice(0, 3)
            .map((z) => {
              const pctStr = Number(z.sharePct).toFixed(1);
              if (z.totalAreaSqm && z.totalAreaSqm > 0) {
                const partArea = Math.round((z.totalAreaSqm * Number(z.sharePct)) / 100);
                return `<div>• ${esc(z.zone)}: 총 ${Math.round(z.totalAreaSqm).toLocaleString('ko-KR')}㎡ 중 ${pctStr}% (${partArea.toLocaleString('ko-KR')}㎡ · ${formatPyeong(partArea, 1)}평)</div>`;
              }
              return `<div>• ${esc(z.zone)}: ${pctStr}%</div>`;
            })
            .join('')}
          ${data.article84Note?.summary ? `<div class="sub-extra" style="margin-top:3px;">${esc(String(data.article84Note.summary))}</div>` : ''}
        </div>`
      : '';

  const rightHtml = isBlindLand
    ? `<div class="land-right" style="justify-content:center;">
        <div class="cad-map-box" style="display:flex;align-items:center;justify-content:center;padding:24px;background:var(--tint);border:1px solid var(--line);">
          <div style="text-align:center;color:var(--body);font-size:13px;line-height:1.6;">
            <strong style="display:block;color:var(--ink);font-size:14.5px;margin-bottom:6px;">상세 위치 · 지적도 비공개</strong>
            지번과 필지 경계선이 표시된 지적도는 비밀유지계약 체결 후 별도 안내합니다.
          </div>
        </div>
      </div>`
    : `<div class="land-right">
    <div class="cad-map-box">
      ${
        cadUri
          ? `<img src="${esc(cadUri)}" alt="${nativeLotBadge.includes('외 ') ? '다필지 지적도' : '본건 지적도'}" />
             <div class="cad-pin" style="left:${badgeLeftPct.toFixed(1)}%;top:${badgeTopPct.toFixed(1)}%;">본건</div>
             ${nativeLotBadge && nativeLotBadge.length <= 24 ? `<div class="cad-lot-pill" style="left:${badgeLeftPct.toFixed(1)}%;top:${Math.min(88, badgeTopPct + 6.5).toFixed(1)}%;">${esc(nativeLotBadge)}</div>` : ''}
             ${!data.enrichment?.cadastralMapImage && !data.body?.cadastralImage ? '<div style="position:absolute;top:10px;left:10px;background:rgba(255,255,255,0.92);border:1px solid var(--line);border-radius:4px;padding:3px 8px;font-size:10.5px;font-weight:700;color:var(--ink2);">위치 모식도 · 공적 지적도 원문은 실사 단계에서 확인</div>' : ''}
             ${calloutHtml}`
          : `<div class="photo-empty">지적도 이미지를 불러오지 못했습니다. 토지이용계획확인서 원문은 실사 단계에서 확인합니다.</div>`
      }
    </div>
    ${
      cadUri && legend.length > 0
        ? `<div class="cad-legend">
            ${legend
              .slice(0, 5)
              .map(
                (lg) =>
                  `<div class="cl-item"><span class="cl-swatch" style="background:${hex(lg.fillColor, 'FEE2E2')};border-color:${hex(lg.borderColor, 'EF4444')}"></span><span>${esc(lg.label)}</span></div>`,
              )
              .join('')}
            ${sitePhysicalSummary ? `<div class="cad-site-phys">${esc(sitePhysicalSummary)}</div>` : ''}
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
