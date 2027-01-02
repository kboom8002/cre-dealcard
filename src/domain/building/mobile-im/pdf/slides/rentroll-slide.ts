import { sortRentRollTopDown } from '../../pptx/archetypes/a24-rentroll-stacking';
import {
  isBasicRentRollHeaderRow,
  isNumericRentRollHeader,
  projectBasicRentRollColumns,
} from '../../pptx/rentroll-area-columns';
import {
  applyBlindAreaColumnHeader,
  buildOwnerOccupiedRentRollHeaders,
  resolveRentRollUnitCaption,
} from '../../viewmodel';
import type { IncomeRentrollPanelVm } from '../../viewmodel/posture-v25/income-rentroll-panel-vm';
import { esc, renderSlideChrome } from './vector-shared';
import {
  buildOccupancyCaption,
  filterRentrollFactsNote,
  selectLeasableRentRollRows,
  selectVacantRentRollRows,
} from '../../viewmodel/rentroll-caption-vm';
import { classifyLeaseRowTriState } from '../../../tri-state-specs';

export function isNonLeasableRentRollRowHtml(row: unknown[]): boolean {
  const joined = row.slice(0, 3).map((x) => String(x || '')).join(' ');
  if (!/(비임대|기계실|전기실|발전기실|주차장|공용부)/.test(joined)) return false;
  const numericTrail = row.slice(3).map((x) => String(x || '').replace(/[,\s-]/g, ''));
  return numericTrail.slice(1).every((x) => x === '' || x === '0' || /^0(?:\.0+)?$/.test(x));
}

type RentRollCell = unknown;
type RentRollRow = RentRollCell[];

export function renderRentRollSlide(
  slideNum: number,
  kicker: string,
  title: string,
  data: any,
  docno: string,
  wm?: string,
): string {
  const rawHeaders: string[] = Array.isArray(data.tableHead)
    ? data.tableHead
    : Array.isArray(data.tables?.[0]?.headers)
      ? data.tables[0].headers
      : [];
  const rawRows: RentRollRow[] = Array.isArray(data.tableRows)
    ? data.tableRows
    : Array.isArray(data.tables?.[0]?.rows)
      ? data.tables[0].rows
      : [];
  const filteredNonSummary = rawRows.filter(
    (r) => !/합계|총계|소계|Total|건물\s*전체/i.test(String(r?.[0] ?? '').trim()),
  );
  const dataRows = sortRentRollTopDown(filteredNonSummary.length > 0 ? filteredNonSummary : rawRows);
  const baselineRows: RentRollRow[] = Array.isArray(data.baselineRows) ? data.baselineRows : [];
  const isExpected = /expected/i.test(String(kicker || '')) || /기대수익률|예상/.test(String(title || ''));
  const summarySourceRows: RentRollRow[] = Array.isArray(data.fullTableRowsForSummary)
    ? (data.fullTableRowsForSummary as RentRollRow[]).filter((r) => !/합계|총계|소계|Total/i.test(String(r?.[0] ?? '').trim()))
    : dataRows;
  const colCheckRows: RentRollRow[] = Array.isArray(data.fullTableRowsForColumns)
    ? (data.fullTableRowsForColumns as RentRollRow[]).filter((r) => !/합계|총계|소계|Total/i.test(String(r?.[0] ?? '').trim()))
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
    headers = buildOwnerOccupiedRentRollHeaders(areaUnitInput);
  } else if (isBasicRentRollHeaderRow(rawHeaders)) {
    const proj = projectBasicRentRollColumns(colCheckRows, areaUnitInput);
    visibleColIndices = proj.keep;
    headers = applyBlindAreaColumnHeader(proj.headers, blindAreaHeaderStr);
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
          const unitScopeRows = leasedSumRows.filter(
            (r) => !/비임대|기계실|설비실/.test(r.map((x) => String(x || '')).join(' ')),
          );
          const totalUnits = unitScopeRows.length;
          const unconfirmedCnt = unitScopeRows.filter(
            (r) => classifyLeaseRowTriState(r) === 'unconfirmed',
          ).length;
          const confirmedStatusCnt = Math.max(0, totalUnits - unconfirmedCnt);
          if (unconfirmedCnt > 0) {
            return `확인 ${confirmedStatusCnt}/${totalUnits}호실 (미확인 ${unconfirmedCnt}호실 제외)`;
          }
          const ownerCnt = unitScopeRows.filter((r) =>
            /자가사용/.test(r.map((x) => String(x || '')).join(' ')),
          ).length;
          const vacantCnt = unitScopeRows.filter((r) =>
            /공실/.test(r.map((x) => String(x || '')).join(' ')),
          ).length;
          const rentColOrig = rawHeaders.findIndex((hdr) => /월임대료|월세|임대료/.test(String(hdr || '')));
          const occupiedRowsForCnt = unitScopeRows.filter(
            (r) => !/공실|자가사용/.test(r.map((x) => String(x || '')).join(' ')),
          );
          const confirmedRentCnt = rentColOrig >= 0
            ? occupiedRowsForCnt.filter((r) => {
                const joinedRow = r.map((x) => String(x || '')).join(' ');
                if (/통합\s*포함|통합\s*계약|금액\s*합산|에\s*합산|전세|〃/.test(joinedRow)) {
                  return true;
                }
                const s = String(r?.[rentColOrig] ?? '').trim();
                if (!s || s === '-' || s === '—' || /^(?:미입력|확인\s*중|협의)$/.test(s)) return false;
                return Number.isFinite(Number(s.replace(/,/g, '')));
              }).length
            : occupiedRowsForCnt.length;
          if (ownerCnt > 0) {
            const leasedCnt = Math.max(0, totalUnits - ownerCnt - vacantCnt);
            const parts = [
              leasedCnt > 0 ? `임대 ${leasedCnt}` : '',
              vacantCnt > 0 ? `공실 ${vacantCnt}` : '',
              `자가 ${ownerCnt}`,
            ].filter(Boolean);
            return `${totalUnits}개 호실(${parts.join('·')})`;
          }
          const baseUnitLabel = `${totalUnits || leasedSumRows.length}개 호실`;
          return rentColOrig >= 0 && occupiedRowsForCnt.length > 0 && confirmedRentCnt < occupiedRowsForCnt.length
            ? `${baseUnitLabel} (${confirmedRentCnt}/${occupiedRowsForCnt.length} 확인)`
            : baseUnitLabel;
        }
        if (/(?:본\s*면\s*)?소계/.test(baseLbl) && typeof data.summaryRowDisplayLabel === 'string' && data.summaryRowDisplayLabel.trim() && String(h || '') === '용도') {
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
          if (isArea) {
            return sum.toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            });
          }
          const rounded1 = Math.round(sum * 10) / 10;
          if (Math.abs(rounded1 - Math.round(rounded1)) > 1e-4) {
            return rounded1.toLocaleString('en-US', {
              minimumFractionDigits: 1,
              maximumFractionDigits: 1,
            });
          }
          return Math.round(rounded1).toLocaleString('en-US');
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
    const leasableRows = selectLeasableRentRollRows(leasedSumRows);
    topLeftNote = buildOccupancyCaption({
      leasableRows,
      vacantRows: selectVacantRentRollRows(leasableRows),
      leaseAreaColIdx: leaseColOrig,
      isV25: Boolean(data.isV25),
    });
  }

  const areaUnitLabel = data.areaInputUnit === 'sqm' ? '㎡' : '평';
  const unitCap = resolveRentRollUnitCaption({
    isOwnerOccupiedOnly,
    areaUnit: data.areaInputUnit === 'sqm' ? 'sqm' : 'pyeong',
  });

  const matchBaseline = (row: RentRollRow, idx: number): RentRollRow | undefined => {
    if (!baselineRows.length) return undefined;
    const fl = String(row[0] ?? '').trim();
    const flHead = fl.split(/\s+/)[0] || fl;
    return (
      baselineRows.find((b) => String(b?.[0] ?? '').trim() === fl) ||
      baselineRows.find((b) => String(b?.[0] ?? '').trim().startsWith(`${flHead} `)) ||
      baselineRows[idx]
    );
  };

  const v25Panel = !isOwnerOccupiedOnly && !isExpected
    ? (data.v25IncomePanel as IncomeRentrollPanelVm | undefined)
    : undefined;
  const isV25Compact = Boolean(v25Panel) && dataRows.length >= 6;
  const isDense = !isV25Compact && (dataRows.length > 10 || headers.length >= 10);
  const prominentReconcileHtml = (() => {
    if (!data.isV25 || isOwnerOccupiedOnly || isExpected || data.isBlind || String(data.summaryRowLabel || '') === '본 면 소계') return '';
    if (nonLeasableAreaTotal > 0.05 && leasedAreaTotal > 0.05) {
      const f2h = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const vacRowsSub = leasedSumRows.filter((r) => r.slice(0, 3).some((c) => String(c || '').includes('공실')));
      const vacantAreaSub = leaseColOrig >= 0 ? vacRowsSub.reduce((acc, r) => acc + parseNum(r?.[leaseColOrig]), 0) : 0;
      const activeLeasedSub = leasedAreaTotal - vacantAreaSub;
      if (vacantAreaSub > 0.05 && activeLeasedSub > 0.05) {
        return `<div class="v25-rr-reconcile">면적 대조: 계약 임대 ${f2h(activeLeasedSub)}${areaUnitLabel} + 공실 ${f2h(vacantAreaSub)}${areaUnitLabel} + 비임대 공용·설비 ${f2h(nonLeasableAreaTotal)}${areaUnitLabel} = 총 연면적 ${f2h(leasedAreaTotal + nonLeasableAreaTotal)}${areaUnitLabel}</div>`;
      }
      return `<div class="v25-rr-reconcile">면적 대조: 계약 임대 ${f2h(leasedAreaTotal)}${areaUnitLabel} + 비임대 공용·설비 ${f2h(nonLeasableAreaTotal)}${areaUnitLabel} = 총 연면적 ${f2h(leasedAreaTotal + nonLeasableAreaTotal)}${areaUnitLabel}</div>`;
    }
    const totalGfaHtml = Number(data.grossFloorAreaSqm ?? 0);
    if (nonLeasableAreaTotal <= 0.05 && leasedAreaTotal > 0.05 && areaUnitLabel === '㎡' && totalGfaHtml > leasedAreaTotal + 15) {
      const f2h = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return `<div class="v25-rr-reconcile">면적 대조: 계약 임대 ${f2h(leasedAreaTotal)}㎡ + 미임대·공용·설비(미구분) ${f2h(totalGfaHtml - leasedAreaTotal)}㎡ = 총 연면적 ${f2h(totalGfaHtml)}㎡</div>`;
    }
    return '';
  })();
  const nonLeasableBreakdown = (() => {
    if (isOwnerOccupiedOnly && summarySourceRows.length > 0 && leaseColOrig >= 0) {
      const isBmtHtml = (r: RentRollRow) => /지하|^\s*B\d/i.test(String(r?.[0] ?? ''));
      const gA = summarySourceRows.filter((r) => !isBmtHtml(r)).reduce((a, r) => a + parseNum(r?.[leaseColOrig]), 0);
      const bA = summarySourceRows.filter((r) => isBmtHtml(r)).reduce((a, r) => a + parseNum(r?.[leaseColOrig]), 0);
      if (gA > 0 && bA > 0) {
        const f2h = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        return `※ 지상층 사용면적 ${f2h(gA)}${areaUnitLabel} + 지하층(주차·회의·기계실) ${f2h(bA)}${areaUnitLabel} = 총 연면적 ${f2h(gA + bA)}${areaUnitLabel}`;
      }
      return '';
    }
    return '';
  })();
  const rawFactsNote = String(data.rentrollFactsNote || '').trim();
  const filteredFactsNote = filterRentrollFactsNote(rawFactsNote, v25Panel);
  const unconfirmedAreaBasisNote = (() => {
    const scope = leasedSumRows.filter(
      (r) => !/비임대|기계실|설비실/.test(r.map((x) => String(x || '')).join(' ')),
    );
    const unconfCnt = scope.filter((r) => classifyLeaseRowTriState(r) === 'unconfirmed').length;
    if (unconfCnt <= 0) return '';
    const confCnt = Math.max(0, scope.length - unconfCnt);
    return `면적 합계는 전체 ${scope.length}호실 기준 · 보증금/월임대료 합계는 확인 ${confCnt}호실 기준`;
  })();
  const mergedFactsNote = [filteredFactsNote, nonLeasableBreakdown, unconfirmedAreaBasisNote]
    .filter(Boolean)
    .join(' · ');

  const v25PanelHtml = v25Panel
    ? `<div class="v25-rr-panel${isV25Compact ? ' compact' : dataRows.length <= 4 ? ' sparse' : ''}">
        <div class="v25-rr-left">
          <div class="v25-rr-kicker">${v25Panel.mode === 'verification' ? '임차 안정성 요약' : '임차 안정성 요약 · 월 임대료 집중도'}</div>
          <div class="v25-rr-headline">${esc(v25Panel.concentrationHeadline)}</div>
          <div class="v25-rr-detail">${esc(v25Panel.concentrationDetail)}</div>
          ${v25Panel.tenureLine ? `<div class="v25-rr-meta">${esc(v25Panel.tenureLine)}</div>` : ''}
          ${v25Panel.recentActivityLine ? `<div class="v25-rr-meta">${esc(v25Panel.recentActivityLine)}</div>` : ''}
        </div>
        <div class="v25-rr-right">
          <div class="v25-rr-chart-title">${esc(v25Panel.chartTitle)}</div>
          ${
            v25Panel.mode === 'verification' || v25Panel.bars.length === 0
              ? `<ul class="v25-rr-checks">${v25Panel.verificationChecklist.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>`
              : `<div class="v25-rr-bars">
                  ${v25Panel.bars
                    .slice(0, 4)
                    .map(
                      (b) => `<div class="v25-rr-bar-row">
                        <span class="v25-rr-lbl${b.isUnknown ? ' unknown' : ''}">${esc(b.label)}</span>
                        <div class="v25-rr-track"><div class="v25-rr-fill${b.isUnknown ? ' unknown' : ''}" style="width:${Math.min(100, Math.max(2, b.pct)).toFixed(1)}%"></div></div>
                        <span class="v25-rr-pct">${b.pct.toFixed(1)}% (${b.count}건)</span>
                      </div>`,
                    )
                    .join('')}
                </div>`
          }
          ${v25Panel.switchReasonNote ? `<div class="v25-rr-switch-note">※ ${esc(v25Panel.switchReasonNote)}</div>` : ''}
        </div>
      </div>`
    : '';

  const cleanRentRollTitle =
    String(title || '층별 임대차 현황')
      .replace(/\s*\(\s*렌트롤\s*\)\s*/g, '')
      .trim() || '층별 임대차 현황';

  return renderSlideChrome(
    slideNum,
    kicker || 'RENT ROLL',
    cleanRentRollTitle,
    docno,
    `<div class="rr-meta-bar">
      <span class="rr-note">${esc(topLeftNote)}</span>
      <span class="rr-unit">${esc(unitCap)}</span>
    </div>
    <table class="rr-table ${isV25Compact ? 'v25-compact' : isDense ? 'dense' : ''}">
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
    ${prominentReconcileHtml}
    ${v25PanelHtml}
    ${
      !v25PanelHtml && !isOwnerOccupiedOnly && dataRows.length > 0 && dataRows.length <= 7 && leasedSumRows.length > 0
        ? (() => {
            const depIdx = rawHeaders.findIndex((hdr) => /보증금/.test(String(hdr || '')));
            const rentIdx = rawHeaders.findIndex((hdr) => /월임대료|월세|임대료/.test(String(hdr || '')));
            const depSum = depIdx >= 0 ? leasedSumRows.reduce((acc, r) => acc + parseNum(r?.[depIdx]), 0) : 0;
            const rentSum = rentIdx >= 0 ? leasedSumRows.reduce((acc, r) => acc + parseNum(r?.[rentIdx]), 0) : 0;
            const fmtManwon = (v: number) => {
              if (v <= 0) return '-';
              const rounded = Math.round(v);
              if (rounded < 10_000) return `${rounded.toLocaleString('ko-KR')}만 원`;
              const wholeEok = Math.floor(rounded / 10_000);
              const remMan = rounded % 10_000;
              return remMan > 0
                ? `${wholeEok.toLocaleString('ko-KR')}억 ${remMan.toLocaleString('ko-KR')}만 원`
                : `${wholeEok.toLocaleString('ko-KR')}억 원`;
            };
            const mergedCnt = leasedSumRows.filter((r) => r.some((c) => /통합\s*포함|금액\s*합산|〃/.test(String(c || '')))).length;
            const activeCnt = leasedSumRows.filter((r) => !r.slice(0, 3).some((c) => /공실|자가사용/.test(String(c || '')))).length;
            const sumRoomLabel = String(sumRow[1] ?? '').trim();
            const roomStatusText =
              mergedCnt > 0 && activeCnt > mergedCnt
                ? `${activeCnt}개 호실 · ${activeCnt - mergedCnt}계약`
                : /호실/.test(sumRoomLabel)
                  ? sumRoomLabel
                  : `${activeCnt}개 호실`;
            return `<div class="rr-compact-summary" style="margin-top:12px;display:grid;grid-template-columns:repeat(3,1fr);gap:10px;">
              <div style="background:var(--tint);border:1px solid var(--line);border-top:3px solid var(--brass);border-radius:6px;padding:10px 14px;">
                <div style="font-size:11px;font-weight:800;color:var(--mute);">보증금 합계</div>
                <div style="font-family:var(--font-num);font-size:16px;font-weight:900;color:var(--ink);margin-top:2px;">${esc(fmtManwon(depSum))}</div>
              </div>
              <div style="background:var(--tint);border:1px solid var(--line);border-top:3px solid var(--brass);border-radius:6px;padding:10px 14px;">
                <div style="font-size:11px;font-weight:800;color:var(--mute);">월 임대료 합계</div>
                <div style="font-family:var(--font-num);font-size:16px;font-weight:900;color:var(--ink);margin-top:2px;">${esc(fmtManwon(rentSum))}</div>
              </div>
              <div style="background:var(--tint);border:1px solid var(--line);border-top:3px solid var(--ink);border-radius:6px;padding:10px 14px;">
                <div style="font-size:11px;font-weight:800;color:var(--mute);">확인 호실 현황</div>
                <div style="font-family:var(--font-num);font-size:16px;font-weight:900;color:var(--ink);margin-top:2px;">${esc(roomStatusText)}</div>
              </div>
            </div>`;
          })()
        : ''
    }
    ${
      isOwnerOccupiedOnly
        ? `<div style="margin-top:8px;background:var(--tint);border:1px solid var(--line);border-top:3px solid var(--brass);border-radius:4px;padding:12px 15px;">
            <div style="font-size:12.5px;font-weight:900;color:var(--ink);margin-bottom:7px;">사옥 입주 실사 확인 항목 (층별 · 설비 제원)</div>
            <table class="kv-clean compact">
              <tbody>
                <tr><th style="width:185px;">층별 전용·공용 면적</th><td>건축물대장 층별 현황 대조 (실사 시 세부 면적표 제공)</td></tr>
                <tr><th style="width:185px;">기준층 천장고 · 바닥하중</th><td>현장 실사 및 준공도면 열람 확인${data?.isBlind ? ' (NDA 체결 후 제공)' : ''}</td></tr>
                <tr><th style="width:185px;">수전 용량 · 냉난방 방식</th><td>설비 점검 이력 및 EHP/중앙공조 운전 현황 실사 확인</td></tr>
                <tr><th style="width:185px;">승강기 · 주차 입출고 동선</th><td>${esc(typeof data.ownerSpecSummary === 'string' && data.ownerSpecSummary.trim() ? data.ownerSpecSummary.trim() : '실사용 동선 및 기계식·자주식 주차 제원 현장 확인')}</td></tr>
              </tbody>
            </table>
          </div>`
        : ''
    }
    ${
      !isOwnerOccupiedOnly &&
      Array.isArray(data.leaseConditionCards) &&
      data.leaseConditionCards.length > 0
        ? `<div class="rr-lease-cond-cards" style="margin-top:8px;display:grid;grid-template-columns:repeat(${Math.min(2, data.leaseConditionCards.length)},1fr);gap:8px;">
            ${(data.leaseConditionCards as Array<{ title?: string; body?: string }>)
              .slice(0, 2)
              .map(
                (card) => `<div style="background:var(--tint);border:1px solid var(--line);border-left:4px solid var(--brass);border-radius:5px;padding:7px 11px;">
                  <div style="font-size:11px;font-weight:900;color:var(--ink);margin-bottom:2px;">${esc(String(card?.title ?? ''))}</div>
                  <div style="font-size:10.5px;line-height:1.4;color:var(--body);">${esc(String(card?.body ?? ''))}</div>
                </div>`,
              )
              .join('')}
          </div>`
        : ''
    }
    ${mergedFactsNote ? `<div class="src-note rr-src-note">${esc(mergedFactsNote)}</div>` : ''}`,
    { watermarkText: wm },
  );
}
