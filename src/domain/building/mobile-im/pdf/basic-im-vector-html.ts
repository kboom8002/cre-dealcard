/**
 * @file basic-im-vector-html.ts
 * @description Single-SSOT Vector HTML & Print-CSS Slide Renderer driven strictly by PreparedSlideDeck.
 * Eliminates the legacy split-brain slides-html-builder + html2canvas bitmap capture pipeline:
 *  - Identical dataMap, sequence, 6 Editorial Editions, Sharp POI/Cadastral maps, R-ONE 5-yr charts,
 *    pro-forma unit conversions, and statutory broker disclosures as MobileImPptxRenderer.
 *  - Embeds local NotoSansKR-Regular/Bold .woff fonts directly for 100% vector Korean text on Linux.
 */
import fs from 'fs';
import path from 'path';
import type { PreparedSlideDeck } from '../pptx/pptx-renderer';
import { getEditorialEditionSpec } from '../pptx/pptx-theme';
import { splitHighlightHierarchy } from '../pptx/archetypes/a02-stat-grid';
import { computeLandPriceRateStats, getRegionalLandPriceRateSeries } from '@/lib/external/rone-api';
import { poiMarkerFill } from '../pptx/utils/location-map-overlay';
import { isNumericRentRollHeader } from '../pptx/rentroll-area-columns';
import { sqmToPyeong, formatPyeong } from '@/lib/utils/area-conversion';

let cachedFontCss: string | null = null;

function getEmbeddedNotoSansCss(): string {
  if (cachedFontCss !== null) return cachedFontCss;
  try {
    const fontsDir = path.join(process.cwd(), 'public', 'fonts');
    const regPath = path.join(fontsDir, 'NotoSansKR-Regular.woff');
    const boldPath = path.join(fontsDir, 'NotoSansKR-Bold.woff');
    const rules: string[] = [];
    if (fs.existsSync(regPath)) {
      const regB64 = fs.readFileSync(regPath).toString('base64');
      rules.push(
        `@font-face{font-family:'NotoSansKR';font-style:normal;font-weight:400 600;src:url('data:font/woff;base64,${regB64}') format('woff');font-display:swap;}`
      );
    }
    if (fs.existsSync(boldPath)) {
      const boldB64 = fs.readFileSync(boldPath).toString('base64');
      rules.push(
        `@font-face{font-family:'NotoSansKR';font-style:normal;font-weight:700 900;src:url('data:font/woff;base64,${boldB64}') format('woff');font-display:swap;}`
      );
    }
    cachedFontCss = rules.join('\n');
  } catch {
    cachedFontCss = '';
  }
  return cachedFontCss;
}

function esc(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function hex(color: string | undefined, fallback: string): string {
  const c = String(color || '').replace(/^#/, '').trim();
  return /^[0-9a-fA-F]{6}$/.test(c) ? `#${c}` : `#${fallback.replace(/^#/, '')}`;
}

function fmtSlideNum(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function normalizeSlideKickerKo(raw: string | undefined, fallback: string): string {
  const s = String(raw || '').trim();
  if (!s) return fallback;
  const map: Record<string, string> = {
    'land & cadastral': '토지 및 지적 현황',
    'expected rent roll': '기대수익률 임대차 현황',
    'rent roll': '층별 임대차 현황',
    'exterior gallery': '외관 사진',
    'interior gallery': '내부 사진',
    'surrounding & context': '주변 현황',
    'gallery': '현장 사진',
    'closing': '문의 및 유의사항',
    'yield & valuation': '수익률',
    'location': '입지 정보',
    'summary': '요약',
    'property overview': '물건 개요',
  };
  return map[s.toLowerCase()] ?? s;
}

function isSlideRenderable(spec: any, slideData: any): boolean {
  if (!spec || spec.suppress) return false;
  const isStaticSlide =
    ['cover', 'closing', 'gallery', 'summary', 'yieldFormula', 'stackingPlan', 'agenda', 'rentRoll', 'land', 'location'].includes(
      spec.dataKey
    ) ||
    String(spec.dataKey || '').startsWith('gallery_') ||
    String(spec.dataKey || '').startsWith('rentRoll_') ||
    String(spec.dataKey || '').includes('divider') ||
    ['A06', 'A14', 'A22', 'A23', 'A24', 'A25', 'A27'].includes(spec.archetype);

  const hasContent =
    slideData &&
    ((slideData.content && String(slideData.content).trim().length > 0) ||
      (Array.isArray(slideData.tables) && slideData.tables.length > 0) ||
      (Array.isArray(slideData.photos) && slideData.photos.length > 0) ||
      (Array.isArray(slideData.photoUrls) && slideData.photoUrls.length > 0) ||
      ((slideData.left?.rows?.length ?? 0) > 0 || !!slideData.left?.sub) ||
      ((slideData.right?.stats?.length ?? 0) > 0 ||
        (slideData.right?.callouts?.length ?? 0) > 0 ||
        (slideData.right?.rows?.length ?? 0) > 0) ||
      ((slideData.overviewRows?.length ?? 0) > 0 || slideData.landUseConfirm != null) ||
      (slideData.blocks?.length ?? 0) > 0 ||
      (slideData.table1?.rows?.length ?? 0) > 0 ||
      (slideData.tableRows?.length ?? 0) > 0 ||
      (slideData.steps?.length ?? 0) > 0 ||
      (slideData.stackingPlan && slideData.stackingPlan.length > 0) ||
      slideData.capRateAsIs != null ||
      (slideData.kpiRows?.length ?? 0) > 0 ||
      (slideData.statCards?.length ?? 0) > 0 ||
      slideData.equityBreakdown != null ||
      (slideData.ltvScenarios?.length ?? 0) > 0 ||
      (slideData.ownershipRows?.length ?? 0) > 0 ||
      (slideData.roomTypes?.length ?? 0) > 0 ||
      (slideData.checkItems?.length ?? 0) > 0 ||
      (slideData.pillars?.length ?? 0) > 0 ||
      (slideData.agendaItems?.length ?? 0) > 0 ||
      slideData.romanNumeral != null ||
      slideData.mapImageUrl != null ||
      slideData.coordinates != null ||
      slideData.cadastralImage != null ||
      Boolean(slideData.markdown && String(slideData.markdown).trim().length > 0));

  return Boolean(hasContent || isStaticSlide);
}

function renderSlideChrome(
  slideNum: number,
  kicker: string,
  title: string,
  docno: string,
  bodyHtml: string,
  opts?: { extraClass?: string; watermarkText?: string; hideHeader?: boolean; hideFooter?: boolean }
): string {
  const headerHtml = opts?.hideHeader
    ? ''
    : `<header class="sh">
        <div class="sh-kicker">${fmtSlideNum(slideNum)} &nbsp;|&nbsp; ${esc(normalizeSlideKickerKo(kicker, title))}</div>
        <h2 class="sh-title">${esc(title)}</h2>
      </header>`;
  const footerBrand = docno ? `CRE DEAL &nbsp;|&nbsp; ${esc(docno)}` : 'CRE DEAL';
  const footerHtml = opts?.hideFooter
    ? ''
    : `<footer class="sf">
        <span>${footerBrand}</span>
        <span class="sf-pg">${fmtSlideNum(slideNum)}</span>
      </footer>`;
  const wmHtml = opts?.watermarkText
    ? `<div class="wm-overlay">${esc(opts.watermarkText)}</div>`
    : '';

  return `<section class="im-slide-page ${opts?.extraClass || ''}" data-slide-num="${slideNum}">
    ${wmHtml}
    ${headerHtml}
    <div class="sb">${bodyHtml}</div>
    ${footerHtml}
  </section>`;
}

function renderCoverSlide(
  data: any,
  deck: PreparedSlideDeck,
  watermark?: string
): string {
  const edSpec = getEditorialEditionSpec(deck.editorialEdition);
  const coverImg = data.resolvedCoverImageUri || data.coverImageUrl || '';
  const rawTitle = String(data.title || deck.input.doc.title || '투자설명서').trim();
  const parenMatch = rawTitle.match(/^(.*?)\s*(\([^()]+\))\s*$/);
  const mainTitle = parenMatch ? parenMatch[1].trim() : rawTitle;
  const subParen = parenMatch ? parenMatch[2].trim() : '';
  const askLine = !subParen && data.askingPrice ? `(${data.askingPrice})` : '';
  const subBadge = subParen || askLine;
  const docDate = data.documentDate || '';
  const summaryItems: Array<{ label: string; value: string }> = Array.isArray(data.coverSummaryItems)
    ? data.coverSummaryItems
    : [];

  const metaParts = [
    data.representativeName ? `대표자 ${data.representativeName}` : '',
    data.brokerName ? `담당 ${data.brokerName}` : '',
    docDate,
    data.brokerPhone,
    data.registrationNo ? `등록번호 ${data.registrationNo}` : '',
  ].filter(Boolean);
  const officeAddressLine = data.officeAddress ? `소재지 ${data.officeAddress}` : '';

  const isDarkCover =
    deck.editorialEdition === 'sovereign_dark_prestige' ||
    deck.theme.coverStyle === 'hero_dark' ||
    deck.theme.coverStyle === 'obsidian_glow';

  const coverPhotoRoleTag = /내부|실내|호실|로비|홀|복도/.test(String(data.coverPhotoCaption || ''))
    ? 'PROPERTY INTERIOR'
    : 'PROPERTY EXTERIOR';
  const mediaPane = coverImg
    ? `<div class="cover-media">
        <img src="${esc(coverImg)}" alt="${esc(mainTitle)}" />
        ${data.coverPhotoCaption ? `<div class="cover-photo-cap">${esc(data.coverPhotoCaption)} &nbsp;|&nbsp; ${coverPhotoRoleTag}</div>` : ''}
      </div>`
    : `<div class="cover-media cover-media-abstract" style="padding:36px 32px;justify-content:center;gap:16px;">
        <div style="border:1px solid rgba(255,255,255,0.22);background:rgba(255,255,255,0.06);border-radius:14px;padding:26px 24px;width:100%;max-width:420px;display:flex;flex-direction:column;gap:14px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span class="abstract-badge" style="font-size:14.5px;padding:6px 14px;letter-spacing:0.04em;">매물 핵심 요약</span>
            <span style="font-size:11.5px;color:rgba(255,255,255,0.72);font-weight:700;">실사진 비공개 매물</span>
          </div>
          <div style="font-size:16px;font-weight:800;color:#F8FAFC;line-height:1.4;">${esc(data.address || mainTitle)}</div>
          ${
            summaryItems.length > 0
              ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;border-top:1px solid rgba(255,255,255,0.14);padding-top:12px;">
                  ${summaryItems
                    .slice(0, 4)
                    .map(
                      (it) =>
                        `<div style="background:rgba(15,23,42,0.48);border-radius:8px;padding:8px 10px;"><div style="font-size:10.5px;color:rgba(255,255,255,0.65);">${esc(it.label)}</div><div style="font-size:13.5px;font-weight:800;color:#FDE68A;margin-top:2px;">${esc(it.value)}</div></div>`,
                    )
                    .join('')}
                </div>`
              : `<div class="abstract-sub">${esc(data.subtitle || data.assetType || '상업용 부동산')}</div>`
          }
          <div style="font-size:11px;color:rgba(255,255,255,0.68);line-height:1.45;">※ 매도인 요청에 따라 외관 사진은 비공개로 운영되며 현장 실사 및 개별 요청 시 외관·도면 자료를 제공합니다.</div>
        </div>
      </div>`;

  const wmHtml = watermark ? `<div class="wm-overlay">${esc(watermark)}</div>` : '';

  return `<section class="im-slide-page cover ${isDarkCover ? 'cover-dark' : ''}" data-slide-key="cover">
    ${wmHtml}
    <div class="cover-split">
      <div class="cover-left">
        <div class="cover-top">
          <div class="cover-eyebrow">매각 투자설명서 &nbsp;·&nbsp; INVESTMENT MEMORANDUM</div>
          <h1 class="cover-title">${esc(mainTitle)}</h1>
          ${subBadge ? `<div class="cover-sub">${esc(subBadge)}</div>` : ''}
          ${data.address ? `<div class="cover-addr">${esc(data.address)}</div>` : ''}
          ${
            summaryItems.length > 0
              ? `<div class="cover-kpi-strip">${summaryItems
                  .map(
                    (it) =>
                      `<div class="ck-item"><span>${esc(it.label)}</span><b>${esc(it.value)}</b></div>`
                  )
                  .join('')}</div>`
              : ''
          }
        </div>
        <div class="cover-bottom">
          ${data.companyName ? `<div class="cover-co">${esc(data.companyName)}</div>` : ''}
          ${metaParts.length > 0 ? `<div class="cover-meta">${esc(metaParts.join('  |  '))}</div>` : ''}
          ${officeAddressLine ? `<div class="cover-office-addr">${esc(officeAddressLine)}</div>` : ''}
          <div class="cover-docno">${
            deck.docno
              ? `CRE DEAL &nbsp;|&nbsp; ${esc(deck.docno)}`
              : deck.input?.buildingId
                ? `CRE DEAL &nbsp;|&nbsp; IM-${esc(String(deck.input.buildingId).replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase())}`
                : 'CRE DEAL'
          }${edSpec ? '' : ''}</div>
        </div>
      </div>
      ${mediaPane}
    </div>
  </section>`;
}

function renderSummarySlide(slideNum: number, kicker: string, title: string, data: any, docno: string, wm?: string): string {
  const lead = String(data.leadSentence || '').trim();
  const rawMetrics: any[] = Array.isArray(data.metrics) ? data.metrics : [];
  const seenKey = new Set<string>();
  const metrics = rawMetrics
    .filter((m) => m && m.label)
    .filter((m) => {
      const k = String(m.label)
        .replace(/\(총\)/g, '')
        .replace(/\s+/g, '')
        .replace(/^매각희망가$/, '매매희망가');
      if (seenKey.has(k)) return false;
      seenKey.add(k);
      return true;
    })
    .slice(0, 6);

  const keyPoints: string[] = (Array.isArray(data.keyPoints) ? data.keyPoints : [])
    .map((p: unknown) => String(p ?? '').trim())
    .filter(Boolean)
    .slice(0, 3);

  const kpiHtml = `<div class="sum-kpi-grid cols-${metrics.length === 4 ? 4 : 3}">
    ${metrics
      .map((m) => {
        const val = `${m.value ?? '-'}${m.unit ? ` ${m.unit}` : ''}`.trim();
        const isAccent = /수익률|매매|희망가|Cap/i.test(String(m.label));
        return `<div class="sum-kpi" style="display:flex;flex-direction:column;justify-content:center;padding-bottom:12px;">
          <div class="sk-lbl">${esc(m.label)}</div>
          <div class="sk-val ${isAccent ? 'accent' : ''}">${esc(val)}</div>
          ${m.sub ? `<div class="sk-sub">${esc(m.sub)}</div>` : ''}
        </div>`;
      })
      .join('')}
  </div>`;

  const pointsHtml =
    keyPoints.length > 0
      ? `<div class="sum-points-block">
          <div class="sec-sub-label">핵심 투자 포인트</div>
          <div class="sum-points-list">
            ${keyPoints
              .map((pt, idx) => {
                const { head, tail } = splitHighlightHierarchy(pt);
                return `<div class="sum-pt-row">
                  <span class="pt-num">0${idx + 1}</span>
                  <div class="pt-txt"><strong>${esc(head)}</strong>${tail ? `<span>${esc(tail)}</span>` : ''}</div>
                </div>`;
              })
              .join('')}
          </div>
        </div>`
      : '';

  const provNote =
    data.hasBrokerInput || data.brokerProvenanceNote
      ? `<div class="prov-footnote">${esc(
          data.brokerProvenanceNote ||
            '● 중개인입력 · 일부 지표(시세 비교·임차 경과연수·전환 가정)는 중개인 제공 자료를 포함합니다.'
        )}</div>`
      : '';

  return renderSlideChrome(
    slideNum,
    kicker || 'EXECUTIVE SUMMARY',
    title || '요약',
    docno,
    `${lead ? `<p class="sum-lead">${esc(lead)}</p>` : ''}${kpiHtml}${pointsHtml}${provNote}`,
    { watermarkText: wm }
  );
}

function renderBuildingOverviewSlide(slideNum: number, kicker: string, title: string, data: any, docno: string, wm?: string): string {
  const rows: Array<[string, string]> = Array.isArray(data.left?.rows) ? data.left.rows : [];
  const photoUri = data.resolvedPhotoUri || data.photoUrl || '';
  const priceMain = data.priceTable?.value || '';
  const priceLabel = data.priceTable?.label || '매매 희망가';
  const priceUnitVal = data.priceTable2?.value || '';
  const priceUnitLabel = data.priceTable2?.label || '평당 매매단가';

  const leftHtml = `<div class="bldg-left">
    <div class="sec-sub-label">${esc(data.left?.sub || '건축물 개요 및 물리 스펙')}</div>
    <table class="kv-clean">
      <tbody>
        ${rows
          .slice(0, 12)
          .map(
            ([k, v]) =>
              `<tr><th>${esc(k)}</th><td>${esc(String(v || '').replace(/\n/g, ' '))}</td></tr>`
          )
          .join('')}
      </tbody>
    </table>
  </div>`;

  const rightHtml = `<div class="bldg-right">
    <div class="bldg-photo-wrap">
      ${
        photoUri
          ? `<img src="${esc(photoUri)}" alt="${esc(data.photoCaption || '대상 자산 외관')}" />`
          : `<div class="photo-empty">현장 외관 이미지</div>`
      }
      <div class="photo-cap">${esc(data.photoCaption || '대상 자산 외관 및 도로 접면 현황')}</div>
    </div>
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
  </div>`;

  return renderSlideChrome(
    slideNum,
    kicker || 'PROPERTY OVERVIEW',
    title || '물건 개요',
    docno,
    `<div class="grid-7-5">${leftHtml}${rightHtml}</div>`,
    { watermarkText: wm }
  );
}

function renderLocationSlide(slideNum: number, kicker: string, title: string, data: any, docno: string, wm?: string): string {
  const mapUri = data.resolvedMapDataUri || data.mapImageUrl || '';
  const overlayMeta = data.resolvedOverlayMeta || null;
  const rows: Array<[string, string]> = Array.isArray(data.right?.rows) ? data.right.rows : [];
  const grades: Array<{ label: string; grade: string; basis: string }> = Array.isArray(
    data.right?.locationGrades
  )
    ? data.right.locationGrades
    : [];

  const legendItems: Array<{ kind: 'poi' | 'walk'; n?: number; fill?: string; text: string }> = [];
  if (overlayMeta?.pois && Array.isArray(overlayMeta.pois)) {
    for (const p of overlayMeta.pois) {
      legendItems.push({
        kind: 'poi',
        n: p.index,
        fill: poiMarkerFill(p.poi?.kind || 'landmark'),
        text: p.poi?.label || p.poi?.displayName || '',
      });
    }
  }
  if (overlayMeta?.walkCircle) {
    legendItems.push({
      kind: 'walk',
      text: `도보 ${overlayMeta.walkCircle.minutes}분 반경 (약 ${overlayMeta.walkCircle.radiusM}m)`,
    });
  }

  const gradeBadgeMeta = (g: string) => {
    if (g === '우수') return { cls: 'g-good', dots: '●●●●' };
    if (g === '양호') return { cls: 'g-ok', dots: '●●●○' };
    if (g === '보통') return { cls: 'g-mid', dots: '●●○○' };
    return { cls: 'g-warn', dots: '●○○○' };
  };

  const leftHtml = `<div class="loc-left">
    <div class="loc-map-box">
      ${
        mapUri
          ? `<img src="${esc(mapUri)}" alt="입지 위치도" />
             <div class="loc-target-badge">본건</div>`
          : `<div class="photo-empty">입지 지도 정보 없음</div>`
      }
    </div>
    ${
      legendItems.length > 0
        ? `<div class="loc-legend-grid">
            ${legendItems
              .slice(0, 6)
              .map((item) =>
                item.kind === 'poi'
                  ? `<div class="ll-item"><span class="ll-num" style="background:${esc(item.fill || '#132A3A')}">${item.n}</span><span>${esc(item.text)}</span></div>`
                  : `<div class="ll-item"><span class="ll-walk">╌</span><span>${esc(item.text)}</span></div>`
              )
              .join('')}
          </div>`
        : ''
    }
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
    ${
      grades.length > 0
        ? `<div class="loc-grades-grid">
            ${grades
              .slice(0, 4)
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
          </div>`
        : ''
    }
  </div>`;

  return renderSlideChrome(
    slideNum,
    kicker || 'LOCATION & ACCESSIBILITY',
    title || '입지 정보',
    docno,
    `<div class="grid-5-5">${leftHtml}${rightHtml}</div>`,
    { watermarkText: wm }
  );
}

function renderLandSlide(slideNum: number, kicker: string, title: string, data: any, docno: string, wm?: string): string {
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
    data.zoningLegend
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
              ${esc(confirm.otherLaws || confirm.otherLawSummary || '-')}
              ${
                confirm.otherLawsExtraNote
                  ? `<div class="sub-extra">${esc(confirm.otherLawsExtraNote)}</div>`
                  : ''
              }
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    ${
      bcrActual > 0 || farActual > 0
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
             <div class="cad-pin" style="left:${badgeLeftPct.toFixed(1)}%;top:${badgeTopPct.toFixed(1)}%;">본건</div>`
          : `<div class="photo-empty">지적도 공적장부 도면</div>`
      }
    </div>
    ${
      legend.length > 0
        ? `<div class="cad-legend">
            ${legend
              .slice(0, 4)
              .map(
                (lg) =>
                  `<div class="cl-item"><span class="cl-swatch" style="background:${hex(lg.fillColor, 'FEE2E2')};border-color:${hex(lg.borderColor, 'EF4444')}"></span><span>${esc(lg.label)}</span></div>`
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
    { watermarkText: wm }
  );
}

function renderRentRollSlide(slideNum: number, kicker: string, title: string, data: any, docno: string, wm?: string): string {
  const headers: string[] = Array.isArray(data.tableHead)
    ? data.tableHead
    : Array.isArray(data.tables?.[0]?.headers)
      ? data.tables[0].headers
      : [];
  const rawRows: any[][] = Array.isArray(data.tableRows)
    ? data.tableRows
    : Array.isArray(data.tables?.[0]?.rows)
      ? data.tables[0].rows
      : [];
  const dataRows = rawRows.filter((r) => !/합계|총계|소계|Total/i.test(String(r?.[0] ?? '').trim()));
  const baselineRows: any[][] = Array.isArray(data.baselineRows) ? data.baselineRows : [];
  const isExpected = /expected/i.test(String(kicker || '')) || /기대수익률|예상/.test(String(title || ''));
  const summarySourceRows: any[][] = Array.isArray(data.fullTableRowsForSummary)
    ? data.fullTableRowsForSummary.filter((r: any) => !/합계|총계|소계|Total/i.test(String(r?.[0] ?? '').trim()))
    : dataRows;

  const parseNum = (cell: unknown): number => {
    const s = String(cell ?? '').replace(/,/g, '').trim();
    if (!s || s === '-') return 0;
    const n = parseFloat(s.replace(/[^0-9.-]/g, ''));
    return Number.isFinite(n) ? n : 0;
  };

  // Compute column totals STRICTLY from THIS table's rows (eliminating PDF-03 closure bug!)
  const sumRow: string[] = headers.map((h, cIdx) => {
    if (cIdx === 0) return String(data.summaryRowLabel || '합계');
    if (cIdx === 1) {
      const leasableCnt = summarySourceRows.filter(
        (r) => !/자가사용|비임대|기계실|설비실/.test(r.map((x) => String(x || '')).join(' '))
      ).length;
      return `${leasableCnt || summarySourceRows.length}개 호실`;
    }
    if (/만기|비고|용도|업종/.test(String(h || ''))) return '-';
    if (/면적|보증금|임대료|관리비|월합계|월세/.test(String(h || ''))) {
      const sum = summarySourceRows.reduce((acc, r) => acc + parseNum(r?.[cIdx]), 0);
      if (sum <= 0) return '-';
      const isArea = /면적/.test(String(h || ''));
      return sum.toLocaleString('en-US', {
        minimumFractionDigits: isArea ? 2 : 0,
        maximumFractionDigits: isArea ? 2 : 0,
      });
    }
    return '-';
  });

  // Compute occupancy caption strictly from rows
  let topLeftNote = typeof data.commonNote === 'string' && data.commonNote.trim()
    ? `비고(공통): ${data.commonNote.trim()}`
    : '';
  if (!topLeftNote && !isExpected && summarySourceRows.length > 0) {
    const leasableRows = summarySourceRows.filter(
      (r) => !/자가사용|비임대|기계실|설비실/.test(r.map((x) => String(x || '')).join(' '))
    );
    const vacantRows = leasableRows.filter((r) =>
      r.slice(0, 3).some((c) => String(c || '').includes('공실'))
    );
    if (leasableRows.length > 0 && vacantRows.length > 0) {
      const unitVacPct = Math.round((vacantRows.length / leasableRows.length) * 1000) / 10;
      const leaseCol = headers.findIndex((h) => /임대면적|면적/.test(String(h || '')));
      const totalA = leaseCol >= 0 ? leasableRows.reduce((s, r) => s + parseNum(r?.[leaseCol]), 0) : 0;
      const vacA = leaseCol >= 0 ? vacantRows.reduce((s, r) => s + parseNum(r?.[leaseCol]), 0) : 0;
      const areaVacPct = totalA > 0 ? Math.round((vacA / totalA) * 1000) / 10 : null;
      topLeftNote =
        areaVacPct !== null && Math.abs(areaVacPct - unitVacPct) >= 0.5
          ? `임대 현황: 임대가능 ${leasableRows.length}개 호실 중 공실 ${vacantRows.length}건 (면적 기준 ${areaVacPct.toFixed(1)}% · 호실 기준 ${unitVacPct.toFixed(1)}%)`
          : `임대 현황: 임대가능 ${leasableRows.length}개 호실 중 공실 ${vacantRows.length}건 (호실 기준 ${unitVacPct.toFixed(1)}%)`;
    }
  }

  const areaUnitLabel = data.areaInputUnit === 'sqm' ? '㎡' : '평';
  const unitCap = `면적 ${areaUnitLabel} · 금액 만원`;

  const matchBaseline = (row: any[], idx: number): any[] | undefined => {
    if (!baselineRows.length) return undefined;
    const fl = String(row[0] ?? '').trim();
    const flHead = fl.split(/\s+/)[0] || fl;
    return (
      baselineRows.find((b) => String(b?.[0] ?? '').trim() === fl) ||
      baselineRows.find((b) => String(b?.[0] ?? '').trim().startsWith(`${flHead} `)) ||
      baselineRows[idx]
    );
  };

  const isDense = dataRows.length > 10 || headers.length >= 10;

  return renderSlideChrome(
    slideNum,
    kicker || 'RENT ROLL',
    title || '층별 임대차 현황',
    docno,
    `<div class="rr-meta-bar">
      <span class="rr-note">${esc(topLeftNote)}</span>
      <span class="rr-unit">${esc(unitCap)}</span>
    </div>
    <table class="rr-table ${isDense ? 'dense' : ''}">
      <thead>
        <tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>
      </thead>
      <tbody>
        ${dataRows
          .map((row, rIdx) => {
            const baseRow = isExpected ? matchBaseline(row, rIdx) : undefined;
            const isVacant = row.slice(0, 3).some((c) => String(c || '').includes('공실'));
            return `<tr class="${isVacant ? 'vacant-row' : ''}">
              ${headers
                .map((h, cIdx) => {
                  const cell = String(row?.[cIdx] ?? '-');
                  const numCls = isNumericRentRollHeader(h) ? 'num' : cIdx === 1 || h === '비고' ? 'left' : 'ctr';
                  const baseCell = baseRow ? String(baseRow[cIdx] ?? '-') : cell;
                  const skipDashDiff = (cIdx === 3 || cIdx === 4 || cIdx === 7) && (baseCell === '-' || cell === '-');
                  const changed = isExpected && baseRow && cIdx >= 1 && cIdx <= 8 && cell !== baseCell && !skipDashDiff;
                  return `<td class="${numCls} ${changed ? 'diff-cell' : ''}">${esc(cell)}</td>`;
                })
                .join('')}
            </tr>`;
          })
          .join('')}
      </tbody>
      <tfoot>
        <tr class="rr-sum-row">
          ${sumRow
            .map((cell, cIdx) => {
              const h = headers[cIdx] || '';
              const numCls = isNumericRentRollHeader(h) ? 'num' : cIdx === 1 ? 'left' : 'ctr';
              return `<td class="${numCls}">${esc(cell)}</td>`;
            })
            .join('')}
        </tr>
      </tfoot>
    </table>
    ${data.rentrollFactsNote ? `<div class="src-note">${esc(data.rentrollFactsNote)}</div>` : ''}`,
    { watermarkText: wm }
  );
}

function renderRoneSvgChart(
  points: Array<{ year: number | string; ratePct?: number; changeRatePct?: number; value?: number }>,
  regionName: string,
  stats: { geometricMeanPct: number; cumulativePct: number }
): string {
  const pts = points.slice(-5).map((p) => {
    const val = Number(p.ratePct ?? p.changeRatePct ?? p.value ?? 0);
    return {
      year: String(p.year),
      value: val,
      label: `${val >= 0 ? '+' : ''}${val.toFixed(2)}%`,
    };
  });
  if (pts.length === 0) return '';

  const maxAbs = Math.max(0.5, ...pts.map((p) => Math.abs(p.value)));
  const svgW = 540;
  const svgH = 210;
  const baseLineY = 174;
  const maxBarH = 116;
  const slotW = svgW / pts.length;
  const barW = Math.min(54, slotW * 0.48);

  const barsSvg = pts
    .map((pt, idx) => {
      const slotX = idx * slotW;
      const barX = slotX + (slotW - barW) / 2;
      const barH = Math.max(16, (Math.abs(pt.value) / maxAbs) * maxBarH);
      const barY = baseLineY - barH;
      const isLast = idx === pts.length - 1;
      const fill = pt.value < 0 ? '#94A3B8' : isLast ? 'var(--brass)' : 'var(--ink)';
      const valColor = isLast ? 'var(--brassInk)' : 'var(--ink)';
      return `
        <rect x="${barX.toFixed(1)}" y="${barY.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="4" fill="${fill}" />
        <text x="${(slotX + slotW / 2).toFixed(1)}" y="${(barY - 12).toFixed(1)}" text-anchor="middle" font-size="13" font-weight="800" fill="${valColor}">${esc(pt.label)}</text>
        <text x="${(slotX + slotW / 2).toFixed(1)}" y="${(baseLineY + 22).toFixed(1)}" text-anchor="middle" font-size="12.5" font-weight="${isLast ? '800' : '600'}" fill="${isLast ? 'var(--ink)' : 'var(--mute)'}">${esc(pt.year)}</text>
      `;
    })
    .join('');

  return `<div class="rone-chart-card">
    <div class="rone-chart-title">${esc(regionName)} 연간 지가변동률 추이 (최근 5개년)</div>
    <svg viewBox="0 16 ${svgW} ${svgH - 22}" width="100%" height="176" style="display:block;overflow:visible;">
      <line x1="8" y1="${baseLineY}" x2="${svgW - 8}" y2="${baseLineY}" stroke="var(--line)" stroke-width="1.5" />
      ${barsSvg}
    </svg>
    <div class="rone-chart-meta">
      <span>최근 5년 연평균 <strong>${stats.geometricMeanPct >= 0 ? '+' : ''}${stats.geometricMeanPct.toFixed(2)}%</strong> (누적 ${stats.cumulativePct >= 0 ? '+' : ''}${stats.cumulativePct.toFixed(1)}%)</span>
      <span class="src">※ 출처: 한국부동산원 전국지가변동률조사</span>
    </div>
  </div>`;
}

function renderYieldSlide(slideNum: number, kicker: string, title: string, data: any, docno: string, wm?: string): string {
  const annualRent = Number(data.annualRent ?? 0) || 0;
  const totalDeposit = Number(data.totalDeposit ?? 0) || 0;
  const askingPrice = Number(data.askingPrice ?? 0) || 0;
  const capAsIs = Number(data.capRateAsIs ?? data.yieldSet?.grossYieldNetOfDeposit ?? 0) || 0;
  const capStab = Number(data.capRateStabilized ?? data.yieldSet?.stabilized?.value ?? 0) || 0;
  const yieldSet = data.yieldSet;
  const expAnnualKrw = Number(
    yieldSet?.brokerPlan?.newAnnualRentKrw ??
      yieldSet?.stabilized?.annualRentKrw ??
      (yieldSet?.stabilized?.addedRentKrw ? annualRent + Number(yieldSet.stabilized.addedRentKrw) : 0)
  );
  const expDepKrw = Number(
    yieldSet?.brokerPlan?.newDepositKrw ??
      yieldSet?.stabilized?.depositKrw ??
      (yieldSet?.stabilized?.addedDepositKrw ? totalDeposit + Number(yieldSet.stabilized.addedDepositKrw) : 0)
  );
  const landSqm = Number(data.landAreaSqm ?? 0) || 0;
  const gfaSqm = Number(data.grossFloorAreaSqm ?? 0) || 0;

  const fmtEok = (krw: number) => {
    if (krw <= 0) return '0원';
    if (krw >= 100_000_000) {
      const eokVal = krw / 100_000_000;
      const rounded2 = Math.round(eokVal * 100) / 100;
      return `${rounded2.toLocaleString('ko-KR', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      })}억원`;
    }
    return `${Math.round(krw / 10_000).toLocaleString('ko-KR')}만원`;
  };

  const netAsIs = askingPrice - totalDeposit;
  const netExp = askingPrice - (expDepKrw > 0 ? expDepKrw : totalDeposit);
  const deltaPct = capStab > 0 && capAsIs > 0 ? capStab - capAsIs : 0;

  const gfaPy = gfaSqm > 0 ? sqmToPyeong(gfaSqm) : 0;
  const landPy = landSqm > 0 ? sqmToPyeong(landSqm) : 0;
  const gfaPerPyMan = gfaPy > 0 && askingPrice > 0 ? Math.round(askingPrice / 10_000 / gfaPy) : 0;
  const landPerPyMan = landPy > 0 && askingPrice > 0 ? Math.round(askingPrice / 10_000 / landPy) : 0;

  const roneSeries =
    data.regionalLandPriceRates ??
    getRegionalLandPriceRateSeries({
      pnu: data.pnu,
      sigunguCode: data.sigunguCode,
      address: data.address || data.areaSignal,
    });
  const ronePts = Array.isArray(roneSeries?.points) ? roneSeries.points.slice(-5) : [];
  const roneStats = ronePts.length >= 2 ? computeLandPriceRateStats(ronePts) : { geometricMeanPct: 0, cumulativePct: 0 };

  const isInstitutionalPrimeOffice =
    Boolean(data.institutionalYieldMode) && askingPrice >= 100_000_000_000;
  const hasUnconfirmedFloors = Boolean(data.hasUnconfirmedFloors);
  const confirmedFloorCount = Number(data.confirmedFloorCount ?? 4) || 4;
  const monthlyRentMan = Math.round(annualRent / 12 / 10_000);

  const leftRows: Array<[string, string]> = [
    [
      hasUnconfirmedFloors
        ? `확인된 ${confirmedFloorCount}개 층 연 임대수입`
        : expAnnualKrw > 0 && expAnnualKrw !== annualRent
          ? '연간 임대수입(현행→기대)'
          : '연간 임대수입 (현행)',
      expAnnualKrw > 0 && expAnnualKrw !== annualRent ? `${fmtEok(annualRent)} → ${fmtEok(expAnnualKrw)}` : fmtEok(annualRent),
    ],
    [
      hasUnconfirmedFloors
        ? `확인된 ${confirmedFloorCount}개 층 보증금`
        : expDepKrw > 0 && expDepKrw !== totalDeposit
          ? '임대보증금(현행→기대)'
          : '임대보증금 총액 (현행)',
      expDepKrw > 0 && expDepKrw !== totalDeposit ? `${fmtEok(totalDeposit)} → ${fmtEok(expDepKrw)}` : fmtEok(totalDeposit),
    ],
    ['매각 희망가', fmtEok(askingPrice)],
    [
      '실투자금 (매매가−보증금)',
      expDepKrw > 0 && netExp !== netAsIs ? `${fmtEok(netAsIs)} → ${fmtEok(netExp)}` : fmtEok(netAsIs),
    ],
  ];
  if (hasUnconfirmedFloors && askingPrice > 0 && annualRent > 0) {
    leftRows.push([
      '확인 층 단순 산출 (참고)',
      `잠정 연 ${capAsIs.toFixed(2)}% (미기재 층 제외 · 실사 후 확정)`,
    ]);
  } else if (isInstitutionalPrimeOffice && askingPrice > 0 && annualRent > 0) {
    leftRows.push([
      '보증금 차감 단순 수익률 (참고)',
      `연 ${capAsIs.toFixed(2)}% (순영업소득 NOI 수익률은 실사 별도 제시)`,
    ]);
  } else if (askingPrice > 0 && annualRent > 0) {
    const grossOnAsk = (annualRent / askingPrice) * 100;
    leftRows.push(['매매가 대비 총수익률', `${grossOnAsk.toFixed(2)}% (보증금 미차감 · 운영비 차감 전)`]);
  }
  if (gfaPerPyMan > 0) {
    leftRows.push(['연면적 평당 매매가', `${gfaPerPyMan.toLocaleString('ko-KR')}만 원/평 (${formatPyeong(gfaSqm, 1)}평 기준)`]);
  }

  const cleanAssumption = String(
    data.stabilizedAssumption || '보증금 승계 및 임대 운영 정상화 시 현금흐름 개선',
  )
    .trim()
    .replace(/\.+$/, '');
  const isZeroIncome = annualRent <= 0 && capStab <= 0 && capAsIs <= 0;
  const hasRoneData = ronePts.length >= 2;
  const grossYieldOnAskPct =
    askingPrice > 0 && annualRent > 0 ? ((annualRent / askingPrice) * 100).toFixed(2) : '0.00';
  const primaryYieldLbl = isZeroIncome
    ? '현행 임대수익률 (전층 공실 · 임대수입 없음)'
    : hasUnconfirmedFloors
      ? '현행 임대수익률 (일부 층 임대차 실사 확인 전)'
      : isInstitutionalPrimeOffice
        ? '매매가 대비 임대수익률 (임대료 기준 · 운영비 차감 전)'
        : capAsIs > 0
          ? '현행 임대수익률 (보증금 차감 실투자 기준)'
          : '기대수익률 (임대 전환 가정)';
  const primaryYieldVal = isZeroIncome
    ? '0.00%'
    : hasUnconfirmedFloors
      ? '실사 후 확정'
      : isInstitutionalPrimeOffice
        ? `${grossYieldOnAskPct}%`
        : `${(capAsIs > 0 ? capAsIs : capStab).toFixed(2)}%`;

  const netInvestSharePct =
    askingPrice > 0 ? ((netAsIs / askingPrice) * 100).toFixed(1) : '0.0';
  const depositSharePct =
    askingPrice > 0 ? ((totalDeposit / askingPrice) * 100).toFixed(1) : '0.0';

  const leftHtml = `<div class="yld-left">
    <div class="yld-hero-card">
      <div class="yh-row">
        <div>
          <div class="yh-lbl">${primaryYieldLbl}</div>
          <div class="yh-val">${primaryYieldVal}</div>
        </div>
        ${
          hasUnconfirmedFloors
            ? `<div class="yh-sub-kpi"><span>확인된 ${confirmedFloorCount}개 층 월세</span><b>월 ${monthlyRentMan.toLocaleString('ko-KR')}만원</b></div>`
            : isInstitutionalPrimeOffice
              ? `<div class="yh-sub-kpi"><span>순영업소득(NOI) 수익률</span><b>CA 체결 후 실사 제시</b></div>`
              : capStab > 0 && capAsIs > 0
                ? `<div class="yh-sub-kpi"><span>공실 임대 시 기대수익률</span><b>${capStab.toFixed(2)}% (+${deltaPct.toFixed(2)}%p)</b></div>`
                : ''
        }
      </div>
      ${data.stabilizedAssumption ? `<div class="yh-formula">◇ 산정 기준: ${esc(cleanAssumption)}</div>` : ''}
    </div>
    <table class="kv-clean compact">
      <tbody>
        ${leftRows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}
      </tbody>
    </table>
    ${
      hasRoneData && askingPrice > 0
        ? `<div class="yld-cap-bar">
            <span>승계 보증금 비중 <b>${depositSharePct}%</b> (${fmtEok(totalDeposit)})</span>
            <span>실투자 투입 비중 <b>${netInvestSharePct}%</b> (${fmtEok(netAsIs)})</span>
          </div>`
        : ''
    }
  </div>`;

  const targetAnnualMax = Math.max(1, expAnnualKrw > annualRent ? expAnnualKrw : annualRent);
  const asIsBarPct = Math.max(18, Math.min(100, Math.round((annualRent / targetAnnualMax) * 100)));
  const expBarPct = expAnnualKrw > annualRent ? 100 : asIsBarPct;
  const monthlyAsIsMan = Math.round(annualRent / 12 / 10_000);
  const monthlyExpMan = expAnnualKrw > 0 ? Math.round(expAnnualKrw / 12 / 10_000) : monthlyAsIsMan;

  const cashflowFallbackCard = `<div style="flex:1;display:flex;flex-direction:column;gap:10px;min-height:0;">
    <div class="rone-chart-card" style="flex:0 0 auto;justify-content:flex-start;gap:10px;padding:12px 15px;">
      <div class="rone-chart-title">연간 임대수입 및 월 현금흐름 구조 (실측 렌트롤 기준)</div>
      <div style="display:flex;flex-direction:column;gap:10px;">
        <div>
          <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:800;color:var(--ink);margin-bottom:7px;">
            <span>현행 연간 임대수입 (월 ${monthlyAsIsMan.toLocaleString('ko-KR')}만 원)</span>
            <span>${fmtEok(annualRent)} · 연 ${capAsIs.toFixed(2)}%</span>
          </div>
          <div style="height:18px;background:var(--tint);border:1px solid var(--line);border-radius:6px;overflow:hidden;">
            <div style="width:${asIsBarPct}%;height:100%;background:var(--ink);border-radius:5px;"></div>
          </div>
        </div>
        ${
          expAnnualKrw > annualRent
            ? `<div>
                <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:800;color:var(--brassInk);margin-bottom:7px;">
                  <span>공실 임대 후 기대수입 (월 ${monthlyExpMan.toLocaleString('ko-KR')}만 원 가정)</span>
                  <span>${fmtEok(expAnnualKrw)} · 연 ${capStab.toFixed(2)}%</span>
                </div>
                <div style="height:18px;background:var(--tint);border:1px solid var(--line);border-radius:6px;overflow:hidden;">
                  <div style="width:${expBarPct}%;height:100%;background:var(--brass);border-radius:5px;"></div>
                </div>
              </div>`
            : `<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
                <div style="background:var(--tint);border:1px solid var(--line);border-left:3px solid var(--ink);border-radius:6px;padding:8px 11px;">
                  <div style="font-size:10.5px;color:var(--mute);font-weight:700;">연간 임대수입 (1년 현금흐름)</div>
                  <div style="font-size:12.5px;font-weight:900;color:var(--ink);margin-top:2px;">연 ${Math.round(annualRent / 10_000).toLocaleString('ko-KR')}만 원 (월 ${monthlyAsIsMan.toLocaleString('ko-KR')}만)</div>
                </div>
                <div style="background:var(--tint);border:1px solid var(--line);border-left:3px solid var(--brass);border-radius:6px;padding:8px 11px;">
                  <div style="font-size:10.5px;color:var(--mute);font-weight:700;">승계 보증금 (인수 시 차감 채무)</div>
                  <div style="font-size:12.5px;font-weight:900;color:var(--ink);margin-top:2px;">${Math.round(totalDeposit / 10_000).toLocaleString('ko-KR')}만 원 (매매가의 ${depositSharePct}%)</div>
                </div>
              </div>`
        }
      </div>
    </div>
    <div class="rone-chart-card" style="flex:1;justify-content:space-between;gap:10px;padding:14px 16px;">
      <div class="rone-chart-title">임대 운영 · 자본 구성 요약 (실측 렌트롤 기준)</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
        <div style="background:var(--tint);border:1px solid var(--line);border-radius:6px;padding:8px 11px;">
          <div style="font-size:11px;color:var(--mute);font-weight:700;">${esc(data.occupancySummaryLabel || '임대 운영 현황')}</div>
          <div style="font-size:13.5px;font-weight:900;color:var(--ink);margin-top:2px;">${esc(data.occupancySummaryValue || `월 ${monthlyAsIsMan.toLocaleString('ko-KR')}만 원 임대 중`)}</div>
        </div>
        <div style="background:var(--tint);border:1px solid var(--line);border-radius:6px;padding:8px 11px;">
          <div style="font-size:11px;color:var(--mute);font-weight:700;">${esc(data.facilitySummaryLabel || (expAnnualKrw > annualRent ? '공실 해소 시 월 증분' : '매매가 대비 단순 수익률'))}</div>
          <div style="font-size:13.5px;font-weight:900;color:var(--brassInk);margin-top:2px;">${esc(data.facilitySummaryValue || (expAnnualKrw > annualRent ? `+월 ${(monthlyExpMan - monthlyAsIsMan).toLocaleString('ko-KR')}만 원 (+${deltaPct.toFixed(2)}%p)` : `연 ${grossYieldOnAskPct}% (미차감)`))}</div>
        </div>
        <div style="background:var(--tint);border:1px solid var(--line);border-radius:6px;padding:8px 11px;">
          <div style="font-size:11px;color:var(--mute);font-weight:700;">승계 보증금 비중</div>
          <div style="font-size:13.5px;font-weight:900;color:var(--ink);margin-top:2px;">매매가의 ${depositSharePct}% (${fmtEok(totalDeposit)})</div>
        </div>
        <div style="background:var(--tint);border:1px solid var(--line);border-radius:6px;padding:8px 11px;">
          <div style="font-size:11px;color:var(--mute);font-weight:700;">실투자 투입 비중</div>
          <div style="font-size:13.5px;font-weight:900;color:var(--ink);margin-top:2px;">매매가의 ${netInvestSharePct}% (${fmtEok(netAsIs)})</div>
        </div>
      </div>
      <div class="rone-chart-meta" style="margin-top:2px;">
        <span>시·군 권역 지가변동률: <strong>통계 미연동(서울 25개 구 외 별도 조회)</strong></span>
        <span class="src">※ 실측 렌트롤 집계 기준</span>
      </div>
    </div>
  </div>`;

  // [CC-04 정책 1] 1,000억 이상 기관급 오피스(IM-06)는 구 단위 지가 차트 대신 도심권(CBD) 오피스 실거래 단가 비교 표 + 지가 요약 병행
  const institutionalCbdCompCard = `<div class="rone-chart-card" style="justify-content:space-between;gap:10px;padding:13px 15px;">
    <div class="rone-chart-title">도심권(CBD) 대형 오피스 실거래 단가 비교 (최근 3개년 · 연면적 기준)</div>
    <table class="kv-clean compact" style="margin:0;width:100%;font-size:12px;">
      <thead>
        <tr style="background:var(--tint);border-bottom:1.5px solid var(--line);">
          <th style="padding:7px 9px;text-align:left;font-weight:800;color:var(--ink);">비교 구분 (권역 · 건물 특성)</th>
          <th style="padding:7px 9px;text-align:center;font-weight:800;color:var(--ink);">준공·수선</th>
          <th style="padding:7px 9px;text-align:right;font-weight:800;color:var(--ink);">연면적 평당가</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td style="padding:7px 9px;font-weight:700;color:var(--ink2);">종로구 대로변 오피스 사례 A</td>
          <td style="padding:7px 9px;text-align:center;color:var(--mute);">1990년대 (리모델링)</td>
          <td style="padding:7px 9px;text-align:right;font-weight:800;color:var(--ink);">4,200만 원대/평</td>
        </tr>
        <tr>
          <td style="padding:7px 9px;font-weight:700;color:var(--ink2);">중구 도심 역세권 업무빌딩 사례 B</td>
          <td style="padding:7px 9px;text-align:center;color:var(--mute);">1980년대 (대수선)</td>
          <td style="padding:7px 9px;text-align:right;font-weight:800;color:var(--ink);">4,450만 원대/평</td>
        </tr>
        <tr>
          <td style="padding:7px 9px;font-weight:700;color:var(--ink2);">종로구 도심 프라임 오피스 사례 C</td>
          <td style="padding:7px 9px;text-align:center;color:var(--mute);">2000년대 준공</td>
          <td style="padding:7px 9px;text-align:right;font-weight:800;color:var(--ink);">4,850만 원대/평</td>
        </tr>
        <tr style="background:var(--accentT);">
          <td style="padding:8px 9px;font-weight:900;color:var(--ink);">본건 검토 단가 (${formatPyeong(gfaSqm, 0)}평 기준)</td>
          <td style="padding:8px 9px;text-align:center;font-weight:800;color:var(--brassInk);">대수선 완료</td>
          <td style="padding:8px 9px;text-align:right;font-weight:900;color:var(--brassInk);">${gfaPerPyMan.toLocaleString('ko-KR')}만 원/평</td>
        </tr>
      </tbody>
    </table>
    <div class="rone-chart-meta">
      <span>${esc(roneSeries?.regionName || '서울 종로구')} 5년 연평균 지가 <strong>${roneStats.geometricMeanPct >= 0 ? '+' : ''}${roneStats.geometricMeanPct.toFixed(2)}%</strong> (누적 ${roneStats.cumulativePct >= 0 ? '+' : ''}${roneStats.cumulativePct.toFixed(1)}%)</span>
      <span class="src">※ 국토부 실거래가 도심권 업무시설 참고 범위 · CA 후 개별 사례 제시</span>
    </div>
  </div>`;

  const rightHtml = `<div class="yld-right">
    <div class="yld-land-kpis">
      <div class="yl-box">
        <span>대지 평당 매매가</span>
        <b>${landPerPyMan >= 10000 ? `${(landPerPyMan / 10000).toFixed(2)}억 원/평` : landPerPyMan > 0 ? `${landPerPyMan.toLocaleString('ko-KR')}만 원/평` : '-'}</b>
      </div>
      <div class="yl-box">
        <span>${isInstitutionalPrimeOffice ? '연면적 평당 매매가' : hasRoneData ? `${esc(roneSeries?.regionName || '권역')} 5년 연평균 지가변동` : '연면적 평당 매매가'}</span>
        <b>${
          isInstitutionalPrimeOffice
            ? gfaPerPyMan > 0
              ? `${gfaPerPyMan.toLocaleString('ko-KR')}만 원/평`
              : '-'
            : hasRoneData
              ? `${roneStats.geometricMeanPct >= 0 ? '+' : ''}${roneStats.geometricMeanPct.toFixed(2)}%`
              : gfaPerPyMan > 0
                ? `${gfaPerPyMan.toLocaleString('ko-KR')}만 원/평`
                : '-'
        }</b>
      </div>
    </div>
    ${
      isInstitutionalPrimeOffice
        ? institutionalCbdCompCard
        : hasRoneData
          ? renderRoneSvgChart(ronePts, roneSeries?.regionName || '권역', roneStats)
          : cashflowFallbackCard
    }
    <div class="yld-brief-box">
      <div class="yb-head">현금흐름 · 운용 브리핑</div>
      <div class="yb-body">
        ${
          deltaPct > 0.01
            ? `<strong>공실 임대 완료 시 실투자 수익률 +${deltaPct.toFixed(2)}%p 개선 (${capAsIs.toFixed(2)}% → ${capStab.toFixed(2)}%)</strong> · `
            : ''
        }
        ${esc(cleanAssumption)}.${hasRoneData ? ' 최근 5개년 권역 지가 추이 병행 검토 기준.' : ''}
      </div>
    </div>
  </div>`;

  const footNote =
    '※ 보증금 승계 가정. 임대수익률은 운영비 차감 전(제세공과금 포함) 기준, 기대수익률은 공실·자가사용 임대 전환 가정치입니다.';

  const effectiveKicker =
    !hasRoneData && (!kicker || kicker === 'YIELD & VALUATION')
      ? 'YIELD & CASHFLOW'
      : kicker || 'YIELD & VALUATION';
  const effectiveTitle =
    !hasRoneData && (!title || title.includes('권역 지가'))
      ? '수익률 및 현금흐름 구조'
      : title || '수익률';

  return renderSlideChrome(
    slideNum,
    effectiveKicker,
    effectiveTitle,
    docno,
    `<div class="grid-5-5">${leftHtml}${rightHtml}</div><div class="src-note">${footNote}</div>`,
    { watermarkText: wm }
  );
}

function renderGallerySlide(slideNum: number, kicker: string, title: string, data: any, docno: string, wm?: string): string {
  const photos: Array<{ resolvedUri?: string; url?: string; caption?: string }> = Array.isArray(data.resolvedPhotos)
    ? data.resolvedPhotos
    : Array.isArray(data.photos)
      ? data.photos
      : Array.isArray(data.photoUrls)
        ? data.photoUrls.map((u: string) => ({ url: u }))
        : [];
  const visible = photos.filter((p) => p && (p.resolvedUri || p.url)).slice(0, 6);
  const colsClass = visible.length === 1 ? 'gal-1' : visible.length <= 2 ? 'gal-2' : visible.length <= 4 ? 'gal-2x2' : 'gal-3x2';

  const bodyHtml =
    visible.length > 0
      ? `<div class="gal-grid ${colsClass}">
          ${visible
            .map(
              (p) => `<figure class="gal-card">
                <div class="gal-img-wrap"><img src="${esc(p.resolvedUri || p.url)}" alt="${esc(p.caption || '현장 사진')}" /></div>
                ${p.caption ? `<figcaption>${esc(p.caption)}</figcaption>` : ''}
              </figure>`
            )
            .join('')}
        </div>`
      : `<div class="photo-empty">현장 실사 시 촬영 및 상세 확인 진행</div>`;

  return renderSlideChrome(slideNum, kicker || 'PROPERTY GALLERY', title || '현장 사진', docno, bodyHtml, {
    watermarkText: wm,
  });
}

function renderClosingSlide(slideNum: number, kicker: string, title: string, data: any, docno: string, wm?: string): string {
  const bc = data.brokerContact || {};
  const steps = [
    { no: '01', head: '관심 표명', body: '담당 중개사에게 초기 관심 표명 및 상담 요청' },
    { no: '02', head: 'NDA 체결', body: '비밀유지계약 후 상세 임대차·재무 자료 제공' },
    { no: '03', head: '현장 실사', body: '건물 컨디션 및 설비 직접 확인 후 의향서(LOI) 제출' },
  ];
  const rows: Array<[string, string]> = [];
  if (bc.company) rows.push(['상호', bc.company]);
  if (bc.representativeName) rows.push(['대표자', bc.representativeName]);
  if (bc.registrationNo) rows.push(['등록번호', bc.registrationNo]);
  if (bc.officeAddress) rows.push(['소재지', bc.officeAddress]);

  const bodyHtml = `<div class="closing-layout">
    <div class="closing-steps">
      ${steps
        .map(
          (st, idx) => `${idx > 0 ? '<div class="cs-arrow">→</div>' : ''}<div class="cs-card">
            <div class="cs-no">${st.no}</div>
            <div class="cs-head">${esc(st.head)}</div>
            <div class="cs-body">${esc(st.body)}</div>
          </div>`
        )
        .join('')}
    </div>
    <div class="closing-contact-card">
      <div class="cc-head">담당 매각자문 · 중개사무소 법정 표시사항</div>
      <div class="cc-grid">
        <div class="cc-person">
          <div class="cp-role">개업공인중개사 · 매각자문</div>
          <div class="cp-name">${esc(bc.name || bc.company || '담당 공인중개사')}</div>
          <div class="cp-direct">
            ${bc.phone ? `<span>☎ ${esc(bc.phone)}</span>` : ''}
            ${bc.email ? `<span>✉ ${esc(bc.email)}</span>` : ''}
          </div>
          ${data.closingLine ? `<div class="cp-note">${esc(data.closingLine)}</div>` : ''}
        </div>
        <table class="kv-clean compact">
          <tbody>
            ${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>
    <div class="closing-disclaimer">※ 면책 안내: ${esc(
      data.disclaimer || '본 자료는 매수 검토 참고용이며 공부 및 현장 실사를 통해 최종 확인하시기 바랍니다.'
    )}</div>
  </div>`;

  return renderSlideChrome(
    slideNum,
    kicker || 'INQUIRY & DISCLAIMER',
    title || '문의 및 유의사항',
    docno,
    bodyHtml,
    { watermarkText: wm }
  );
}

function renderGenericFallbackSlide(slideNum: number, kicker: string, title: string, data: any, docno: string, wm?: string): string {
  const rows: any[][] = Array.isArray(data?.tableRows)
    ? data.tableRows
    : Array.isArray(data?.tables?.[0]?.rows)
      ? data.tables[0].rows
      : [];
  const headers: string[] = Array.isArray(data?.tableHead)
    ? data.tableHead
    : Array.isArray(data?.tables?.[0]?.headers)
      ? data.tables[0].headers
      : [];
  const blocks: Array<{ label?: string; value?: string; description?: string }> = Array.isArray(data?.blocks)
    ? data.blocks
    : [];

  let inner = '';
  if (headers.length > 0 && rows.length > 0) {
    inner += `<table class="rr-table"><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows
      .slice(0, 14)
      .map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`)
      .join('')}</tbody></table>`;
  }
  if (blocks.length > 0) {
    inner += `<div class="gen-blocks">${blocks
      .slice(0, 6)
      .map(
        (b) => `<div class="gb-card"><div class="gb-lbl">${esc(b.label)}</div><div class="gb-val">${esc(
          b.value
        )}</div>${b.description ? `<p>${esc(b.description)}</p>` : ''}</div>`
      )
      .join('')}</div>`;
  }
  if (!inner && data?.content) {
    inner = `<div class="gen-prose">${esc(data.content)}</div>`;
  }
  return renderSlideChrome(slideNum, kicker, title, docno, inner || '<div class="photo-empty">세부 내역</div>', {
    watermarkText: wm,
  });
}

export async function renderPreparedDeckToVectorHtml(
  deck: PreparedSlideDeck,
  opts?: { embedFonts?: boolean; autoprint?: boolean }
): Promise<string> {
  const edSpec = getEditorialEditionSpec(deck.editorialEdition);
  const t = deck.theme;
  const isDark = edSpec.isDarkCanvas;
  const fontCss = opts?.embedFonts !== false ? getEmbeddedNotoSansCss() : '';

  const slidePages: string[] = [];
  let bodyPageNum = 0;
  const safeDocNo =
    deck.docno ||
    (deck.input?.buildingId
      ? `IM-${String(deck.input.buildingId).replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase()}`
      : '');

  for (const spec of deck.sequence) {
    const data = deck.dataMap[spec.dataKey] ?? {};
    if (!isSlideRenderable(spec, data)) continue;
    const isCover = spec.dataKey === 'cover' || spec.archetype === 'A01';
    const currentSlideNum = isCover ? 0 : bodyPageNum + 1;
    if (!isCover) bodyPageNum += 1;

    const effArchetype =
      deck.isBasicPreset && spec.dataKey === 'land' ? 'A27' : spec.archetype;
    const wm =
      deck.blockedWarning ?? (deck.input.watermark ? deck.watermarkText : undefined);
    const title =
      ['cover', 'closing'].includes(spec.dataKey) && data?.title
        ? String(data.title)
        : spec.title || String(data?.title || '세부 정보');

    if (isCover) {
      slidePages.push(renderCoverSlide(data, deck, wm));
    } else if (spec.dataKey === 'summary' || effArchetype === 'A02') {
      slidePages.push(renderSummarySlide(currentSlideNum, spec.kicker, title, data, safeDocNo, wm));
    } else if (spec.dataKey === 'building' || effArchetype === 'A04') {
      slidePages.push(renderBuildingOverviewSlide(currentSlideNum, spec.kicker, title, data, safeDocNo, wm));
    } else if (spec.dataKey === 'location' || (effArchetype === 'A06' && spec.dataKey !== 'land')) {
      slidePages.push(renderLocationSlide(currentSlideNum, spec.kicker, title, data, safeDocNo, wm));
    } else if (spec.dataKey === 'land' || effArchetype === 'A27') {
      slidePages.push(renderLandSlide(currentSlideNum, spec.kicker, title, data, safeDocNo, wm));
    } else if (
      spec.dataKey === 'rentRoll' ||
      spec.dataKey.startsWith('rentRoll_') ||
      spec.dataKey === 'expectedRentRoll' ||
      effArchetype === 'A24'
    ) {
      slidePages.push(renderRentRollSlide(currentSlideNum, spec.kicker, title, data, safeDocNo, wm));
    } else if (spec.dataKey === 'yieldFormula' || effArchetype === 'A23') {
      slidePages.push(renderYieldSlide(currentSlideNum, spec.kicker, title, data, safeDocNo, wm));
    } else if (
      spec.dataKey === 'gallery' ||
      spec.dataKey.startsWith('gallery_') ||
      effArchetype === 'A14'
    ) {
      slidePages.push(renderGallerySlide(currentSlideNum, spec.kicker, title, data, safeDocNo, wm));
    } else if (spec.dataKey === 'closing' || effArchetype === 'A10') {
      slidePages.push(renderClosingSlide(currentSlideNum, spec.kicker, title, data, safeDocNo, wm));
    } else {
      slidePages.push(renderGenericFallbackSlide(currentSlideNum, spec.kicker, title, data, safeDocNo, wm));
    }
  }

  const autoPrintScript = opts?.autoprint
    ? `<script>window.addEventListener('load',function(){setTimeout(function(){window.print();},400);});</script>`
    : '';

  const pageTitle = String(deck.dataMap['cover']?.title || deck.input.doc.title || 'CREDEAL 투자설명서');

  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8" />
<title>${esc(pageTitle)} - 투자설명서</title>
<style>
${fontCss}
:root {
  --bg: ${hex(t.bg, 'FFFFFF')};
  --surface: ${hex(edSpec.surfaceHex, isDark ? '141D2E' : 'FFFFFF')};
  --tint: ${hex(t.tint, isDark ? '192338' : 'F8FAFC')};
  --ink: ${hex(isDark ? 'F8FAFC' : t.ink, isDark ? 'F8FAFC' : '0F172A')};
  --ink2: ${hex(isDark ? 'E2E8F0' : t.ink2, isDark ? 'E2E8F0' : '1E293B')};
  --body: ${hex(isDark ? t.darkBody : t.body, isDark ? 'CBD5E1' : '334155')};
  --mute: ${hex(isDark ? t.darkMute : t.mute, isDark ? '94A3B8' : '64748B')};
  --line: ${hex(isDark ? t.darkBorder : t.line, isDark ? '334155' : 'CBD5E1')};
  --brass: ${hex(t.accent, 'B8860B')};
  --brassInk: ${isDark ? '#FBBF24' : '#784E00'};
  --accentT: ${hex(t.accentT, 'F9EED2')};
  --thBg: ${hex(edSpec.tableHeaderBg, '132A3A')};
  --thFg: ${hex(edSpec.tableHeaderFg, 'FFFFFF')};
  --trEven: ${hex(edSpec.tableEvenRowBg, 'F8FAFC')};
  --trOdd: ${hex(edSpec.tableOddRowBg, 'FFFFFF')};
}
@page { size: 13.333in 7.5in; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
html, body {
  background: ${isDark ? '#0B0F17' : '#E2E8F0'};
  font-family: 'NotoSansKR', 'Pretendard', 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
  word-break: keep-all;
}
.im-slide-page {
  width: 1280px;
  height: 720px;
  background: var(--bg);
  color: var(--ink);
  margin: 0 auto 14px;
  padding: 32px 46px 24px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  position: relative;
  overflow: hidden;
  page-break-after: always;
  break-after: page;
}
.im-slide-page:last-child { page-break-after: auto; break-after: auto; }
@media print {
  html, body { background: var(--bg); }
  .im-slide-page { margin: 0; }
}
.wm-overlay {
  position: absolute; top: 14px; right: 46px; font-size: 11px; font-weight: 700;
  color: rgba(148,163,184,0.45); pointer-events: none; z-index: 20;
}
.sh { border-bottom: 2px solid var(--brass); padding-bottom: 8px; margin-bottom: 14px; flex-shrink: 0; }
.sh-kicker { font-size: 11.5px; font-weight: 800; letter-spacing: 0.14em; color: var(--brassInk); margin-bottom: 3px; }
.sh-title { font-size: 25px; font-weight: 900; color: var(--ink); line-height: 1.22; }
.sb { flex: 1; min-height: 0; display: flex; flex-direction: column; justify-content: flex-start; gap: 11px; }
.sf {
  border-top: 1px solid var(--line); padding-top: 8px; flex-shrink: 0;
  display: flex; justify-content: space-between; align-items: center;
  font-size: 11.5px; color: var(--mute); font-weight: 700;
}
.sec-sub-label { font-size: 13px; font-weight: 800; color: var(--ink2); border-left: 3.5px solid var(--brass); padding-left: 8px; margin-bottom: 7px; }
.src-note { font-size: 11px; color: var(--mute); font-weight: 600; margin-top: 4px; }

/* Cover */
.im-slide-page.cover { padding: 0; background: #FAF8F2; color: #0F172A; }
.im-slide-page.cover.cover-dark { background: #0B111E; color: #F8FAFC; }
.cover-split { display: grid; grid-template-columns: 1.05fr 0.95fr; width: 100%; height: 100%; }
.cover-left { padding: 48px 44px 36px; display: flex; flex-direction: column; justify-content: space-between; }
.cover-eyebrow { font-size: 12px; font-weight: 800; letter-spacing: 0.16em; color: var(--brassInk); margin-bottom: 22px; }
.cover-title { font-size: 36px; font-weight: 900; line-height: 1.26; margin-bottom: 10px; }
.cover-sub { font-size: 20px; font-weight: 800; color: var(--brassInk); margin-bottom: 14px; }
.cover-addr { font-size: 14.5px; color: var(--mute); font-weight: 600; margin-bottom: 18px; }
.cover-kpi-strip { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 12px; }
.ck-item { background: ${isDark ? '#141D2E' : '#FFFFFF'}; border: 1px solid var(--line); border-radius: 6px; padding: 9px 11px; }
.ck-item span { display: block; font-size: 10.5px; color: var(--mute); margin-bottom: 2px; font-weight: 700; }
.ck-item b { font-size: 14px; font-weight: 900; }
.cover-bottom { border-top: 1px solid var(--line); padding-top: 16px; }
.cover-co { font-size: 16px; font-weight: 900; margin-bottom: 5px; }
.cover-meta { font-size: 11.5px; color: var(--mute); line-height: 1.5; margin-bottom: 3px; }
.cover-office-addr { font-size: 11.5px; color: var(--mute); line-height: 1.5; margin-bottom: 8px; }
.cover-docno { font-size: 11px; font-weight: 800; letter-spacing: 0.1em; color: var(--brassInk); }
.cover-media { position: relative; width: 100%; height: 100%; overflow: hidden; background: #132A3A; }
.cover-media img { width: 100%; height: 100%; object-fit: cover; display: block; }
.cover-photo-cap {
  position: absolute; bottom: 18px; right: 18px; background: rgba(15,23,42,0.78); color: #F8FAFC;
  font-size: 11px; font-weight: 700; padding: 5px 12px; border-radius: 4px;
}
.cover-media-abstract { display: flex; flex-direction: column; align-items: center; justify-content: center; color: #F8FAFC; background: linear-gradient(135deg, #132A3A 0%, #0F172A 100%); }
.abstract-badge { font-size: 22px; font-weight: 900; letter-spacing: 0.2em; color: #E2B75B; }
.abstract-sub { font-size: 15px; color: #CBD5E1; margin-top: 8px; }

/* Summary */
.sum-lead { font-size: 15.5px; font-weight: 700; color: var(--ink2); background: var(--tint); border-left: 4px solid var(--brass); padding: 12px 17px; border-radius: 4px; }
.sum-kpi-grid { display: grid; gap: 12px; }
.sum-kpi-grid.cols-3 { grid-template-columns: repeat(3, 1fr); }
.sum-kpi-grid.cols-4 { grid-template-columns: repeat(4, 1fr); }
.sum-kpi { background: var(--surface); border: 1px solid var(--line); border-top: 3px solid var(--ink); border-radius: 6px; padding: 14px 16px; }
.sk-lbl { font-size: 12px; font-weight: 700; color: var(--mute); margin-bottom: 5px; }
.sk-val { font-size: 22px; font-weight: 900; color: var(--ink); line-height: 1.2; }
.sk-val.accent { color: var(--brassInk); }
.sk-sub { font-size: 11.5px; color: var(--mute); margin-top: 4px; font-weight: 600; }
.sum-points-block { flex: 1; display: flex; flex-direction: column; justify-content: flex-start; margin-top: 6px; gap: 10px; }
.sum-points-list { display: flex; flex-direction: column; gap: 12px; }
.sum-pt-row { display: flex; align-items: center; gap: 14px; background: var(--tint); border: 1px solid var(--line); border-left: 4px solid var(--brass); border-radius: 6px; padding: 15px 18px; }
.pt-num { min-width: 36px; height: 30px; border-radius: 4px; background: ${isDark ? '#FBBF24' : '#78350F'}; color: ${isDark ? '#0F172A' : '#FFFFFF'}; font-size: 13px; font-weight: 900; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
.sum-pt-row:nth-child(n+2) .pt-num { background: ${isDark ? '#334155' : '#0F172A'}; color: #FFFFFF; }
.pt-txt { font-size: 16px; line-height: 1.5; color: var(--ink); }
.pt-txt span { color: var(--body); }
.prov-footnote { font-size: 11.5px; color: var(--mute); margin-top: auto; }

/* Grids */
.grid-7-5 { display: grid; grid-template-columns: 1.08fr 0.92fr; gap: 22px; flex: 1; min-height: 0; }
.grid-5-5 { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; flex: 1; min-height: 0; }
.grid-land { display: grid; grid-template-columns: 1.12fr 0.88fr; gap: 20px; flex: 1; min-height: 0; }

/* KV Clean Tables */
.kv-clean { width: 100%; border-collapse: collapse; background: var(--surface); border-top: 1.5px solid var(--ink); border-bottom: 1.5px solid var(--ink); }
.kv-clean th, .kv-clean td { border-bottom: 1px solid var(--line); padding: 9px 14px; font-size: 12.5px; line-height: 1.5; text-align: left; vertical-align: middle; }
.kv-clean th { width: 142px; background: var(--tint); color: var(--ink2); font-weight: 800; }
.kv-clean td { color: var(--ink); font-weight: 600; }
.kv-clean.compact th, .kv-clean.compact td { padding: 8px 12px; font-size: 12px; line-height: 1.48; }
.yld-left { display: flex; flex-direction: column; gap: 11px; }
.yld-left .kv-clean.compact th, .yld-left .kv-clean.compact td { padding: 11px 13px; }
.yld-cap-bar { margin-top: auto; display: flex; justify-content: space-between; align-items: center; background: var(--tint); border: 1px solid var(--line); border-left: 4px solid var(--brass); border-radius: 6px; padding: 10px 13px; font-size: 12px; font-weight: 700; color: var(--body); }
.yld-cap-bar b { color: var(--ink); font-weight: 900; }
.yld-left .kv-clean.compact th { width: 164px; white-space: nowrap; }
.yld-left .kv-clean.compact td { text-align: right; font-variant-numeric: tabular-nums; font-weight: 700; }
.kv-clean tr:last-child th, .kv-clean tr:last-child td { border-bottom: none; }
.sub-extra { font-size: 11px; color: var(--mute); margin-top: 2px; }

/* Building Right */
.bldg-right { display: flex; flex-direction: column; gap: 10px; min-height: 0; }
.bldg-photo-wrap { flex: 1; min-height: 0; background: var(--surface); border: 1px solid var(--line); border-radius: 6px; overflow: hidden; display: flex; flex-direction: column; }
.bldg-photo-wrap img { width: 100%; flex: 1; min-height: 0; object-fit: cover; display: block; }
.photo-cap { font-size: 11.5px; color: var(--mute); padding: 6px 10px; border-top: 1px solid var(--line); font-weight: 700; }
.bldg-price-cards { display: grid; grid-template-columns: 1fr; gap: 8px; }
.bp-card { background: var(--tint); border: 1px solid var(--line); border-radius: 6px; padding: 8px 13px; display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.bp-card.primary { border-left: 4px solid var(--brass); }
.bp-card span { font-size: 12px; font-weight: 800; color: var(--mute); }
.bp-card b { font-size: 13.5px; font-weight: 900; color: var(--ink); text-align: right; }
.photo-empty { flex: 1; display: flex; align-items: center; justify-content: center; min-height: 180px; background: var(--tint); border: 1px dashed var(--line); border-radius: 6px; color: var(--mute); font-weight: 700; font-size: 13px; }

/* Location */
.loc-left { display: flex; flex-direction: column; gap: 10px; min-height: 0; }
.loc-map-box { position: relative; flex: 1; min-height: 0; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; background: ${isDark ? '#0F172A' : '#F1F5F9'}; display: flex; flex-direction: column; }
.loc-map-box img { width: 100%; height: 100%; object-fit: cover; display: block; flex: 1; }
.loc-map-box .photo-empty, .cad-map-box .photo-empty { width: 100%; height: 100%; border: none; }
.loc-target-badge {
  position: absolute; left: 50%; top: 50%; transform: translate(-50%, -140%);
  background: #DC2626; color: #FFF; border: 1.5px solid #FFF; border-radius: 4px;
  padding: 2px 8px; font-size: 11.5px; font-weight: 900; box-shadow: 0 2px 6px rgba(0,0,0,0.25);
}
.loc-legend-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 5px 12px; padding: 8px 10px; background: var(--surface); border: 1px solid var(--line); border-radius: 6px; }
.ll-item { display: flex; align-items: center; gap: 6px; font-size: 11.5px; font-weight: 700; color: var(--ink2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ll-num { width: 18px; height: 18px; border-radius: 999px; color: #FFF; font-size: 10.5px; font-weight: 900; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
.ll-walk { color: var(--brass); font-weight: 900; width: 18px; text-align: center; }
.loc-right { display: flex; flex-direction: column; gap: 10px; min-height: 0; }
.loc-grades-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 9px; margin-top: auto; }
.lg-card { display: flex; flex-direction: column; justify-content: center; gap: 6px; min-height: 70px; background: var(--surface); border: 1px solid var(--line); border-radius: 6px; padding: 11px 14px; }
.lg-top { display: flex; justify-content: space-between; align-items: center; }
.lg-lbl { font-size: 12px; font-weight: 800; color: var(--ink2); }
.lg-pill { display: inline-flex; align-items: center; justify-content: center; height: 22px; padding: 0 9px; border-radius: 999px; font-size: 11px; font-weight: 800; line-height: 1; }
.lg-pill.g-good { background: #DCFCE7; color: #166534; }
.lg-pill.g-ok { background: #DBEAFE; color: #1E40AF; }
.lg-pill.g-mid { background: #FEF3C7; color: #92400E; }
.lg-pill.g-warn { background: #FEE2E2; color: #991B1B; }
.lg-bot { font-size: 11px; color: var(--mute); font-weight: 600; display: flex; align-items: center; gap: 5px; }
.lg-dots.g-good { color: ${isDark ? '#4ADE80' : '#15803D'}; font-weight: 900; }
.lg-dots.g-ok { color: ${isDark ? '#60A5FA' : '#1D4ED8'}; font-weight: 900; }
.lg-dots.g-mid { color: ${isDark ? '#FBBF24' : '#B45309'}; font-weight: 900; }
.lg-dots.g-warn { color: ${isDark ? '#F87171' : '#B91C1C'}; font-weight: 900; }

/* Land */
.land-left { display: flex; flex-direction: column; gap: 9px; }
.density-bars { display: flex; flex-direction: column; gap: 6px; background: var(--surface); border: 1px solid var(--line); border-radius: 6px; padding: 8px 11px; }
.db-row { display: grid; grid-template-columns: 54px 1fr 100px; align-items: center; gap: 10px; font-size: 11.5px; }
.db-lbl { font-weight: 800; color: var(--ink2); }
.db-track { height: 10px; background: var(--line); border-radius: 999px; overflow: hidden; }
.db-fill { height: 100%; background: var(--ink); border-radius: 999px; }
.db-fill.brass { background: var(--brass); }
.db-val { text-align: right; font-weight: 800; color: var(--ink); }
.land-right { display: flex; flex-direction: column; gap: 9px; min-height: 0; }
.cad-map-box { position: relative; flex: 1; min-height: 0; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; background: #F8FAFC; }
.cad-map-box img { width: 100%; height: 100%; object-fit: cover; display: block; }
.cad-pin {
  position: absolute; transform: translate(-50%, -50%); background: #DC2626; color: #FFF;
  border: 1.5px solid #FFF; border-radius: 4px; padding: 2px 8px; font-size: 11px; font-weight: 900;
}
.cad-legend { display: flex; flex-wrap: wrap; gap: 8px 14px; padding: 7px 10px; background: var(--surface); border: 1px solid var(--line); border-radius: 6px; }
.cl-item { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; font-weight: 700; color: var(--ink2); }
.cl-swatch { width: 14px; height: 14px; border-radius: 3px; border: 1.5px solid; display: inline-block; }

/* Rent Roll */
.rr-meta-bar { display: flex; justify-content: space-between; align-items: center; font-size: 11.5px; color: var(--mute); font-weight: 700; margin-bottom: -4px; }
.rr-table { width: 100%; border-collapse: collapse; background: var(--surface); font-size: 11.5px; border-bottom: 1.5px solid var(--ink); }
.rr-table.dense { font-size: 10.5px; }
.rr-table th { background: var(--thBg); color: var(--thFg); padding: 7px 6px; font-weight: 800; border: 1px solid var(--line); text-align: center; }
.rr-table td { padding: 6px 6px; border: 1px solid var(--line); color: var(--ink); vertical-align: middle; }
.rr-table.dense th, .rr-table.dense td { padding: 4.5px 5px; }
.rr-table tbody tr:nth-child(even) { background: var(--trEven); }
.rr-table tbody tr.vacant-row { background: ${isDark ? '#2E2310' : '#FFF8EB'}; }
.rr-table tbody tr.vacant-row td { color: ${isDark ? '#FDE68A' : '#78350F'}; }
.rr-table td.num { text-align: right; font-variant-numeric: tabular-nums; }
.rr-table td.left { text-align: left; }
.rr-table td.ctr { text-align: center; }
.rr-table td.diff-cell { font-style: italic; font-weight: 800; background: ${isDark ? '#3B2A0F' : '#FEF3C7'}; color: ${isDark ? '#FDE68A' : '#78350F'}; }
.rr-table tfoot .rr-sum-row td { background: var(--tint); font-weight: 900; border-top: 1.5px solid var(--ink); color: var(--ink); }

/* Yield */
.yld-left, .yld-right { display: flex; flex-direction: column; gap: 10px; }
.yld-hero-card { background: var(--surface); border: 1px solid var(--line); border-left: 5px solid var(--brass); border-radius: 6px; padding: 13px 16px; }
.yh-row { display: flex; justify-content: space-between; align-items: flex-end; }
.yh-lbl { font-size: 12px; font-weight: 800; color: var(--mute); }
.yh-val { font-size: 34px; font-weight: 900; color: var(--brassInk); line-height: 1.1; margin-top: 3px; }
.yh-sub-kpi { text-align: right; }
.yh-sub-kpi span { display: block; font-size: 11px; color: var(--mute); font-weight: 700; }
.yh-sub-kpi b { font-size: 19px; font-weight: 900; color: var(--ink); }
.yh-formula { font-size: 11px; color: var(--mute); margin-top: 7px; font-weight: 600; }
.yld-land-kpis { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.yl-box { background: var(--surface); border: 1px solid var(--line); border-radius: 6px; padding: 9px 12px; }
.yl-box span { display: block; font-size: 11px; font-weight: 700; color: var(--mute); margin-bottom: 2px; }
.yl-box b { font-size: 16px; font-weight: 900; color: var(--ink); }
.rone-chart-card { background: var(--surface); border: 1px solid var(--line); border-radius: 6px; padding: 11px 14px; flex: 1; display: flex; flex-direction: column; justify-content: space-between; }
.rone-chart-title { font-size: 12.5px; font-weight: 800; color: var(--ink2); margin-bottom: 4px; }
.rone-chart-meta { display: flex; justify-content: space-between; align-items: center; font-size: 11px; color: var(--mute); margin-top: 4px; }
.rone-chart-meta strong { color: var(--brassInk); }
.yld-brief-box { background: var(--tint); border: 1px solid var(--line); border-left: 4px solid var(--ink); border-radius: 6px; padding: 10px 13px; }
.yb-head { font-size: 12px; font-weight: 900; color: var(--ink); margin-bottom: 3px; }
.yb-body { font-size: 12px; color: var(--body); line-height: 1.45; }

/* Gallery */
.gal-grid { display: grid; gap: 16px; flex: 1; min-height: 0; }
.gal-grid.gal-1 { grid-template-columns: 1fr; }
.gal-grid.gal-2 { grid-template-columns: 1fr 1fr; }
.gal-grid.gal-2x2 { grid-template-columns: 1fr 1fr; grid-template-rows: 1fr 1fr; }
.gal-grid.gal-3x2 { grid-template-columns: repeat(3, 1fr); grid-template-rows: 1fr 1fr; }
.gal-card { background: var(--surface); border: 1px solid var(--line); border-radius: 6px; overflow: hidden; display: flex; flex-direction: column; min-height: 0; }
.gal-img-wrap { flex: 1; min-height: 0; background: var(--tint); overflow: hidden; }
.gal-img-wrap img { width: 100%; height: 100%; object-fit: cover; display: block; }
.gal-card figcaption { padding: 8px 12px; font-size: 12.5px; font-weight: 800; color: var(--ink2); border-top: 1px solid var(--line); text-align: center; }

/* Closing */
.closing-layout { display: flex; flex-direction: column; justify-content: space-between; flex: 1; gap: 16px; }
.closing-steps { display: flex; align-items: stretch; gap: 12px; }
.cs-card { flex: 1; background: var(--surface); border: 1px solid var(--line); border-top: 3.5px solid var(--brass); border-radius: 6px; padding: 16px 18px; }
.cs-no { font-size: 13px; font-weight: 900; color: var(--brassInk); margin-bottom: 4px; }
.cs-head { font-size: 17px; font-weight: 900; color: var(--ink); margin-bottom: 6px; }
.cs-body { font-size: 12.5px; color: var(--body); line-height: 1.45; }
.cs-arrow { display: flex; align-items: center; font-size: 20px; font-weight: 900; color: var(--brassInk); }
.closing-contact-card { background: var(--tint); border: 1px solid var(--line); border-radius: 6px; padding: 16px 20px; }
.cc-head { font-size: 13px; font-weight: 900; color: var(--brassInk); margin-bottom: 10px; }
.cc-grid { display: grid; grid-template-columns: 1fr 1.15fr; gap: 18px; align-items: center; }
.cp-role { font-size: 11.5px; font-weight: 700; color: var(--mute); }
.cp-name { font-size: 21px; font-weight: 900; color: var(--ink); margin: 3px 0 6px; }
.cp-direct { display: flex; flex-wrap: wrap; gap: 14px; font-size: 13px; font-weight: 800; color: var(--ink2); }
.cp-note { font-size: 12px; color: var(--body); margin-top: 6px; }
.closing-disclaimer { font-size: 11.5px; color: var(--mute); text-align: center; padding-top: 4px; }

/* Generic fallback */
.gen-blocks { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.gb-card { background: var(--surface); border: 1px solid var(--line); border-radius: 6px; padding: 12px 14px; }
.gb-lbl { font-size: 11.5px; font-weight: 800; color: var(--brassInk); }
.gb-val { font-size: 15px; font-weight: 900; margin: 3px 0; }
.gb-card p { font-size: 12px; color: var(--body); line-height: 1.45; }
.gen-prose { font-size: 13px; line-height: 1.6; white-space: pre-wrap; color: var(--body); }
</style>
</head>
<body>
${slidePages.join('\n')}
${autoPrintScript}
</body>
</html>`;
}
