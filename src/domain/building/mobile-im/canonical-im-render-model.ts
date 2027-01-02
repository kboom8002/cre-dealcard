/**
 * @file src/domain/building/mobile-im/canonical-im-render-model.ts
 * @description Pillar 3 — Single Source of Render SSOT for all 5 IM surfaces
 * (Editor Preview · Studio · Web IM · PPTX · Vector PDF).
 *
 * Unifies:
 *  1) Mixed one-time + annual rent-free highlight prose & corruption guard (R9 T2-01 P0)
 *  2) Building-level vs per-row management fee resolution (R9 T2-04)
 *  3) Confirmed / total unit occupancy denominator including 자가사용 (R9 T2-06)
 *  4) Unresolved public-ledger mismatch honesty guard (R9 T2-02)
 *  5) Canonical 2-decimal pyeong & ×1.3 walk circle legend helpers (R9 T2-09/T2-12)
 */

import {
  extractApplicableNoteRentFreeMonths,
  extractRentFreeEndDateLabel,
  inferRemainingRentFreeMonthsFromEndDate,
  isOneTimeOrFirstYearRentFreeNote,
  DEFERRED_OR_UNALLOCATED_RENT_FREE_RE,
  RF_CUE_RE,
} from '@/lib/rent-roll/rent-free-guard';
import { formatManwonKoConstitution } from '@/domain/editorial/cre-editorial-lexicon-ssot';
import { walkMinutesOf } from './pptx/location-poi-selector';

const SQM_PER_PYEONG = 3.305785;

export function formatCanonicalPyeong2Dec(sqm: number): string {
  if (!Number.isFinite(sqm) || sqm <= 0) return '';
  const py = Math.round((sqm / SQM_PER_PYEONG) * 100) / 100;
  return py.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function formatCanonicalWalkCircleLegend(radiusM: number): {
  minutes: number;
  radiusM: number;
  text: string;
} {
  const safeRadius = Math.max(80, Math.round(radiusM));
  const minutes = walkMinutesOf(safeRadius);
  return {
    minutes,
    radiusM: safeRadius,
    text: `도보 ${minutes}분 반경 (약 ${safeRadius}m)`,
  };
}

export interface CanonicalRentFreeRowEntry {
  floor: string;
  months: number;
  monthlyRentManwon: number;
  deductionManwon: number;
  isOneTime: boolean;
  isAnnual: boolean;
  endDateLabel?: string;
}

export interface CanonicalRentFreeProseResult {
  entries: CanonicalRentFreeRowEntry[];
  hasOneTime: boolean;
  hasAnnual: boolean;
  hasMixedRecurrence: boolean;
  oneTimeDeductionManwon: number;
  annualDeductionManwon: number;
  firstYearDeductionManwon: number;
  firstYearYieldPct: number | null;
  steadyStateYieldPct: number | null;
  proseSentence: string | null;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function formatDeductionManwon(manwon: number): string {
  const rounded = Math.round(manwon);
  if (rounded <= 0) return '';
  return formatManwonKoConstitution(rounded);
}

/**
 * Single Source of Render for IM Highlight Point 03 rent-free prose across all 5 surfaces.
 * Never mislabels one-time rows as "연 N개월" and never attributes total first-year mixed
 * deductions to a single annual floor (seals ChatGPT T2-01 & Claude T2-01 R9 P0).
 */
export function buildCanonicalRentFreeProseClause(params: {
  rentRollSummary?: string | null;
  floorLeases?: ReadonlyArray<Record<string, unknown>> | null;
  askingPriceManwon: number;
  totalDepositManwon: number;
  annualRentManwon: number;
  explicitFirstYearDeductionManwon?: number;
  referenceDate?: Date;
}): CanonicalRentFreeProseResult {
  const netInvestmentManwon = Math.max(0, params.askingPriceManwon - params.totalDepositManwon);
  const entries: CanonicalRentFreeRowEntry[] = [];

  if (Array.isArray(params.floorLeases) && params.floorLeases.length > 0) {
    for (const row of params.floorLeases) {
      if (!row || typeof row !== 'object') continue;
      const floor = String(row.floor ?? '').trim();
      const note = String(row.note ?? row.remarks ?? '').trim();
      const rentManwon = Number(
        row.monthlyRentManwon ??
          row.monthly_rent_manwon ??
          (row.rentKrw != null ? Number(row.rentKrw) / 10_000 : 0),
      );
      if (!Number.isFinite(rentManwon) || rentManwon <= 0) continue;
      const explicitMonths = Number(row.rentFreeMonths ?? row.rent_free_months ?? 0);
      const months =
        Number.isFinite(explicitMonths) && explicitMonths > 0
          ? explicitMonths
          : extractApplicableNoteRentFreeMonths(note, floor, params.referenceDate);
      if (!months || months <= 0 || months > 12) continue;
      const endDateLabel = extractRentFreeEndDateLabel(note) || undefined;
      const isOneTime =
        isOneTimeOrFirstYearRentFreeNote(note) ||
        Boolean(endDateLabel) ||
        String(row.rentFreeRecurrence ?? row.rent_free_recurrence ?? '').toLowerCase() === 'one_time' ||
        String(row.rentFreeRecurrence ?? row.rent_free_recurrence ?? '').toLowerCase() === 'first_year';
      const isAnnual = !isOneTime;
      entries.push({
        floor,
        months,
        monthlyRentManwon: rentManwon,
        deductionManwon: Math.round(rentManwon * months),
        isOneTime,
        isAnnual,
        ...(endDateLabel ? { endDateLabel } : {}),
      });
    }
  }

  if (entries.length === 0 && params.rentRollSummary) {
    const rawSummary = String(params.rentRollSummary);
    const segments = rawSummary
      .split(/[\n;|]+/)
      .flatMap((line) =>
        line.split(
          /\s*\/\s*(?=(?:지하\s*\d+\s*층|B\d+(?:F|층)?|\d+\s*(?:층|F)(?:\s*~\s*\d+\s*(?:층|F))?|옥탑|루프탑|전층\s*합계|전체\s*합계)(?=\s|[:·,/(\-]|$))/i,
        ),
      );
    for (const seg of segments) {
      if (!RF_CUE_RE.test(seg)) continue;
      if (DEFERRED_OR_UNALLOCATED_RENT_FREE_RE.test(seg)) continue;
      const floorM = seg.match(/(지하\s*\d+층|\d+층|B\d+F?|\d+F)/i);
      const floor = (floorM?.[1] || '').trim();
      const rentM = seg.match(/월(?:세|임대료)?\s*([\d,.]+)\s*만/);
      const rentManwon = rentM ? Number(rentM[1].replace(/,/g, '')) : 0;
      const explicitMonthsM = seg.match(
        /(?:(?:최초|첫해|입주\s*첫해|매년|연|1회)\s*)?(\d+(?:\.\d+)?)\s*개월\s*(?:렌트\s*프리|무상\s*임대)|(?:렌트\s*프리|무상\s*임대)\s*(?:(?:최초|첫해|입주\s*첫해|매년|연|1회)\s*)?(\d+(?:\.\d+)?)\s*개월/,
      );
      const parsedExplicitMonths = Number(explicitMonthsM?.[1] || explicitMonthsM?.[2] || 0);
      const inferredFromEnd =
        parsedExplicitMonths > 0
          ? 0
          : inferRemainingRentFreeMonthsFromEndDate(seg, params.referenceDate);
      const months = parsedExplicitMonths > 0 ? parsedExplicitMonths : inferredFromEnd;
      if (!months || months <= 0 || months > 12) continue;
      const endDateLabel = extractRentFreeEndDateLabel(seg) || undefined;
      const isOneTime =
        isOneTimeOrFirstYearRentFreeNote(seg) ||
        Boolean(endDateLabel) ||
        inferredFromEnd > 0;
      const isAnnual = !isOneTime && (/매년|(?:^|[\s(·,/])연\s*\d/.test(seg) || !isOneTime);
      entries.push({
        floor,
        months,
        monthlyRentManwon: Number.isFinite(rentManwon) && rentManwon > 0 ? rentManwon : 0,
        deductionManwon:
          Number.isFinite(rentManwon) && rentManwon > 0 ? Math.round(rentManwon * months) : 0,
        isOneTime,
        isAnnual,
        ...(endDateLabel ? { endDateLabel } : {}),
      });
    }
  }

  const hasOneTime = entries.some((e) => e.isOneTime);
  const hasAnnual = entries.some((e) => e.isAnnual);
  const hasMixedRecurrence = hasOneTime && hasAnnual;

  const oneTimeSum = entries
    .filter((e) => e.isOneTime)
    .reduce((acc, e) => acc + e.deductionManwon, 0);
  const annualSum = entries
    .filter((e) => e.isAnnual)
    .reduce((acc, e) => acc + e.deductionManwon, 0);
  const computedFirstYearSum = oneTimeSum + annualSum;
  const explicitDed =
    typeof params.explicitFirstYearDeductionManwon === 'number' &&
    Number.isFinite(params.explicitFirstYearDeductionManwon) &&
    params.explicitFirstYearDeductionManwon > 0
      ? Math.round(params.explicitFirstYearDeductionManwon)
      : 0;
  const firstYearDeductionManwon = computedFirstYearSum > 0 ? computedFirstYearSum : explicitDed;

  const firstYearYieldPct =
    firstYearDeductionManwon > 0 &&
    netInvestmentManwon > 0 &&
    params.annualRentManwon > firstYearDeductionManwon
      ? round2(((params.annualRentManwon - firstYearDeductionManwon) / netInvestmentManwon) * 100)
      : null;

  const steadyStateYieldPct =
    hasOneTime && netInvestmentManwon > 0 && params.annualRentManwon > annualSum
      ? round2(((params.annualRentManwon - annualSum) / netInvestmentManwon) * 100)
      : null;

  if (!firstYearYieldPct || firstYearYieldPct <= 0 || firstYearYieldPct > 25) {
    return {
      entries,
      hasOneTime,
      hasAnnual,
      hasMixedRecurrence,
      oneTimeDeductionManwon: oneTimeSum,
      annualDeductionManwon: annualSum,
      firstYearDeductionManwon,
      firstYearYieldPct: null,
      steadyStateYieldPct,
      proseSentence: null,
    };
  }

  const fmtEntry = (e: CanonicalRentFreeRowEntry) => {
    const fl = e.floor ? `${e.floor} ` : '';
    const mStr = Number.isInteger(e.months) ? String(e.months) : String(Number(e.months.toFixed(1)));
    if (e.isOneTime) {
      return `${fl}1회 ${mStr}개월${e.endDateLabel ? `(${e.endDateLabel})` : ''}`;
    }
    return `${fl}연 ${mStr}개월`;
  };

  let proseSentence: string;
  if (hasMixedRecurrence) {
    const entriesLabel = entries.map(fmtEntry).join('·');
    const dedDetail =
      firstYearDeductionManwon > 0 && annualSum > 0
        ? `(첫해 ${formatDeductionManwon(firstYearDeductionManwon)} 차감 · 2년차부터 연 ${formatDeductionManwon(annualSum)})`
        : firstYearDeductionManwon > 0
          ? `(첫해 ${formatDeductionManwon(firstYearDeductionManwon)} 차감 기준)`
          : '';
    const steadyTail =
      steadyStateYieldPct && steadyStateYieldPct !== firstYearYieldPct
        ? `, 2년차부터 ${steadyStateYieldPct.toFixed(2)}%`
        : '';
    proseSentence = ` ${entriesLabel}${dedDetail} 렌트프리 반영 시 첫해 ${firstYearYieldPct.toFixed(2)}%${steadyTail}입니다.`;
  } else if (hasOneTime) {
    const entriesLabel = entries.map(fmtEntry).join('·');
    const dedDetail =
      firstYearDeductionManwon > 0
        ? `(첫해 ${formatDeductionManwon(firstYearDeductionManwon)} 차감 기준)`
        : '(첫해 일회성 차감 기준)';
    proseSentence = ` ${entriesLabel}${dedDetail} 렌트프리 반영 시 첫해 ${firstYearYieldPct.toFixed(2)}%입니다.`;
  } else if (entries.length > 0) {
    const entriesLabel = entries.map(fmtEntry).join('·');
    const dedDetail =
      firstYearDeductionManwon > 0 ? `(연 ${formatDeductionManwon(firstYearDeductionManwon)} 차감)` : '';
    proseSentence = ` ${entriesLabel}${dedDetail} 렌트프리 반영 시 ${firstYearYieldPct.toFixed(2)}%입니다.`;
  } else {
    proseSentence = ` 렌트프리 반영 시 ${firstYearYieldPct.toFixed(2)}%입니다.`;
  }

  return {
    entries,
    hasOneTime,
    hasAnnual,
    hasMixedRecurrence,
    oneTimeDeductionManwon: oneTimeSum,
    annualDeductionManwon: annualSum,
    firstYearDeductionManwon,
    firstYearYieldPct,
    steadyStateYieldPct,
    proseSentence,
  };
}

/**
 * Resolves total monthly management fee (만원) from per-floor rows OR building-level memo/body field.
 */
export function resolveCanonicalImMgmtFeeManwon(docLike: Record<string, any> | null | undefined): number {
  if (!docLike || typeof docLike !== 'object') return 0;
  const rows: any[] =
    (Array.isArray(docLike.floorLeases) && docLike.floorLeases) ||
    (Array.isArray(docLike.floor_leases) && docLike.floor_leases) ||
    (Array.isArray(docLike.body?.floor_leases) && docLike.body.floor_leases) ||
    (Array.isArray(docLike.rentRoll) && docLike.rentRoll) ||
    [];
  const rowSum = rows.reduce((acc: number, r: any) => {
    if (!r || typeof r !== 'object') return acc;
    const fee =
      r.maintenanceFeeKrw != null
        ? Number(r.maintenanceFeeKrw) / 10_000
        : Number(
            r.mgmtFeeManwon ??
              r.mgmt_fee_manwon ??
              r.maintenanceManwon ??
              r.managementFeeManwon ??
              r.maintenance_fee_manwon ??
              0,
          );
    return acc + (Number.isFinite(fee) && fee > 0 ? fee : 0);
  }, 0);
  if (rowSum > 0) return Math.round(rowSum * 10) / 10;

  const candidates = [
    docLike.estimatedMonthlyMgmtFeeManwon,
    docLike.estimated_monthly_mgmt_fee_manwon,
    docLike.body?.estimated_monthly_mgmt_fee_manwon,
    docLike.body?.estimatedMonthlyMgmtFeeManwon,
    docLike.ssotSummary?.estimated_monthly_mgmt_fee_manwon,
    docLike.ssot_summary?.estimated_monthly_mgmt_fee_manwon,
    docLike.body?.ssot_summary?.estimated_monthly_mgmt_fee_manwon,
    docLike.basicImDocument?.rentRoll?.estimatedMonthlyMgmtFeeManwon,
  ];
  for (const cand of candidates) {
    const n = Number(cand);
    if (Number.isFinite(n) && n > 0) return Math.round(n * 10) / 10;
  }
  const memoText = String(docLike.memo ?? docLike.body?.memo ?? docLike.memoText ?? '').trim();
  if (memoText) {
    const mgmtM = memoText.match(
      /(?:건물\s*전체\s*)?(?:월\s*)?관리비(?:\s*(?:수입|합계|전체))?\s*[:：]?\s*(?:월\s*)?(?:약\s*)?([\d,.]+)\s*(?:만\s*원?|(?=\s*(?:별도|포함|수준|선|내외|[,/·(\n]|$)))/,
    );
    if (mgmtM) {
      const parsed = Number(mgmtM[1].replace(/,/g, ''));
      if (Number.isFinite(parsed) && parsed > 0 && parsed < 10_000) return Math.round(parsed * 10) / 10;
    }
  }
  return 0;
}

/**
 * True when unresolved manual-vs-ledger area/spec mismatch warnings exist so
 * all 5 surfaces suppress "✓ 공적장부 확인" / "공부 확인 · 토지대장 기준".
 */
export function hasUnresolvedLedgerMismatch(docLike: Record<string, any> | null | undefined): boolean {
  if (!docLike || typeof docLike !== 'object') return false;
  const body = (docLike.body && typeof docLike.body === 'object' ? docLike.body : docLike) as Record<string, any>;
  const ssot = (body.ssot_summary || body.ssotSummary || docLike.ssotSummary || {}) as Record<string, any>;
  if (
    body.ledgerMismatchWarning === true ||
    body.areaMismatchWarning === true ||
    body.brokerOverrideAreaMismatch === true ||
    body.publicLedgerStatus === 'mismatch' ||
    body.publicLedgerStatus === 'mismatch_unresolved' ||
    docLike.publicLedgerStatus === 'mismatch' ||
    docLike.publicLedgerStatus === 'mismatch_unresolved' ||
    ssot.ledger_mismatch_unresolved === true ||
    ssot.area_source === 'broker_memo_unverified' ||
    Boolean(body.ledgerConflictCandidate || docLike.ledgerConflictCandidate)
  ) {
    return true;
  }
  const parcelsArr = Array.isArray(body.parcels)
    ? body.parcels
    : Array.isArray(ssot.parcels)
      ? ssot.parcels
      : Array.isArray(docLike.parcels)
        ? docLike.parcels
        : [];
  const parcelSumSqm =
    parcelsArr.length >= 2
      ? parcelsArr.reduce((acc: number, p: any) => acc + (Number(p?.areaM2 ?? p?.areaSqm ?? p?.area_sqm ?? 0) || 0), 0)
      : 0;
  const ledgerLandSqm = Number(
    body.enrichment?.landUsePlan?.landAreaSqm ??
      body.enrichment?.landUsePlan?.landArea ??
      body.enrichment?.buildingRegister?.platArea ??
      parcelSumSqm ??
      0,
  );
  const enteredLandSqm = Number(
    ssot.land_area_sqm ??
      ssot.landAreaSqm ??
      body.land_area_sqm ??
      body.landAreaSqm ??
      docLike.basicImDocument?.facts?.land?.landAreaSqm ??
      0,
  );
  if (
    ledgerLandSqm > 10 &&
    enteredLandSqm > 10 &&
    Math.abs(enteredLandSqm - ledgerLandSqm) / Math.max(1, enteredLandSqm) > 0.15 &&
    ssot.ledger_applied !== true &&
    body.ledgerApplied !== true
  ) {
    return true;
  }
  if (
    parcelSumSqm > 10 &&
    enteredLandSqm > 10 &&
    Math.abs(enteredLandSqm - parcelSumSqm) / Math.max(1, enteredLandSqm) > 0.15
  ) {
    return true;
  }
  return false;
}
