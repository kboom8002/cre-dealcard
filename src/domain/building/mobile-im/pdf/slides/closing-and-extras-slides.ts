import {
  buildClosingStepsViewModel,
  buildGalleryFallbackViewModel,
  classifyCompsCardTone,
  normalizeCompsHeader,
} from '../../viewmodel';
import type { TradingValueAddVm } from '../../viewmodel/posture-v25/trading-valueadd-vm';
import { esc, renderSlideChrome } from './vector-shared';

export function renderGallerySlide(
  slideNum: number,
  kicker: string,
  title: string,
  data: any,
  docno: string,
  wm?: string,
): string {
  const photos: Array<{ resolvedUri?: string; url?: string; caption?: string }> = Array.isArray(data.resolvedPhotos)
    ? data.resolvedPhotos
    : Array.isArray(data.photos)
      ? data.photos
      : Array.isArray(data.photoUrls)
        ? data.photoUrls.map((u: string) => ({ url: u }))
        : [];
  const visible = photos.filter((p) => p && (p.resolvedUri || p.url)).slice(0, 6);
  const colsClass =
    visible.length === 1
      ? 'gal-1'
      : visible.length <= 2
        ? 'gal-2'
        : visible.length === 3
          ? 'gal-hero-3'
          : visible.length <= 4
            ? 'gal-2x2'
            : 'gal-3x2';

  const fbVm =
    visible.length === 0
      ? buildGalleryFallbackViewModel({
          isBlind: Boolean(data.isBlind),
          hasUploadedPhotos:
            typeof data.hasUploadedPhotos === 'boolean'
              ? data.hasUploadedPhotos
              : photos.length > 0,
          elevatorCount: typeof data.elevatorCount === 'number' ? data.elevatorCount : undefined,
          posture: typeof data.posture === 'string' ? data.posture : undefined,
        })
      : null;

  const bodyHtml =
    visible.length > 0
      ? `<div class="gal-grid ${colsClass}">
          ${visible
            .map(
              (p) => `<figure class="gal-card">
                <div class="gal-img-wrap"><img src="${esc(p.resolvedUri || p.url)}" alt="${esc(p.caption || '현장 사진')}" /></div>
                ${p.caption ? `<figcaption>${esc(p.caption)}</figcaption>` : ''}
              </figure>`,
            )
            .join('')}
        </div>`
      : `<div style="flex:1;display:flex;flex-direction:column;justify-content:space-between;gap:14px;background:var(--surface);border:1px solid var(--line);border-top:3.5px solid var(--brass);border-radius:6px;padding:22px 26px;">
          <div>
            <div style="font-size:12px;font-weight:800;color:var(--brassInk);letter-spacing:0.08em;margin-bottom:6px;">${esc(fbVm!.eyebrow)}</div>
            <div style="font-size:18px;font-weight:900;color:var(--ink);">${esc(fbVm!.headline)}</div>
            <div style="font-size:12.5px;color:var(--body);margin-top:4px;">${esc(fbVm!.subtitle)}</div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;flex:1;">
            ${fbVm!.cards
              .map(
                (c) => `<div style="background:var(--tint);border:1px solid var(--line);border-left:4px solid var(--${c.accentKind});border-radius:6px;padding:15px 17px;display:flex;flex-direction:column;justify-content:center;gap:6px;">
              <div style="font-family:var(--font-num);font-size:12px;font-weight:900;color:var(--${c.accentKind === 'brass' ? 'brassInk' : 'ink'});">${esc(c.no)}</div>
              <div style="font-size:13.5px;font-weight:800;color:var(--ink);">${esc(c.head)}</div>
              <div style="font-size:12px;color:var(--body);line-height:1.45;">${esc(c.body)}</div>
            </div>`,
              )
              .join('')}
          </div>
        </div>`;

  const effKicker = visible.length > 0 ? (kicker || 'PROPERTY GALLERY') : 'SITE INSPECTION';
  const effTitle = visible.length > 0 ? (title || '현장 사진') : (fbVm?.slideTitle || '현장 실사 안내');
  return renderSlideChrome(slideNum, effKicker, effTitle, docno, bodyHtml, {
    watermarkText: wm,
  });
}

export function renderClosingSlide(
  slideNum: number,
  kicker: string,
  title: string,
  data: any,
  docno: string,
  wm?: string,
): string {
  const bc = data.brokerContact || {};
  const posture = String(data.posture || '').trim();
  const isBlind = Boolean(data.isBlind);
  const isAllVacant = Boolean(data.isAllVacant);
  const steps = buildClosingStepsViewModel({
    posture,
    isBlind,
    isAllVacant,
    isV25: Boolean(data.isV25),
  }).map((s) => ({
    no: s.num,
    head: s.title,
    body: s.desc,
  }));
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
                ${bc.phone ? `<span>전화 ${esc(bc.phone)}</span>` : ''}
                ${bc.email ? `<span>이메일 ${esc(bc.email)}</span>` : ''}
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
          </div>`,
        )
        .join('')}
    </div>
    ${contactBlock}
    <div class="closing-disclaimer">※ 면책 안내: ${esc(
      (() => {
        const asOf = String(data.documentDate || '2026.12.01').trim();
        const rawD = String(
          data.disclaimer ||
            `본 자료는 작성일(${asOf}) 현재 확보한 자료를 바탕으로 한 매수 검토 참고용이며 투자 권유가 아닙니다. 정확성과 완전성을 보증하지 않으며, 최종 조건은 공부와 현장 실사 결과에 따라 달라질 수 있습니다. 무단 복제·배포를 금합니다.`,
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
    { watermarkText: wm },
  );
}

export function renderBrokerExtrasSlide(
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
      <thead><tr>${head.map((h) => `<th>${esc(normalizeCompsHeader(h))}</th>`).join('')}</tr></thead>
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
            const tone = classifyCompsCardTone(c.label, c.value);
            const cardBg =
              tone === 'negative_gap'
                ? 'background:#ECFDF5;border:1px solid #10B981;'
                : tone === 'positive_gap'
                  ? 'background:var(--accentT);border:1px solid var(--brass);'
                  : 'background:#F3F6F7;border:1px solid #E2E8EC;';
            const valStyle = tone === 'negative_gap' ? 'style="color:#0F766E;"' : '';
            return `<div class="sum-kpi a26-comps-kpi" style="${cardBg}">
              <div class="sk-lbl">${esc(c.label)}</div>
              <div class="sk-val ${tone === 'positive_gap' ? 'accent' : ''}" ${valStyle}>${esc(c.value)}</div>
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
  } else if (mode === 'value_add' && data.v25TradingValueAdd) {
    showBrokerSourceChip = false;
    const vm = data.v25TradingValueAdd as TradingValueAddVm;
    const renderCompList = (
      heading: string,
      list: TradingValueAddVm['actualSales'],
      emptyMsg: string,
      extraClass = '',
      avgLabel: string | null = null,
    ) => `<div class="v25-comp-sec${extraClass ? ` ${extraClass}` : ''}">
      <div class="v25-comp-sub">${esc(heading)}</div>
      ${
        list.length > 0
          ? list
              .slice(0, 3)
              .map(
                (it) => `<div class="v25-comp-row">
                  <div>
                    <div class="v25-comp-name">${esc(it.label)}</div>
                    <div class="v25-comp-meta">${esc([it.dateText, it.farAndYearText || it.builtYearText, it.landAreaText].filter(Boolean).join(' · '))}</div>
                  </div>
                  <div class="v25-comp-price">${esc(it.unitPriceText)}</div>
                </div>`,
              )
              .join('') + (avgLabel ? `<div class="v25-comp-avg-strip">${esc(avgLabel)}</div>` : '')
          : `<div class="v25-comp-empty">${esc(emptyMsg)}</div>`
      }
    </div>`;

    const rentCmpHtml = vm.rentComparison
      ? `<div class="v25-rent-cmp">
          <div class="v25-panel-head">현행 vs 목표 임대료 비교 (입력 기준 · 미보장)</div>
          <div class="v25-rent-cmp-val">${
            vm.rentComparison.currentMonthlyMan != null
              ? `월 ${vm.rentComparison.currentMonthlyMan.toLocaleString('ko-KR')}만 원`
              : '현행 확인 필요'
          } → 목표 월 ${vm.rentComparison.targetMonthlyMan.toLocaleString('ko-KR')}만 원</div>
          <div class="v25-comp-meta">${esc(vm.rentComparison.basisNote)}</div>
        </div>`
      : '';

    inner = `<div class="a26-wrap">
      <div class="v25-split-grid">
        <div class="v25-panel-card accent-top">
          <div class="v25-panel-head">비교 사례 (본건 대지 ${esc(vm.subjectUnitPriceLabel)})</div>
          ${vm.singleCompBadge ? `<div class="v25-single-badge">${esc(vm.singleCompBadge)}</div>` : ''}
          ${renderCompList(vm.actualSalesHeading || '인근 거래 사례 (중개인 제공 · 미검증)', vm.actualSales, '인근 확인된 실거래 사례 없음 (국토부 실거래가 별도 확인)', '', vm.actualSalesAvgLabel ?? null)}
          ${renderCompList(vm.askingListingsHeading || '인근 매각 호가 (제시 기준 · 미거래 · 평균 산정 제외)', vm.askingListings, '인근 유사 매물 호가 사례 미입력', 'asking', null)}
        </div>
        <div class="v25-panel-card tint">
          <div class="v25-panel-head">가치개선 물리 · 법적 실사 검토</div>
          <div class="v25-chk-list">
            ${vm.valueAddRows
              .slice(0, 4)
              .map((r) => `<div class="v25-chk-item"><span>${esc(r.label)}</span><p>${esc(r.value)}</p></div>`)
              .join('')}
          </div>
          ${rentCmpHtml}
        </div>
      </div>
      <div class="v25-legal-line">${esc(vm.legalNotice)}</div>
    </div>`;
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

export function renderGenericFallbackSlide(
  slideNum: number,
  kicker: string,
  title: string,
  data: any,
  docno: string,
  wm?: string,
): string {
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
          b.value,
        )}</div>${b.description ? `<p>${esc(b.description)}</p>` : ''}</div>`,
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
