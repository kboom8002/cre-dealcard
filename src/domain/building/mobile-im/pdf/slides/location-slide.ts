import { poiMarkerFill } from '../../pptx/utils/location-map-overlay';
import { esc, renderSlideChrome } from './vector-shared';

export function renderLocationSlide(
  slideNum: number,
  kicker: string,
  title: string,
  data: any,
  docno: string,
  wm?: string,
): string {
  const brokerMapUri = String(data.resolvedBrokerMapUri || data.brokerMapImage || '').trim();
  const macroRaw = data.macroTransitImage;
  const macroUri = String(
    data.resolvedMacroTransitUri ||
      (typeof macroRaw === 'object' && macroRaw !== null ? macroRaw.base64 ?? macroRaw.data : macroRaw) ||
      '',
  ).trim();
  const macroLabels: any[] = Array.isArray(data.resolvedMacroTransitLabels)
    ? data.resolvedMacroTransitLabels
    : Array.isArray(data.macroTransitLabels)
      ? data.macroTransitLabels
      : typeof macroRaw === 'object' && macroRaw !== null && Array.isArray(macroRaw.labels)
        ? macroRaw.labels
        : [];
  const mapUri = data.resolvedMapDataUri || data.mapImageUrl || '';
  const overlayMeta = data.resolvedOverlayMeta || null;
  const rows: Array<[string, string]> = Array.isArray(data.right?.rows) ? data.right.rows : [];
  const grades: Array<{ label: string; grade: string; basis: string }> = Array.isArray(
    data.right?.locationGrades,
  )
    ? data.right.locationGrades
    : [];

  const legendItems: Array<{ kind: 'poi' | 'walk'; n?: number; fill?: string; text: string }> = [];
  if (!brokerMapUri && !macroUri && overlayMeta?.pois && Array.isArray(overlayMeta.pois)) {
    for (const p of overlayMeta.pois) {
      legendItems.push({
        kind: 'poi',
        n: p.index,
        fill: poiMarkerFill(p.poi?.kind || 'landmark', p.poi?.poiClass),
        text: p.poi?.label || p.poi?.displayName || '',
      });
    }
  }
  if (!brokerMapUri && !macroUri && overlayMeta?.walkCircle) {
    legendItems.push({
      kind: 'walk',
      text: `도보 ${overlayMeta.walkCircle.minutes}분 반경 (약 ${overlayMeta.walkCircle.radiusM}m)`,
    });
  }

  const gradeBadgeMeta = (g: string) => {
    if (g === '우수') return { cls: 'g-good', dots: '●●●●' };
    if (g === '양호') return { cls: 'g-ok', dots: '●●●○' };
    if (g === '보통') return { cls: 'g-mid', dots: '●●○○' };
    if (g === '확인 필요') return { cls: 'g-unk', dots: '—' };
    return { cls: 'g-warn', dots: '●○○○' };
  };

  const rawLocSrc = String(data.left?.source || '').trim();
  const locSourceText = brokerMapUri
    ? String(data.brokerMapCaption || '● 위치도 (중개인 제공)')
    : (macroUri || data.isSyntheticMap) && !/^※\s*비식별/.test(rawLocSrc)
      ? '※ 위치 개념도(자체 작성 · 축척 없음)'
      : rawLocSrc;

  const badgeX = overlayMeta?.target
    ? Math.max(8, Math.min(92, overlayMeta.target.x * 100))
    : 50;
  const badgeY =
    overlayMeta?.targetTopY != null
      ? Math.max(6, Math.min(88, overlayMeta.targetTopY * 100 - 1))
      : overlayMeta?.target
        ? Math.max(8, Math.min(88, overlayMeta.target.y * 100 - 8))
        : 44;

  const isBlindLoc = Boolean(data.isBlind);
  const mapBoxContent = isBlindLoc
    ? `<div style="width:100%;height:100%;display:flex;flex-direction:column;justify-content:center;gap:10px;padding:24px;background:var(--tint);border:1px solid var(--line);border-radius:6px;">
        <div style="font-size:11px;font-weight:800;letter-spacing:0.06em;color:var(--brassInk);">AREA ACCESS OVERVIEW</div>
        <div style="font-size:16px;font-weight:900;color:var(--ink);">일대 교통 · 접근성 안내</div>
        <div style="font-size:12.5px;color:var(--body);line-height:1.6;">정확한 위치·필지 핀 및 반경 상세 지도는 비밀유지계약 체결 후 별도 제공합니다.</div>
      </div>`
    : brokerMapUri
    ? `<img class="fit-contain" src="${esc(brokerMapUri)}" alt="중개인 제공 위치도" />`
    : macroUri
      ? `<img src="${esc(macroUri)}" alt="권역 교통 접근성 약도" />${macroLabels
          .filter((lbl) => lbl?.text)
          .map((lbl) => {
            const xPct = Math.max(2, Math.min(96, Number(lbl.xPct ?? 0.5) * 100));
            const yPct = Math.max(3, Math.min(95, Number(lbl.yPct ?? 0.5) * 100));
            const alignTr =
              lbl.align === 'center'
                ? 'translate(-50%, -50%)'
                : lbl.align === 'right'
                  ? 'translate(-100%, -50%)'
                  : 'translate(0, -50%)';
            const rawColor = String(lbl.color || 'FFFFFF').replace(/^#/, '');
            return `<span class="macro-lbl" style="left:${xPct.toFixed(1)}%;top:${yPct.toFixed(1)}%;transform:${alignTr};color:#${esc(rawColor)};font-weight:${lbl.bold ? '800' : '600'};">${esc(lbl.text)}</span>`;
          })
          .join('')}`
      : mapUri
        ? `<img src="${esc(mapUri)}" alt="입지 위치도" />
           <div class="loc-target-badge" style="left:${badgeX.toFixed(1)}%;top:${badgeY.toFixed(1)}%;">본건</div>`
        : `<div class="photo-empty">입지 지도 정보 없음</div>`;

  const leftHtml = `<div class="loc-left">
    <div class="loc-map-box">
      ${mapBoxContent}
    </div>
    ${
      legendItems.length > 0
        ? `<div class="loc-legend-grid">
            ${legendItems
              .slice(0, 6)
              .map((item) =>
                item.kind === 'poi'
                  ? `<div class="ll-item"><span class="ll-num" style="background:${esc(item.fill || '#132A3A')}">${item.n}</span><span>${esc(item.text)}</span></div>`
                  : `<div class="ll-item"><span class="ll-walk">╌</span><span>${esc(item.text)}</span></div>`,
              )
              .join('')}
          </div>`
        : ''
    }
    ${locSourceText ? `<div class="src-note">${esc(locSourceText)}</div>` : ''}
  </div>`;

  const rightHtml = `<div class="loc-right">
    <div class="sec-sub-label">${esc(data.right?.sub || '입지 및 접근성 분석')}</div>
    <table class="kv-clean">
      <tbody>
        ${rows
          .slice(0, 6)
          .map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`)
          .join('')}
      </tbody>
    </table>
    ${(() => {
      const unconfirmedGrades = grades.filter((g) => String(g.grade || '').trim() === '확인 필요');
      const confirmedGrades = unconfirmedGrades.length >= 2
        ? grades.filter((g) => String(g.grade || '').trim() !== '확인 필요')
        : grades;
      const renderGrades = (confirmedGrades.length > 0 ? confirmedGrades : grades).slice(0, 4);
      if (renderGrades.length === 0) return '';
      const hasCriteria = renderGrades.some((g) => g.grade === '우수' || g.grade === '양호');
      const missingNote = unconfirmedGrades.length >= 2
        ? `<div class="src-note" style="margin-top:2px;">※ ${esc(unconfirmedGrades.map((g) => String(g.label || '').split(' · ')[0]).join('·'))} 통계 미확보 — 실사 시 현장·개별공시지가 확인</div>`
        : '';
      const criteriaTokens: string[] = [];
      if (renderGrades.some((g: any) => g.key === 'walk' || String(g.label || '').includes('역세권'))) criteriaTokens.push('역세권 도보 5분 이내');
      if (renderGrades.some((g: any) => g.key === 'transit' || String(g.label || '').includes('도로'))) criteriaTokens.push('도로 20m 이상·4차선·각지 중 해당');
      if (renderGrades.some((g: any) => g.key === 'commercial' || String(g.label || '').includes('상권'))) criteriaTokens.push('배후 상권 120곳 이상');
      if (renderGrades.some((g: any) => g.key === 'amenity' || String(g.label || '').includes('지가'))) criteriaTokens.push('지가·공시지가 연 +4.0% 이상');
      const criteriaNote = hasCriteria && criteriaTokens.length > 0
        ? `<div class="src-note" style="margin-top:2px;">※ 자체 평가 기준(우수): ${esc(criteriaTokens.join(' · '))}</div>`
        : '';
      return `<div class="loc-grades-grid">
            ${renderGrades
              .map((g) => {
                const m = gradeBadgeMeta(g.grade);
                return `<div class="lg-card">
                  <div class="lg-top">
                    <span class="lg-lbl">${esc(g.label)}</span>
                    <span class="lg-pill ${m.cls}">${esc(g.grade)}</span>
                  </div>
                  <div class="lg-bot"><span class="lg-dots ${m.cls}">${m.dots}</span> <span>${esc(g.basis)}</span></div>
                </div>`;
              })
              .join('')}
          </div>${missingNote}${criteriaNote}`;
    })()}
    ${
      typeof data.lodgingDemandNote === 'string' && data.lodgingDemandNote.trim()
        ? `<div class="v25-flag-strip" style="margin-top:4px;">${esc(data.lodgingDemandNote.trim())}</div>`
        : ''
    }
  </div>`;

  return renderSlideChrome(
    slideNum,
    kicker || 'LOCATION & ACCESSIBILITY',
    title || '입지 정보',
    docno,
    `<div class="grid-5-5">${leftHtml}${rightHtml}</div>`,
    { watermarkText: wm },
  );
}
