import type { PreparedSlideDeck } from '../../pptx/pptx-renderer';
import { getEditorialEditionSpec } from '../../pptx/pptx-theme';
import { formatDateYmdKst } from '../../disclosure-policy';
import { hasUnresolvedLedgerMismatch } from '../../canonical-im-render-model';
import { sanitizeCoverPhotoBadgeCaption } from '@/lib/im-lite/photo-caption-sanitize';
import { esc } from './vector-shared';

export function renderCoverSlide(
  data: any,
  deck: PreparedSlideDeck,
  watermark?: string,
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
  const rawSummaryItems: Array<{ label: string; value: string }> = Array.isArray(data.coverSummaryItems)
    ? data.coverSummaryItems
    : [];
  const summaryItems: Array<{ label: string; value: string }> = (() => {
    if (rawSummaryItems.length > 0) return rawSummaryItems;
    const summaryRows: Array<[string, string]> = Array.isArray(deck.dataMap?.['summary']?.rows)
      ? deck.dataMap['summary'].rows
      : Array.isArray(deck.dataMap?.['building']?.left?.rows)
        ? deck.dataMap['building'].left.rows
        : [];
    const wanted = ['대지면적', '연면적', '건축규모', '규모'];
    const picked: Array<{ label: string; value: string }> = [];
    for (const key of wanted) {
      const hit = summaryRows.find((r) => Array.isArray(r) && String(r[0] || '').includes(key) && String(r[1] || '').trim() && String(r[1] || '').trim() !== '-');
      if (hit && !picked.some((p) => p.label === key.replace(/^규모$/, '건축규모'))) {
        picked.push({
          label: key === '규모' ? '건축규모' : key,
          value: String(hit[1]).replace(/\s*\n\s*/g, ' ').trim(),
        });
      }
      if (picked.length >= 3) break;
    }
    return picked;
  })();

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

  const cleanCoverCap = sanitizeCoverPhotoBadgeCaption(data.coverPhotoCaption);
  const coverPhotoRoleTag = /내부|실내|호실|로비|홀|복도/.test(cleanCoverCap)
    ? 'PROPERTY INTERIOR'
    : 'PROPERTY EXTERIOR';
  const isBlindCover = Boolean(deck.input?.disclosurePolicy?.hideAddressDetail);
  const coverHighlightItems: Array<{ label: string; value: string }> = (() => {
    const items: Array<{ label: string; value: string }> = [];
    const sumMetrics: Array<any> = Array.isArray(deck.dataMap?.['summary']?.metrics)
      ? deck.dataMap['summary'].metrics
      : [];
    const askMetric = sumMetrics.find((m) => /매매|희망가/.test(String(m?.label || '')));
    const yieldMetric =
      sumMetrics.find((m) => /실투자\s*수익률/.test(String(m?.label || ''))) ||
      sumMetrics.find((m) => /총수익률|수익률/.test(String(m?.label || '')));
    if (askMetric?.value) {
      items.push({ label: '매매 희망가', value: String(askMetric.value).trim() });
    } else if (data.askingPrice) {
      items.push({ label: '매매 희망가', value: String(data.askingPrice).trim() });
    }
    if (yieldMetric?.value) {
      items.push({ label: String(yieldMetric.label || '수익률').trim(), value: String(yieldMetric.value).trim() });
    }
    const docBodyForCover = deck.input?.doc?.body as Record<string, any> | undefined;
    const coverEnrich =
      (docBodyForCover?.enrichment as Record<string, any> | undefined) ??
      ((deck.input as any)?.enrichment as Record<string, any> | undefined);
    const hasVerifiedCoverLedger =
      !hasUnresolvedLedgerMismatch(docBodyForCover) &&
      Boolean(
        coverEnrich?.buildingRegister ||
          (coverEnrich?.landUsePlan && !coverEnrich?.landUsePlan?._isFallback) ||
          deck.dataMap?.['land']?.hasVerifiedLandLedger === true ||
          docBodyForCover?.ssot_summary?.building_register_source === 'public_api',
      );
    if (isBlindCover) {
      items.push({ label: '공개 범위', value: '동 단위 비공개' });
      items.push({ label: '열람 안내', value: 'NDA 체결 후 제공' });
    } else {
      items.push({ label: '공개 범위', value: '상세 공개 (승인 고객용)' });
      items.push({
        label: '안내 기준',
        value: hasVerifiedCoverLedger ? '공적장부·임대차 기준' : '중개사 제공 · 공적장부 확인 전',
      });
    }
    return items.slice(0, 4);
  })();
  const coverPanelBadge = isBlindCover ? '비공개 매각 안내' : '상세 매각 제안서';
  const coverPanelSubTag = isBlindCover ? 'CONFIDENTIAL' : 'APPROVED CLIENT COPY';
  const coverPanelFootnote = isBlindCover
    ? '※ 정확한 지번·외관 사진·임차인 명부 및 공적장부 원문은 비밀유지계약(NDA) 체결 후 담당 중개사가 안내합니다.'
    : '※ 본 자료는 승인된 매수 검토 고객용 상세 매각 제안서이며, 외관·현장 사진은 미등록 상태입니다(현장 확인).';
  const mediaPane = coverImg
    ? `<div class="cover-media">
        <img src="${esc(coverImg)}" alt="${esc(mainTitle)}" />
        ${cleanCoverCap ? `<div class="cover-photo-cap">${esc(cleanCoverCap)} &nbsp;|&nbsp; ${coverPhotoRoleTag}</div>` : ''}
      </div>`
    : `<div class="cover-media cover-media-abstract" style="padding:36px 32px;justify-content:center;gap:16px;">
        <div style="border:1px solid rgba(255,255,255,0.22);background:rgba(255,255,255,0.06);border-radius:14px;padding:26px 24px;width:100%;max-width:420px;display:flex;flex-direction:column;gap:14px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span class="abstract-badge" style="font-size:14.5px;padding:6px 14px;letter-spacing:0.04em;">${coverPanelBadge}</span>
            <span style="font-size:11.5px;color:rgba(255,255,255,0.72);font-weight:700;">${coverPanelSubTag}</span>
          </div>
          <div style="font-size:15.5px;font-weight:800;color:#F8FAFC;line-height:1.45;">핵심 거래 조건 요약</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;border-top:1px solid rgba(255,255,255,0.14);padding-top:12px;">
            ${coverHighlightItems
              .map(
                (it, idx) => {
                  const isLongStatus = /확인 전|대조 전/.test(it.value);
                  return `<div style="background:rgba(15,23,42,0.48);border-radius:8px;padding:9px 11px;${coverHighlightItems.length % 2 === 1 && idx === coverHighlightItems.length - 1 ? 'grid-column:1 / -1;' : ''}"><div style="font-size:10.5px;color:rgba(255,255,255,0.65);">${esc(it.label)}</div><div style="font-size:${isLongStatus ? '11.5px;letter-spacing:-0.02em;white-space:nowrap' : '13.5px;word-break:keep-all'};font-weight:800;color:#FDE68A;margin-top:2px;">${esc(it.value)}</div></div>`;
                },
              )
              .join('')}
          </div>
          <div style="font-size:11px;color:rgba(255,255,255,0.68);line-height:1.45;">${coverPanelFootnote}</div>
        </div>
      </div>`;

  const wmHtml = watermark ? `<div class="wm-overlay">${esc(watermark)}</div>` : '';
  const docSep = editionId === 'institutional_standard' ? ' &nbsp;|&nbsp; ' : ' &nbsp;·&nbsp; ';
  const rawDocnoClean =
    deck.docno && !/^IM-[A-F0-9]{6}(?:-B)?$/i.test(deck.docno.trim()) ? deck.docno.trim() : '';
  const docMeta = deck.input?.doc as { created_at?: string; body?: Record<string, any> } | undefined;
  const docDateLabel = formatDateYmdKst(docMeta?.created_at || docMeta?.body?.as_of_date || null, '.');
  const docNoHtml = rawDocnoClean
    ? `CRE DEAL${docSep}${esc(rawDocnoClean)}`
    : `CRE DEAL IM${docSep}${esc(docDateLabel)}`;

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
                    .map((it) => {
                      const valStr = String(it.value || '');
                      const sizeAttr = valStr.length > 26 ? ' style="font-size:12.5px"' : valStr.length > 20 ? ' style="font-size:13.5px"' : '';
                      return `<div class="em-ledger-row"><span>${esc(it.label)}</span><b${sizeAttr}>${esc(valStr)}</b></div>`;
                    })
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
                      `<div class="ck-item"><span>${esc(it.label)}</span><b>${esc(it.value)}</b></div>`,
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
