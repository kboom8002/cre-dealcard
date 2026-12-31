/**
 * @file income-rentroll-panel-vm.ts
 * @description 임대수익형(income) A24 렌트롤 하단 임대 안정성 패널 뷰모델 (v2.5 전용).
 *
 * 원칙:
 * - Basic IM에서는 WALE 지표를 산출·표기하지 않는다.
 * - 상위 1~2개 임차인의 월세 비중, 확인된 최초 입점 연차, 최근 1년 신규·갱신·무상약정만 표기한다.
 * - 다층 단일 계약 후행(merged_contract / '통합 포함' 등)은 계약 수 및 비중 계산에서 중복 합산하지 않는다.
 * - 연도별 만기 분포는 만기 미확인 비중 포함 합계 100%로 표기하며,
 *   만기 자료 전무 또는 단일 연도 80% 이상 편중 시 업종별 임대료 구성 바로 자동 전환한다.
 */

import { isNonLeasableLeaseRow, resolveLeaseOccupancy } from '../../lease-vacancy';
import { getRentRollRowMonthlyRentManwon } from '@/lib/rent-roll/summarize-contracts';
import { DEFERRED_OR_UNALLOCATED_RENT_FREE_RE } from '@/lib/rent-roll/rent-free-guard';
import { truncateSingleLineLabel } from './layout-spec';

export interface IncomeRentrollBarItem {
  label: string;
  amountManwon: number;
  pct: number;
  count: number;
  isUnknown?: boolean;
}

export interface IncomeRentrollPanelVm {
  mode: 'numeric' | 'verification';
  chartMode: 'maturity_bars' | 'sector_bars' | 'verification';
  chartTitle: string;
  activeContractCount: number;
  concentrationHeadline: string;
  concentrationDetail: string;
  tenureLine: string | null;
  recentActivityLine: string | null;
  bars: IncomeRentrollBarItem[];
  verificationChecklist: string[];
  switchReasonNote: string | null;
}

const MERGED_NOTE_RE = /(?:통합\s*포함|금액\s*합산|합산\s*반영됨|통합\s*계약)/;
const RENT_FREE_RE = /(?:렌트\s*프리|무상\s*임대|임대료\s*할인|rent[\s-]*free)/i;
const RENEWAL_NOTE_RE = /(?:갱신|신규\s*계약)/;

function cleanStr(v: unknown): string {
  return v == null ? '' : String(v).trim();
}

function extractYear(raw: unknown): number | null {
  const s = cleanStr(raw);
  if (!s) return null;
  const m = s.match(/\b((?:19|20)\d{2})\b/) ?? s.match(/^((?:19|20)\d{2})/);
  if (!m) return null;
  const yr = Number(m[1]);
  return Number.isFinite(yr) && yr >= 1980 && yr <= 2100 ? yr : null;
}

function rebalancePcts(items: Array<{ label: string; amountManwon: number; count: number; isUnknown?: boolean }>): IncomeRentrollBarItem[] {
  const total = items.reduce((s, it) => s + it.amountManwon, 0);
  if (total <= 0 || items.length === 0) return [];
  const raw = items.map((it) => ({
    ...it,
    pct: Math.round(((it.amountManwon / total) * 100) * 10) / 10,
  }));
  const sum = Math.round(raw.reduce((s, x) => s + x.pct, 0) * 10) / 10;
  const diff = Math.round((100 - sum) * 10) / 10;
  if (diff !== 0) {
    let maxIdx = 0;
    for (let i = 1; i < raw.length; i++) {
      if (raw[i].amountManwon > raw[maxIdx].amountManwon) maxIdx = i;
    }
    raw[maxIdx].pct = Math.max(0, Math.round((raw[maxIdx].pct + diff) * 10) / 10);
  }
  return raw;
}

export function buildIncomeRentrollPanelVm(params: {
  floorLeases: unknown;
  isBlind?: boolean;
  nowYear?: number;
  allowMultiPageSummary?: boolean;
}): IncomeRentrollPanelVm | null {
  const { floorLeases, isBlind = false, nowYear = new Date().getFullYear(), allowMultiPageSummary = false } = params;
  if (!Array.isArray(floorLeases) || floorLeases.length === 0) return null;

  const rawRows = floorLeases.filter((r): r is Record<string, any> => Boolean(r && typeof r === 'object'));
  if (rawRows.length === 0) return null;

  interface UniqueContract {
    tenantLabel: string;
    sectorLabel: string;
    monthlyRentManwon: number;
    maturityYear: number | null;
    firstMoveInYear: number | null;
    leaseStartYear: number | null;
    hasRentFree: boolean;
    hasRecentRenewal: boolean;
  }

  const seenMergedTenants = new Set<string>();
  const uniqueContracts: UniqueContract[] = [];

  for (const row of rawRows) {
    if (isNonLeasableLeaseRow(row)) continue;
    const occ = resolveLeaseOccupancy(row);
    if (occ !== '임대중') continue;

    const note = cleanStr(row.note ?? row.notes ?? row.remarks);
    const leaseState = cleanStr(row.lease_state ?? row.leaseState);
    const monthlyRent =
      getRentRollRowMonthlyRentManwon(row) ||
      (Number.isFinite(Number(row.monthly_rent_manwon)) && Number(row.monthly_rent_manwon) > 0
        ? Number(row.monthly_rent_manwon)
        : 0);
    const deposit = Number(row.depositManwon ?? row.deposit_manwon ?? row.deposit ?? 0) || 0;
    const tenantRaw = cleanStr(row.tenant_name ?? row.tenantName ?? row.tenant);

    // 다층 단일 계약 후행 row는 계약 건수/비중 중복 합산 방지
    if (leaseState === 'merged_contract' || MERGED_NOTE_RE.test(note)) {
      if (monthlyRent <= 0 && deposit <= 0) continue;
    }
    if (monthlyRent <= 0 && deposit <= 0 && tenantRaw && seenMergedTenants.has(tenantRaw)) {
      continue;
    }
    if (tenantRaw) seenMergedTenants.add(tenantRaw);

    const sectorRaw = cleanStr(row.use ?? row.tenant_type ?? row.tenantType ?? row.tenant_sector ?? row.sector) || '일반 임차';
    const tenantLabel = isBlind || !tenantRaw ? `임차 계약 ${uniqueContracts.length + 1}` : tenantRaw;

    const maturityYear = extractYear(row.expiryDate ?? row.expiry_date ?? row.contract_end ?? row.lease_end ?? row.maturity_date);
    const firstMoveInYear = extractYear(row.first_move_in_date ?? row.firstMoveInDate ?? row.move_in_date ?? row.lease_start ?? row.leaseStart ?? row.contract_start);
    const leaseStartYear = extractYear(row.lease_start ?? row.leaseStart ?? row.contract_start);
    const rentFreeMonths = Number(row.rent_free_months ?? row.rentFreeMonths ?? 0) || 0;
    const hasRentFree =
      rentFreeMonths > 0 || (RENT_FREE_RE.test(note) && !DEFERRED_OR_UNALLOCATED_RENT_FREE_RE.test(note));
    const hasRecentRenewal =
      row.is_recent_renewal === true ||
      row.isRecentRenewal === true ||
      (leaseStartYear != null && leaseStartYear >= nowYear - 1 && leaseStartYear <= nowYear) ||
      (RENEWAL_NOTE_RE.test(note) && extractYear(note) != null && (extractYear(note) as number) >= nowYear - 1);

    uniqueContracts.push({
      tenantLabel,
      sectorLabel: isBlind && tenantRaw && sectorRaw.includes(tenantRaw) ? '임대 업종' : sectorRaw,
      monthlyRentManwon: monthlyRent,
      maturityYear,
      firstMoveInYear,
      leaseStartYear,
      hasRentFree,
      hasRecentRenewal,
    });
  }

  // 계약 1~5행 소규모 빌딩 전용 하단 패널 (다중 페이지 전체 집계 허용 시 5행 초과도 허용)
  if (uniqueContracts.length === 0 || (!allowMultiPageSummary && uniqueContracts.length > 5)) return null;

  if (isBlind && uniqueContracts.length < 3) {
    return {
      mode: 'verification',
      chartMode: 'verification',
      chartTitle: '블라인드 임대차 상세 열람 안내',
      activeContractCount: uniqueContracts.length,
      concentrationHeadline: `유효 임대차 계약 ${uniqueContracts.length}건 유지 중`,
      concentrationDetail: '호실별 업종·임대료 명세는 NDA 체결 후 열람합니다',
      tenureLine: null,
      recentActivityLine: null,
      bars: [],
      verificationChecklist: [
        '호실별 보증금·월세 명세와 계약서 사본은 NDA 체결 후 제공합니다(합계는 본 장에서 공개).',
        '만기별 재계약 일정과 업종 구성을 NDA 체결 후 현장 실사에서 일괄 대조합니다.',
      ],
      switchReasonNote: null,
    };
  }

  const totalRent = uniqueContracts.reduce((s, c) => s + c.monthlyRentManwon, 0);
  if (totalRent <= 0) {
    return {
      mode: 'verification',
      chartMode: 'verification',
      chartTitle: '임대 안정성 실사 확인 항목',
      activeContractCount: uniqueContracts.length,
      concentrationHeadline: `임대 중 ${uniqueContracts.length}건 · 월임대료 세부 확인 필요`,
      concentrationDetail: '계약서·세금계산서 기준 실제 수납 임대료 대조 후 임대료 집중도 산정',
      tenureLine: null,
      recentActivityLine: null,
      bars: [],
      verificationChecklist: [
        '임대차 계약서상 호실별 월세·관리비 수납 내역 확인',
        '임차인별 계약 만기일 및 계약갱신요구권 잔여 여부 확인',
      ],
      switchReasonNote: null,
    };
  }

  const sortedByRent = [...uniqueContracts].sort((a, b) => b.monthlyRentManwon - a.monthlyRentManwon);
  const top1Pct = Math.round((sortedByRent[0].monthlyRentManwon / totalRent) * 1000) / 10;
  let concentrationHeadline = '';
  let concentrationDetail = '';
  if (sortedByRent.length === 1) {
    concentrationHeadline = isBlind ? '단독 임차인 100.0%' : `단독 임차 (${truncateSingleLineLabel(sortedByRent[0].tenantLabel, 14)}) 100%`;
    concentrationDetail = '단일 임차인 전액 부담 구조 · 재계약·명도 조건 집중 점검';
  } else if (sortedByRent.length >= 3) {
    const top2SecondPct = Math.round((sortedByRent[1].monthlyRentManwon / totalRent) * 1000) / 10;
    const top2Rent = sortedByRent[0].monthlyRentManwon + sortedByRent[1].monthlyRentManwon;
    const top2Pct = Math.round((top2Rent / totalRent) * 1000) / 10;
    concentrationHeadline = isBlind
      ? `상위 2개 임차 비중 ${top2Pct.toFixed(1)}%`
      : `최대 임차인 ${top1Pct.toFixed(1)}% · 상위 2개사 합계 ${top2Pct.toFixed(1)}%`;
    concentrationDetail = isBlind
      ? `유효 계약 ${uniqueContracts.length}건 기준 (최상위 1건 ${top1Pct.toFixed(1)}%)`
      : `1위 ${truncateSingleLineLabel(sortedByRent[0].tenantLabel, 11)}(${top1Pct.toFixed(1)}%) · 2위 ${truncateSingleLineLabel(sortedByRent[1].tenantLabel, 11)}(${top2SecondPct.toFixed(1)}%)`;
  } else {
    concentrationHeadline = isBlind
      ? `상위 1개 임차 비중 ${top1Pct.toFixed(1)}%`
      : `최대 임차 (${truncateSingleLineLabel(sortedByRent[0].tenantLabel, 14)}) ${top1Pct.toFixed(1)}%`;
    concentrationDetail = `유효 계약 ${uniqueContracts.length}건 월 임대료 합산 기준`;
  }

  const moveInYears = uniqueContracts
    .map((c) => c.firstMoveInYear)
    .filter((y): y is number => y != null);
  const earliestMoveIn = moveInYears.length > 0 ? Math.min(...moveInYears) : null;
  const tenureLine =
    earliestMoveIn != null
      ? `최장 임차: ${earliestMoveIn}년 입점(약 ${Math.max(1, nowYear - earliestMoveIn)}년 경과)`
      : null;

  const recentCount = uniqueContracts.filter((c) => c.hasRecentRenewal).length;
  const rentFreeCount = uniqueContracts.filter((c) => c.hasRentFree).length;
  const activityParts: string[] = [];
  if (recentCount > 0) activityParts.push(`최근 1년 신규·갱신 ${recentCount}건`);
  if (rentFreeCount > 0) activityParts.push(`무상·할인 약정 기재 ${rentFreeCount}건`);
  const recentActivityLine = activityParts.length > 0 ? activityParts.join(' · ') : null;

  // 만기 분포 집계
  const yearBuckets = new Map<string, { amountManwon: number; count: number }>();
  let unknownMaturityRent = 0;
  let unknownMaturityCount = 0;
  let knownMaturityRent = 0;

  for (const c of uniqueContracts) {
    if (c.maturityYear != null) {
      const key = `${c.maturityYear}년`;
      const prev = yearBuckets.get(key) ?? { amountManwon: 0, count: 0 };
      yearBuckets.set(key, {
        amountManwon: prev.amountManwon + c.monthlyRentManwon,
        count: prev.count + 1,
      });
      knownMaturityRent += c.monthlyRentManwon;
    } else {
      unknownMaturityRent += c.monthlyRentManwon;
      unknownMaturityCount += 1;
    }
  }

  const maxKnownYearRent = Array.from(yearBuckets.values()).reduce(
    (mx, v) => Math.max(mx, v.amountManwon),
    0,
  );
  const isSingleYearDominant =
    knownMaturityRent > 0 && maxKnownYearRent / knownMaturityRent >= 0.8;
  const shouldSwitchToSector = knownMaturityRent <= 0 || isSingleYearDominant;

  if (isBlind) {
    const bucketHasSingleUnit =
      shouldSwitchToSector || Array.from(yearBuckets.values()).some((b) => b.count < 2) || unknownMaturityCount === 1;
    if (bucketHasSingleUnit) {
      return {
        mode: 'verification',
        chartMode: 'verification',
        chartTitle: '블라인드 임대차 상세 열람 안내',
        activeContractCount: uniqueContracts.length,
        concentrationHeadline,
        concentrationDetail: '단일 계약 만기·업종 역산 방지를 위해 세부 분포 차트는 비공개 처리됩니다',
        tenureLine,
        recentActivityLine,
        bars: [],
        verificationChecklist: [
          '호실별 임대차계약서·보증금·월임대료 명세는 비밀유지계약(NDA) 체결 후 제공합니다.',
          '만기별 임대료 분포 및 업종 구성은 현장 실사 단계에서 열람 가능합니다.',
        ],
        switchReasonNote: null,
      };
    }
  }

  if (shouldSwitchToSector) {
    const sectorMap = new Map<string, { amountManwon: number; count: number }>();
    for (const c of uniqueContracts) {
      const prev = sectorMap.get(c.sectorLabel) ?? { amountManwon: 0, count: 0 };
      sectorMap.set(c.sectorLabel, {
        amountManwon: prev.amountManwon + c.monthlyRentManwon,
        count: prev.count + 1,
      });
    }
    const rawBars = Array.from(sectorMap.entries())
      .sort((a, b) => b[1].amountManwon - a[1].amountManwon)
      .slice(0, 4)
      .map(([label, v]) => ({
        label: truncateSingleLineLabel(label, 14),
        amountManwon: v.amountManwon,
        count: v.count,
      }));
    const switchReasonNote =
      knownMaturityRent <= 0
        ? '만기일 미기재로 업종별 임대료 구성 표시 (계약만기 실사 확인)'
        : '만기 특정 연도 집중으로 업종별 임대료 구성 병행 표시';
    return {
      mode: 'numeric',
      chartMode: 'sector_bars',
      chartTitle: '업종별 임대료 구성 (합계 100%)',
      activeContractCount: uniqueContracts.length,
      concentrationHeadline,
      concentrationDetail,
      tenureLine,
      recentActivityLine,
      bars: rebalancePcts(rawBars),
      verificationChecklist: [],
      switchReasonNote,
    };
  }

  const maturityRaw: Array<{ label: string; amountManwon: number; count: number; isUnknown?: boolean }> = Array.from(yearBuckets.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([label, v]) => ({
      label,
      amountManwon: v.amountManwon,
      count: v.count,
    }));
  if (unknownMaturityRent > 0) {
    maturityRaw.push({
      label: '만기 미확인',
      amountManwon: unknownMaturityRent,
      count: unknownMaturityCount,
      isUnknown: true,
    });
  }

  return {
    mode: 'numeric',
    chartMode: 'maturity_bars',
    chartTitle: '연도별 만기 임대료 분포 (합계 100%)',
    activeContractCount: uniqueContracts.length,
    concentrationHeadline,
    concentrationDetail,
    tenureLine,
    recentActivityLine,
    bars: rebalancePcts(maturityRaw),
    verificationChecklist: [],
    switchReasonNote: null,
  };
}
