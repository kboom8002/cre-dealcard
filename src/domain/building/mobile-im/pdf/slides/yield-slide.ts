import { computeLandPriceRateStats, getRegionalLandPriceRateSeries } from '@/lib/external/rone-api';
import { SQM_RATIO, formatPyeong, sqmToPyeong } from '@/lib/utils/area-conversion';
import { buildYieldSharedLabels } from '../../viewmodel';
import { computeDisplayedLandPriceMetrics, fmtSignedPct } from '../../land-price-metrics';
import type { VacancySplitVm } from '../../viewmodel/posture-v25/vacancy-split-vm';
import type { HqCostCompareVm } from '../../viewmodel/posture-v25/hq-cost-compare-vm';
import { esc, renderSlideChrome } from './vector-shared';
import { formatManwonKoConstitution } from '@/domain/editorial/cre-editorial-lexicon-ssot';

export function renderRoneSvgChart(
  points: Array<{ year: number | string; ratePct?: number; changeRatePct?: number; value?: number }>,
  regionName: string,
  stats: { geometricMeanPct: number; cumulativePct: number },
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
      <span>최근 5년 연평균 <strong>${fmtSignedPct(stats.geometricMeanPct, 2)}</strong> (누적 ${fmtSignedPct(stats.cumulativePct, 1)})</span>
      <span class="src">※ 출처: 한국부동산원 전국지가변동률조사</span>
    </div>
  </div>`;
}

export function renderLandPriceHistorySvgChart(
  points: Array<{ year: number | string; pricePerSqm?: number }>,
  _cagrPct: number,
  isBlind = false,
  priceSource?: string,
  isV25 = false,
): string {
  const sliced = points.slice(-10);
  const isDense = sliced.length > 6;
  const firstRaw = Number(sliced[0]?.pricePerSqm ?? 0) || 0;
  const pts = sliced.map((p) => {
    const rawSqm = Number(p.pricePerSqm ?? 0) || 0;
    const manPerSqm = Math.round(rawSqm / 10_000);
    const idxVal = isBlind && firstRaw > 0 ? (rawSqm / firstRaw) * 100 : manPerSqm;
    return {
      year: String(p.year),
      value: idxVal,
      label:
        isBlind && firstRaw > 0
          ? idxVal.toFixed(1)
          : isV25 || isDense
            ? manPerSqm.toLocaleString('ko-KR')
            : `${manPerSqm.toLocaleString('ko-KR')}만`,
    };
  });
  if (pts.length === 0) return '';

  const maxVal = Math.max(100, ...pts.map((p) => p.value));
  const svgW = 540;
  const svgH = 252;
  const baseLineY = 216;
  const maxBarH = 162;
  const slotW = svgW / pts.length;
  const barW = Math.min(54, slotW * (isDense ? 0.56 : 0.48));
  const fontSize = isDense ? '10.5' : '12.5';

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
        <text x="${(slotX + slotW / 2).toFixed(1)}" y="${(barY - 11).toFixed(1)}" text-anchor="middle" font-size="${fontSize}" font-weight="800" fill="${valColor}">${esc(pt.label)}</text>
        <text x="${(slotX + slotW / 2).toFixed(1)}" y="${(baseLineY + 22).toFixed(1)}" text-anchor="middle" font-size="${fontSize}" font-weight="${isLast ? '800' : '600'}" fill="${isLast ? 'var(--ink)' : 'var(--mute)'}">${esc(pt.year)}</text>
      `;
    })
    .join('');

  const firstYr = String(pts[0].year || '2022');
  const lastYr = String(pts[pts.length - 1].year || '2026');
  const yrSpan = Math.max(1, (Number(lastYr) - Number(firstYr)) || (pts.length - 1));
  const chartHeading = isBlind
    ? `개별공시지가 지수 추이 (${firstYr}=100, ${firstYr}~${lastYr}년)`
    : `개별공시지가 추이 (${firstYr}~${lastYr}, 만 원/㎡)`;

  const isOfficialLph = priceSource === 'vworld_official' || priceSource === 'data_go_kr_official';
  const isSyntheticLph = priceSource === 'synthetic_sample';
  const lphSourceLine = isOfficialLph
    ? '※ 출처: 국토교통부 개별공시지가 (PNU 실측)'
    : isSyntheticLph
      ? '※ 출처: 가상 시뮬레이션 공시지가 추이 예시 (실측 시 PNU 조회)'
      : '※ 출처: 국토교통부 공표 개별공시지가 기준 (참고 자료)';

  return `<div class="rone-chart-card">
    <div class="rone-chart-title">${esc(chartHeading)}</div>
    <svg viewBox="0 16 ${svgW} ${svgH - 22}" width="100%" height="226" style="display:block;overflow:visible;">
      <line x1="8" y1="${baseLineY}" x2="${svgW - 8}" y2="${baseLineY}" stroke="var(--line)" stroke-width="1.5" />
      ${barsSvg}
    </svg>
    <div class="rone-chart-meta" style="justify-content:${isV25 ? 'flex-start' : 'flex-end'};">
      <span class="src">${lphSourceLine}</span>
    </div>
  </div>`;
}

export function renderYieldSlide(
  slideNum: number,
  kicker: string,
  title: string,
  data: any,
  docno: string,
  wm?: string,
): string {
  const v25VacSplit = data?.v25VacancySplit as VacancySplitVm | undefined;
  if (v25VacSplit) {
    const renderCard = (c: VacancySplitVm['leftCard'], isRight: boolean) => `<div class="v25-split-card${isRight ? ' accent' : ''}">
      <div class="v25-sc-title">${esc(c.title)}</div>
      <div class="v25-sc-lbl">${esc(c.heroLabel)}</div>
      <div class="v25-sc-val${c.mode === 'numeric' ? ' accent' : ''}">${esc(c.heroValue)}</div>
      <table class="v25-sc-table">
        <tbody>
          ${c.rows.slice(0, 4).map((r) => `<tr><th>${esc(r.label)}</th><td>${esc(r.value)}</td></tr>`).join('')}
        </tbody>
      </table>
      <div class="v25-sc-foot">${esc(c.footnote)}</div>
    </div>`;

    return renderSlideChrome(
      slideNum,
      kicker || 'YIELD & VACANCY',
      title || '공실 현황 및 전환 조건',
      docno,
      `<div class="v25-vac-split">
        <div class="v25-vac-banner">
          <div class="v25-hq-headline">${esc(v25VacSplit.bannerHeadline)}</div>
          <div class="v25-hq-subline">${esc(v25VacSplit.bannerDetail)}</div>
        </div>
        <div class="v25-split-grid">
          ${renderCard(v25VacSplit.leftCard, false)}
          ${renderCard(v25VacSplit.rightCard, true)}
        </div>
        <div class="v25-legal-line">${esc(v25VacSplit.legalNotice)}</div>
      </div>`,
      { watermarkText: wm },
    );
  }

  const v25HqCompare = data?.v25HqCostCompare as HqCostCompareVm | undefined;
  if (v25HqCompare) {
    const checks = Array.isArray(v25HqCompare.checklistItems) ? v25HqCompare.checklistItems.slice(0, 4) : [];
    const checklistHtml =
      checks.length > 0
        ? `<div class="v25-cmp-check-sec">
            <div class="v25-cmp-check-head">매입 · 임차 비용 대조 실사 확인 항목 (조건 확정 시 재산정)</div>
            <div class="v25-cmp-check-grid">
              ${checks
                .map(
                  (c) => `<div class="v25-cmp-check-card">
                    <span>${esc(c.label)}</span>
                    <p>${esc(c.value)}</p>
                  </div>`,
                )
                .join('')}
            </div>
          </div>`
        : '';

    return renderSlideChrome(
      slideNum,
      kicker || 'HQ COST COMPARE',
      title || '사옥 매입·임차 비용 비교',
      docno,
      `<div class="v25-hq-compare">
        <div class="v25-vac-banner">
          <div class="v25-hq-headline">${esc(v25HqCompare.scopeLabel)}</div>
        </div>
        <div class="v25-split-grid compact">
          <div class="v25-split-card">
            <div class="v25-sc-title">${esc(v25HqCompare.leaseCard.title)}</div>
            <div class="v25-sc-val">${esc(v25HqCompare.leaseCard.annualRentLabel)}</div>
            <div class="v25-cmp-sub">${esc(v25HqCompare.leaseCard.monthlyRentLabel)}</div>
            <div class="v25-cmp-note">${esc(v25HqCompare.leaseCard.basisLine)}</div>
            <div class="v25-sc-foot">${esc(v25HqCompare.leaseCard.sourceLine)}</div>
          </div>
          <div class="v25-split-card accent">
            <div class="v25-sc-title">${esc(v25HqCompare.ownershipCard.title)}</div>
            <div class="v25-sc-val${v25HqCompare.ownershipCard.mode === 'numeric' ? ' accent' : ''}">${esc(v25HqCompare.ownershipCard.annualCostLabel)}</div>
            <div class="v25-cmp-sub">${esc(v25HqCompare.ownershipCard.askingPriceLabel)} · ${esc(v25HqCompare.ownershipCard.diffLine)}</div>
            <div class="v25-cmp-note">${esc(v25HqCompare.ownershipCard.noteLine)}</div>
          </div>
        </div>
        ${checklistHtml}
        <div class="v25-legal-line">${esc(v25HqCompare.legalNotice)}</div>
      </div>`,
      { watermarkText: wm },
    );
  }

  const annualRent = Number(data.annualRent ?? 0) || 0;
  const totalDeposit = Number(data.totalDeposit ?? 0) || 0;
  const askingPrice = Number(data.askingPrice ?? 0) || 0;
  const capAsIs = Number(data.capRateAsIs ?? data.yieldSet?.grossYieldNetOfDeposit ?? 0) || 0;
  const capStab = Number(data.capRateStabilized ?? data.yieldSet?.stabilized?.value ?? 0) || 0;
  const yieldSet = data.yieldSet;
  const expAnnualKrw = Number(
    yieldSet?.brokerPlan?.newAnnualRentKrw ??
      yieldSet?.stabilized?.annualRentKrw ??
      (yieldSet?.stabilized?.addedRentKrw ? annualRent + Number(yieldSet.stabilized.addedRentKrw) : 0),
  );
  const expDepKrw = Number(
    yieldSet?.brokerPlan?.newDepositKrw ??
      yieldSet?.stabilized?.depositKrw ??
      (yieldSet?.stabilized?.addedDepositKrw ? totalDeposit + Number(yieldSet.stabilized.addedDepositKrw) : 0),
  );
  const landSqm = Number(data.landAreaSqm ?? 0) || 0;
  const gfaSqm = Number(data.grossFloorAreaSqm ?? 0) || 0;

  const isV25Yield = Boolean(data?.isV25);
  const netInvestLabel = isV25Yield
    ? '보증금 승계 후 실투입액 (매매가−보증금)'
    : '보증금 차감 매입가 (매매가−보증금)';
  const fmtEok = (krw: number) => {
    if (krw <= 0) return '0원';
    const man = Math.round(krw / 10_000);
    if (man < 10_000) {
      return `${man.toLocaleString('ko-KR')}만 원`;
    }
    const wholeEok = Math.floor(man / 10_000);
    const remMan = man % 10_000;
    return remMan > 0
      ? `${wholeEok.toLocaleString('ko-KR')}억 ${remMan.toLocaleString('ko-KR')}만 원`
      : `${wholeEok.toLocaleString('ko-KR')}억 원`;
  };
  const fmtPerPyeongMan = (manPerPy: number) => {
    if (manPerPy <= 0) return '-';
    const rounded = Math.round(manPerPy);
    if (rounded < 10_000) return `${rounded.toLocaleString('ko-KR')}만 원/평`;
    const wholeEok = Math.floor(rounded / 10_000);
    const remMan = rounded % 10_000;
    return remMan > 0
      ? `${wholeEok.toLocaleString('ko-KR')}억 ${remMan.toLocaleString('ko-KR')}만 원/평`
      : `${wholeEok.toLocaleString('ko-KR')}억 원/평`;
  };

  const netAsIs = askingPrice - totalDeposit;
  const netExp = askingPrice - (expDepKrw > 0 ? expDepKrw : totalDeposit);
  const deltaPct = capStab > 0 && capAsIs > 0 ? capStab - capAsIs : 0;

  const gfaPy = gfaSqm > 0 ? Math.round((gfaSqm / SQM_RATIO) * 100) / 100 : 0;
  const landPy = landSqm > 0 ? Math.round((landSqm / SQM_RATIO) * 100) / 100 : 0;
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

  const lphMetrics = computeDisplayedLandPriceMetrics(data.landPriceHistory, { maxYears: 10 });
  const lphPts = lphMetrics.displayedPoints;
  const hasLphData = lphPts.length >= 2;
  const lphCagrPct = Number(lphMetrics.fullSpanCagrPct ?? 0);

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
  const isAskingPriceMissing = askingPrice <= 0;
  const hasUnconfirmedRent = Boolean(data.hasUnconfirmedRent) && Number(data.missingRentCount ?? 0) > 0;
  const missingRentCount = Number(data.missingRentCount ?? 0) || 0;
  const confirmedAnnualRentKrw = Number(data.confirmedAnnualRentKrw ?? 0) || 0;
  const annualRentDisplay = hasUnconfirmedRent
    ? confirmedAnnualRentKrw > 0
      ? `${fmtEok(confirmedAnnualRentKrw)} (미입력 ${missingRentCount}건 제외)`
      : '임대료 미입력'
    : expAnnualKrw > 0 && expAnnualKrw !== annualRent
      ? `${fmtEok(annualRent)} → ${fmtEok(expAnnualKrw)}`
      : fmtEok(annualRent);
  const askingPriceDisplay = isAskingPriceMissing ? '협의(미정)' : fmtEok(askingPrice);
  const netInvestDisplay = isAskingPriceMissing
    ? '매매가 확인 후 산출'
    : expDepKrw > 0 && netExp !== netAsIs
      ? `${fmtEok(netAsIs)} → ${fmtEok(netExp)}`
      : fmtEok(netAsIs);
  const leftRows: Array<[string, string]> = isAllVacantNoDeposit
    ? [
        ['연간 임대수입', hasUnconfirmedRent ? annualRentDisplay : '0원'],
        ['승계 보증금', totalDeposit > 0 ? fmtEok(totalDeposit) : '0원'],
        ['매매 희망가', askingPriceDisplay],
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
            : expAnnualKrw > 0 && expAnnualKrw !== annualRent && !hasUnconfirmedRent
              ? '연간 임대수입(현행→기대)'
              : '연간 임대수입',
          annualRentDisplay,
        ],
        [
          hasUnconfirmedFloors
            ? `확인된 ${confirmedFloorCount}개 층 보증금`
            : expDepKrw > 0 && expDepKrw !== totalDeposit
              ? '임대보증금(현행→기대)'
              : '승계 보증금',
          expDepKrw > 0 && expDepKrw !== totalDeposit ? `${fmtEok(totalDeposit)} → ${fmtEok(expDepKrw)}` : fmtEok(totalDeposit),
        ],
        ['매매 희망가', askingPriceDisplay],
        ...(!isAskingPriceMissing && askingPrice > 0
          ? (() => {
              const loan60Req = Math.round(askingPrice * 0.4);
              const eqAfterDep = totalDeposit > 0 ? Math.max(0, loan60Req - totalDeposit) : 0;
              return [[
                '대출 60% 가정 시 필요 자금 (부대비용 별도)',
                eqAfterDep > 0
                  ? `${fmtEok(loan60Req)} (보증금 승계 시 ${fmtEok(eqAfterDep)})`
                  : fmtEok(loan60Req),
              ] as [string, string]];
            })()
          : []),
        [
          netInvestLabel,
          netInvestDisplay,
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
    ? rawAssumption.replace(/보증금 승계 가정\.?/g, '전체 미임대 · 신규 임대 구성 기준').replace(/전\s*층\s*공실\s*상태/g, '전체 미임대 상태')
    : rawAssumption;
  const grossYieldOnAskPct =
    askingPrice > 0 && annualRent > 0 ? ((annualRent / askingPrice) * 100).toFixed(2) : '0.00';
  const primaryYieldLbl = isAskingPriceMissing
    ? '현행 임대수익률 (매매가 미정)'
    : hasUnconfirmedRent
      ? '현행 임대수익률 (미입력 호실 포함)'
      : isZeroIncome
        ? '현행 임대수익률 (전 층 공실)'
        : hasUnconfirmedFloors
          ? '현행 임대수익률 (일부 층 임대차 실사 확인 전)'
          : isInstitutionalPrimeOffice
            ? '매매가 대비 임대수익률 (임대료 기준 · 운영비 차감 전)'
            : capAsIs > 0
              ? '실투자 수익률'
              : '기대수익률 (임대 전환 가정)';
  const isGenuineVacantHtml =
    isAllVacantNoDeposit &&
    askingPrice > 0 &&
    (vacantCountHtml > 0 || Number(data.vacancyPct ?? 0) >= 100);
  const primaryYieldVal = isAskingPriceMissing
    ? '매매가 미정'
    : hasUnconfirmedRent
      ? '확인 후 산출'
      : isGenuineVacantHtml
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
                  <span>총수익률</span>
                  <b>${askingPrice > 0 && annualRent > 0 ? `연 ${((annualRent / askingPrice) * 100).toFixed(2)}%` : '-'}</b>
                  <small>보증금 미차감 · 운영비 차감 전</small>
                </div>`
          }
          ${
            gfaPerPyMan > 0
              ? `<div class="yld-sub-box">
                  <span>연면적 평당 매매가</span>
                  <b>${blindGfaDispHtml || (gfaPerPyMan > 0 ? `${formatManwonKoConstitution(gfaPerPyMan)}/평` : '-')}</b>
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

  const rawRentFreePctHtml = Number(data.rentFreeEffectiveYieldPct ?? 0);
  const hasRentFreeYieldHtml =
    !isAskingPriceMissing &&
    !hasUnconfirmedRent &&
    !isZeroIncome &&
    !hasUnconfirmedFloors &&
    !isInstitutionalPrimeOffice &&
    Number.isFinite(rawRentFreePctHtml) &&
    rawRentFreePctHtml > 0 &&
    capAsIs > 0 &&
    Math.abs(rawRentFreePctHtml - capAsIs) >= 0.01;
  const hasSubYieldKpi =
    hasUnconfirmedFloors || isInstitutionalPrimeOffice || (capStab > 0 && capAsIs > 0);
  const denomNoteHtml =
    typeof data.yieldDenominatorNote === 'string' && data.yieldDenominatorNote.trim()
      ? ` · ${data.yieldDenominatorNote.trim()}`
      : '';
  const heroCostSubHtml = !hasSubYieldKpi
    ? isGenuineVacantHtml
      ? '현행 임대수입 없음 · 승계 보증금 0원'
      : `운영비·제세공과금·금융비용 차감 전 (보증금 승계 기준)${denomNoteHtml}`
    : '';
  const rfYieldLblHtml = String(data.rentFreeYieldLabel || '렌트프리 반영 시');
  const rawSteadyPctHtml = Number(data.rentFreeSteadyStateYieldPct ?? 0);
  const hasSteadyPctHtml =
    hasRentFreeYieldHtml &&
    Number.isFinite(rawSteadyPctHtml) &&
    rawSteadyPctHtml > 0 &&
    Math.abs(rawSteadyPctHtml - rawRentFreePctHtml) >= 0.01;
  const rentFreeHeroRowHtml = hasRentFreeYieldHtml
    ? `<div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid #334155;margin-top:8px;padding-top:7px;gap:8px;">
        <span style="color:#FDE68A;font-size:${hasSteadyPctHtml ? '11.5px' : '12.5px'};font-weight:700;">${esc(rfYieldLblHtml)}${hasSteadyPctHtml ? ` · 2년차부터 ${rawSteadyPctHtml.toFixed(2)}%` : ''}</span>
        <span style="color:#F8FAFC;font-size:21px;font-weight:800;font-variant-numeric:tabular-nums;white-space:nowrap;">${rawRentFreePctHtml.toFixed(2)}%</span>
      </div>`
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
      ${rentFreeHeroRowHtml}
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
          <div style="font-size:11px;color:var(--mute);font-weight:700;">${esc(data.facilitySummaryLabel || (expAnnualKrw > annualRent ? '공실 해소 시 월 증분' : '총수익률'))}</div>
          <div style="font-size:13.5px;font-weight:900;color:var(--brassInk);margin-top:2px;">${esc(data.facilitySummaryValue || (expAnnualKrw > annualRent ? `+월 ${(monthlyExpMan - monthlyAsIsMan).toLocaleString('ko-KR')}만 원 (+${deltaPct.toFixed(2)}%p)` : `연 ${grossYieldOnAskPct}% (미차감)`))}</div>
        </div>
        <div style="background:var(--tint);border:1px solid var(--line);border-radius:6px;padding:8px 11px;">
          <div style="font-size:11px;color:var(--mute);font-weight:700;">승계 보증금</div>
          <div style="font-size:13.5px;font-weight:900;color:var(--ink);margin-top:2px;">${totalDeposit > 0 ? fmtEok(totalDeposit) : '0원 (승계 없음)'}</div>
        </div>
        <div style="background:var(--tint);border:1px solid var(--line);border-radius:6px;padding:8px 11px;">
          <div style="font-size:11px;color:var(--mute);font-weight:700;">보증금 차감 매입가</div>
          <div style="font-size:13.5px;font-weight:900;color:var(--ink);margin-top:2px;">${fmtEok(netAsIs)}</div>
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

  const yieldLabels = buildYieldSharedLabels({
    hasRoneSeries: hasRoneData,
    isFullyVacant: isAllVacantNoDeposit,
    isSyntheticSample: Boolean(data.isSyntheticSample) || data.landPriceHistory?.source === 'synthetic_sample',
  });
  const netLandPerPyMan = landPy > 0 && netAsIs > 0 ? Math.round(netAsIs / 10_000 / landPy) : landPerPyMan;
  const kpiBoxesHtml = `<div class="yld-land-kpis">
      <div class="yl-box neutral">
        <span>${esc(yieldLabels.askingLandUnitLabel)}</span>
        <b>${blindLandDispHtml || (landPerPyMan > 0 ? fmtPerPyeongMan(landPerPyMan) : '-')}</b>
      </div>
      <div class="yl-box${hasRoneData || hasLphData ? ' warm' : ''}">
        <span>${isInstitutionalPrimeOffice ? '연면적 평당 매매가' : hasRoneData ? `${esc(roneSeries?.regionName || '권역')} 5년 연평균 지가변동` : hasLphData ? esc(lphMetrics.kpiLabel) : '연면적 평당 매매가'}</span>
        <b>${
          isInstitutionalPrimeOffice
            ? gfaPerPyMan > 0
              ? `${gfaPerPyMan.toLocaleString('ko-KR')}만 원/평`
              : '-'
            : hasRoneData
              ? fmtSignedPct(roneStats.geometricMeanPct, 2)
              : hasLphData
                ? esc(lphMetrics.kpiValue)
                : gfaPerPyMan > 0
                  ? `${gfaPerPyMan.toLocaleString('ko-KR')}만 원/평`
                  : '-'
        }</b>
      </div>
    </div>`;

  const rightHeaderTitle = hasRoneData
    ? `${roneSeries?.regionName || '권역'} 지가동향 및 토지 평당 매매가`
    : lphMetrics.panelHeaderTitle;
  const rightBadgeText = yieldLabels.rightBadgeText;

  const useUnifiedRightCard = !isInstitutionalPrimeOffice && (hasRoneData || hasLphData);
  const netLandDisp = netLandPerPyMan > 0 ? fmtPerPyeongMan(netLandPerPyMan) : '-';

  const askEokBandHtml = askingPrice > 0 ? fmtEok(askingPrice).replace(/\s*원$/, '') : '-';
  const depEokBandHtml = totalDeposit > 0 ? fmtEok(totalDeposit).replace(/\s*원$/, '') : '0원';
  const netEokBandHtml = netAsIs > 0 ? fmtEok(netAsIs) : '-';

  const bottomBandHtml =
    useUnifiedRightCard || isAllVacantNoDeposit
      ? `<div class="yld-bottom-band">
          <div class="ybb-col">
            <div class="ybb-lbl">${esc(yieldLabels.bottomLeftTitle)}</div>
            <div class="ybb-val">${
              isAllVacantNoDeposit
                ? '전체 미임대 (신규 임대 구성 대상)'
                : deltaPct > 0.01
                  ? `전환 후 수익률 +${deltaPct.toFixed(2)}%p 개선 (${capAsIs.toFixed(2)}% → ${capStab.toFixed(2)}%)`
                  : hasUnconfirmedRent
                    ? confirmedAnnualRentKrw > 0
                      ? `확인 월 임대료 ${Math.round(confirmedAnnualRentKrw / 12 / 10_000).toLocaleString('ko-KR')}만 원 (미입력 ${missingRentCount}건 제외)`
                      : '상세 임대료 실사 확인 후 산출'
                    : `월 임대료 합계 ${monthlyAsIsMan.toLocaleString('ko-KR')}만 원 (임대차 명부 기준)`
            }</div>
            <div class="ybb-sub">${
              isAllVacantNoDeposit
                ? esc(yieldLabels.vacantCashSub)
                : !(deltaPct > 0.01) && !data.stabilizedAssumption && annualRent > 0 && netAsIs > 0 && capAsIs > 0
                  ? `연 ${(() => { const m = Math.round(annualRent / 10_000); if (m >= 10_000) { const e = Math.floor(m / 10_000); const r = m % 10_000; return r > 0 ? `${e.toLocaleString('ko-KR')}억 ${r.toLocaleString('ko-KR')}만 원` : `${e.toLocaleString('ko-KR')}억 원`; } return `${m.toLocaleString('ko-KR')}만 원`; })()} ÷ ${isV25Yield ? '실투입액' : '보증금 차감 매입가'} ${(() => { const m = Math.round(netAsIs / 10_000); if (m >= 10_000) { const e = Math.floor(m / 10_000); const r = m % 10_000; return r > 0 ? `${e.toLocaleString('ko-KR')}억 ${r.toLocaleString('ko-KR')}만 원` : `${e.toLocaleString('ko-KR')}억 원`; } return `${m.toLocaleString('ko-KR')}만 원`; })()} = ${capAsIs.toFixed(2)}% (운영비·제세 차감 전)`
                  : esc(cleanAssumption)
            }</div>
          </div>
          <div class="ybb-col">
            <div class="ybb-lbl">${esc(yieldLabels.bottomRightTitle)}</div>
            <div class="ybb-val">${
              isAllVacantNoDeposit
                ? esc(yieldLabels.vacantFallbackHeadline)
                : isAskingPriceMissing
                  ? `매매 희망가 협의(미정) · 승계 보증금 ${depEokBandHtml} 원`
                  : hasRoneData
                    ? `승계 보증금 ${totalDeposit > 0 ? fmtEok(totalDeposit) : '0원'} · 보증금 차감 매입가 ${netEokBandHtml}`
                    : `초기 지급액 ${netEokBandHtml} (매매가 ${askEokBandHtml} − 보증금 ${depEokBandHtml})`
            }</div>
            <div class="ybb-sub">${
              isAllVacantNoDeposit
                ? (askingPrice > 0
                    ? `보증금 0원 기준 매매가 ${askEokBandHtml} 원 투입 · 기대 임대료 별도 산정`
                    : '보증금 0원 기준 매매가 전액 투입 · 기대 임대료 별도 산정')
                : hasRoneData
                  ? (() => {
                      const posCnt = ronePts.filter((p: any) => Number(p.ratePct ?? p.value ?? 0) > 0).length;
                      const trendLbl = posCnt === ronePts.length
                        ? `${ronePts.length}년 연속 지가 상승 권역`
                        : `최근 ${ronePts.length}년 중 ${posCnt}개년 지가 상승 권역`;
                      const expCnt = Number(data.expiredLeaseCount ?? 0);
                      const expTxt = expCnt > 0 ? ` · 만기 경과 ${expCnt}건 갱신 확인 필요` : '';
                      return data.isBlind
                        ? `${trendLbl} · 정밀 단가는 NDA 체결 후 안내${expTxt}`
                        : `${netLandPerPyMan > 0 ? `보증금 차감 토지 ${netLandDisp} · ` : ''}${trendLbl}${expTxt || ' · 임대차 명부 기준'}`;
                    })()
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
        ${hasRoneData ? renderRoneSvgChart(ronePts, roneSeries?.regionName || '권역', roneStats) : renderLandPriceHistorySvgChart(lphPts, lphCagrPct, Boolean(data.isBlind), data.landPriceHistory?.source, isV25Yield)}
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
      ? '※ 보증금 승계 가정. 실투자 수익률은 운영비·제세공과금·금융비용 차감 전 기준, 기대수익률은 공실·자가사용 임대 전환 가정치입니다.'
      : '※ 보증금 승계 가정. 실투자 수익률은 운영비·제세공과금·금융비용 차감 전 기준입니다.';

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
    { watermarkText: wm },
  );
}
