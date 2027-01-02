export interface BasicImVectorCssParams {
  fontCss: string;
  titleFont: string;
  bodyFont: string;
  numFont: string;
  l1TitlePx: string;
  l3KpiPx: string;
  l4BodyPx: string;
  pagePadX: number;
  isDark: boolean;
  bg: string;
  surface: string;
  tint: string;
  ink: string;
  ink2: string;
  body: string;
  mute: string;
  line: string;
  brass: string;
  brassInk: string;
  accentT: string;
  thBg: string;
  thFg: string;
  trEven: string;
  trOdd: string;
}

function escCss(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildBasicImVectorCss(p: BasicImVectorCssParams): string {
  const { isDark } = p;
  return `${p.fontCss}
:root {
  --font-title: '${escCss(p.titleFont)}', 'Pretendard', 'NotoSansKR', 'Malgun Gothic', sans-serif;
  --font-body: '${escCss(p.bodyFont)}', 'Pretendard', 'NotoSansKR', 'Malgun Gothic', sans-serif;
  --font-num: '${escCss(p.numFont)}', 'Inter', '${escCss(p.bodyFont)}', 'Pretendard', sans-serif;
  --l1-title: ${p.l1TitlePx}px;
  --l3-kpi: ${p.l3KpiPx}px;
  --l4-body: ${p.l4BodyPx}px;
  --page-pad-x: ${p.pagePadX}px;
  --bg: ${p.bg};
  --surface: ${p.surface};
  --tint: ${p.tint};
  --ink: ${p.ink};
  --ink2: ${p.ink2};
  --body: ${p.body};
  --mute: ${p.mute};
  --line: ${p.line};
  --brass: ${p.brass};
  --brassInk: ${p.brassInk};
  --accentT: ${p.accentT};
  --thBg: ${p.thBg};
  --thFg: ${p.thFg};
  --trEven: ${p.trEven};
  --trOdd: ${p.trOdd};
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
.sh { position: relative; border-bottom: 1px solid var(--line); padding-bottom: 8px; margin-bottom: 14px; flex-shrink: 0; }
.sh::after { content: ""; position: absolute; left: 0; bottom: -1px; width: 130px; height: 2px; background: var(--brass); }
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
.im-slide-page[data-header-grammar="korean_chapter"] .sh::after { content: none; }
.im-slide-page[data-header-grammar="korean_chapter"] .sh-kicker { font-family: var(--font-title); letter-spacing: 0.08em; }
.im-slide-page[data-header-grammar="swiss_index"] .sh { border-bottom: 1px solid var(--line); border-top: 2px solid var(--ink); padding: 8px 0 10px; }
.im-slide-page[data-header-grammar="swiss_index"] .sh::after { content: none; }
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
.im-slide-page[data-edition="heritage_comfort"] .sh-title,
.im-slide-page[data-edition="editorial_monograph"] .sh-title { font-size: calc(var(--l1-title) + 2px); font-weight: 700; }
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
.src-note { font-size: 11px; color: var(--mute); font-weight: 600; margin-top: 6px; padding-bottom: 12px; }
.src-note.rr-src-note { margin-top: auto; padding-top: 6px; padding-bottom: 14px; }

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
.cover-media-abstract { display: flex; flex-direction: column; align-items: center; justify-content: center; color: #F8FAFC; background-color: #132A3A; background-image: linear-gradient(135deg, #132A3A 0%, #0F172A 100%); }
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
.em-ledger { border-bottom: 1px solid var(--line); width: 92%; }
.em-ledger-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; border-top: 1px solid var(--line); padding: 10px 2px; }
.em-ledger-row span { font-size: 12.5px; font-weight: 700; color: var(--mute); white-space: nowrap; flex-shrink: 0; }
.em-ledger-row b { font-size: 14px; font-weight: 900; color: var(--ink); font-family: var(--font-num); white-space: nowrap; text-align: right; }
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
.sum-lead { font-size: 14.5px; font-weight: 700; color: var(--ink2); background: var(--tint); border-left: 4px solid var(--brass); padding: 10px 15px; border-radius: 4px; }
.sum-kpi-grid { display: grid; gap: 10px; }
.sum-kpi-grid.cols-3 { grid-template-columns: repeat(3, 1fr); }
.sum-kpi-grid.cols-4 { grid-template-columns: repeat(4, 1fr); }
.sum-kpi { background: var(--surface); border: 1px solid var(--line); border-top: 3px solid var(--ink); border-radius: 6px; padding: 11px 14px; }
.sk-lbl { font-size: 12px; font-weight: 700; color: var(--mute); margin-bottom: 4px; }
.sk-val { font-size: 25px; font-weight: 900; color: var(--ink); line-height: 1.16; }
.sk-val.accent { color: var(--brassInk); }
.sk-sub { font-size: 11px; color: var(--mute); margin-top: 3px; font-weight: 600; }
.sum-points-block { flex: 1; display: flex; flex-direction: column; justify-content: flex-start; margin-top: 4px; gap: 8px; }
.sum-points-list { display: flex; flex-direction: column; gap: 8px; }
.sum-pt-row { display: flex; align-items: center; gap: 12px; background: var(--tint); border: 1px solid var(--line); border-left: 4px solid var(--brass); border-radius: 6px; padding: 11px 15px; }
.pt-num { min-width: 34px; height: 28px; border-radius: 4px; background: ${isDark ? '#FBBF24' : '#78350F'}; color: ${isDark ? '#0F172A' : '#FFFFFF'}; font-size: 12.5px; font-weight: 900; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
.sum-pt-row:nth-child(n+2) .pt-num { background: ${isDark ? '#334155' : '#0F172A'}; color: #FFFFFF; }
.pt-txt { font-size: 14.5px; line-height: 1.44; color: var(--ink); }
.pt-txt span { color: var(--body); }
.prov-footnote { font-size: 11px; color: var(--mute); margin-top: 8px; padding-bottom: 14px; line-height: 1.35; flex-shrink: 0; }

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
.yld-left .kv-clean.compact th, .yld-left .kv-clean.compact td { padding: 11px 13px; border-left: none; border-right: none; }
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
.bldg-price-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 9px; margin-top: 10px; }
.bp-card { background: ${isDark ? '#1A2438' : '#FBF6EC'}; border: 1.2px solid var(--brass); border-radius: 6px; padding: 10px 14px; display: flex; flex-direction: column; justify-content: center; gap: 3px; }
.bp-card.primary { border-left: 4px solid var(--brass); }
.bp-card span { font-size: 11px; font-weight: 800; color: var(--brassInk); letter-spacing: 0.02em; }
.bp-card b { font-family: var(--font-num); font-size: 15px; font-weight: 900; color: var(--ink); }
.photo-empty { flex: 1; display: flex; align-items: center; justify-content: center; min-height: 180px; background: var(--tint); border: 1px dashed var(--line); border-radius: 6px; color: var(--mute); font-weight: 700; font-size: 13px; }

/* Location */
.loc-left { display: flex; flex-direction: column; gap: 10px; min-height: 0; }
.loc-map-box { position: relative; flex: 1; min-height: 0; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; background: ${isDark ? '#0F172A' : '#F1F5F9'}; display: flex; flex-direction: column; }
.loc-map-box.has-static-map { flex: 0 0 auto; aspect-ratio: 4 / 3; max-height: calc(100% - 92px); margin: 0 auto; width: auto; max-width: 100%; }
.loc-map-box img { width: 100%; height: 100%; object-fit: cover; display: block; flex: 1; }
.loc-map-box img.fit-contain { object-fit: contain; background: ${isDark ? '#131C31' : '#F3F1EC'}; }
.loc-map-box .photo-empty, .cad-map-box .photo-empty { width: 100%; height: 100%; border: none; }
.loc-target-badge {
  position: absolute; left: 50%; top: 44%; transform: translate(-50%, -100%);
  background: #DC2626; color: #FFF; border: 1.5px solid #FFF; border-radius: 4px;
  padding: 2px 8px; font-size: 11.5px; font-weight: 900; box-shadow: 0 2px 6px rgba(0,0,0,0.25);
}
.macro-lbl { position: absolute; font-size: 10.5px; line-height: 1.25; white-space: nowrap; pointer-events: none; text-shadow: 0 1px 2px rgba(15,23,42,0.85); }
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
.db-row { display: grid; grid-template-columns: 54px 1fr 126px; align-items: center; gap: 10px; font-size: 11.5px; }
.db-lbl { font-weight: 800; color: var(--ink2); }
.db-track { height: 10px; background: var(--line); border-radius: 999px; overflow: hidden; }
.db-fill { height: 100%; background: var(--ink); border-radius: 999px; }
.db-fill.brass { background: var(--brass); }
.db-val { text-align: right; font-weight: 800; color: var(--ink); white-space: nowrap; }
.land-right { display: flex; flex-direction: column; gap: 9px; min-height: 0; }
.cad-map-box { position: relative; flex: 1; min-height: 0; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; background: #F8FAFC; }
.cad-map-box img { width: 100%; height: 100%; object-fit: contain; background: #F8FAFC; display: block; }
.cad-pin {
  position: absolute; transform: translate(-50%, -50%); background: #DC2626; color: #FFF;
  border: 1.5px solid #FFF; border-radius: 4px; padding: 2px 8px; font-size: 11px; font-weight: 900;
}
.cad-lot-pill {
  position: absolute; transform: translate(-50%, 0); background: ${isDark ? 'rgba(19,28,49,0.92)' : 'rgba(255,255,255,0.94)'};
  color: var(--ink); border: 1px solid var(--ink); border-radius: 4px; padding: 1.5px 7px; font-size: 10px; font-weight: 800; white-space: nowrap;
}
.cad-callout {
  position: absolute; right: 10px; bottom: 10px; max-width: 72%; background: ${isDark ? 'rgba(15,23,42,0.94)' : 'rgba(255,255,255,0.95)'};
  border: 1.2px solid var(--brass); border-radius: 5px; padding: 6px 10px; font-size: 10.5px; font-weight: 700; color: var(--ink); line-height: 1.4;
}
.cad-legend { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; padding: 7px 10px; background: var(--surface); border: 1px solid var(--line); border-radius: 6px; }
.cad-site-phys { margin-left: auto; font-size: 10.5px; font-weight: 700; color: var(--mute); white-space: nowrap; }
.crit { color: ${isDark ? '#F87171' : '#B91C1C'}; }
.ord-note { font-size: 10.5px; color: var(--mute); margin-top: 3px; font-weight: 600; }
.cl-item { display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; font-weight: 700; color: var(--ink2); }
.cl-swatch { width: 14px; height: 14px; border-radius: 3px; border: 1.5px solid; display: inline-block; }

/* Rent Roll */
.rr-meta-bar { display: flex; justify-content: space-between; align-items: center; font-size: 11.5px; color: var(--mute); font-weight: 700; margin-bottom: -4px; }
.rr-table { width: 100%; border-collapse: collapse; background: var(--surface); font-size: 11.5px; border-bottom: 1.5px solid var(--ink); }
.rr-table.dense { font-size: 11.5px; }
.rr-table th { background: var(--thBg); color: var(--thFg); padding: 7px 6px; font-weight: 800; border: none; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); text-align: center; }
.rr-table td { padding: 8px 6px; border: none; border-bottom: 1px solid var(--line); color: var(--ink); vertical-align: middle; }
.rr-table.dense th, .rr-table.dense td { padding: 9.5px 6px; font-size: 11.8px; }
.rr-table.v25-compact th, .rr-table.v25-compact td { padding: 5px 6px; font-size: 11.2px; }
.rr-table tbody tr:nth-child(even) { background: ${isDark ? 'var(--trEven)' : '#F4F7FA'}; }
.rr-table tbody tr.vacant-row { background: ${isDark ? '#2E2310' : '#FFF8EB'}; }
.rr-table tbody tr.vacant-row td { color: ${isDark ? '#FDE68A' : '#78350F'}; }
.rr-table td.num { text-align: right; font-variant-numeric: tabular-nums; }
.rr-table td.left { text-align: left; }
.rr-table td.ctr { text-align: center; white-space: nowrap; }
.rr-table td.muted-cell { color: ${isDark ? '#94A3B8' : '#475569'}; }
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
.yl-box.warm { background: ${isDark ? '#231F16' : '#FBF6EC'}; border-color: ${isDark ? 'var(--brass)' : '#D4C89A'}; }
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
.gal-grid.gal-hero-3 { grid-template-columns: 1.28fr 1fr; grid-template-rows: 1fr 1fr; }
.gal-grid.gal-hero-3 .gal-card:first-child { grid-row: 1 / span 2; }
.gal-grid.gal-2x2 { grid-template-columns: 1fr 1fr; grid-template-rows: 1fr 1fr; }
.gal-grid.gal-3x2 { grid-template-columns: repeat(3, 1fr); grid-template-rows: 1fr 1fr; }
.gal-card { background: var(--surface); border: 1px solid var(--line); border-radius: 6px; overflow: hidden; display: flex; flex-direction: column; min-height: 0; }
.gal-img-wrap { flex: 1; min-height: 0; background: var(--tint); overflow: hidden; }
.gal-img-wrap img { width: 100%; height: 100%; object-fit: contain; object-position: center; display: block; }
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

/* Phase C Wave C2a — Basic IM v2.5 Posture Panels (WCAG >= 4.5:1 light/dark safe) */
.v25-rr-panel { display: grid; grid-template-columns: 0.36fr 0.64fr; gap: 16px; margin-top: 10px; align-items: stretch; min-height: 156px; }
.v25-rr-panel.sparse { min-height: 185px; }
.v25-rr-panel.compact { margin-top: 6px; min-height: 118px; }
.v25-rr-panel.compact .v25-rr-left, .v25-rr-panel.compact .v25-rr-right { padding: 9px 13px; gap: 4px; }
.v25-rr-panel.compact .v25-rr-bars { gap: 5px; }
.v25-rr-left { background: var(--tint); border: 1px solid var(--line); border-top: 3px solid var(--brass); border-radius: 6px; padding: 12px 14px; display: flex; flex-direction: column; gap: 5px; height: 100%; }
.v25-rr-kicker { font-size: 11.5px; font-weight: 800; color: ${isDark ? '#CBD5E1' : '#475569'}; }
.v25-rr-headline { font-size: 14.5px; font-weight: 900; color: var(--ink); line-height: 1.3; }
.v25-rr-detail { font-size: 11.5px; color: var(--body); line-height: 1.4; }
.v25-rr-meta { font-size: 11.5px; font-weight: 700; color: var(--ink2); margin-top: 2px; }
.v25-rr-right { background: var(--surface); border: 1px solid var(--line); border-radius: 6px; padding: 12px 16px; display: flex; flex-direction: column; gap: 8px; height: 100%; }
.v25-rr-reconcile { font-size: 11px; font-weight: 700; color: var(--ink2); background: var(--tint); border: 1px solid var(--line); border-left: 3.5px solid var(--brass); border-radius: 5px; padding: 6px 10px; margin-top: 6px; }
.v25-rr-chart-title { font-size: 12.5px; font-weight: 900; color: var(--ink); }
.v25-rr-bars { display: flex; flex-direction: column; gap: 8px; }
.v25-rr-bar-row { display: grid; grid-template-columns: 120px 1fr 94px; align-items: center; gap: 10px; font-size: 11.5px; }
.v25-rr-lbl { font-weight: 800; color: var(--ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.v25-rr-lbl.unknown { color: ${isDark ? '#CBD5E1' : '#475569'}; }
.v25-rr-track { height: 11px; border-radius: 3px; background: ${isDark ? '#253657' : '#E2E8F0'}; overflow: hidden; }
.v25-rr-fill { height: 100%; background: var(--brass); border-radius: 3px; }
.v25-rr-fill.unknown { background: ${isDark ? '#94A3B8' : '#64748B'}; }
.v25-rr-pct { font-family: var(--font-num); font-weight: 800; color: var(--ink2); text-align: right; white-space: nowrap; }
.v25-rr-checks { list-style: disc; padding-left: 18px; font-size: 12px; color: var(--body); line-height: 1.55; }
.v25-rr-switch-note { font-size: 11px; font-weight: 600; color: ${isDark ? '#CBD5E1' : '#475569'}; margin-top: auto; }

.v25-hq-occ, .v25-vac-split, .v25-hq-compare { display: flex; flex-direction: column; gap: 12px; flex: 1; min-height: 0; }
.v25-hq-top { display: grid; grid-template-columns: 1fr 310px; gap: 14px; align-items: stretch; }
.v25-hq-banner, .v25-vac-banner { background: var(--tint); border: 1px solid var(--line); border-left: 5px solid var(--brass); border-radius: 6px; padding: 11px 16px; display: flex; flex-direction: column; justify-content: center; gap: 4px; }
.v25-hq-headline { font-size: 15.5px; font-weight: 900; color: var(--ink); line-height: 1.3; }
.v25-hq-subline { font-size: 11.5px; font-weight: 600; color: var(--body); }
.v25-hq-usable-card { background: var(--surface); border: 1px solid var(--brass); border-radius: 6px; padding: 10px 14px; display: flex; flex-direction: column; justify-content: center; gap: 3px; }
.v25-hq-usable-card span { font-size: 11px; font-weight: 800; color: ${isDark ? '#CBD5E1' : '#475569'}; }
.v25-hq-usable-card b { font-family: var(--font-num); font-size: 18px; font-weight: 900; color: var(--ink); }
.v25-hq-usable-card b.accent { color: var(--brassInk); }
.v25-hq-usable-card small { font-size: 11px; color: ${isDark ? '#CBD5E1' : '#475569'}; }
.v25-hq-table td.v25-confirmed-cell { font-weight: 800; color: var(--brassInk); }
.v25-hq-chips { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
.v25-hq-chip { background: var(--surface); border: 1px solid var(--line); border-top: 3px solid var(--brass); border-radius: 6px; padding: 10px 12px; display: flex; flex-direction: column; gap: 4px; }
.v25-hq-chip span { font-size: 11px; font-weight: 800; color: ${isDark ? '#CBD5E1' : '#475569'}; }
.v25-hq-chip b { font-size: 12.5px; font-weight: 900; color: var(--ink); line-height: 1.3; }
.v25-flag-strip { font-size: 11.5px; font-weight: 700; color: var(--body); background: var(--tint); border: 1px solid var(--line); border-radius: 5px; padding: 6px 12px; }
.v25-legal-line { font-size: 11px; font-weight: 600; color: ${isDark ? '#E2E8F0' : '#475569'}; margin-top: auto; }

.v25-split-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; flex: 1; min-height: 0; }
.v25-split-grid.compact { flex: 0 0 auto; }
.v25-split-grid.compact .v25-split-card { padding: 14px 18px; gap: 7px; }
.v25-hq-compare .v25-split-grid.compact .v25-split-card { min-height: 220px; padding: 16px 20px; gap: 9px; }
.v25-vac-split .v25-split-grid { flex: 0 0 auto; min-height: 360px; max-height: 382px; }
.v25-vac-split .v25-split-card { justify-content: space-between; }
.v25-vac-split .v25-split-card.accent { border: 1.2px solid var(--brass); }
.v25-vac-split .v25-sc-table th, .v25-vac-split .v25-sc-table td { padding: 11px 4px; }
.v25-cmp-check-sec { display: flex; flex-direction: column; gap: 8px; }
.v25-cmp-check-head { font-size: 12px; font-weight: 900; color: var(--ink2); }
.v25-cmp-check-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
.v25-cmp-check-card { background: var(--tint); border: 1px solid var(--line); border-top: 3px solid var(--brass); border-radius: 6px; padding: 10px 12px; display: flex; flex-direction: column; gap: 5px; min-height: 112px; }
.v25-cmp-check-card span { font-size: 11px; font-weight: 800; color: var(--brassInk); }
.v25-cmp-check-card p { font-size: 11.2px; color: var(--body); line-height: 1.42; margin: 0; }
.v25-split-card { background: var(--surface); border: 1px solid var(--line); border-top: 3.5px solid var(--line); border-radius: 6px; padding: 16px 18px; display: flex; flex-direction: column; gap: 10px; }
.v25-split-card.accent { border-color: var(--brass); border-top-color: var(--brass); }
.v25-sc-title { font-size: 14px; font-weight: 900; color: var(--ink); }
.v25-sc-lbl { font-size: 11.5px; font-weight: 700; color: ${isDark ? '#CBD5E1' : '#475569'}; }
.v25-sc-val { font-family: var(--font-num); font-size: 22px; font-weight: 900; color: var(--ink); }
.v25-sc-val.accent { color: var(--brassInk); }
.v25-sc-table { width: 100%; border-collapse: collapse; margin-top: 4px; }
.v25-sc-table th, .v25-sc-table td { border-top: 1px solid var(--line); padding: 9px 4px; font-size: 12px; }
.v25-sc-table th { text-align: left; font-weight: 800; color: ${isDark ? '#CBD5E1' : '#475569'}; width: 42%; }
.v25-sc-table td { text-align: right; font-weight: 800; color: var(--ink); }
.v25-sc-foot { font-size: 11px; color: ${isDark ? '#E2E8F0' : '#475569'}; margin-top: auto; }
.v25-cmp-sub { font-size: 12.5px; font-weight: 800; color: var(--ink2); }
.v25-cmp-note { font-size: 12px; color: var(--body); line-height: 1.5; }
.v25-empty-box { background: var(--tint); border: 1px solid var(--line); border-left: 5px solid var(--brass); border-radius: 6px; padding: 18px 20px; }
.v25-empty-title { font-size: 14.5px; font-weight: 900; color: var(--ink); margin-bottom: 6px; }

/* Wave C2b — Development (A29), Trading Value-Add (A26), Operating Hotel (A30) */
.v25-dev-wrap, .v25-hotel-wrap { display: flex; flex-direction: column; gap: 12px; flex: 1; min-height: 0; }
.v25-kpi-4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
.v25-kpi-card { background: var(--surface); border: 1px solid var(--line); border-top: 3px solid var(--line); border-radius: 6px; padding: 10px 12px; display: flex; flex-direction: column; gap: 4px; }
.v25-hotel-wrap .v25-kpi-card { min-height: 104px; justify-content: space-between; }
.v25-hotel-wrap .v25-split-grid { flex: 0 0 auto; min-height: 274px; max-height: 300px; }
.v25-hotel-wrap .v25-sc-table th, .v25-hotel-wrap .v25-sc-table td { padding: 7.5px 4px; }
.v25-gop-note { font-size: 11.5px; font-weight: 700; color: var(--body); padding: 2px 2px 0; }
.v25-kpi-card.accent { border-color: var(--brass); border-top-color: var(--brass); }
.v25-kpi-card span { font-size: 11px; font-weight: 800; color: ${isDark ? '#CBD5E1' : '#475569'}; }
.v25-kpi-card b { font-family: var(--font-num); font-size: 14.5px; font-weight: 900; color: var(--ink); line-height: 1.25; }
.v25-kpi-card b.accent { color: var(--brassInk); }
.v25-kpi-card small { font-size: 10.8px; color: var(--body); line-height: 1.3; }
.v25-dev-split { display: grid; grid-template-columns: 0.52fr 0.48fr; gap: 16px; flex: 0 0 auto; min-height: 332px; max-height: 344px; }
.v25-panel-card { background: var(--surface); border: 1px solid var(--line); border-radius: 6px; padding: 12px 15px; display: flex; flex-direction: column; gap: 8px; min-height: 0; }
.v25-panel-card.tint { background: var(--tint); }
.v25-panel-card.accent-top { border-top: 3.5px solid var(--brass); }
.v25-panel-head { font-size: 13px; font-weight: 900; color: var(--ink); }
.v25-compact-table th, .v25-compact-table td { padding: 6px 6px; font-size: 11px; }
.v25-compact-table tr.rr-total td { background: var(--tint); font-weight: 800; border-top: 1.5px solid var(--ink); }
.v25-panel-notes { margin-top: auto; display: flex; flex-direction: column; gap: 3px; font-size: 11px; color: var(--body); line-height: 1.38; }
.v25-chk-list { display: flex; flex-direction: column; gap: 8px; }
.v25-chk-item { border-top: 1px solid var(--line); padding-top: 6px; }
.v25-chk-item span { display: block; font-size: 11px; font-weight: 800; color: var(--brassInk); margin-bottom: 2px; }
.v25-chk-item p { font-size: 11.5px; color: var(--ink); line-height: 1.4; }
.v25-req-box { background: var(--tint); border: 1px solid var(--brass); border-left: 5px solid var(--brass); border-radius: 6px; padding: 10px 15px; }
.v25-req-box ul { list-style: disc; padding-left: 18px; margin-top: 5px; font-size: 11.5px; color: var(--body); line-height: 1.48; }
.v25-single-badge { font-size: 11px; font-weight: 800; color: var(--brassInk); }
.v25-comp-sec { display: flex; flex-direction: column; gap: 5px; }
.v25-comp-sec.asking { margin-top: 6px; padding-top: 6px; border-top: 1px dashed var(--line); }
.v25-comp-sec.asking .v25-comp-sub { color: var(--brassInk); }
.v25-comp-sub { font-size: 11.2px; font-weight: 800; color: ${isDark ? '#CBD5E1' : '#475569'}; }
.v25-comp-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; background: var(--tint); border: 1px solid var(--line); border-radius: 5px; padding: 7px 10px; }
.v25-comp-avg-strip { font-size: 11px; font-weight: 800; color: var(--brassInk); background: var(--tint); border: 1px solid var(--line); border-bottom: 1.5px solid var(--brass); border-radius: 5px; padding: 5px 10px; }
.v25-comp-name { font-size: 11.5px; font-weight: 800; color: var(--ink); }
.v25-comp-meta { font-size: 10.8px; color: ${isDark ? '#CBD5E1' : '#475569'}; }
.v25-comp-price { font-family: var(--font-num); font-size: 12px; font-weight: 900; color: var(--ink); white-space: nowrap; }
.v25-comp-empty { font-size: 11.2px; color: var(--body); background: var(--tint); border: 1px dashed var(--line); border-radius: 5px; padding: 8px 10px; }
.a26-wrap .v25-split-grid { flex: 0 0 auto; min-height: 448px; max-height: 468px; }
.v25-rent-cmp { margin-top: auto; background: var(--surface); border: 1px solid var(--brass); border-radius: 6px; padding: 9px 12px; display: flex; flex-direction: column; gap: 4px; }
.v25-rent-cmp-val { font-size: 13px; font-weight: 900; color: var(--brassInk); }`;
}
