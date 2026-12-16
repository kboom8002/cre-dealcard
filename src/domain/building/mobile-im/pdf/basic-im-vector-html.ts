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
import {
  getEditorialEditionSpec,
  type EditorialEditionSpec,
} from '../pptx/pptx-theme';
import {
  resolveInstitutionalMicroKicker,
  resolveKoreanChapterLabel,
} from '../pptx/imlib';
import {
  enrichBareSqmWithPyeong,
  normalizeFloorScaleDisplay,
  normalizeSummaryLabel,
  splitHighlightHierarchy,
} from '../pptx/archetypes/a02-stat-grid';
import { computeLandPriceRateStats, getRegionalLandPriceRateSeries } from '@/lib/external/rone-api';
import { poiMarkerFill } from '../pptx/utils/location-map-overlay';
import {
  isBasicRentRollHeaderRow,
  isNumericRentRollHeader,
  projectBasicRentRollColumns,
} from '../pptx/rentroll-area-columns';
import { sqmToPyeong, formatPyeong } from '@/lib/utils/area-conversion';

let cachedFontCss: string | null = null;

function getEmbeddedImFontsCss(): string {
  if (cachedFontCss !== null) return cachedFontCss;
  try {
    const imFontsDir = path.join(process.cwd(), 'public', 'fonts', 'im');
    const imSpecs: Array<{
      family: string;
      regularFile: string;
      boldFile: string;
    }> = [
      { family: 'Pretendard', regularFile: 'Pretendard-Regular.woff2', boldFile: 'Pretendard-Bold.woff2' },
      { family: 'Gowun Batang', regularFile: 'GowunBatang-Regular.woff2', boldFile: 'GowunBatang-Bold.woff2' },
      { family: 'Inter', regularFile: 'Inter-Regular.woff2', boldFile: 'Inter-Bold.woff2' },
    ];
    const rules: string[] = [];
    for (const spec of imSpecs) {
      const regPath = path.join(imFontsDir, spec.regularFile);
      const boldPath = path.join(imFontsDir, spec.boldFile);
      if (fs.existsSync(regPath)) {
        const regB64 = fs.readFileSync(regPath).toString('base64');
        rules.push(
          `@font-face{font-family:'${spec.family}';font-style:normal;font-weight:400 600;src:url('data:font/woff2;base64,${regB64}') format('woff2');font-display:swap;}`,
        );
      }
      if (fs.existsSync(boldPath)) {
        const boldB64 = fs.readFileSync(boldPath).toString('base64');
        rules.push(
          `@font-face{font-family:'${spec.family}';font-style:normal;font-weight:700 900;src:url('data:font/woff2;base64,${boldB64}') format('woff2');font-display:swap;}`,
        );
      }
    }

    // Legacy fallback if public/fonts/im/*.woff2 has not been built
    if (rules.length === 0) {
      const legacyDir = path.join(process.cwd(), 'public', 'fonts');
      const regPath = path.join(legacyDir, 'NotoSansKR-Regular.woff');
      const boldPath = path.join(legacyDir, 'NotoSansKR-Bold.woff');
      if (fs.existsSync(regPath)) {
        const regB64 = fs.readFileSync(regPath).toString('base64');
        rules.push(
          `@font-face{font-family:'NotoSansKR';font-style:normal;font-weight:400 600;src:url('data:font/woff;base64,${regB64}') format('woff');font-display:swap;}`,
        );
      }
      if (fs.existsSync(boldPath)) {
        const boldB64 = fs.readFileSync(boldPath).toString('base64');
        rules.push(
          `@font-face{font-family:'NotoSansKR';font-style:normal;font-weight:700 900;src:url('data:font/woff;base64,${boldB64}') format('woff');font-display:swap;}`,
        );
      }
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
  if (spec.archetype === 'A26') {
    const mode = slideData?.mode;
    if (mode !== 'points' && mode !== 'regulation' && mode !== 'comps' && mode !== 'eviction') {
      return false;
    }
  }
  const isStaticSlide =
    ['cover', 'closing', 'gallery', 'summary', 'yieldFormula', 'stackingPlan', 'agenda', 'rentRoll', 'land', 'location'].includes(
      spec.dataKey
    ) ||
    String(spec.dataKey || '').startsWith('gallery_') ||
    String(spec.dataKey || '').startsWith('rentRoll_') ||
    String(spec.dataKey || '').includes('divider') ||
    ['A06', 'A14', 'A22', 'A23', 'A24', 'A25', 'A26', 'A27'].includes(spec.archetype);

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
      (slideData.points?.length ?? 0) > 0 ||
      (slideData.cards?.length ?? 0) > 0 ||
      (slideData.summaryCards?.length ?? 0) > 0 ||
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

function formatChromeKickerByGrammar(
  slideNum: number,
  rawKicker: string,
  headerGrammar?: EditorialEditionSpec['headerGrammar'],
  title?: string,
): string {
  const numStr = fmtSlideNum(slideNum);
  const micro = resolveInstitutionalMicroKicker(rawKicker, title || '');
  switch (headerGrammar) {
    case 'korean_chapter':
      return esc(resolveKoreanChapterLabel(String(slideNum), rawKicker, title || ''));
    case 'swiss_index':
      return `<span class="sh-swiss-row"><span>${numStr} &nbsp;—&nbsp; ${esc(micro)}</span><span class="sh-meta-tag">ARCHITECTURAL BRIEF</span></span>`;
    case 'magazine_masthead':
      return `<span class="sh-swiss-row"><span>SECTION ${numStr} &nbsp;·&nbsp; ${esc(micro)}</span><span class="sh-meta-tag">PROPERTY MONOGRAPH</span></span>`;
    case 'dark_bento_header':
      return `<span class="db-pg-pill">${numStr}</span> &nbsp;${esc(micro)}`;
    case 'ic_deal_ribbon':
      return `${numStr} &nbsp;|&nbsp; ${esc(micro)}`;
    case 'prime_kicker':
    default:
      return `${numStr} &nbsp;|&nbsp; ${esc(micro)}`;
  }
}

function renderSlideChrome(
  slideNum: number,
  kicker: string,
  title: string,
  docno: string,
  bodyHtml: string,
  opts?: {
    extraClass?: string;
    watermarkText?: string;
    hideHeader?: boolean;
    hideFooter?: boolean;
    headerGrammar?: EditorialEditionSpec['headerGrammar'];
  }
): string {
  const rawKicker = String(kicker || title || '').trim();
  const headerHtml = opts?.hideHeader
    ? ''
    : `<header class="sh">
        <div class="sh-kicker" data-kicker="${esc(rawKicker)}">${formatChromeKickerByGrammar(slideNum, rawKicker, opts?.headerGrammar, title)}</div>
        <h2 class="sh-title">${esc(title)}</h2>
      </header>`;
  const footerBrand = docno ? `CRE DEAL &nbsp;|&nbsp; ${esc(docno)}` : 'CRE DEAL';
  const pageNumDisp =
    opts?.headerGrammar === 'korean_chapter' ? `${slideNum}면` : fmtSlideNum(slideNum);
  const footerHtml = opts?.hideFooter
    ? ''
    : `<footer class="sf">
        <span>${footerBrand}</span>
        <span class="sf-pg">${pageNumDisp}</span>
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

function decorateSlideWithEdition(
  slideHtml: string,
  slideNum: number,
  edSpec: EditorialEditionSpec,
  isCover: boolean,
  opts?: { slideTitle?: string; slideKicker?: string; dealRibbonText?: string; dataKey?: string },
): string {
  const attrs =
    ` data-edition="${esc(edSpec.id)}"` +
    ` data-header-grammar="${esc(edSpec.headerGrammar)}"` +
    ` data-summary-topology="${esc(edSpec.summaryTopology)}"` +
    ` data-table-grammar="${esc(edSpec.tableGrammar)}"`;
  let out = slideHtml.replace(/<section class="im-slide-page([^"]*)"/, `<section class="im-slide-page$1"${attrs}`);
  if (!isCover) {
    const titleStr = opts?.slideTitle || '';
    const ribbonSuppress =
      opts?.dataKey === 'summary' ||
      opts?.dataKey === 'building' ||
      opts?.dataKey === 'closing' ||
      String(opts?.dataKey || '').startsWith('gallery') ||
      /물건\s*개요|Property\s*Overview|현장\s*사진|현장\s*실사|문의|유의사항/i.test(titleStr);
    const ribbonBoxHtml = (() => {
      if (!(edSpec.headerGrammar === 'ic_deal_ribbon' && !ribbonSuppress && opts?.dealRibbonText)) return '';
      const rawRib = String(opts.dealRibbonText);
      if (rawRib.includes('\n')) {
        const [ribTop, ribBot] = rawRib.split('\n', 2);
        return `<div class="ic-deal-ribbon-box"><div class="idr-top"><span>DEAL SUMMARY</span><span class="idr-top-sub">${esc(ribTop)}</span></div><div class="idr-val">${esc(ribBot)}</div></div>`;
      }
      return `<div class="ic-deal-ribbon-box"><div class="idr-top">DEAL SUMMARY</div><div class="idr-val">${esc(rawRib)}</div></div>`;
    })();
    out = out.replace(
      /<header class="sh">([\s\S]*?)<div class="sh-kicker"(?: data-kicker="([^"]*)")?>([\s\S]*?)<\/div>([\s\S]*?)<\/header>/,
      (_full, pre, dataKicker, inner, post) => {
        const rawKicker = dataKicker
          ? String(dataKicker)
          : String(inner).replace(/^[\s\S]*?\|\s*/, '').trim();
        const kickerHtml = `<div class="sh-kicker" data-kicker="${esc(rawKicker)}">${formatChromeKickerByGrammar(slideNum, rawKicker, edSpec.headerGrammar, titleStr)}</div>`;
        if (ribbonBoxHtml) {
          return `<header class="sh sh-with-ribbon"><div class="sh-main">${pre}${kickerHtml}${post}</div>${ribbonBoxHtml}</header>`;
        }
        return `<header class="sh">${pre}${kickerHtml}${post}</header>`;
      },
    );
    if (edSpec.headerGrammar !== 'prime_kicker') {
      out = out.replace(/CRE DEAL &nbsp;\|&nbsp;/g, 'CRE DEAL &nbsp;·&nbsp;');
    }
    if (edSpec.headerGrammar === 'korean_chapter') {
      out = out.replace(
        /<span class="sf-pg">[\s\S]*?<\/span>/,
        `<span class="sf-pg">${slideNum}면</span>`,
      );
    }
  }
  return out;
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
    data.registrationNo
      ? `등록번호 ${String(data.registrationNo).replace(/^등록번호\s*[:：]?\s*/, '').trim()}`
      : '',
  ].filter(Boolean);
  const officeAddressLine = data.officeAddress ? `사무소 소재지 ${data.officeAddress}` : '';
  const hasCompanyOrBroker = Boolean(
    String(data.companyName || '').trim() || String(data.brokerName || '').trim(),
  );
  const primaryBrand =
    String(data.companyName || data.brokerName || '').trim() ||
    '비공개 매각 · 상세 정보는 비밀유지계약(NDA) 체결 후 제공';
  const editionId = edSpec.id;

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
  const docSep = editionId === 'institutional_standard' ? ' &nbsp;|&nbsp; ' : ' &nbsp;·&nbsp; ';
  const docNoHtml = deck.docno
    ? `CRE DEAL${docSep}${esc(deck.docno)}`
    : deck.input?.buildingId
      ? `CRE DEAL${docSep}IM-${esc(String(deck.input.buildingId).replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase())}`
      : 'CRE DEAL';

  if (editionId === 'heritage_comfort') {
    const rightMediaHtml = coverImg
      ? `<div class="hc-frame"><img src="${esc(coverImg)}" alt="${esc(mainTitle)}" /></div>`
      : `<div class="hc-frame hc-abstract">${mediaPane}</div>`;
    return `<section class="im-slide-page cover cover-edition-heritage" data-slide-key="cover">
      ${wmHtml}
      <div class="hc-inset-outer">
        <div class="hc-inset-inner">
          <div class="hc-left">
            <div>
              <div class="hc-eyebrow">부동산 매각 투자설명서</div>
              <div class="hc-rule"></div>
              <h1 class="cover-title hc-title">${esc(mainTitle)}</h1>
              ${subBadge ? `<div class="cover-sub hc-sub">${esc(subBadge)}</div>` : ''}
            </div>
            ${
              summaryItems.length > 0
                ? `<div class="hc-kpi-box" style="grid-template-columns:repeat(${summaryItems.length}, 1fr)">
                    ${summaryItems
                      .map(
                        (it) => `<div class="hc-kpi-cell"><span>${esc(it.label)}</span><b>${esc(it.value)}</b></div>`,
                      )
                      .join('')}
                  </div>`
                : ''
            }
            <div class="cover-bottom hc-bottom">
              <div class="cover-co hc-co">${esc(primaryBrand)}</div>
              ${metaParts.length > 0 ? `<div class="cover-meta">${esc(metaParts.join('  ·  '))}</div>` : ''}
              ${officeAddressLine ? `<div class="cover-office-addr">${esc(officeAddressLine)}</div>` : ''}
            </div>
          </div>
          ${rightMediaHtml}
        </div>
      </div>
      <div class="cover-docno hc-outer-docno">${docNoHtml}</div>
    </section>`;
  }

  if (editionId === 'editorial_monograph') {
    const rightMediaHtml = coverImg
      ? `<div class="em-media"><img src="${esc(coverImg)}" alt="${esc(mainTitle)}" /></div>`
      : `<div class="em-media em-abstract">${mediaPane}</div>`;
    return `<section class="im-slide-page cover cover-edition-monograph" data-slide-key="cover">
      ${wmHtml}
      <div class="em-wrap">
        <div class="em-masthead">
          <div class="em-mast-left">COMMERCIAL PROPERTY MONOGRAPH</div>
          <div class="em-mast-right">${esc(docDate || 'INVESTMENT EDITION')}</div>
        </div>
        <div class="em-split">
          <div class="em-left">
            <div>
              <h1 class="cover-title em-title">${esc(mainTitle)}</h1>
              ${subBadge ? `<div class="cover-sub em-sub">${esc(subBadge)}</div>` : ''}
            </div>
            ${
              summaryItems.length > 0
                ? `<div class="em-ledger">${summaryItems
                    .map((it) => `<div class="em-ledger-row"><span>${esc(it.label)}</span><b>${esc(it.value)}</b></div>`)
                    .join('')}</div>`
                : ''
            }
            <div class="cover-bottom em-bottom">
              <div class="cover-co">${esc(primaryBrand)}</div>
              ${metaParts.length > 0 ? `<div class="cover-meta">${esc(metaParts.join('  ·  '))}</div>` : ''}
              ${officeAddressLine ? `<div class="cover-office-addr">${esc(officeAddressLine)}</div>` : ''}
            </div>
          </div>
          ${rightMediaHtml}
        </div>
      </div>
      <div class="cover-docno em-outer-docno">${docNoHtml}</div>
    </section>`;
  }

  if (editionId === 'swiss_minimal_modern') {
    return `<section class="im-slide-page cover cover-edition-swiss" data-slide-key="cover">
      ${wmHtml}
      <div class="sw-split">
        <div class="sw-left">
          <div>
            <div class="sw-eyebrow">00 &nbsp;—&nbsp; ARCHITECTURAL INVESTMENT MEMORANDUM</div>
            <div class="sw-top-rule"></div>
          </div>
          <div>
            <h1 class="cover-title sw-title">${esc(mainTitle)}</h1>
            ${subBadge ? `<div class="cover-sub sw-sub">${esc(subBadge)}</div>` : ''}
            <div class="sw-accent-bar"></div>
            ${
              summaryItems.length > 0
                ? `<div class="sw-kpis" style="grid-template-columns:repeat(${summaryItems.length}, 1fr)">
                    ${summaryItems
                      .map((it) => `<div class="sw-kpi"><span>${esc(it.label)}</span><b>${esc(it.value)}</b></div>`)
                      .join('')}
                  </div>`
                : ''
            }
          </div>
          <div class="cover-bottom sw-bottom">
            <div class="cover-co">${esc(primaryBrand)}</div>
            ${metaParts.length > 0 ? `<div class="cover-meta">${esc(metaParts.join('  ·  '))}</div>` : ''}
            ${officeAddressLine ? `<div class="cover-office-addr">${esc(officeAddressLine)}</div>` : ''}
            <div class="cover-docno">${docNoHtml}</div>
          </div>
        </div>
        ${mediaPane}
      </div>
    </section>`;
  }

  if (editionId === 'sovereign_dark_prestige') {
    const rightMediaHtml = coverImg
      ? `<div class="sd-media"><img src="${esc(coverImg)}" alt="${esc(mainTitle)}" /></div>`
      : `<div class="sd-media">${mediaPane}</div>`;
    return `<section class="im-slide-page cover cover-dark cover-edition-sovereign" data-slide-key="cover">
      ${wmHtml}
      <div class="sd-top-bar"></div>
      <div class="sd-split">
        <div class="sd-left">
          <div>
            <div class="sd-pill">PRIVATE INVESTMENT BRIEF</div>
            <h1 class="cover-title sd-title">${esc(mainTitle)}</h1>
            ${subBadge ? `<div class="cover-sub sd-sub">${esc(subBadge)}</div>` : ''}
            ${
              summaryItems.length > 0
                ? `<div class="sd-kpis" style="grid-template-columns:repeat(${summaryItems.length}, 1fr)">
                    ${summaryItems
                      .map((it) => `<div class="sd-kpi"><span>${esc(it.label)}</span><b>${esc(it.value)}</b></div>`)
                      .join('')}
                  </div>`
                : ''
            }
          </div>
          <div class="cover-bottom sd-bottom">
            <div class="cover-co sd-co">${esc(primaryBrand)}</div>
            ${metaParts.length > 0 ? `<div class="cover-meta">${esc(metaParts.join('  |  '))}</div>` : ''}
            ${officeAddressLine ? `<div class="cover-office-addr">${esc(officeAddressLine)}</div>` : ''}
            <div class="cover-docno">${docNoHtml}</div>
          </div>
        </div>
        ${rightMediaHtml}
      </div>
    </section>`;
  }

  if (editionId === 'deal_sheet_compact') {
    const rightMediaHtml = coverImg
      ? `<div class="ds-media"><img src="${esc(coverImg)}" alt="${esc(mainTitle)}" /></div>`
      : `<div class="ds-media">${mediaPane}</div>`;
    return `<section class="im-slide-page cover cover-edition-dealsheet" data-slide-key="cover">
      ${wmHtml}
      <div class="ds-banner">
        <div class="ds-banner-top">
          <span>DEAL FACT SHEET &nbsp;·&nbsp; 매각 요약서</span>
          <span class="ds-docno">${esc(deck.docno || '')}</span>
        </div>
        <div class="ds-banner-brand">${esc(primaryBrand)}</div>
      </div>
      <div class="ds-accent-rule"></div>
      <div class="ds-body">
        <div class="ds-left">
          <div>
            <div class="ds-eyebrow">TARGET ASSET MEMORANDUM</div>
            <h1 class="cover-title ds-title">${esc(mainTitle)}</h1>
            ${subBadge ? `<div class="cover-sub ds-sub">${esc(subBadge)}</div>` : ''}
            ${
              summaryItems.length > 0
                ? `<table class="ds-tbl">
                    <thead><tr><th>핵심 항목</th><th>기준 수치</th></tr></thead>
                    <tbody>
                      ${summaryItems
                        .map((it) => `<tr><th>${esc(it.label)}</th><td>${esc(it.value)}</td></tr>`)
                        .join('')}
                    </tbody>
                  </table>`
                : ''
            }
          </div>
          <div class="ds-bottom">
            ${metaParts.length > 0 ? `<div class="cover-meta">${esc(metaParts.join('  |  '))}</div>` : ''}
            ${officeAddressLine ? `<div class="cover-office-addr">${esc(officeAddressLine)}</div>` : ''}
            <div class="cover-docno">${docNoHtml}</div>
          </div>
        </div>
        ${rightMediaHtml}
      </div>
    </section>`;
  }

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
          ${hasCompanyOrBroker ? `<div class="cover-co">${esc(primaryBrand)}</div>` : `<div class="cover-co" style="font-size:13px;">${esc(primaryBrand)}</div>`}
          ${metaParts.length > 0 ? `<div class="cover-meta">${esc(metaParts.join('  |  '))}</div>` : ''}
          ${officeAddressLine ? `<div class="cover-office-addr">${esc(officeAddressLine)}</div>` : ''}
          <div class="cover-docno">${docNoHtml}</div>
        </div>
      </div>
      ${mediaPane}
    </div>
  </section>`;
}

function formatSummaryCardMetricHtml(m: any): {
  label: string;
  val: string;
  unit: string;
  sub: string;
} {
  const cleanLabel = normalizeSummaryLabel(String(m?.label || ''));
  let rawVal = String(m?.value ?? '-').replace(/\s*\([^()]*미기재[^()]*\)/g, '').trim() || '-';
  let rawSub = String(m?.sub ?? '')
    .replace(/\s*\([^()]*미기재[^()]*\)/g, '')
    .replace(/^[^()]*미기재[^()]*$/, '')
    .trim();
  const unit = String(m?.unit || '').trim();

  // 평 주단위 + ㎡ 보조단위 병기 규칙 (PPTX L.stat / enrichBareSqmWithPyeong 와 동일)
  if (/대지면적|연면적|건축면적/.test(cleanLabel) && rawVal.includes('㎡') && !rawVal.includes('평')) {
    const sqmMatch = rawVal.match(/([\d,.]+)\s*㎡/);
    if (sqmMatch) {
      const sqmNum = Number(sqmMatch[1].replace(/,/g, ''));
      if (Number.isFinite(sqmNum) && sqmNum > 0) {
        const bareSqm = `${sqmMatch[1]}㎡`;
        rawVal = `${formatPyeong(sqmNum, 1)}평`;
        if (!rawSub) rawSub = bareSqm;
        else if (!rawSub.includes('㎡')) rawSub = `${bareSqm} · ${rawSub}`;
      }
    }
  } else {
    rawVal = normalizeFloorScaleDisplay(rawVal);
    rawSub = normalizeFloorScaleDisplay(rawSub);
  }
  return { label: cleanLabel, val: rawVal, unit, sub: rawSub };
}

function renderSummarySlide(
  slideNum: number,
  kicker: string,
  title: string,
  data: any,
  docno: string,
  deck: PreparedSlideDeck,
  wm?: string,
): string {
  const editionId = deck.editorialEdition || 'institutional_standard';
  const lead = String(data.leadSentence || '').trim();
  const rawMetrics: any[] = Array.isArray(data.metrics) ? data.metrics : [];
  const seenKey = new Set<string>();
  let filteredMetrics = rawMetrics
    .filter((m) => m && m.label)
    .filter((m) => {
      const k = String(m.label)
        .replace(/\(총\)/g, '')
        .replace(/\s+/g, '')
        .replace(/^매각희망가$/, '매매희망가');
      if (seenKey.has(k)) return false;
      seenKey.add(k);
      return true;
    });

  // PPTX a02-stat-grid 와 동일한 필터링 규율: 6개 초과 시 소재지/건폐율 제외 + '-' 빈 카드 억제
  if (filteredMetrics.length > 6) {
    const withoutAddr = filteredMetrics.filter(
      (m) => !/^소재지$|^위치$|^주소$/.test(String(m?.label || '').trim()),
    );
    if (withoutAddr.length >= 6) filteredMetrics = withoutAddr;
  }
  let prepared = filteredMetrics.slice(0, 8).map(formatSummaryCardMetricHtml);
  const nonEmpty = prepared.filter((pm) => pm.val !== '-' && pm.val !== '');
  if (nonEmpty.length >= 3) {
    prepared = nonEmpty;
  }
  const metricsForGrid = prepared.slice(0, 6);

  const keyPoints: string[] = (Array.isArray(data.keyPoints) ? data.keyPoints : [])
    .map((p: unknown) => enrichBareSqmWithPyeong(normalizeFloorScaleDisplay(String(p ?? '').trim())))
    .filter(Boolean)
    .slice(0, 3);

  const provNote =
    data.hasBrokerInput || data.brokerProvenanceNote
      ? `<div class="prov-footnote">${esc(
          data.brokerProvenanceNote ||
            '● 중개인입력 · 일부 지표(시세 비교·임차 경과연수·전환 가정)는 중개인 제공 자료를 포함합니다.',
        )}</div>`
      : '';

  const renderKpiCard = (pm: { label: string; val: string; unit: string; sub: string }, extraCls = '') => {
    const valStr = `${pm.val}${pm.unit ? ` ${pm.unit}` : ''}`.trim();
    const isAccent = /수익률|매매|희망가|Cap/i.test(pm.label);
    const isKoreanCompactSw =
      editionId === 'swiss_minimal_modern' &&
      /[가-힣]/.test(valStr) &&
      valStr.length >= 5 &&
      !/\d+(?:\.\d+)?(?:%|억)/.test(valStr);
    const valCls = [isAccent ? 'accent' : '', isKoreanCompactSw ? 'kr-compact' : ''].filter(Boolean).join(' ');
    return `<div class="sum-kpi ${extraCls}" style="display:flex;flex-direction:column;justify-content:center;padding-bottom:12px;">
      <div class="sk-lbl">${esc(pm.label)}</div>
      <div class="sk-val${valCls ? ` ${valCls}` : ''}">${esc(valStr)}</div>
      ${pm.sub ? `<div class="sk-sub">${esc(pm.sub)}</div>` : ''}
    </div>`;
  };

  let bodyInner = '';

  if (editionId === 'heritage_comfort') {
    const askM = prepared.find((m) => /매매|희망가|매각/.test(m.label));
    const eqM = prepared.find((m) => /실투자금|보증금\s*차감/.test(m.label));
    const yldM = prepared.find((m) => /수익률|Cap/i.test(m.label));
    const landM = prepared.find((m) => /대지/.test(m.label));
    const gfaM = prepared.find((m) => /연면적/.test(m.label));
    const areaCombined =
      landM && gfaM
        ? {
            label: '대지면적 · 연면적',
            val: `${landM.val} / ${gfaM.val}`,
            unit: '',
            sub: `대지 ${landM.sub.split('·')[0].trim()} · 연면적 ${gfaM.sub.split('·')[0].trim()}`,
          }
        : (landM || gfaM);
    const curated4 = [askM, eqM, yldM, areaCombined].filter(Boolean) as typeof prepared;
    for (const extra of prepared) {
      if (curated4.length >= 4) break;
      if (!curated4.includes(extra) && extra !== landM && extra !== gfaM) curated4.push(extra);
    }
    const hcKpis = `<div class="sum-kpi-grid cols-2">${curated4
      .slice(0, 4)
      .map((pm) => renderKpiCard(pm, 'hc-kpi-tile'))
      .join('')}</div>`;
    const hcPts =
      keyPoints.length > 0
        ? `<div class="sum-points-block">
            <div class="sec-sub-label">핵심 투자 포인트</div>
            <div class="sum-points-list">
              ${keyPoints
                .map((pt, idx) => {
                  const { head, tail } = splitHighlightHierarchy(pt);
                  return `<div class="sum-pt-row hc-pt-row">
                    <span class="pt-num hc-pt-num">${idx + 1}</span>
                    <div class="pt-txt"><strong>${esc(head)}</strong>${tail ? `<span>${esc(tail)}</span>` : ''}</div>
                  </div>`;
                })
                .join('')}
            </div>
          </div>`
        : '';
    bodyInner = `${lead ? `<p class="sum-lead">${esc(lead)}</p>` : ''}${hcKpis}${hcPts}${provNote}`;
  } else if (editionId === 'swiss_minimal_modern') {
    const sCols = metricsForGrid.length >= 6 ? 3 : Math.max(2, Math.min(4, metricsForGrid.length));
    const swKpis = `<div class="sum-kpi-grid" style="grid-template-columns:repeat(${sCols}, 1fr)">${metricsForGrid
      .map((pm) => renderKpiCard(pm))
      .join('')}</div>`;
    const swPts =
      keyPoints.length > 0
        ? `<div class="sum-points-block">
            <div class="sec-sub-label">핵심 투자 포인트</div>
            <div class="sw-points-3col">
              ${keyPoints
                .map((pt, idx) => {
                  const { head, tail } = splitHighlightHierarchy(pt);
                  return `<div class="sw-pt-col">
                    <div class="sw-pt-idx">0${idx + 1}</div>
                    <div class="sw-pt-head">${esc(head)}</div>
                    ${tail ? `<div class="sw-pt-tail">${esc(tail.replace(/^\s*[—·]\s*/, ''))}</div>` : ''}
                  </div>`;
                })
                .join('')}
            </div>
          </div>`
        : '';
    bodyInner = `${lead ? `<p class="sum-lead">${esc(lead)}</p>` : ''}${swKpis}${swPts}${provNote}`;
  } else if (editionId === 'sovereign_dark_prestige') {
    const heroM = prepared[0];
    const sixthM = prepared[5];
    const heroCardHtml = heroM
      ? `<div class="sd-hero-kpi">
          <div class="sd-hero-lbl">${esc(heroM.label)}</div>
          <div class="sd-hero-val">${esc(heroM.val)}</div>
          ${heroM.sub ? `<div class="sd-hero-sub">${esc(heroM.sub)}</div>` : ''}
          ${sixthM ? `<div class="sd-hero-sixth"><span>${esc(sixthM.label)} ·</span><b>${esc(sixthM.val)}</b></div>` : ''}
        </div>`
      : '';
    const sub4Html = `<div class="sd-sub-2x2">${prepared
      .slice(1, 5)
      .map((pm) => renderKpiCard(pm))
      .join('')}</div>`;
    const bentoPts =
      keyPoints.length > 0
        ? `<div class="sum-points-block">
            <div class="sec-sub-label">핵심 투자 포인트</div>
            <div class="sum-points-list">
              ${keyPoints
                .map((pt, idx) => {
                  const { head, tail } = splitHighlightHierarchy(pt);
                  return `<div class="sum-pt-row sd-pt-row">
                    <span class="pt-num sd-pt-num">0${idx + 1}</span>
                    <div class="pt-txt"><strong>${esc(head)}</strong>${tail ? `<span>${esc(tail)}</span>` : ''}</div>
                  </div>`;
                })
                .join('')}
            </div>
          </div>`
        : '';
    bodyInner = `${lead ? `<p class="sum-lead">${esc(lead)}</p>` : ''}<div class="sd-bento-top">${heroCardHtml}${sub4Html}</div>${bentoPts}${provNote}`;
  } else if (editionId === 'editorial_monograph') {
    const pullQuote = lead || keyPoints[0] || '핵심 상업·업무 권역 소재 우량 자산';
    const numerals = ['I.', 'II.', 'III.'];
    const railHtml = `<div class="em-rail">
      <div class="em-note-kicker">EDITORIAL NOTE</div>
      <div class="em-pullquote">${esc(pullQuote)}</div>
      <div class="em-rail-rule"></div>
      <div class="em-roman-list">
        ${keyPoints
          .map((pt, idx) => {
            const { head, tail } = splitHighlightHierarchy(pt);
            return `<div class="em-roman-item">
              <div class="em-roman-no">${numerals[idx] || `${idx + 1}.`}</div>
              <div class="em-roman-txt"><strong>${esc(head)}</strong>${tail ? `<span>${esc(tail)}</span>` : ''}</div>
            </div>`;
          })
          .join('')}
      </div>
    </div>`;
    const stageHtml = `<div class="em-stage-2x3">${metricsForGrid.map((pm) => renderKpiCard(pm)).join('')}</div>`;
    bodyInner = `<div class="em-summary-split">${railHtml}${stageHtml}</div>${provNote}`;
  } else if (editionId === 'deal_sheet_compact') {
    const stripCols = Math.max(3, Math.min(6, metricsForGrid.length));
    const dsStrip = `<div class="sum-kpi-grid" style="grid-template-columns:repeat(${stripCols}, 1fr)">${metricsForGrid
      .map((pm) => {
        const compactLabel = pm.label.replace(/\s*\((?:매매가|보증금)[^)]*\)/g, '').trim();
        return renderKpiCard({ ...pm, label: compactLabel });
      })
      .join('')}</div>`;
    const ledgerRows: Array<[string, string]> = Array.isArray(data.complementaryLedgerRows) && data.complementaryLedgerRows.length > 0
      ? data.complementaryLedgerRows.slice(0, 6).map((r: any) => [String(r[0]), String(r[1])])
      : metricsForGrid.map((pm) => [pm.label.replace(/\s*\((?:매매가|보증금)[^)]*\)/g, '').trim(), pm.val]);
    const dsPts = `<div class="ds-mat-left">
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
    </div>`;
    const dsLedger = `<div class="ds-mat-right">
      <div class="sec-sub-label">주요 제원 요약</div>
      <table class="kv-clean compact">
        <tbody>${ledgerRows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody>
      </table>
    </div>`;
    bodyInner = `${lead ? `<p class="sum-lead">${esc(lead)}</p>` : ''}${dsStrip}<div class="ds-summary-mat">${dsPts}${dsLedger}</div>${provNote}`;
  } else {
    const kpiHtml = `<div class="sum-kpi-grid cols-${metricsForGrid.length === 4 ? 4 : 3}">
      ${metricsForGrid.map((pm) => renderKpiCard(pm)).join('')}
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
    bodyInner = `${lead ? `<p class="sum-lead">${esc(lead)}</p>` : ''}${kpiHtml}${pointsHtml}${provNote}`;
  }

  return renderSlideChrome(
    slideNum,
    kicker || 'EXECUTIVE SUMMARY',
    title || '요약',
    docno,
    bodyInner,
    { watermarkText: wm },
  );
}

function renderBuildingOverviewSlide(slideNum: number, kicker: string, title: string, data: any, docno: string, wm?: string): string {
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
              `<tr><th>${esc(k)}</th><td>${esc(String(v || '').replace(/\n/g, ' '))}</td></tr>`
          )
          .join('')}
      </tbody>
    </table>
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
    if (g === '확인 필요') return { cls: 'g-unk', dots: '—' };
    return { cls: 'g-warn', dots: '●○○○' };
  };

  const rawLocSrc = String(data.left?.source || '').trim();
  const locSourceText =
    (data.macroTransitImage || data.isSyntheticMap) &&
    !data.brokerMapImage &&
    !/^※\s*비식별/.test(rawLocSrc)
      ? '※ 위치 개념도(자체 작성 · 축척 없음)'
      : rawLocSrc;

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
      if (renderGrades.some((g: any) => g.key === 'walk' || String(g.label || '').includes('역세권'))) criteriaTokens.push('역세권 도보 5분↓');
      if (renderGrades.some((g: any) => g.key === 'transit' || String(g.label || '').includes('도로'))) criteriaTokens.push('도로 20m↑·4차선·각지 중 해당');
      if (renderGrades.some((g: any) => g.key === 'commercial' || String(g.label || '').includes('상권'))) criteriaTokens.push('배후 상권 120곳↑');
      if (renderGrades.some((g: any) => g.key === 'amenity' || String(g.label || '').includes('지가'))) criteriaTokens.push('공시지가 연 +4.0%↑');
      const criteriaNote = hasCriteria && criteriaTokens.length > 0
        ? `<div class="src-note" style="margin-top:2px;">※ 자체 지표 기준(우수): ${esc(criteriaTokens.join(' · '))}</div>`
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
    ${locSourceText ? `<div class="src-note">${esc(locSourceText)}</div>` : ''}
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

function isNonLeasableRentRollRowHtml(row: unknown[]): boolean {
  const joined = row.slice(0, 3).map((x) => String(x || '')).join(' ');
  if (!/(비임대|기계실|전기실|발전기실|주차장|공용부)/.test(joined)) return false;
  const numericTrail = row.slice(3).map((x) => String(x || '').replace(/[,\s-]/g, ''));
  return numericTrail.slice(1).every((x) => x === '' || x === '0' || /^0(?:\.0+)?$/.test(x));
}

function renderRentRollSlide(slideNum: number, kicker: string, title: string, data: any, docno: string, wm?: string): string {
  const rawHeaders: string[] = Array.isArray(data.tableHead)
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
  const colCheckRows: any[][] = Array.isArray(data.fullTableRowsForColumns)
    ? data.fullTableRowsForColumns.filter((r: any) => !/합계|총계|소계|Total/i.test(String(r?.[0] ?? '').trim()))
    : dataRows;

  const areaUnitInput: 'sqm' | 'pyeong' = data.areaInputUnit === 'pyeong' ? 'pyeong' : 'sqm';
  const isOwnerOccupiedOnly = Boolean(data.isOwnerOccupiedOnly);
  let visibleColIndices: number[];
  let headers: string[];
  const blindAreaHeaderStr =
    typeof data.blindAreaColumnHeader === 'string' && data.blindAreaColumnHeader.trim()
      ? data.blindAreaColumnHeader.trim()
      : '';
  if (isOwnerOccupiedOnly) {
    visibleColIndices = [0, 2, 1, 3, 9];
    headers = ['층', '용도 (현황)', '점유 주체', `사용면적(${areaUnitInput === 'pyeong' ? '평' : '㎡'})`, '인도 조건'];
  } else if (isBasicRentRollHeaderRow(rawHeaders)) {
    const proj = projectBasicRentRollColumns(colCheckRows, areaUnitInput);
    visibleColIndices = proj.keep;
    headers = proj.headers.map((h, idx) =>
      blindAreaHeaderStr && idx === 3 && /임대면적|계약면적|면적/.test(h) ? blindAreaHeaderStr : h,
    );
  } else {
    visibleColIndices = rawHeaders
      .map((h, ci) => {
        if (ci >= 2 && /관리비|월합계|비고|용도|업종|전용면적/.test(String(h || ''))) {
          const hasVal = colCheckRows.some((r) => {
            const v = String(r?.[ci] ?? '').trim();
            return v !== '' && v !== '-';
          });
          if (!hasVal) return -1;
        }
        return ci;
      })
      .filter((ci) => ci >= 0);
    headers = visibleColIndices.map((ci) => {
      const h = rawHeaders[ci];
      return blindAreaHeaderStr && ci === 3 && /임대면적|계약면적|면적/.test(String(h || ''))
        ? blindAreaHeaderStr
        : h;
    });
  }

  const parseNum = (cell: unknown): number => {
    const s = String(cell ?? '').replace(/,/g, '').trim();
    if (!s || s === '-') return 0;
    const n = parseFloat(s.replace(/[^0-9.-]/g, ''));
    return Number.isFinite(n) ? n : 0;
  };

  // Separate non-leasable facility rows (기계실·주차장) from leased area & unit counts (unless owner_occupied)
  const nonLeasableRows = isOwnerOccupiedOnly ? [] : summarySourceRows.filter((r) => isNonLeasableRentRollRowHtml(r));
  const leasedSumRows = isOwnerOccupiedOnly
    ? summarySourceRows
    : summarySourceRows.filter((r) => !isNonLeasableRentRollRowHtml(r));
  const leaseColOrig = rawHeaders.findIndex((h) => /임대면적|계약면적|면적/.test(String(h || '')));
  const leasedAreaTotal = leaseColOrig >= 0
    ? leasedSumRows.reduce((acc, r) => acc + parseNum(r?.[leaseColOrig]), 0)
    : 0;
  const nonLeasableAreaTotal = leaseColOrig >= 0
    ? nonLeasableRows.reduce((acc, r) => acc + parseNum(r?.[leaseColOrig]), 0)
    : 0;

  // Compute column totals strictly over leasedSumRows
  const sumRow: string[] = isOwnerOccupiedOnly
    ? [
        String(data.summaryRowLabel || '합계'),
        '-',
        '전 층 매도인 자가사용',
        (() => {
          const sum = leasedSumRows.reduce((acc, r) => acc + (leaseColOrig >= 0 ? parseNum(r?.[leaseColOrig]) : 0), 0);
          return sum > 0 ? sum.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-';
        })(),
        '인도 시기 협의',
      ]
    : visibleColIndices.map((origCi, visIdx) => {
    const h = rawHeaders[origCi] || '';
    const baseLbl = String(data.summaryRowLabel || '합계');
    if (visIdx === 0) {
      return baseLbl;
    }
    if (visIdx === 1) {
      if (String(data.summaryUnitCountLabel || '').trim()) {
        return String(data.summaryUnitCountLabel).trim();
      }
      const leasableCnt = leasedSumRows.filter(
        (r) => !/자가사용|비임대|기계실|설비실/.test(r.map((x) => String(x || '')).join(' '))
      ).length;
      return `${leasableCnt || leasedSumRows.length}개 호실`;
    }
    if (baseLbl === '소계' && typeof data.summaryRowDisplayLabel === 'string' && data.summaryRowDisplayLabel.trim() && String(h || '') === '용도') {
      return '다음 면 계속';
    }
    if (origCi === 3 && typeof data.blindTotalAreaLabel === 'string' && data.blindTotalAreaLabel.trim()) {
      return data.blindTotalAreaLabel.trim();
    }
    if (/보증금/.test(String(h || '')) && typeof data.blindTotalDepositLabel === 'string' && data.blindTotalDepositLabel.trim()) {
      return data.blindTotalDepositLabel.trim();
    }
    if (/월임대료|월세|임대료/.test(String(h || '')) && typeof data.blindTotalRentLabel === 'string' && data.blindTotalRentLabel.trim()) {
      return data.blindTotalRentLabel.trim();
    }
    if (/만기|비고|용도|업종/.test(String(h || ''))) return '-';
    if (/면적|보증금|임대료|관리비|월합계|월세/.test(String(h || ''))) {
      const sum = leasedSumRows.reduce((acc, r) => acc + parseNum(r?.[origCi]), 0);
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
  const rawCommonNoteHtml = typeof data.commonNote === 'string' ? data.commonNote.trim() : '';
  const effectiveCommonNoteHtml =
    isOwnerOccupiedOnly && /^(?:매도인\s*)?자가사용$/.test(rawCommonNoteHtml)
      ? ''
      : rawCommonNoteHtml;
  let topLeftNote = effectiveCommonNoteHtml ? `비고(공통): ${effectiveCommonNoteHtml}` : '';
  if (!topLeftNote && !isExpected && summarySourceRows.length > 0) {
    const leasableRows = leasedSumRows.filter(
      (r) => !/자가사용|비임대|기계실|설비실/.test(r.map((x) => String(x || '')).join(' '))
    );
    const vacantRows = leasableRows.filter((r) =>
      r.slice(0, 3).some((c) => String(c || '').includes('공실'))
    );
    if (leasableRows.length > 0 && vacantRows.length > 0) {
      const unitVacPct = Math.round((vacantRows.length / leasableRows.length) * 1000) / 10;
      const totalA = leaseColOrig >= 0 ? leasableRows.reduce((s, r) => s + parseNum(r?.[leaseColOrig]), 0) : 0;
      const vacA = leaseColOrig >= 0 ? vacantRows.reduce((s, r) => s + parseNum(r?.[leaseColOrig]), 0) : 0;
      const areaVacPct = totalA > 0 ? Math.round((vacA / totalA) * 1000) / 10 : null;
      topLeftNote =
        areaVacPct !== null && Math.abs(areaVacPct - unitVacPct) >= 0.5
          ? `임대 현황: 임대가능 ${leasableRows.length}개 호실 중 공실 ${vacantRows.length}건 (면적 기준 ${areaVacPct.toFixed(1)}% · 호실 기준 ${unitVacPct.toFixed(1)}%)`
          : `임대 현황: 임대가능 ${leasableRows.length}개 호실 중 공실 ${vacantRows.length}건 (호실 기준 ${unitVacPct.toFixed(1)}%)`;
    }
  }

  const areaUnitLabel = data.areaInputUnit === 'sqm' ? '㎡' : '평';
  const unitCap = isOwnerOccupiedOnly ? `면적 ${areaUnitLabel} 기준` : `면적 ${areaUnitLabel} · 금액 만원`;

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
  const nonLeasableBreakdown = (() => {
    if (isOwnerOccupiedOnly && summarySourceRows.length > 0 && leaseColOrig >= 0) {
      const isBmtHtml = (r: any[]) => /지하|^\s*B\d/i.test(String(r?.[0] ?? ''));
      const gA = summarySourceRows.filter((r) => !isBmtHtml(r)).reduce((a, r) => a + parseNum(r?.[leaseColOrig]), 0);
      const bA = summarySourceRows.filter((r) => isBmtHtml(r)).reduce((a, r) => a + parseNum(r?.[leaseColOrig]), 0);
      if (gA > 0 && bA > 0) {
        const f2h = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        return `※ 지상층 사용면적 ${f2h(gA)}${areaUnitLabel} + 지하층(주차·회의·기계실) ${f2h(bA)}${areaUnitLabel} = 총 연면적 ${f2h(gA + bA)}${areaUnitLabel}`;
      }
      return '';
    }
    return nonLeasableAreaTotal > 0.05 && leasedAreaTotal > 0.05
      ? `임대가능 면적 합계 ${leasedAreaTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${areaUnitLabel} (비임대 공용·기계실 ${nonLeasableAreaTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${areaUnitLabel} 별도, 전체 ${(leasedAreaTotal + nonLeasableAreaTotal).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${areaUnitLabel})`
      : '';
  })();
  const mergedFactsNote = [String(data.rentrollFactsNote || '').trim(), nonLeasableBreakdown]
    .filter(Boolean)
    .join(' · ');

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
            const isNonLeasable = !isOwnerOccupiedOnly && isNonLeasableRentRollRowHtml(row);
            return `<tr class="${isVacant ? 'vacant-row' : ''}">
              ${visibleColIndices
                .map((origCi, visIdx) => {
                  const h = headers[visIdx] || rawHeaders[origCi] || '';
                  let cell = isOwnerOccupiedOnly
                    ? visIdx === 1
                      ? String(row?.[origCi] ?? '-') || '-'
                      : visIdx === 2
                        ? '매도인 자가사용'
                        : visIdx === 4
                          ? '매수자 일정 협의'
                          : String(row?.[origCi] ?? '-')
                    : String(row?.[origCi] ?? '-');
                  if (!isOwnerOccupiedOnly && origCi === 0) {
                    const fm = cell.trim().match(/^\d+F\s*\((\d+~\d+층)\)$/);
                    if (fm) cell = fm[1];
                  }
                  if (isNonLeasable) {
                    if (origCi === 1) cell = '-';
                    else if (origCi === 2) {
                      const cleanUse = cell.replace(/\s*\(비임대[^)]*\)/g, '').trim();
                      cell = `${cleanUse || '기계실·주차장'} (비임대·합계 제외)`;
                    } else if (origCi === 3 || origCi === 4) {
                      cell = cell && cell !== '-' ? cell : '-';
                    }
                  }
                  const numCls = isNumericRentRollHeader(h) ? 'num' : (!isOwnerOccupiedOnly && (origCi === 1 || h === '비고')) ? 'left' : 'ctr';
                  const baseCell = baseRow ? String(baseRow[origCi] ?? '-') : cell;
                  const skipDashDiff = (origCi === 3 || origCi === 4 || origCi === 7) && (baseCell === '-' || cell === '-');
                  const changed = isExpected && baseRow && origCi >= 1 && origCi <= 8 && cell !== baseCell && !skipDashDiff;
                  return `<td class="${numCls}${isNonLeasable ? ' muted-cell' : ''}${changed ? ' diff-cell' : ''}">${esc(cell)}</td>`;
                })
                .join('')}
            </tr>`;
          })
          .join('')}
      </tbody>
      <tfoot>
        <tr class="rr-sum-row${String(sumRow[0] || '').includes('소계') ? ' is-subtotal' : ''}">
          ${sumRow
            .map((cell, visIdx) => {
              const h = headers[visIdx] || '';
              const numCls = isNumericRentRollHeader(h) ? 'num' : visIdx === 1 ? 'left' : 'ctr';
              return `<td class="${numCls}">${esc(cell)}</td>`;
            })
            .join('')}
        </tr>
      </tfoot>
    </table>
    ${
      isOwnerOccupiedOnly
        ? `<div style="margin-top:8px;background:var(--tint);border:1px solid var(--line);border-top:3px solid var(--brass);border-radius:4px;padding:12px 15px;">
            <div style="font-size:12.5px;font-weight:900;color:var(--ink);margin-bottom:7px;">사옥 입주 실사 확인 항목 (층별 · 설비 제원)</div>
            <table class="kv-clean compact">
              <tbody>
                <tr><th style="width:185px;">층별 전용·공용 면적</th><td>건축물대장 층별 현황 대조 (실사 시 세부 면적표 제공)</td></tr>
                <tr><th style="width:185px;">기준층 천장고 · 바닥하중</th><td>현장 실사 및 준공도면 열람 확인 (NDA 체결 후 제공)</td></tr>
                <tr><th style="width:185px;">수전 용량 · 냉난방 방식</th><td>설비 점검 이력 및 EHP/중앙공조 운전 현황 실사 확인</td></tr>
                <tr><th style="width:185px;">승강기 · 주차 입출고 동선</th><td>${esc(typeof data.ownerSpecSummary === 'string' && data.ownerSpecSummary.trim() ? data.ownerSpecSummary.trim() : '실사용 동선 및 기계식·자주식 주차 제원 현장 확인')}</td></tr>
              </tbody>
            </table>
          </div>`
        : ''
    }
    ${mergedFactsNote ? `<div class="src-note rr-src-note">${esc(mergedFactsNote)}</div>` : ''}`,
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

function renderLandPriceHistorySvgChart(
  points: Array<{ year: number | string; pricePerSqm?: number }>,
  cagrPct: number,
  isBlind = false,
): string {
  const sliced = points.slice(-5);
  const firstRaw = Number(sliced[0]?.pricePerSqm ?? 0) || 0;
  const pts = sliced.map((p) => {
    const rawSqm = Number(p.pricePerSqm ?? 0) || 0;
    const manPerSqm = Math.round(rawSqm / 10_000);
    const idxVal = isBlind && firstRaw > 0 ? (rawSqm / firstRaw) * 100 : manPerSqm;
    return {
      year: String(p.year),
      value: idxVal,
      label: isBlind && firstRaw > 0 ? idxVal.toFixed(1) : `${manPerSqm.toLocaleString('ko-KR')}만`,
    };
  });
  if (pts.length === 0) return '';

  const maxVal = Math.max(100, ...pts.map((p) => p.value));
  const svgW = 540;
  const svgH = 252;
  const baseLineY = 216;
  const maxBarH = 162;
  const slotW = svgW / pts.length;
  const barW = Math.min(54, slotW * 0.48);

  const barsSvg = pts
    .map((pt, idx) => {
      const slotX = idx * slotW;
      const barX = slotX + (slotW - barW) / 2;
      const barH = Math.max(24, (pt.value / maxVal) * maxBarH);
      const barY = baseLineY - barH;
      const isLast = idx === pts.length - 1;
      const fill = isLast ? 'var(--brass)' : '#5B6B7C';
      const valColor = isLast ? 'var(--brassInk)' : 'var(--ink)';
      return `
        <rect x="${barX.toFixed(1)}" y="${barY.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="4" fill="${fill}" />
        <text x="${(slotX + slotW / 2).toFixed(1)}" y="${(barY - 11).toFixed(1)}" text-anchor="middle" font-size="12.5" font-weight="800" fill="${valColor}">${esc(pt.label)}</text>
        <text x="${(slotX + slotW / 2).toFixed(1)}" y="${(baseLineY + 22).toFixed(1)}" text-anchor="middle" font-size="12.5" font-weight="${isLast ? '800' : '600'}" fill="${isLast ? 'var(--ink)' : 'var(--mute)'}">${esc(pt.year)}</text>
      `;
    })
    .join('');

  const firstYr = String(pts[0].year || '2022');
  const lastYr = String(pts[pts.length - 1].year || '2026');
  const yrSpan = Math.max(1, (Number(lastYr) - Number(firstYr)) || (pts.length - 1));
  const chartHeading = isBlind
    ? `개별공시지가 지수 추이 (${firstYr}=100, ${firstYr}~${lastYr}년)`
    : `개별공시지가 추이 (${firstYr}~${lastYr}, 만 원/㎡)`;

  return `<div class="rone-chart-card">
    <div class="rone-chart-title">${esc(chartHeading)}</div>
    <svg viewBox="0 16 ${svgW} ${svgH - 22}" width="100%" height="226" style="display:block;overflow:visible;">
      <line x1="8" y1="${baseLineY}" x2="${svgW - 8}" y2="${baseLineY}" stroke="var(--line)" stroke-width="1.5" />
      ${barsSvg}
    </svg>
    <div class="rone-chart-meta" style="justify-content:flex-end;">
      <span class="src">※ 출처: 국토교통부 공표 개별공시지가 기준 (참고 자료)</span>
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
      return `${Number(eokVal.toFixed(1)).toLocaleString('ko-KR', {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      })}억원`;
    }
    return `${Math.round(krw / 10_000).toLocaleString('ko-KR')}만 원`;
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

  const lphPts = Array.isArray(data.landPriceHistory?.history) ? data.landPriceHistory.history.slice(-5) : [];
  const hasLphData = lphPts.length >= 2;
  const lphCagrPct = Number(data.landPriceHistory?.cagrPct ?? 0);

  const isInstitutionalPrimeOffice =
    Boolean(data.institutionalYieldMode) && askingPrice >= 100_000_000_000;
  const hasUnconfirmedFloors = Boolean(data.hasUnconfirmedFloors);
  const confirmedFloorCount = Number(data.confirmedFloorCount ?? 4) || 4;
  const monthlyRentMan = Math.round(annualRent / 12 / 10_000);
  const hasRoneData = ronePts.length >= 2;
  const hasTrueStabilized = capStab > 0 && (!yieldSet?.stabilized || yieldSet.stabilized.kind !== 'reserve_excluded');
  const isZeroIncome = annualRent <= 0 && !hasTrueStabilized;
  const isAllVacantNoDeposit = annualRent <= 0 && totalDeposit <= 0 && !hasTrueStabilized;
  const showDualPptxParityCards = (hasRoneData || hasLphData) && !isInstitutionalPrimeOffice && !hasUnconfirmedFloors;

  const vacantCountHtml = Number(data.vacantUnitCount ?? 0);
  const leftRows: Array<[string, string]> = isAllVacantNoDeposit
    ? [
        ['연간 임대수입', '0원'],
        ['승계 보증금', '0원'],
        ['매매 희망가', fmtEok(askingPrice)],
        [
          '임대 가능 규모',
          gfaSqm > 0
            ? `${Math.round(gfaSqm).toLocaleString('ko-KR')}㎡ (${vacantCountHtml > 0 ? `${vacantCountHtml}개 호실` : '전 층'})`
            : '전 층',
        ],
      ]
    : [
        [
          hasUnconfirmedFloors
            ? `확인된 ${confirmedFloorCount}개 층 연 임대수입`
            : expAnnualKrw > 0 && expAnnualKrw !== annualRent
              ? '연간 임대수입(현행→기대)'
              : '연간 임대수입',
          expAnnualKrw > 0 && expAnnualKrw !== annualRent ? `${fmtEok(annualRent)} → ${fmtEok(expAnnualKrw)}` : fmtEok(annualRent),
        ],
        [
          hasUnconfirmedFloors
            ? `확인된 ${confirmedFloorCount}개 층 보증금`
            : expDepKrw > 0 && expDepKrw !== totalDeposit
              ? '임대보증금(현행→기대)'
              : '승계 보증금',
          expDepKrw > 0 && expDepKrw !== totalDeposit ? `${fmtEok(totalDeposit)} → ${fmtEok(expDepKrw)}` : fmtEok(totalDeposit),
        ],
        ['매매 희망가', fmtEok(askingPrice)],
        [
          '보증금 차감 매입가 (매매가−보증금)',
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
  } else if (!showDualPptxParityCards && askingPrice > 0 && annualRent > 0) {
    const grossOnAsk = (annualRent / askingPrice) * 100;
    leftRows.push(['매매가 대비 총수익률', `${grossOnAsk.toFixed(2)}% (보증금 미차감 · 운영비 차감 전)`]);
  }
  if (!showDualPptxParityCards && !isAllVacantNoDeposit && gfaPerPyMan > 0) {
    leftRows.push(['연면적 평당 매매가', `${gfaPerPyMan.toLocaleString('ko-KR')}만 원/평 (${formatPyeong(gfaSqm, 1)}평 기준)`]);
  }

  const rawAssumption = String(
    data.stabilizedAssumption ||
      (isAllVacantNoDeposit
        ? '전 층 공실 상태 — 인근 시세 임대료·임대 소요기간 실사 반영 후 수익성 산정'
        : '보증금 승계 반영 현행 계약 기준 (운영비·제세공과금 차감 전)'),
  )
    .trim()
    .replace(/\.+$/, '');
  const cleanAssumption = isAllVacantNoDeposit
    ? rawAssumption.replace(/보증금 승계 가정\.?/g, '전 층 공실 · 신규 임대 구성 기준')
    : rawAssumption;
  const grossYieldOnAskPct =
    askingPrice > 0 && annualRent > 0 ? ((annualRent / askingPrice) * 100).toFixed(2) : '0.00';
  const primaryYieldLbl = isZeroIncome
    ? '현행 임대수익률 (전 층 공실)'
    : hasUnconfirmedFloors
      ? '현행 임대수익률 (일부 층 임대차 실사 확인 전)'
      : isInstitutionalPrimeOffice
        ? '매매가 대비 임대수익률 (임대료 기준 · 운영비 차감 전)'
        : capAsIs > 0
          ? '현행 임대수익률 (매매가−보증금 대비)'
          : '기대수익률 (임대 전환 가정)';
  const isGenuineVacantHtml =
    isAllVacantNoDeposit &&
    askingPrice > 0 &&
    (vacantCountHtml > 0 || Number(data.vacancyPct ?? 0) >= 100);
  const primaryYieldVal = isGenuineVacantHtml
    ? '임대수입 없음'
    : isZeroIncome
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

  const blindGfaDispHtml = typeof data.blindGfaUnitLabel === 'string' && data.blindGfaUnitLabel.trim() ? data.blindGfaUnitLabel.trim() : '';
  const blindGfaSubHtml = typeof data.blindGfaSubLabel === 'string' && data.blindGfaSubLabel.trim() ? data.blindGfaSubLabel.trim() : '';
  const blindLandDispHtml = typeof data.blindLandUnitLabel === 'string' && data.blindLandUnitLabel.trim() ? data.blindLandUnitLabel.trim() : '';

  const leftStripHtml =
    askingPrice > 0 && (showDualPptxParityCards || isAllVacantNoDeposit)
      ? `<div class="yld-left-sub2">
          ${
            isAllVacantNoDeposit
              ? `<div class="yld-sub-box">
                  <span>임대 가능 면적</span>
                  <b>${gfaSqm > 0 ? `${formatPyeong(gfaSqm, 1)}평 (${Math.round(gfaSqm).toLocaleString('ko-KR')}㎡)` : '전체 미임대'}</b>
                  <small>${vacantCountHtml > 0 ? `${vacantCountHtml}개 호실 · 즉시 입주 가능` : '신규 임차 구성 가능'}</small>
                </div>`
              : `<div class="yld-sub-box">
                  <span>보증금 차감 매입가 비중</span>
                  <b>${netInvestSharePct}%</b>
                  <small>보증금 비중 ${depositSharePct}%</small>
                </div>`
          }
          ${
            gfaPerPyMan > 0
              ? `<div class="yld-sub-box">
                  <span>연면적 평당 매매가</span>
                  <b>${blindGfaDispHtml || (gfaPerPyMan >= 10000 ? `${(gfaPerPyMan / 10000).toFixed(2)}억/평 (${gfaPerPyMan.toLocaleString('ko-KR')}만 원)` : `${gfaPerPyMan.toLocaleString('ko-KR')}만 원/평`)}</b>
                  <small>${esc(blindGfaSubHtml || `연면적 ${formatPyeong(gfaSqm, 1)}평 기준`)}</small>
                </div>`
              : `<div class="yld-sub-box">
                  <span>임대 운용 구조</span>
                  <b>${isAllVacantNoDeposit ? '신규 임차 구성 가능' : `월 ${monthlyRentMan.toLocaleString('ko-KR')}만 원`}</b>
                  <small>${isAllVacantNoDeposit ? '즉시 입주 · 리포지셔닝' : '현행 계약 기준'}</small>
                </div>`
          }
        </div>`
      : '';

  const hasSubYieldKpi =
    hasUnconfirmedFloors || isInstitutionalPrimeOffice || (capStab > 0 && capAsIs > 0);
  const heroCostSubHtml = !hasSubYieldKpi
    ? isGenuineVacantHtml
      ? '전 층 공실 · 현행 임대수입 없음 (승계 보증금 0원)'
      : '운영비·제세공과금·금융비용 차감 전 (보증금 승계 기준)'
    : '';
  const leftHtml = `<div class="yld-left">
    <div class="yld-hero-card">
      <div class="yh-row"${hasSubYieldKpi ? '' : ' style="align-items:center;"'}>
        ${
          hasSubYieldKpi
            ? `<div>
                <div class="yh-lbl">${primaryYieldLbl}</div>
                <div class="yh-val">${primaryYieldVal}</div>
              </div>`
            : `<div class="yh-lbl" style="color:#FFFFFF;font-size:13px;">${primaryYieldLbl}</div>
               <div class="yh-val" style="font-size:${isGenuineVacantHtml ? '20px' : '28px'};margin-top:0;color:#E2B75B;">${primaryYieldVal}</div>`
        }
        ${
          hasUnconfirmedFloors
            ? `<div class="yh-sub-kpi"><span>확인된 ${confirmedFloorCount}개 층 월세</span><b>월 ${monthlyRentMan.toLocaleString('ko-KR')}만 원</b></div>`
            : isInstitutionalPrimeOffice
              ? `<div class="yh-sub-kpi"><span>순영업소득(NOI) 수익률</span><b>CA 체결 후 실사 제시</b></div>`
              : capStab > 0 && capAsIs > 0
                ? `<div class="yh-sub-kpi"><span>공실 임대 시 기대수익률</span><b>${capStab.toFixed(2)}% (+${deltaPct.toFixed(2)}%p)</b></div>`
                : ''
        }
      </div>
      ${data.stabilizedAssumption ? `<div class="yh-formula">◇ 산정 기준: ${esc(cleanAssumption)}</div>` : heroCostSubHtml ? `<div class="yh-formula">${esc(heroCostSubHtml)}</div>` : ''}
    </div>
    <table class="kv-clean compact">
      <tbody>
        ${leftRows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}
      </tbody>
    </table>
    ${leftStripHtml}
  </div>`;

  const targetAnnualMax = Math.max(1, expAnnualKrw > annualRent ? expAnnualKrw : annualRent);
  const asIsBarPct = Math.max(18, Math.min(100, Math.round((annualRent / targetAnnualMax) * 100)));
  const expBarPct = expAnnualKrw > annualRent ? 100 : asIsBarPct;
  const monthlyAsIsMan = Math.round(annualRent / 12 / 10_000);
  const monthlyExpMan = expAnnualKrw > 0 ? Math.round(expAnnualKrw / 12 / 10_000) : monthlyAsIsMan;

  const vacantValuationCard = `<div class="rone-chart-card" style="flex:1;justify-content:space-between;gap:10px;padding:14px 16px;">
    <div class="rone-chart-title">임대 구성 및 실사 확인 항목</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
      <div style="background:var(--tint);border:1px solid var(--line);border-left:3px solid var(--ink);border-radius:6px;padding:10px 12px;">
        <div style="font-size:11px;color:var(--mute);font-weight:700;">운용 상태</div>
        <div style="font-size:13.5px;font-weight:900;color:var(--ink);margin-top:3px;">신규 임차 구성 · 즉시 입주 가능</div>
      </div>
      <div style="background:var(--tint);border:1px solid var(--line);border-left:3px solid var(--brass);border-radius:6px;padding:10px 12px;">
        <div style="font-size:11px;color:var(--mute);font-weight:700;">명목 매입 단가 (승계 보증금 0원)</div>
        <div style="font-size:13.5px;font-weight:900;color:var(--ink);margin-top:3px;">토지 ${landPerPyMan.toLocaleString('ko-KR')}만 원/평 · 연면적 ${gfaPerPyMan.toLocaleString('ko-KR')}만 원/평</div>
      </div>
    </div>
    <div style="background:var(--tint);border:1px solid var(--line);border-radius:6px;padding:11px 13px;">
      <div style="font-size:11.5px;font-weight:800;color:var(--ink2);margin-bottom:5px;">실사 확인 및 자료 제공 안내</div>
      <div style="font-size:12px;color:var(--body);line-height:1.5;">
        · 개별공시지가 추이 및 인근 거래사례는 실사 단계에서 제공합니다.<br/>
        · 임대 개시 시점·렌트프리(무상 임대 기간)·임차인 시설 지원·공실 유지비 실사 확인
      </div>
    </div>
    <div class="rone-chart-meta">
      <span>권역 지가변동률 · 실사 확인 항목 기준</span>
      <span class="src">※ 보증금 0원 기준</span>
    </div>
  </div>`;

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
          <div style="font-size:11px;color:var(--mute);font-weight:700;">보증금 차감 매입가 비중</div>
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

  const netLandPerPyMan = landPy > 0 && netAsIs > 0 ? Math.round(netAsIs / 10_000 / landPy) : landPerPyMan;
  const kpiBoxesHtml = `<div class="yld-land-kpis">
      <div class="yl-box neutral">
        <span>대지 평당 매매가 (희망가)</span>
        <b>${blindLandDispHtml || (landPerPyMan >= 10000 ? `${(landPerPyMan / 10000).toFixed(2)}억/평 (${landPerPyMan.toLocaleString('ko-KR')}만 원)` : landPerPyMan > 0 ? `${landPerPyMan.toLocaleString('ko-KR')}만 원/평` : '-')}</b>
      </div>
      <div class="yl-box${hasRoneData || hasLphData ? ' warm' : ''}">
        <span>${isInstitutionalPrimeOffice ? '연면적 평당 매매가' : hasRoneData ? `${esc(roneSeries?.regionName || '권역')} 5년 연평균 지가변동` : hasLphData ? '개별공시지가 연평균 변동 (CAGR)' : '연면적 평당 매매가'}</span>
        <b>${
          isInstitutionalPrimeOffice
            ? gfaPerPyMan > 0
              ? `${gfaPerPyMan.toLocaleString('ko-KR')}만 원/평`
              : '-'
            : hasRoneData
              ? `${roneStats.geometricMeanPct >= 0 ? '+' : ''}${roneStats.geometricMeanPct.toFixed(2)}%`
              : hasLphData
                ? `${lphCagrPct >= 0 ? '+' : ''}${lphCagrPct.toFixed(1)}%`
                : gfaPerPyMan > 0
                  ? `${gfaPerPyMan.toLocaleString('ko-KR')}만 원/평`
                  : '-'
        }</b>
      </div>
    </div>`;

  const rightHeaderTitle = hasRoneData
    ? `${roneSeries?.regionName || '권역'} 지가동향 및 토지 평당 매매가`
    : `개별공시지가 추이(${lphPts[0]?.year || '2022'}~${lphPts[lphPts.length - 1]?.year || '2026'}) 및 토지 평당 매매가`;
  const rightBadgeText = hasRoneData ? '한국부동산원 R-ONE' : '공시지가: 공공통계';

  const useUnifiedRightCard = !isInstitutionalPrimeOffice && (hasRoneData || hasLphData);
  const netLandDisp = netLandPerPyMan >= 10000
    ? `${(netLandPerPyMan / 10000).toFixed(2)}억/평 (${netLandPerPyMan.toLocaleString('ko-KR')}만 원)`
    : netLandPerPyMan > 0
      ? `${netLandPerPyMan.toLocaleString('ko-KR')}만 원/평`
      : '-';

  const askEokBandHtml = askingPrice > 0 ? `${(askingPrice / 1e8).toFixed(1)}억` : '-';
  const depEokBandHtml = totalDeposit > 0 ? `${(totalDeposit / 1e8).toFixed(1)}억` : '0억';
  const netEokBandHtml = netAsIs > 0 ? `${(netAsIs / 1e8).toFixed(1)}억 원` : '-';

  const bottomBandHtml =
    useUnifiedRightCard || isAllVacantNoDeposit
      ? `<div class="yld-bottom-band">
          <div class="ybb-col">
            <div class="ybb-lbl">${isAllVacantNoDeposit ? '공실 보유비용 · 신규 임대 검토' : '월간 현금흐름 · 임대 운용 핵심'}</div>
            <div class="ybb-val">${
              isAllVacantNoDeposit
                ? '전 층 공실 (신규 임대 구성 대상)'
                : deltaPct > 0.01
                  ? `전환 후 수익률 +${deltaPct.toFixed(2)}%p 개선 (${capAsIs.toFixed(2)}% → ${capStab.toFixed(2)}%)`
                  : `월 임대료 ${monthlyAsIsMan.toLocaleString('ko-KR')}만 원 (현행 계약 기준)`
            }</div>
            <div class="ybb-sub">${
              isAllVacantNoDeposit
                ? '신규 임대 검토: 층별 적정 임대료·소요기간·렌트프리·시설비 지원 조건 검토'
                : !(deltaPct > 0.01) && !data.stabilizedAssumption && annualRent > 0 && netAsIs > 0 && capAsIs > 0
                  ? `연 ${(annualRent / 1e8).toFixed(2)}억 원 ÷ 보증금 차감 매입가 ${(netAsIs / 1e8).toFixed(1)}억 원 = ${capAsIs.toFixed(2)}% (운영비·제세 차감 전)`
                  : esc(cleanAssumption)
            }</div>
          </div>
          <div class="ybb-col">
            <div class="ybb-lbl">${isAllVacantNoDeposit ? '신규 임대 검토 핵심' : '초기 투입 자금 · 보증금 승계 구조'}</div>
            <div class="ybb-val">${
              isAllVacantNoDeposit
                ? '임대 개시 시점·공실 유지비 부담 및 인근 임대 시세 비교'
                : hasRoneData && gfaPerPyMan > 0
                  ? `연면적 평당 ${gfaPerPyMan.toLocaleString('ko-KR')}만 원/평 · ${ronePts.filter((p: any) => Number(p.ratePct ?? p.value ?? 0) > 0).length}개년 지가 상승 권역`
                  : `초기 지급액 ${netEokBandHtml} (매매가 ${askEokBandHtml} − 보증금 ${depEokBandHtml})`
            }</div>
            <div class="ybb-sub">${
              isAllVacantNoDeposit
                ? (askingPrice > 0
                    ? `보증금 0원 기준 매매가 ${askEokBandHtml} 원 투입 · 기대 임대료 별도 산정`
                    : '보증금 0원 기준 매매가 전액 투입 · 기대 임대료 별도 산정')
                : hasRoneData
                  ? '임대 현금흐름과 중장기 토지 자본가치 하방 경직성을 동시에 확보'
                  : `※ 보증금 ${depEokBandHtml} 원은 향후 반환의무가 존속하는 승계 채무 (취득세·금융비용 별도)`
            }</div>
          </div>
        </div>`
      : '';

  const rightHtml = useUnifiedRightCard
    ? `<div class="yld-right-panel">
        <div class="yld-card-head">
          <span>${esc(rightHeaderTitle)}</span>
          <em class="yld-badge ${hasRoneData ? 'rone' : ''}">${esc(rightBadgeText)}</em>
        </div>
        ${kpiBoxesHtml}
        ${hasRoneData ? renderRoneSvgChart(ronePts, roneSeries?.regionName || '권역', roneStats) : renderLandPriceHistorySvgChart(lphPts, lphCagrPct, Boolean(data.isBlind))}
      </div>`
    : `<div class="yld-right">
        ${kpiBoxesHtml}
        ${
          isInstitutionalPrimeOffice
            ? institutionalCbdCompCard
            : isAllVacantNoDeposit
              ? vacantValuationCard
              : cashflowFallbackCard
        }
        ${
          !isAllVacantNoDeposit
            ? `<div class="yld-brief-box">
                <div class="yb-head">현금흐름 · 운용 브리핑</div>
                <div class="yb-body">
                  ${
                    deltaPct > 0.01
                      ? `<strong>공실 임대 완료 시 실투자 수익률 +${deltaPct.toFixed(2)}%p 개선 (${capAsIs.toFixed(2)}% → ${capStab.toFixed(2)}%)</strong> · `
                      : ''
                  }
                  ${esc(cleanAssumption)}.
                </div>
              </div>`
            : ''
        }
      </div>`;

  const footNote = isAllVacantNoDeposit
    ? '※ 현행 전 층 공실 기준(승계 보증금 0원)이며, 신규 임대 조건 및 운영비·제세공과금은 실사 후 별도 산정합니다.'
    : capStab > 0
      ? '※ 보증금 승계 가정. 임대수익률은 운영비 차감 전(제세공과금 포함) 기준, 기대수익률은 공실·자가사용 임대 전환 가정치입니다.'
      : '※ 보증금 승계 가정. 임대수익률은 운영비 차감 전 기준입니다(제세공과금·금융비용 별도).';

  const effectiveKicker =
    !hasRoneData && !hasLphData && (!kicker || kicker === 'YIELD & VALUATION')
      ? 'YIELD & CASHFLOW'
      : kicker || 'YIELD & VALUATION';
  const effectiveTitle =
    !hasRoneData && !hasLphData && (!title || title.includes('권역 지가'))
      ? '수익률 및 현금흐름 구조'
      : title || '수익률';

  return renderSlideChrome(
    slideNum,
    effectiveKicker,
    effectiveTitle,
    docno,
    `<div class="grid-5-5">${leftHtml}${rightHtml}</div>${bottomBandHtml}<div class="src-note">${footNote}</div>`,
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
      : `<div style="flex:1;display:flex;flex-direction:column;justify-content:space-between;gap:14px;background:var(--surface);border:1px solid var(--line);border-top:3.5px solid var(--brass);border-radius:6px;padding:22px 26px;">
          <div>
            <div style="font-size:12px;font-weight:800;color:var(--brassInk);letter-spacing:0.08em;margin-bottom:6px;">SITE INSPECTION CHECKLIST · 4대 실사 점검 항목</div>
            <div style="font-size:18px;font-weight:900;color:var(--ink);">${
              data.isBlind
                ? '비공개 매각 원칙에 따라 현장 사진은 NDA 체결 후 별도 제공됩니다'
                : '현장 사진은 실사 단계에서 확인하며, 아래 4대 핵심 항목을 우선 점검합니다'
            }</div>
            <div style="font-size:12.5px;color:var(--body);margin-top:4px;">내·외관 마감 및 주요 설비 사양은 현장 방문 실사를 통해 직접 확인하시기 바랍니다.</div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;flex:1;">
            <div style="background:var(--tint);border:1px solid var(--line);border-left:4px solid var(--brass);border-radius:6px;padding:15px 17px;display:flex;flex-direction:column;justify-content:center;gap:6px;">
              <div style="font-family:var(--font-num);font-size:12px;font-weight:900;color:var(--brassInk);">01 · 외벽 · 진입 동선</div>
              <div style="font-size:13.5px;font-weight:800;color:var(--ink);">전면 도로 접면 및 외벽 마감 상태</div>
              <div style="font-size:12px;color:var(--body);line-height:1.45;">외벽 마감재 보존 상태, 균열·누수 흔적 및 차량 진출입 동선 정밀 점검</div>
            </div>
            <div style="background:var(--tint);border:1px solid var(--line);border-left:4px solid var(--ink);border-radius:6px;padding:15px 17px;display:flex;flex-direction:column;justify-content:center;gap:6px;">
              <div style="font-family:var(--font-num);font-size:12px;font-weight:900;color:var(--ink);">02 · 승강기 · 기계설비</div>
              <div style="font-size:13.5px;font-weight:800;color:var(--ink);">설비 내구연한 및 정기검사 이력</div>
              <div style="font-size:12px;color:var(--body);line-height:1.45;">승강기·기계식 주차설비·수배전반·냉난방 설비 유지관리 이력 및 교체 주기 확인</div>
            </div>
            <div style="background:var(--tint);border:1px solid var(--line);border-left:4px solid var(--ink);border-radius:6px;padding:15px 17px;display:flex;flex-direction:column;justify-content:center;gap:6px;">
              <div style="font-family:var(--font-num);font-size:12px;font-weight:900;color:var(--ink);">03 · 방수 · 공용부</div>
              <div style="font-size:13.5px;font-weight:800;color:var(--ink);">옥상·지하층 결로 및 공용부 관리</div>
              <div style="font-size:12px;color:var(--body);line-height:1.45;">옥상 방수층 상태, 지하층 결로·누수 여부 및 로비·계단실·화장실 관리 수준 확인</div>
            </div>
            <div style="background:var(--tint);border:1px solid var(--line);border-left:4px solid var(--brass);border-radius:6px;padding:15px 17px;display:flex;flex-direction:column;justify-content:center;gap:6px;">
              <div style="font-family:var(--font-num);font-size:12px;font-weight:900;color:var(--brassInk);">04 · 주차 · 층고 실측</div>
              <div style="font-size:13.5px;font-weight:800;color:var(--ink);">법정 주차대수 및 유효 층고 검증</div>
              <div style="font-size:12px;color:var(--body);line-height:1.45;">주차대수·회전반경·층별 유효 층고 실측 검증 및 주요 설비 운영 상태 점검</div>
            </div>
          </div>
        </div>`;

  const effKicker = visible.length > 0 ? (kicker || 'PROPERTY GALLERY') : 'SITE INSPECTION';
  const effTitle = visible.length > 0 ? (title || '현장 사진') : '현장 실사 안내';
  return renderSlideChrome(slideNum, effKicker, effTitle, docno, bodyHtml, {
    watermarkText: wm,
  });
}

function renderClosingSlide(slideNum: number, kicker: string, title: string, data: any, docno: string, wm?: string): string {
  const bc = data.brokerContact || {};
  const posture = String(data.posture || '').trim();
  const isBlind = Boolean(data.isBlind);
  const isAllVacant = Boolean(data.isAllVacant);
  const step1Body = isBlind
    ? '담당 중개사에게 자료번호를 알려 관심을 표명하고 NDA 체결을 신청합니다'
    : '담당 중개사에게 관심을 표명하고 상담을 요청합니다';
  const step2Body = isBlind
    ? '비밀유지계약 체결 후 소재지·공부 사본과 임대차 세부 내역을 제공합니다'
    : posture === 'development'
      ? '비밀유지계약 체결 후 필지별 공부·토지이용계획확인서·신축 검토안·명도 현황 자료를 제공합니다'
      : posture === 'owner_occupied'
        ? '비밀유지계약 체결 후 층별 도면·설비 유지관리 이력·점유 인도 일정 자료를 제공합니다'
        : posture === 'operating'
          ? '비밀유지계약 체결 후 위탁운영계약서·최근 12개월 객실 실적·매출·비용 명세를 제공합니다'
          : isAllVacant
            ? '비밀유지계약 체결 후 층별 도면·설비 점검 이력·인근 임대 시세 자료를 제공합니다'
            : '비밀유지계약 체결 후 상세 임대차 계약서·재무 자료를 제공합니다';
  const step3Body = isBlind
    ? '현장 실사로 건물 상태·설비를 확인한 뒤 의향서(LOI)를 제출합니다'
    : posture === 'development'
      ? '필지 경계·접도·명도 현황과 인허가 여건 확인 후 의향서(LOI)를 제출합니다'
      : posture === 'owner_occupied'
        ? '건물 상태·설비 사양과 인도 조건을 직접 확인한 뒤 의향서(LOI)를 제출합니다'
        : '건물 상태와 주요 설비를 직접 확인한 뒤 의향서(LOI)를 제출합니다';
  const steps = [
    { no: '01', head: '관심 표명', body: step1Body },
    { no: '02', head: 'NDA 체결', body: step2Body },
    { no: '03', head: '현장 실사', body: step3Body },
  ];
  const rows: Array<[string, string]> = [];
  if (bc.company) rows.push(['상호', bc.company]);
  if (bc.representativeName) rows.push(['대표자', bc.representativeName]);
  if (bc.registrationNo) {
    rows.push(['등록번호', String(bc.registrationNo).replace(/^등록번호\s*[:：]?\s*/, '').trim()]);
  }
  if (bc.officeAddress) rows.push(['사무소 소재지', bc.officeAddress]);

  const hasBrokerInfo = Boolean(rows.length > 0 || bc.company || bc.name || bc.phone || bc.email);
  const contactBlock =
    isBlind && !hasBrokerInfo
      ? `<div class="closing-contact-card" style="display:flex;align-items:center;justify-content:space-between;gap:20px;background:var(--surface);border-left:5px solid var(--brass);">
          <div>
            <div class="cc-head" style="margin-bottom:5px;">비공개 매각 · 전담 자문 창구 안내</div>
            <div class="cp-name" style="font-size:17.5px;margin-bottom:4px;">NDA 체결 후 비식별 상세 요약 제공 · LOI 접수 후 공부·임대차 원본 열람</div>
            <div class="cp-direct" style="font-size:12.5px;color:var(--body);font-weight:600;">본 자료를 전달해 드린 전담 매각자문 담당자에게 자료번호(${esc(docno || 'BLIND-IM')})로 회신해 주시면 NDA 체결 후 상세 요약 및 자문 창구를 안내해 드립니다.${bc.ndaDeskGuide ? `<br/>${esc(String(bc.ndaDeskGuide))}` : ''}</div>
          </div>
        </div>`
      : `<div class="closing-contact-card">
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
        </div>`;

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
    ${contactBlock}
    <div class="closing-disclaimer">※ 면책 안내: ${esc(
      (() => {
        const asOf = String(data.documentDate || '2026.12.01').trim();
        const rawD = String(
          data.disclaimer ||
            '본 자료는 기준일 현재 확보 자료 기반 매수 검토 참고용이며 정확성·완전성을 보증하지 않습니다. 최종 조건은 공부·실사 결과에 따라 변경될 수 있으며 무단 복제·배포를 금합니다.',
        ).trim();
        return rawD.includes('기준일') && !/\d{4}[.-]\d{2}[.-]\d{2}/.test(rawD)
          ? rawD.replace('기준일', `기준일(${asOf})`)
          : rawD;
      })(),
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

function renderBrokerExtrasSlide(
  slideNum: number,
  kicker: string,
  title: string,
  data: any,
  docno: string,
  wm?: string,
): string {
  const mode = String(data?.mode || '');
  let inner = '';
  let showBrokerSourceChip = mode !== 'eviction';

  if (mode === 'points') {
    const points: string[] = Array.isArray(data.points) ? data.points : [];
    const closingLine = String(data.closingLine || '').trim();
    const listHtml = `<div class="a26-points-list">
      <div class="sec-sub-label">투자 포인트</div>
      ${points
        .map(
          (p, i) => `<div class="sum-pt-row">
            <span class="pt-num">${i + 1}</span>
            <div class="pt-txt">${esc(p)}</div>
          </div>`,
        )
        .join('')}
    </div>`;
    if (closingLine) {
      inner = `<div class="grid-7-5 a26-points-split">
        ${listHtml}
        <div class="a26-closing-card">
          <div class="sec-sub-label">매각·임대 전략 제안</div>
          <div class="a26-closing-body">${esc(closingLine)}</div>
        </div>
      </div>`;
    } else {
      inner = listHtml;
    }
  } else if (mode === 'regulation') {
    const cards: Array<{
      kindLabel?: string;
      title?: string;
      detail?: string;
      tone?: string;
      lines?: Array<{ label: string; value: string }>;
    }> = Array.isArray(data.cards) ? data.cards : [];
    const warnCount = cards.filter((c) => c.tone === 'warn').length;
    const infoCount = cards.length - warnCount;
    const stripHtml = `<div class="a26-reg-strip">
      <div class="a26-reg-tile total"><span>규제·계획 항목</span><b>${cards.length}건</b></div>
      ${warnCount > 0 ? `<div class="a26-reg-tile warn"><span>유의·제한 사항</span><b>${warnCount}건</b></div>` : ''}
      ${infoCount > 0 ? `<div class="a26-reg-tile info"><span>일반·개발 계획</span><b>${infoCount}건</b></div>` : ''}
    </div>`;
    const gridClass = cards.length === 1 ? 'a26-reg-grid cols-1' : 'a26-reg-grid cols-2';
    const cardsHtml = `<div class="${gridClass}">${cards
      .map((c) => {
        const tone = c.tone === 'warn' ? 'warn' : 'info';
        const head = c.title && c.title !== c.kindLabel ? `${c.kindLabel || ''} · ${c.title}` : c.kindLabel || c.title || '참고 사항';
        const linesHtml = Array.isArray(c.lines) && c.lines.length > 0
          ? `<div class="a26-reg-lines">${c.lines.map((ln) => `<div><b>${esc(ln.label)} ·</b> ${esc(ln.value)}</div>`).join('')}</div>`
          : '';
        return `<div class="a26-reg-card ${tone}">
          <div class="a26-reg-head">${esc(head)}</div>
          <div class="a26-reg-detail">${esc(c.detail || '')}</div>
          ${linesHtml}
        </div>`;
      })
      .join('')}</div>`;
    inner = `${stripHtml}${cardsHtml}`;
  } else if (mode === 'comps') {
    const head: string[] = Array.isArray(data.tableHead)
      ? data.tableHead
      : ['구분', '소재지', '가격(억)', '토지평당가(만원)', '비고'];
    const rows: string[][] = Array.isArray(data.tableRows) ? data.tableRows : [];
    const cards: Array<{ label: string; value: string; sub?: string }> = Array.isArray(data.summaryCards)
      ? data.summaryCards
      : [];
    const notes: string[] = Array.isArray(data.footnotes) ? data.footnotes : [];
    const numericHeaders = new Set(['토지면적(평)', '연면적(평)', '가격(억)', '토지평당가(만원)', '본건 대비']);

    const tableHtml = `<table class="rr-table">
      <thead><tr>${head.map((h) => `<th>${esc(h === '본건 대비' ? '사례 대비' : h)}</th>`).join('')}</tr></thead>
      <tbody>${rows
        .map(
          (r) =>
            `<tr>${r
              .map((cell, ci) => {
                const h = head[ci] || '';
                const cls = numericHeaders.has(h) ? 'num' : h === '구분' || h === '도로' ? 'ctr' : 'left';
                return `<td class="${cls}">${esc(cell)}</td>`;
              })
              .join('')}</tr>`,
        )
        .join('')}</tbody>
    </table>`;

    const cardsHtml = cards.length > 0
      ? `<div class="sum-kpi-grid" style="grid-template-columns:repeat(${Math.min(4, Math.max(1, cards.length))}, 1fr)">${cards
          .map((c) => {
            const isGap = c.label === '괴리율';
            const isNegGap = isGap && String(c.value ?? '').trim().startsWith('-');
            const cardBg = isNegGap
              ? 'background:#ECFDF5;border:1px solid #10B981;'
              : isGap
                ? 'background:var(--accentT);border:1px solid var(--brass);'
                : 'background:#F3F6F7;border:1px solid #E2E8EC;';
            const valStyle = isNegGap ? 'style="color:#0F766E;"' : '';
            return `<div class="sum-kpi a26-comps-kpi" style="${cardBg}">
              <div class="sk-lbl">${esc(c.label)}</div>
              <div class="sk-val ${isGap && !isNegGap ? 'accent' : ''}" ${valStyle}>${esc(c.value)}</div>
              ${c.sub ? `<div class="sk-sub">${esc(c.sub)}</div>` : ''}
            </div>`;
          })
          .join('')}</div>`
      : '';

    const notesHtml = notes.length > 0
      ? `<div class="a26-footnotes">${notes.map((n) => `<div>${esc(n)}</div>`).join('')}</div>`
      : '';

    inner = `${tableHtml}<div class="a26-bottom-group">${cardsHtml}${notesHtml}</div>`;
  } else if (mode === 'eviction') {
    showBrokerSourceChip = false;
    const basisLabel = String(data.basisLabel || '추정');
    const stats: Array<{ label: string; value: string; sub?: string }> = Array.isArray(data.statCards) ? data.statCards : [];
    const assumptions: string[] = Array.isArray(data.assumptions) ? data.assumptions : [];
    const statsHtml = `<div class="sum-kpi-grid" style="grid-template-columns:repeat(${Math.min(4, Math.max(1, stats.length))}, 1fr)">${stats
      .map(
        (s) => `<div class="sum-kpi">
          <div class="sk-lbl">${esc(s.label)}</div>
          <div class="sk-val">${esc(s.value)}</div>
          ${s.sub ? `<div class="sk-sub">${esc(s.sub)}</div>` : ''}
        </div>`,
      )
      .join('')}</div>`;
    const notesHtml = assumptions.length > 0
      ? `<div class="a26-assump-box">
          <div class="a26-assump-head">산정 기준 및 유의사항</div>
          <ul>${assumptions.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
        </div>`
      : '';
    inner = `<div class="a26-basis-chip">${esc(basisLabel)}</div>${statsHtml}${notesHtml}`;
  } else {
    return renderGenericFallbackSlide(slideNum, kicker, title, data, docno, wm);
  }

  const rawTagText = String(data?.unverifiedTag || '중개인 제공 자료 · 미검증').replace(/^중개인 제공\s*·\s*미검증$/, '중개인 제공 자료 · 미검증');
  const sourceFooter = showBrokerSourceChip
    ? `<div class="a26-source-footer"><span class="a26-src-badge">● ${esc(rawTagText)}</span></div>`
    : '';

  return renderSlideChrome(
    slideNum,
    kicker || 'BROKER SUPPLEMENT',
    title || '중개사 추가 검토',
    docno,
    `<div class="a26-wrap">${inner}${sourceFooter}</div>`,
    { watermarkText: wm },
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
  const fontCss = opts?.embedFonts !== false ? getEmbeddedImFontsCss() : '';
  const titleFont = t.titleFont || edSpec.themePatch.titleFont || 'Pretendard';
  const bodyFont = t.bodyFont || edSpec.themePatch.bodyFont || 'Pretendard';
  const numFont = t.numFont || edSpec.themePatch.numFont || 'Inter';
  const pagePadX = Math.round((edSpec.marginX || 0.62) * 74);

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
    const allowDataTitle =
      ['cover', 'closing', 'gallery', 'rentRoll'].includes(spec.dataKey) ||
      spec.dataKey.startsWith('rentRoll_') ||
      spec.dataKey.startsWith('gallery_');
    const title =
      allowDataTitle && data?.title
        ? String(data.title)
        : spec.title || String(data?.title || '세부 정보');
    const effKicker = String(data?.kicker || spec.kicker || '');

    let rawSlideHtml = '';
    if (isCover) {
      rawSlideHtml = renderCoverSlide(data, deck, wm);
    } else if (spec.dataKey === 'summary' || effArchetype === 'A02') {
      rawSlideHtml = renderSummarySlide(currentSlideNum, effKicker, title, data, safeDocNo, deck, wm);
    } else if (spec.dataKey === 'building' || effArchetype === 'A04') {
      rawSlideHtml = renderBuildingOverviewSlide(currentSlideNum, effKicker, title, data, safeDocNo, wm);
    } else if (spec.dataKey === 'location' || (effArchetype === 'A06' && spec.dataKey !== 'land')) {
      rawSlideHtml = renderLocationSlide(currentSlideNum, effKicker, title, data, safeDocNo, wm);
    } else if (spec.dataKey === 'land' || effArchetype === 'A27') {
      rawSlideHtml = renderLandSlide(currentSlideNum, effKicker, title, data, safeDocNo, wm);
    } else if (
      spec.dataKey === 'rentRoll' ||
      spec.dataKey.startsWith('rentRoll_') ||
      spec.dataKey === 'expectedRentRoll' ||
      effArchetype === 'A24'
    ) {
      rawSlideHtml = renderRentRollSlide(currentSlideNum, effKicker, title, data, safeDocNo, wm);
    } else if (spec.dataKey === 'yieldFormula' || effArchetype === 'A23') {
      rawSlideHtml = renderYieldSlide(currentSlideNum, effKicker, title, data, safeDocNo, wm);
    } else if (
      spec.dataKey === 'gallery' ||
      spec.dataKey.startsWith('gallery_') ||
      effArchetype === 'A14'
    ) {
      rawSlideHtml = renderGallerySlide(currentSlideNum, effKicker, title, data, safeDocNo, wm);
    } else if (effArchetype === 'A26') {
      rawSlideHtml = renderBrokerExtrasSlide(currentSlideNum, effKicker, title, data, safeDocNo, wm);
    } else if (spec.dataKey === 'closing' || effArchetype === 'A10') {
      rawSlideHtml = renderClosingSlide(currentSlideNum, effKicker, title, data, safeDocNo, wm);
    } else {
      rawSlideHtml = renderGenericFallbackSlide(currentSlideNum, effKicker, title, data, safeDocNo, wm);
    }
    slidePages.push(
      decorateSlideWithEdition(rawSlideHtml, currentSlideNum, edSpec, isCover, {
        slideTitle: title,
        slideKicker: effKicker,
        dealRibbonText: deck.dealRibbonText,
        dataKey: spec.dataKey,
      }),
    );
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
  --font-title: '${esc(titleFont)}', 'Pretendard', 'NotoSansKR', 'Malgun Gothic', sans-serif;
  --font-body: '${esc(bodyFont)}', 'Pretendard', 'NotoSansKR', 'Malgun Gothic', sans-serif;
  --font-num: '${esc(numFont)}', 'Inter', '${esc(bodyFont)}', 'Pretendard', sans-serif;
  --l1-title: ${(edSpec.scale.L1_TITLE * 1.13).toFixed(1)}px;
  --l3-kpi: ${(edSpec.scale.L3_KPI_VALUE * 1.08).toFixed(1)}px;
  --l4-body: ${(edSpec.scale.L4_SPEC_VALUE * 1.18).toFixed(1)}px;
  --page-pad-x: ${pagePadX}px;
  --bg: ${hex(t.bg, 'FFFFFF')};
  --surface: ${hex(edSpec.surfaceHex, isDark ? '141D2E' : 'FFFFFF')};
  --tint: ${hex(t.tint, isDark ? '192338' : 'F8FAFC')};
  --ink: ${hex(isDark ? 'F8FAFC' : t.ink, isDark ? 'F8FAFC' : '0F172A')};
  --ink2: ${hex(isDark ? 'E2E8F0' : t.ink2, isDark ? 'E2E8F0' : '1E293B')};
  --body: ${hex(isDark ? t.darkBody : t.body, isDark ? 'CBD5E1' : '334155')};
  --mute: ${hex(isDark ? 'CBD5E1' : t.mute, isDark ? 'CBD5E1' : '64748B')};
  --line: ${hex(isDark ? t.darkBorder : t.line, isDark ? '334155' : 'CBD5E1')};
  --brass: ${hex(t.accent, 'B8860B')};
  --brassInk: ${isDark ? '#FBBF24' : hex(t.accentD || t.accent, '784E00')};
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
  font-family: var(--font-body);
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
  padding: 32px var(--page-pad-x) 24px;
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
  position: absolute; bottom: 10px; left: 50%; transform: translateX(-50%); font-size: 10px; font-weight: 700;
  color: rgba(148,163,184,0.45); pointer-events: none; z-index: 20;
}
.sh { border-bottom: 2px solid var(--brass); padding-bottom: 8px; margin-bottom: 14px; flex-shrink: 0; }
.sh-kicker { font-size: 11.5px; font-weight: 800; letter-spacing: 0.14em; color: var(--brassInk); margin-bottom: 3px; font-family: var(--font-num); }
.sh-title { font-family: var(--font-title); font-size: var(--l1-title); font-weight: 900; color: var(--ink); line-height: 1.22; }
.sb { flex: 1; min-height: 0; display: flex; flex-direction: column; justify-content: flex-start; gap: 11px; }
.sf {
  border-top: 1px solid var(--line); padding-top: 8px; flex-shrink: 0;
  display: flex; justify-content: space-between; align-items: center;
  font-size: 11.5px; color: var(--mute); font-weight: 700;
}
.sf-pg, .sk-val, .yh-val, .yh-sub-kpi b, .yl-box b, .rr-table td.num, .db-val {
  font-family: var(--font-num);
  font-variant-numeric: tabular-nums;
}
.cover-title, .cp-name, .cs-head { font-family: var(--font-title); }

/* Editorial Edition Grammars & Topologies */
.im-slide-page[data-header-grammar="korean_chapter"] .sh { border-bottom: 1.5px solid var(--ink); padding-bottom: 10px; }
.im-slide-page[data-header-grammar="korean_chapter"] .sh-kicker { font-family: var(--font-title); letter-spacing: 0.08em; }
.im-slide-page[data-header-grammar="swiss_index"] .sh { border-bottom: 1px solid var(--line); border-top: 2px solid var(--ink); padding: 8px 0 10px; }
.im-slide-page[data-header-grammar="swiss_index"] .sh-kicker { color: var(--mute); font-weight: 700; letter-spacing: 0.16em; }
.im-slide-page[data-header-grammar="magazine_masthead"] .sh { border-bottom: 3px double var(--brass); padding-bottom: 10px; }
.im-slide-page[data-header-grammar="magazine_masthead"] .sh-kicker { letter-spacing: 0.18em; }
.im-slide-page[data-header-grammar="dark_bento_header"] .sh { border-bottom: none; position: relative; padding-bottom: 10px; }
.im-slide-page[data-header-grammar="dark_bento_header"] .sh::after { content: ""; position: absolute; left: 0; bottom: 0; width: 96px; height: 2.5px; background: var(--brass); }
.im-slide-page[data-header-grammar="ic_deal_ribbon"] .sh { border-left: 5px solid var(--brass); padding-left: 12px; border-bottom: 1.5px solid var(--ink); margin-bottom: 10px; }

.im-slide-page[data-summary-topology="hairline_strip_3col"] .sum-kpi-grid { grid-template-columns: repeat(3, 1fr); }
.im-slide-page[data-summary-topology="hairline_strip_3col"] .sum-kpi { position: relative; border: none; border-top: 1px solid #CBD5E1; border-bottom: 1px solid #CBD5E1; border-radius: 0; background: transparent; padding: 14px 10px 12px; }
.im-slide-page[data-summary-topology="hairline_strip_3col"] .sum-kpi::before { content: ""; position: absolute; top: -1px; left: 0; width: 68px; height: 2px; background: var(--brass); }
.im-slide-page[data-summary-topology="hairline_strip_3col"] .sk-val { font-size: 28px; }
.im-slide-page[data-summary-topology="hairline_strip_3col"] .sk-val.kr-compact { font-size: 21px; }
.im-slide-page[data-summary-topology="hero_2x2_ledger"] .sum-kpi-grid { grid-template-columns: repeat(2, 1fr); gap: 12px; }
.im-slide-page[data-summary-topology="hero_2x2_ledger"] .sum-kpi { border: none; border-bottom: 1px solid var(--line); border-top: 3.5px solid var(--brass); border-radius: 2px; }
.im-slide-page[data-summary-topology="rail_pullquote_split"] .sum-lead { font-family: var(--font-title); font-size: 16.5px; border-left: 5px solid var(--brass); }
.im-slide-page[data-edition="swiss_minimal_modern"] .sk-val.accent { color: var(--ink); }
.im-slide-page[data-edition="heritage_comfort"] .sum-lead,
.im-slide-page[data-edition="swiss_minimal_modern"] .sum-lead,
.im-slide-page[data-edition="sovereign_dark_prestige"] .sum-lead { background: transparent; border-left: none; border: none; padding: 0; }
.im-slide-page[data-edition="heritage_comfort"] .sk-val.accent { color: var(--ink); }
.im-slide-page[data-edition="heritage_comfort"] .hc-pt-row { background: var(--surface); border: 1px solid var(--line); border-left: none; padding: 0; overflow: hidden; align-items: stretch; }
.im-slide-page[data-edition="heritage_comfort"] .hc-pt-num { width: 52px; min-width: 52px; height: auto; align-self: stretch; border-radius: 0; background: #1B2531; font-size: 16px; color: #FAF7F0; }
.im-slide-page[data-edition="heritage_comfort"] .hc-pt-row .pt-txt { padding: 13px 16px; }
.im-slide-page[data-edition="heritage_comfort"] .sum-pt-row:first-child .hc-pt-num { background: #1B2531; }
.sd-pt-row .pt-txt span { color: #E2E8F0; }
.im-slide-page[data-summary-topology="dark_bento_asymmetric"] .sum-kpi { border: 1px solid rgba(212,175,55,0.45); border-top: 1.5px solid var(--brass); border-radius: 8px; }
.sd-sub-2x2 .sk-val, .sd-sub-2x2 .sk-val.accent { color: #F8FAFC !important; }
.im-slide-page[data-summary-topology="compact_1x6_matrix"] .sum-kpi-grid { gap: 8px; }
.im-slide-page[data-summary-topology="compact_1x6_matrix"] .sum-kpi { padding: 10px 12px; }
.im-slide-page[data-summary-topology="compact_1x6_matrix"] .sum-kpi:nth-child(-n+2) { border-top: 3.5px solid var(--brass); }

/* Wave 2 Header Grammars & 6-Edition Summary Parity */
.sh-swiss-row { display: flex; justify-content: space-between; align-items: center; width: 100%; }
.sh-meta-tag { font-weight: 600; color: var(--mute); font-size: 10.5px; letter-spacing: 0.14em; }
.db-pg-pill { display: inline-flex; align-items: center; justify-content: center; padding: 2px 9px; border-radius: 5px; border: 1px solid var(--brass); background: rgba(212,175,55,0.12); color: #E2B75B; font-weight: 900; }
.sh-with-ribbon { display: flex; justify-content: space-between; align-items: flex-end; gap: 18px; }
.sh-with-ribbon .sh-main { flex: 1; min-width: 0; }
.ic-deal-ribbon-box { flex-shrink: 0; min-width: 340px; max-width: 460px; background: #EFF6FF; border: 1px solid var(--brass); border-left: 5px solid var(--ink); padding: 6px 12px; }
.idr-top { display: flex; justify-content: space-between; align-items: center; gap: 10px; font-family: var(--font-num); font-size: 10.2px; font-weight: 800; letter-spacing: 0.12em; color: var(--brassInk); margin-bottom: 2px; }
.idr-top-sub { font-family: var(--font-kr); font-size: 10.5px; font-weight: 800; letter-spacing: 0; color: var(--ink); }
.idr-val { font-size: 12px; font-weight: 800; color: var(--ink); white-space: nowrap; }

.sum-kpi-grid.cols-2 { grid-template-columns: repeat(2, 1fr); gap: 12px; }
.hc-pt-row { background: var(--surface); border-left: none; }
.hc-pt-num { border-radius: 2px; width: 32px; height: 32px; font-family: var(--font-title); }

.sw-points-3col { display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; }
.sw-pt-col { border-left: 1px solid #CBD5E1; padding-left: 16px; display: flex; flex-direction: column; gap: 6px; }
.sw-pt-col:first-child { border-left: none; padding-left: 0; }
.sw-pt-idx { font-family: var(--font-num); font-size: 20px; font-weight: 900; color: var(--brassInk); }
.sw-pt-head { font-size: 14px; font-weight: 800; color: var(--ink); line-height: 1.35; }
.sw-pt-tail { font-size: 12.5px; color: var(--body); line-height: 1.48; }

.sd-bento-top { display: grid; grid-template-columns: 0.92fr 1.28fr; gap: 14px; align-items: stretch; }
.sd-hero-kpi { background: #16213A; border: 1px solid var(--brass); border-radius: 8px; padding: 18px 20px; display: flex; flex-direction: column; justify-content: space-between; gap: 6px; height: 100%; align-self: stretch; box-sizing: border-box; }
.sd-hero-lbl { font-size: 12.5px; font-weight: 800; color: #E2B75B; }
.sd-hero-val { font-family: var(--font-num); font-size: 32px; font-weight: 900; color: #F8FAFC; line-height: 1.12; }
.sd-hero-sub { font-size: 12px; color: #CBD5E1; font-weight: 600; }
.sd-hero-sixth { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--line); display: flex; justify-content: flex-start; align-items: baseline; gap: 6px; font-size: 13px; color: #CBD5E1; font-weight: 800; }
.sd-hero-sixth b { color: #E2B75B; }
.sd-sub-2x2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; height: 100%; align-content: stretch; }
.sd-sub-2x2 .sk-val { color: #F8FAFC; }
.sd-pt-row { background: var(--surface); border-left-width: 1px; border-color: var(--line); }
.sd-pt-num { background: #262012 !important; color: #E2B75B !important; border: 1px solid var(--brass); }

.em-summary-split { display: grid; grid-template-columns: 0.88fr 1.12fr; gap: 26px; flex: 1; min-height: 0; align-items: start; }
.em-rail { border-right: none; padding-right: 14px; display: flex; flex-direction: column; gap: 13px; height: 100%; }
.em-note-kicker { font-family: var(--font-num); font-size: 10.5px; font-weight: 800; letter-spacing: 0.14em; color: var(--brassInk); }
.em-pullquote { font-family: var(--font-title); font-size: 17px; font-weight: 800; color: var(--ink); line-height: 1.48; }
.em-rail-rule { height: 2px; background: var(--brass); width: 100%; }
.em-roman-list { display: flex; flex-direction: column; gap: 14px; }
.em-roman-item { display: flex; gap: 10px; align-items: flex-start; }
.em-roman-no { font-family: var(--font-title); font-size: 15px; font-weight: 900; color: var(--brassInk); min-width: 26px; }
.em-roman-txt { font-size: 13.5px; line-height: 1.52; color: var(--ink); }
.em-roman-txt span { color: var(--body); font-size: 12.5px; }
.em-stage-2x3 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.em-stage-2x3 .sum-kpi { border: 1px solid var(--line); border-left: 4px solid var(--brass); background: var(--tint); min-height: 112px; }
.em-stage-2x3 .sum-kpi:first-child { background: #FBF6EC; border-color: var(--brass); }

.ds-summary-mat { display: grid; grid-template-columns: 1.55fr 0.95fr; gap: 20px; flex: 1; min-height: 0; align-items: start; }
.ds-mat-left .sum-pt-row { padding: 11px 14px; }
.ds-mat-left .pt-txt { font-size: 14px; }
.ds-mat-right .kv-clean th { width: 112px; white-space: nowrap; }

.im-slide-page[data-table-grammar="hairline_no_box"] .kv-clean th { background: transparent; border-right: none; }
.im-slide-page[data-table-grammar="full_grid_ledger"] .kv-clean th,
.im-slide-page[data-table-grammar="full_grid_ledger"] .kv-clean td { border: 1px solid var(--line); font-size: var(--l4-body); }
.im-slide-page[data-table-grammar="editorial_ruled"] .kv-clean { border-top: 2px solid var(--ink); border-bottom: 2px solid var(--ink); }
.im-slide-page[data-table-grammar="ic_navy_financial"] .kv-clean th,
.im-slide-page[data-table-grammar="ic_navy_financial"] .kv-clean td { padding: 7px 10px; font-size: 11.5px; }

/* A26 Broker Extras */
.a26-wrap { display: flex; flex-direction: column; gap: 15px; flex: 1; min-height: 0; }
.a26-wrap .rr-table th, .a26-wrap .rr-table td { padding: 12px 8px; font-size: 12px; }
.a26-bottom-group { margin-top: auto; display: flex; flex-direction: column; gap: 10px; }
.a26-comps-kpi { padding: 12px 14px; }
.a26-points-list { display: flex; flex-direction: column; gap: 10px; }
.a26-closing-card { background: var(--tint); border: 1px solid var(--line); border-top: 3px solid var(--brass); border-radius: 6px; padding: 14px 16px; display: flex; flex-direction: column; gap: 8px; }
.a26-closing-body { font-size: 14px; line-height: 1.55; color: var(--ink); white-space: pre-wrap; }
.a26-reg-strip { display: flex; gap: 10px; }
.a26-reg-tile { flex: 1; max-width: 240px; border: 1px solid var(--line); border-radius: 6px; padding: 8px 12px; background: var(--surface); }
.a26-reg-tile.warn { background: ${isDark ? '#2E2310' : '#FFF8E7'}; border-color: #D97706; }
.a26-reg-tile.info { background: ${isDark ? '#142038' : '#EFF6FF'}; border-color: #2563EB; }
.a26-reg-tile.total { background: var(--accentT); border-color: var(--brass); }
.a26-reg-tile span { display: block; font-size: 11px; font-weight: 700; color: var(--mute); }
.a26-reg-tile b { font-family: var(--font-num); font-size: 18px; font-weight: 900; color: var(--ink); }
.a26-reg-grid { display: grid; gap: 12px; flex: 1; min-height: 0; align-content: start; }
.a26-reg-grid.cols-1 { grid-template-columns: 1fr; }
.a26-reg-grid.cols-2 { grid-template-columns: 1fr 1fr; }
.a26-reg-card { border-radius: 6px; padding: 12px 14px; border: 1px solid var(--line); border-left: 5px solid var(--brass); background: var(--surface); display: flex; flex-direction: column; gap: 6px; }
.a26-reg-card.warn { background: ${isDark ? '#2E2310' : '#FFF8E7'}; border-left-color: #B45309; }
.a26-reg-card.info { background: ${isDark ? '#142038' : '#EFF6FF'}; border-left-color: #1D4ED8; }
.a26-reg-head { font-size: 13px; font-weight: 900; color: var(--ink); }
.a26-reg-detail { font-size: 12.5px; line-height: 1.48; color: var(--body); }
.a26-reg-lines { font-size: 11.5px; color: var(--ink2); display: flex; flex-direction: column; gap: 2px; border-top: 1px dashed var(--line); padding-top: 5px; }
.a26-footnotes { font-size: 11px; color: var(--mute); display: flex; flex-direction: column; gap: 2px; }
.a26-basis-chip { display: inline-flex; align-self: flex-start; background: var(--accentT); border: 1px solid var(--brass); color: var(--brassInk); border-radius: 999px; padding: 4px 12px; font-size: 11.5px; font-weight: 800; }
.a26-assump-box { background: ${isDark ? '#2E2310' : '#FFF8E7'}; border: 1px solid #D97706; border-left: 5px solid #B45309; border-radius: 6px; padding: 12px 16px; }
.a26-assump-head { font-size: 12.5px; font-weight: 900; color: ${isDark ? '#FBBF24' : '#92400E'}; margin-bottom: 6px; }
.a26-assump-box ul { margin-left: 18px; font-size: 12px; line-height: 1.5; color: var(--ink); }
.a26-source-footer { margin-top: auto; display: flex; align-items: center; gap: 8px; font-size: 11px; color: var(--mute); font-weight: 700; }
.a26-src-badge { background: ${isDark ? '#1E293B' : '#F1F5F9'}; border: 1px solid ${isDark ? 'var(--brass)' : '#CBD5E1'}; border-radius: 999px; padding: 3px 10px; font-weight: 800; color: ${isDark ? '#E2E8F0' : 'var(--ink2)'}; }
.sec-sub-label { font-size: 13.5px; font-weight: 800; color: var(--ink); border-left: 4px solid var(--brass); padding-left: 9px; margin-bottom: 8px; }
.src-note { font-size: 11px; color: var(--mute); font-weight: 600; margin-top: 4px; }
.src-note.rr-src-note { margin-top: auto; padding-top: 4px; }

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

/* 6-Edition Cover Parity Styles */
.cover-edition-heritage { background: var(--bg) !important; padding: 24px 36px 38px !important; display: flex; position: relative; }
.hc-outer-docno { position: absolute; bottom: 11px; left: 48px; color: var(--mute); font-weight: 700; }
.hc-inset-outer { border: 2px solid var(--brass); padding: 6px; width: 100%; height: 100%; flex: 1; min-height: 0; display: flex; box-sizing: border-box; }
.hc-inset-inner { border: 0.8px solid var(--line); padding: 28px 30px 34px; width: 100%; height: 100%; display: grid; grid-template-columns: 1.55fr 1fr; gap: 28px; align-items: stretch; }
.hc-left { display: flex; flex-direction: column; justify-content: space-between; }
.hc-eyebrow { font-size: 15px; font-weight: 800; color: var(--brassInk); margin-bottom: 10px; }
.hc-rule { width: 130px; height: 2px; background: var(--brass); margin-bottom: 20px; }
.hc-title { font-size: 38px; line-height: 1.24; color: var(--ink); margin-bottom: 8px; }
.hc-sub { font-size: 22px; color: var(--brassInk); margin-bottom: 24px; }
.hc-kpi-box { display: grid; background: var(--surface); border: 1px solid var(--line); border-top: 4px solid var(--brass); margin-top: 10px; min-height: 118px; }
.hc-kpi-cell { padding: 18px 16px; border-right: 1px solid var(--line); display: flex; flex-direction: column; justify-content: center; }
.hc-kpi-cell:last-child { border-right: none; }
.hc-kpi-cell span { display: block; font-size: 12px; font-weight: 700; color: var(--ink2); margin-bottom: 6px; }
.hc-kpi-cell b { font-size: 17px; font-weight: 900; color: var(--ink); font-family: var(--font-num); }
.hc-kpi-cell:first-child b { color: var(--brassInk); }
.hc-co { font-family: var(--font-title); font-size: 19px; }
.hc-bottom .cover-meta, .hc-bottom .cover-office-addr { font-size: 13px; font-weight: 700; color: var(--body); line-height: 1.48; }
.hc-frame { border: 1.5px solid var(--brass); padding: 8px; background: var(--surface); display: flex; overflow: hidden; }
.hc-frame img { width: 100%; height: 100%; object-fit: cover; object-position: center; display: block; }
.hc-frame.hc-abstract .cover-media { height: 100%; }

.cover-edition-monograph { position: relative; background: var(--bg) !important; padding: 34px 56px 56px !important; }
.em-outer-docno { position: absolute; bottom: 14px; left: 56px; color: var(--mute); font-weight: 700; }
.em-bottom { border-top: none; padding-top: 0; }
.em-wrap { display: flex; flex-direction: column; height: 100%; justify-content: space-between; gap: 18px; }
.em-masthead { border-top: 3px double var(--ink); border-bottom: 1px solid var(--line); padding: 10px 0; display: flex; justify-content: space-between; align-items: center; }
.em-mast-left { font-family: var(--font-num); font-size: 11px; font-weight: 800; letter-spacing: 0.18em; color: var(--brassInk); }
.em-mast-right { font-family: var(--font-num); font-size: 11px; font-weight: 700; color: var(--mute); }
.em-split { display: grid; grid-template-columns: 1.14fr 1fr; gap: 36px; flex: 1; min-height: 0; }
.em-left { display: flex; flex-direction: column; justify-content: space-between; }
.em-title { font-size: 36px; line-height: 1.22; margin-top: 12px; margin-bottom: 6px; }
.em-sub { font-size: 18px; margin-bottom: 22px; }
.em-ledger { border-bottom: 1px solid var(--line); width: 78%; }
.em-ledger-row { display: flex; justify-content: space-between; align-items: center; border-top: 1px solid var(--line); padding: 10px 2px; }
.em-ledger-row span { font-size: 12.5px; font-weight: 700; color: var(--mute); }
.em-ledger-row b { font-size: 15px; font-weight: 900; color: var(--ink); font-family: var(--font-num); }
.em-media { border: 1px solid var(--line); background: var(--tint); overflow: hidden; display: flex; }
.em-media img { width: 100%; height: 100%; object-fit: cover; object-position: center; display: block; }

.cover-edition-swiss { background: var(--bg) !important; }
.sw-split { display: grid; grid-template-columns: 1.04fr 0.96fr; width: 100%; height: 100%; }
.sw-left { padding: 44px 48px 34px; display: flex; flex-direction: column; justify-content: space-between; }
.sw-eyebrow { font-family: var(--font-num); font-size: 11px; font-weight: 800; letter-spacing: 0.16em; color: var(--mute); margin-bottom: 10px; }
.sw-top-rule { height: 1px; background: var(--ink); width: 100%; }
.sw-title { font-size: 36px; line-height: 1.2; margin-bottom: 8px; }
.sw-sub { font-size: 20px; color: var(--mute); margin-bottom: 14px; }
.sw-accent-bar { width: 84px; height: 3px; background: var(--brass); margin-bottom: 24px; }
.sw-kpis { display: grid; gap: 16px; }
.sw-kpi span { display: block; font-size: 11px; font-weight: 700; color: var(--mute); margin-bottom: 4px; }
.sw-kpi b { font-size: 16px; font-weight: 900; color: var(--ink); font-family: var(--font-num); }

.cover-edition-sovereign { background: var(--bg) !important; color: var(--ink) !important; }
.sd-top-bar { position: absolute; top: 0; left: 0; right: 0; height: 4px; background: var(--brass); }
.sd-split { display: grid; grid-template-columns: 1.5fr 0.9fr; gap: 32px; width: 100%; height: 100%; padding: 42px 48px 34px; }
.sd-left { display: flex; flex-direction: column; justify-content: space-between; }
.sd-pill { display: inline-flex; padding: 6px 14px; border: 1px solid var(--brass); background: rgba(212,175,55,0.12); color: #E2B75B; border-radius: 5px; font-family: var(--font-num); font-size: 11px; font-weight: 800; letter-spacing: 0.14em; margin-bottom: 24px; }
.sd-title { font-size: 38px; color: #F8FAFC; line-height: 1.2; margin-bottom: 8px; }
.sd-sub { font-size: 19px; color: #E2B75B; margin-bottom: 24px; }
.sd-kpis { display: grid; gap: 14px; }
.sd-kpi { background: var(--surface); border: 1px solid var(--line); border-radius: 7px; padding: 14px 16px; }
.sd-kpi span { display: block; font-size: 11px; font-weight: 700; color: #CBD5E1; margin-bottom: 6px; }
.sd-kpi b { font-size: 18px; font-weight: 900; color: #F8FAFC; font-family: var(--font-num); }
.sd-kpi:first-child b { color: #E2B75B; }
.sd-co { color: #F8FAFC; }
.sd-media { border: 1px solid var(--brass); border-radius: 8px; padding: 6px; background: var(--surface); overflow: hidden; display: flex; }
.sd-media img { width: 100%; height: 100%; object-fit: cover; object-position: center; display: block; border-radius: 5px; }

.cover-edition-dealsheet { background: var(--bg) !important; display: flex; flex-direction: column; }
.ds-banner { background: var(--ink); color: #FFFFFF; padding: 20px 52px 16px; }
.ds-banner-top { display: flex; justify-content: space-between; font-size: 12px; font-weight: 800; letter-spacing: 0.08em; color: #E0F2FE; margin-bottom: 6px; }
.ds-banner-brand { font-size: 18px; font-weight: 900; color: #FFFFFF; }
.ds-accent-rule { height: 4px; background: var(--brass); width: 100%; flex-shrink: 0; }
.ds-body { flex: 1; display: grid; grid-template-columns: 1.45fr 0.95fr; gap: 32px; padding: 20px 52px 24px; min-height: 0; }
.ds-left { display: flex; flex-direction: column; justify-content: space-between; }
.ds-eyebrow { font-family: var(--font-num); font-size: 11px; font-weight: 800; letter-spacing: 0.14em; color: var(--brassInk); margin-bottom: 6px; }
.ds-title { font-size: 34px; line-height: 1.2; margin-bottom: 4px; }
.ds-sub { font-size: 18px; margin-bottom: 12px; }
.ds-tbl { width: 100%; border-collapse: collapse; margin-top: 6px; }
.ds-tbl thead th { background: var(--ink); color: #FFFFFF; padding: 8px 12px; font-size: 12px; font-weight: 800; text-align: left; }
.ds-tbl thead th:last-child { text-align: right; }
.ds-tbl tbody th { background: #F8FAFC; color: var(--ink2); padding: 9px 12px; font-size: 12.5px; font-weight: 700; text-align: left; border: 1px solid var(--line); }
.ds-tbl tbody td { background: #FFFFFF; color: var(--ink); padding: 9px 12px; font-size: 14px; font-weight: 900; text-align: right; border: 1px solid var(--line); font-family: var(--font-num); }
.ds-tbl tbody tr:first-child td { color: var(--brassInk); }
.ds-media { border: 1px solid var(--line); background: var(--tint); overflow: hidden; display: flex; }
.ds-media img { width: 100%; height: 100%; object-fit: cover; object-position: center; display: block; }

/* Summary */
.sum-lead { font-size: 15.5px; font-weight: 700; color: var(--ink2); background: var(--tint); border-left: 4px solid var(--brass); padding: 12px 17px; border-radius: 4px; }
.sum-kpi-grid { display: grid; gap: 12px; }
.sum-kpi-grid.cols-3 { grid-template-columns: repeat(3, 1fr); }
.sum-kpi-grid.cols-4 { grid-template-columns: repeat(4, 1fr); }
.sum-kpi { background: var(--surface); border: 1px solid var(--line); border-top: 3px solid var(--ink); border-radius: 6px; padding: 14px 16px; }
.sk-lbl { font-size: 12px; font-weight: 700; color: var(--mute); margin-bottom: 5px; }
.sk-val { font-size: 26px; font-weight: 900; color: var(--ink); line-height: 1.18; }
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
.lg-pill.g-unk { background: ${isDark ? '#334155' : '#E2E8F0'}; color: ${isDark ? '#F8FAFC' : '#334155'}; }
.lg-bot { font-size: 11px; color: var(--mute); font-weight: 600; display: flex; align-items: center; gap: 5px; }
.lg-dots.g-good { color: ${isDark ? '#4ADE80' : '#15803D'}; font-weight: 900; }
.lg-dots.g-ok { color: ${isDark ? '#60A5FA' : '#1D4ED8'}; font-weight: 900; }
.lg-dots.g-mid { color: ${isDark ? '#FBBF24' : '#B45309'}; font-weight: 900; }
.lg-dots.g-warn { color: ${isDark ? '#F87171' : '#B91C1C'}; font-weight: 900; }
.lg-dots.g-unk { color: ${isDark ? '#94A3B8' : '#64748B'}; font-weight: 900; }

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
.rr-table.dense { font-size: 11.5px; }
.rr-table th { background: var(--thBg); color: var(--thFg); padding: 7px 6px; font-weight: 800; border: none; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); text-align: center; }
.rr-table td { padding: 8px 6px; border: none; border-bottom: 1px solid var(--line); color: var(--ink); vertical-align: middle; }
.rr-table.dense th, .rr-table.dense td { padding: 9.5px 6px; font-size: 11.8px; }
.rr-table tbody tr:nth-child(even) { background: ${isDark ? 'var(--trEven)' : '#F4F7FA'}; }
.rr-table tbody tr.vacant-row { background: ${isDark ? '#2E2310' : '#FFF8EB'}; }
.rr-table tbody tr.vacant-row td { color: ${isDark ? '#FDE68A' : '#78350F'}; }
.rr-table td.num { text-align: right; font-variant-numeric: tabular-nums; }
.rr-table td.left { text-align: left; }
.rr-table td.ctr { text-align: center; white-space: nowrap; }
.rr-table td.muted-cell { color: #64748B; }
.rr-table td.diff-cell { font-style: italic; font-weight: 800; background: ${isDark ? '#3B2A0F' : '#FEF3C7'}; color: ${isDark ? '#FDE68A' : '#78350F'}; }
.rr-table tfoot .rr-sum-row td { background: var(--tint); font-weight: 900; border-top: 1.5px solid var(--ink); color: var(--ink); }
.rr-table tfoot .rr-sum-row.is-subtotal td { background: ${isDark ? '#253657' : '#E2E8F0'}; font-weight: 900; }

/* Yield */
.yld-left { display: flex; flex-direction: column; gap: 10px; background: var(--surface); border: 1px solid var(--line); border-radius: 8px; padding: 14px 16px; }
.yld-right { display: flex; flex-direction: column; gap: 10px; }
.yld-hero-card { background: ${isDark ? '#16213A' : '#0F172A'}; border: 1px solid ${isDark ? 'var(--line)' : '#0F172A'}; border-left: 5px solid var(--brass); border-radius: 6px; padding: 14px 17px; }
.yh-row { display: flex; justify-content: space-between; align-items: flex-end; }
.yh-lbl { font-size: 12px; font-weight: 800; color: #CBD5E1; }
.yh-val { font-size: 34px; font-weight: 900; color: #FDE68A; line-height: 1.1; margin-top: 3px; }
.yh-sub-kpi { text-align: right; }
.yh-sub-kpi span { display: block; font-size: 11px; color: #CBD5E1; font-weight: 700; }
.yh-sub-kpi b { font-size: 19px; font-weight: 900; color: #FFFFFF; }
.yh-formula { font-size: 11px; color: #94A3B8; margin-top: 7px; font-weight: 600; }
.yld-land-kpis { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.yl-box { background: var(--surface); border: 1px solid var(--line); border-radius: 6px; padding: 9px 12px; }
.yl-box span { display: block; font-size: 11px; font-weight: 700; color: var(--mute); margin-bottom: 2px; }
.yl-box b { font-size: 16px; font-weight: 900; color: var(--ink); }
.yl-box.neutral { background: ${isDark ? '#18243E' : '#F4F7FA'}; border-color: ${isDark ? 'var(--line)' : '#CBD5E1'}; }
.yl-box.warm { background: #FBF6EC; border-color: #D4C89A; }
.yl-box.warm b { color: var(--brassInk); }
.rone-chart-card { background: var(--surface); border: 1px solid var(--line); border-radius: 6px; padding: 11px 14px; flex: 1; display: flex; flex-direction: column; justify-content: space-between; }
.rone-chart-title { font-size: 12.5px; font-weight: 800; color: var(--ink2); margin-bottom: 4px; }
.rone-chart-meta { display: flex; justify-content: space-between; align-items: center; font-size: 11px; color: var(--mute); margin-top: 4px; }
.rone-chart-meta strong { color: var(--brassInk); }
.yld-right-panel { background: var(--surface); border: 1px solid var(--line); border-radius: 6px; padding: 12px 14px; display: flex; flex-direction: column; gap: 9px; min-height: 0; }
.yld-card-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
.yld-card-head span { font-size: 13px; font-weight: 900; color: var(--ink); }
.yld-badge { font-style: normal; font-size: 10.5px; font-weight: 800; padding: 3px 10px; border-radius: 999px; background: #FEF3C7; color: #92400E; border: 1px solid #F59E0B; white-space: nowrap; }
.yld-badge.rone { background: #EFF6FF; color: #1E3A8A; border-color: #1E3A8A; }
.yld-right-panel .rone-chart-card { border: none; padding: 4px 0 0; flex: 1; }
.yld-left-sub2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 2px; }
.yld-sub-box { background: var(--tint); border: 1px solid var(--line); border-radius: 6px; padding: 10px 12px; display: flex; flex-direction: column; gap: 3px; }
.yld-sub-box span { font-size: 11px; font-weight: 800; color: var(--ink2); }
.yld-sub-box b { font-family: var(--font-num); font-size: 16px; font-weight: 900; color: var(--ink); }
.yld-sub-box small { font-size: 11px; color: var(--mute); font-weight: 600; }
.yld-bottom-band { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; background: var(--tint); border: 1px solid var(--line); border-left: 4px solid var(--ink); border-radius: 6px; padding: 13px 16px; }
.ybb-col:last-child { border-left: 1px solid var(--line); padding-left: 16px; }
.ybb-lbl { font-size: 11px; font-weight: 900; color: var(--ink2); margin-bottom: 3px; }
.ybb-val { font-size: 14px; font-weight: 900; color: var(--ink); margin-bottom: 2px; }
.ybb-sub { font-size: 11px; color: var(--body); }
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
.closing-disclaimer { font-size: 12.5px; color: var(--body); font-weight: 600; text-align: center; padding-top: 4px; }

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
