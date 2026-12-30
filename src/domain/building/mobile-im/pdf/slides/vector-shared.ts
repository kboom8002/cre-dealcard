import fs from 'fs';
import path from 'path';
import type { EditorialEditionSpec } from '../../pptx/pptx-theme';
import { resolveInstitutionalMicroKicker, resolveKoreanChapterLabel } from '../../pptx/imlib';

let cachedFontCss: string | null = null;

export function getEmbeddedImFontsCss(): string {
  if (cachedFontCss !== null) return cachedFontCss;
  try {
    const imFontsDir = path.join(/* turbopackIgnore: true */ process.cwd(), 'public', 'fonts', 'im');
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
      const legacyDir = path.join(/* turbopackIgnore: true */ process.cwd(), 'public', 'fonts');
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

export function esc(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function hex(color: string | undefined, fallback: string): string {
  const c = String(color || '').replace(/^#/, '').trim();
  return /^[0-9a-fA-F]{6}$/.test(c) ? `#${c}` : `#${fallback.replace(/^#/, '')}`;
}

export function fmtSlideNum(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

export function normalizeSlideKickerKo(raw: string | undefined, fallback: string): string {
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

export function isSlideRenderable(spec: any, slideData: any): boolean {
  if (!spec || spec.suppress) return false;
  if (spec.archetype === 'A26') {
    const mode = slideData?.mode;
    if (mode !== 'points' && mode !== 'regulation' && mode !== 'comps' && mode !== 'eviction' && mode !== 'value_add') {
      return false;
    }
  }
  const isStaticSlide =
    ['cover', 'closing', 'gallery', 'summary', 'yieldFormula', 'hqOccupancy', 'hqCostCompare', 'devParcel', 'tradingValueAdd', 'hotelOps', 'stackingPlan', 'agenda', 'land', 'location'].includes(
      spec.dataKey,
    ) ||
    String(spec.dataKey || '').startsWith('gallery_') ||
    String(spec.dataKey || '').includes('divider') ||
    ['A06', 'A14', 'A22', 'A23', 'A25', 'A26', 'A27', 'A28', 'A29', 'A30'].includes(spec.archetype);
  // F-13: Suppress empty rentRoll slide (e.g. owner_occupied 0/6 unconfirmed placeholder rows)
  // consistently across Preview, PPTX, and PDF so slide counts match 1:1.
  const isRentRollSlide =
    spec.dataKey === 'rentRoll' ||
    String(spec.dataKey || '').startsWith('rentRoll_') ||
    spec.archetype === 'A24';
  if (isRentRollSlide && slideData) {
    const rrRows: unknown[] = Array.isArray(slideData.tableRows)
      ? slideData.tableRows
      : Array.isArray(slideData.rows)
        ? slideData.rows
        : [];
    const hasConfirmedValues =
      Boolean(slideData.hasConfirmedActiveLease) ||
      slideData.isSummaryOnly === true ||
      (rrRows.length > 0 &&
        rrRows.some((r: any) => {
          const txt = Array.isArray(r) ? r.map((c) => String(c ?? '')).join(' ') : JSON.stringify(r ?? {});
          return /[1-9][\d,]*\s*(?:만|억)|공실|자가|전세|통합계약|무상/.test(txt) && !/^\s*(?:B?\d+F?)\s*[-—미확인\s]*$/.test(txt);
        }));
    const isAllUnconfirmedPlaceholder =
      Boolean(slideData.allUnconfirmedPlaceholder) ||
      (slideData.posture === 'owner_occupied' && !hasConfirmedValues);
    if (isAllUnconfirmedPlaceholder) return false;
  }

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
      slideData.vm != null ||
      slideData.v25IncomePanel != null ||
      slideData.v25VacancySplit != null ||
      slideData.v25HqCostCompare != null ||
      slideData.v25TradingValueAdd != null ||
      Boolean(slideData.markdown && String(slideData.markdown).trim().length > 0));

  return Boolean(hasContent || isStaticSlide);
}

export function formatChromeKickerByGrammar(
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

export function renderSlideChrome(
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
  },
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

export function decorateSlideWithEdition(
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
