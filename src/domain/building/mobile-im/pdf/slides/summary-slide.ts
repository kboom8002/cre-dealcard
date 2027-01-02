import type { PreparedSlideDeck } from '../../pptx/pptx-renderer';
import {
  enrichBareSqmWithPyeong,
  normalizeFloorScaleDisplay,
  normalizeSummaryLabel,
  splitHighlightHierarchy,
} from '../../pptx/archetypes/a02-stat-grid';
import { formatPyeong } from '@/lib/utils/area-conversion';
import { esc, renderSlideChrome } from './vector-shared';

export function formatSummaryCardMetricHtml(m: any): {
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

  // 법정 단위 ㎡ 주단위 + 평 보조단위 병기 (PPTX a02-stat-grid 와 1:1 정합)
  if (/대지면적|연면적|건축면적/.test(cleanLabel) && rawVal.includes('㎡')) {
    const sqmMatch = rawVal.match(/([\d,.]+)\s*㎡/);
    if (sqmMatch) {
      const sqmNum = Number(sqmMatch[1].replace(/,/g, ''));
      if (Number.isFinite(sqmNum) && sqmNum > 0) {
        rawVal = Number.isInteger(sqmNum)
          ? `${sqmNum.toLocaleString('ko-KR')}㎡`
          : `${sqmNum.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}㎡`;
        if (!rawVal.includes('평') && !rawSub.includes('평')) {
          const pyDisp = formatPyeong(sqmNum, 1);
          rawSub = rawSub ? `${pyDisp}평 · ${rawSub}` : `${pyDisp}평`;
        }
      }
    }
  } else {
    rawVal = normalizeFloorScaleDisplay(rawVal);
    rawSub = normalizeFloorScaleDisplay(rawSub);
  }
  return { label: cleanLabel, val: rawVal, unit, sub: rawSub };
}

export function renderSummarySlide(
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

  const summaryRfYieldPct = Number(data?.rentFreeEffectiveYieldPct ?? 0);
  const summaryRfLabel = String(data?.rentFreeYieldLabel || '렌트프리 반영 시');
  const summaryRfSteadyPct = Number(data?.rentFreeSteadyStateYieldPct ?? 0);
  const renderKpiCard = (pm: { label: string; val: string; unit: string; sub: string }, extraCls = '') => {
    const valStr = `${pm.val}${pm.unit ? ` ${pm.unit}` : ''}`.trim();
    const isAccent = /수익률|매매|희망가|Cap/i.test(pm.label);
    const isKoreanCompactSw =
      editionId === 'swiss_minimal_modern' &&
      /[가-힣]/.test(valStr) &&
      valStr.length >= 5 &&
      !/\d+(?:\.\d+)?(?:%|억)/.test(valStr);
    const valCls = [isAccent ? 'accent' : '', isKoreanCompactSw ? 'kr-compact' : ''].filter(Boolean).join(' ');
    let effectiveSub = pm.sub;
    if (
      summaryRfYieldPct > 0 &&
      /실투자\s*수익률|임대수익률/.test(pm.label) &&
      !/렌트프리/.test(effectiveSub)
    ) {
      const mainNum = parseFloat(valStr.replace(/[^0-9.-]/g, ''));
      if (Number.isFinite(mainNum) && Math.abs(mainNum - summaryRfYieldPct) >= 0.01) {
        effectiveSub =
          summaryRfSteadyPct > 0 && Math.abs(summaryRfSteadyPct - summaryRfYieldPct) >= 0.01
            ? `${summaryRfLabel} ${summaryRfYieldPct.toFixed(2)}% · 2년차부터 ${summaryRfSteadyPct.toFixed(2)}%`
            : `${summaryRfLabel} ${summaryRfYieldPct.toFixed(2)}% · 보증금 승계`;
      }
    }
    return `<div class="sum-kpi ${extraCls}" style="display:flex;flex-direction:column;justify-content:center;padding-bottom:12px;">
      <div class="sk-lbl">${esc(pm.label)}</div>
      <div class="sk-val${valCls ? ` ${valCls}` : ''}">${esc(valStr)}</div>
      ${effectiveSub ? `<div class="sk-sub">${esc(effectiveSub)}</div>` : ''}
    </div>`;
  };

  let bodyInner = '';

  if (editionId === 'heritage_comfort') {
    const askM = prepared.find((m) => /매매|희망가|매각/.test(m.label));
    const eqM = prepared.find((m) => /실투자금|보증금\s*차감/.test(m.label));
    const yldM = prepared.find((m) => /수익률|Cap/i.test(m.label));
    const landM = prepared.find((m) => /대지/.test(m.label) && !/평당|단가/.test(m.label));
    const gfaM = prepared.find((m) => /연면적/.test(m.label) && !/평당|단가/.test(m.label));
    const areaCombined =
      landM && gfaM
        ? {
            label: '대지면적 · 연면적',
            val: `${landM.val} / ${gfaM.val}`,
            unit: '',
            sub: `대지 ${landM.sub.split(/\s+·\s+/)[0].trim()} · 연면적 ${gfaM.sub.split(/\s+·\s+/)[0].trim()}`,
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
      <div class="em-note-kicker">투자 요약 메모</div>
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
