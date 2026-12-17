/**
 * @file trading-valueadd-vm.ts
 * @description 매매·밸류업형(trading) 전용 A26(value_add) 가격 근거 및 밸류업 실사 뷰모델 (v2.5 전용).
 *
 * 원칙:
 * - 실거래와 호가를 별도 구획으로 분리 표기하고 거래일·연식·대지면적·단가를 병기한다.
 * - 취소·해제 거래 및 중복 사례는 제외한다.
 * - 단일 사례일 경우 '단일 사례 · 개별 특성 미조정'을 명시한다.
 * - 목표 임대료를 별도 입력하지 않았으면 현행 대비 목표 비교나 예상 매각 차익을 생성하지 않는다.
 */

import { POSTURE_LEGAL_ONE_LINERS } from './fact-guards';
import { lookupMunicipalZoningOrdinance } from '../../municipal-zoning-ordinance';
import { formatPyeong, sqmToPyeong } from '@/lib/utils/area-conversion';

export interface TradingCompEntry {
  kind: 'actual' | 'asking';
  label: string;
  dateText: string;
  builtYearText: string;
  farAndYearText: string;
  landAreaText: string;
  unitPriceText: string;
}

export interface TradingValueAddVm {
  mode: 'numeric' | 'verification';
  actualSalesHeading: string;
  askingListingsHeading: string;
  actualSalesAvgLabel: string | null;
  actualSales: TradingCompEntry[];
  askingListings: TradingCompEntry[];
  singleCompBadge: string | null;
  subjectUnitPriceLabel: string;
  valueAddRows: Array<{ label: string; value: string }>;
  rentComparison: {
    currentMonthlyMan: number | null;
    targetMonthlyMan: number;
    basisNote: string;
  } | null;
  legalNotice: string;
}

const CANCELED_RE = /(?:해제|취소|무효|철회)/;

function str(v: unknown): string {
  return v == null ? '' : String(v).trim();
}

function pos(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function fmtPricePerPy(manPerPy: number | null): string {
  if (manPerPy == null || manPerPy <= 0) return '단가 확인 필요';
  const roundedMan = Math.round(manPerPy);
  if (roundedMan >= 10_000) {
    const eok = Math.floor(roundedMan / 10_000);
    const remMan = roundedMan % 10_000;
    return remMan > 0 ? `${eok}억 ${remMan.toLocaleString('ko-KR')}만/평` : `${eok}억 원/평`;
  }
  return `${roundedMan.toLocaleString('ko-KR')}만/평`;
}

export function buildTradingValueAddVm(params: {
  askingPriceKrw: number;
  landAreaSqm?: number | null;
  currentFarPct?: number | null;
  ordinanceFarPct?: number | null;
  pnu?: string | null;
  address?: string | null;
  zoningDistrict?: string | null;
  builtYear?: number | null;
  seismicConfirmed?: boolean | null;
  evictionNote?: string | null;
  comparables?: Array<Record<string, any>> | null;
  currentMonthlyRentManwon?: number | null;
  targetRentPerPyManwon?: number | null;
  expectedMonthlyRentManwon?: number | null;
  grossFloorAreaSqm?: number | null;
  vacantAreaSqm?: number | null;
  isBlind?: boolean;
}): TradingValueAddVm {
  const landSqm = pos(params.landAreaSqm) ?? 0;
  const landPy = landSqm > 0 ? sqmToPyeong(landSqm) : 0;
  const askPerPyMan = landPy > 0 && params.askingPriceKrw > 0 ? Math.round(params.askingPriceKrw / 10_000 / landPy) : null;
  const subjectUnitPriceLabel = params.isBlind
    ? '비식별 구간 표기'
    : fmtPricePerPy(askPerPyMan);

  const rawComps = Array.isArray(params.comparables)
    ? params.comparables.filter((c): c is Record<string, any> => Boolean(c && typeof c === 'object'))
    : [];

  const seenKeys = new Set<string>();
  const actualSales: TradingCompEntry[] = [];
  const actualUnitValues: number[] = [];
  const askingListings: TradingCompEntry[] = [];
  let hasVerifiedActual = false;

  for (const c of rawComps) {
    const cancelFlag =
      c.is_canceled === true ||
      c.isCanceled === true ||
      c.canceled === true ||
      str(c.cancel_yn ?? c.cancelYn).toUpperCase() === 'Y' ||
      Boolean(str(c.cancel_date ?? c.cdealDay)) ||
      CANCELED_RE.test([c.status, c.cdealType, c.note, c.remarks].map(str).join(' '));
    if (cancelFlag) continue;

    const addrRaw = str(c.address ?? c.location ?? c.name ?? c.buildingName) || '인근 비교 사례';
    const label = params.isBlind ? `인근 사례 (${str(c.zone ?? c.use) || '유사 용도'})` : addrRaw;
    const dateText =
      str(c.dealDate ?? c.deal_date ?? c.contractDate ?? c.asOf ?? c.as_of ?? c.date) ||
      (str(c.note).match(/20\d{2}\.\d{1,2}/)?.[0] ?? '') ||
      '일자 확인';
    const priceMan =
      pos(c.priceManwon ?? c.price_manwon) ??
      (pos(c.price_eok) ? Math.round((pos(c.price_eok) as number) * 10_000) : null) ??
      (pos(c.priceKrw ?? c.price_krw) ? Math.round((pos(c.priceKrw ?? c.price_krw) as number) / 10_000) : null);
    const dedupKey = `${addrRaw.replace(/\s+/g, '')}|${dateText}|${priceMan ?? 0}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    const compLandSqm = pos(c.landAreaSqm ?? c.land_area_sqm ?? c.platArea);
    const compLandPy = pos(c.landAreaPyeong ?? c.land_area_pyeong) ?? (compLandSqm != null ? sqmToPyeong(compLandSqm) : null);
    const unitPerPy =
      pos(c.landUnitPriceManwon ?? c.land_price_per_pyeong_manwon ?? c.unitPriceManPerPy ?? c.pricePerPyeongManwon) ??
      (priceMan != null && compLandPy != null && compLandPy > 0 ? Math.round(priceMan / compLandPy) : null);

    const builtYr = pos(c.builtYear ?? c.built_year ?? c.completionYear);
    const rawKind = str(c.kind ?? c.sourceType ?? c.source_type ?? c.type).toLowerCase();
    const isAsking =
      rawKind.includes('asking') ||
      rawKind.includes('listing') ||
      rawKind.includes('호가') ||
      c.isAsking === true;

    const farPctVal = pos(c.farPct ?? c.far_pct ?? c.vlRat);
    const farAndYearText =
      [farPctVal ? `용적률 ${Math.round(farPctVal)}%` : '', builtYr ? `${Math.round(builtYr)}년` : '']
        .filter(Boolean)
        .join(' · ') || '용적률·연식 미확보';

    const entry: TradingCompEntry = {
      kind: isAsking ? 'asking' : 'actual',
      label,
      dateText,
      builtYearText: builtYr ? `${Math.round(builtYr)}년` : '',
      farAndYearText,
      landAreaText:
        compLandSqm != null
          ? `대지 ${formatPyeong(compLandSqm, 1)}평`
          : compLandPy != null
            ? `대지 ${compLandPy.toFixed(1)}평`
            : '',
      unitPriceText: fmtPricePerPy(unitPerPy),
    };
    if (!isAsking && c.verified === true) hasVerifiedActual = true;
    if (entry.kind === 'asking') {
      askingListings.push(entry);
    } else {
      actualSales.push(entry);
      if (unitPerPy != null && unitPerPy > 0) actualUnitValues.push(unitPerPy);
    }
  }

  const totalComps = actualSales.length + askingListings.length;
  const singleCompBadge =
    totalComps === 1 ? '단일 사례 · 개별 특성(도로·형상·명도) 미조정' : null;

  const curFar = pos(params.currentFarPct);
  const ordRef =
    params.ordinanceFarPct == null && str(params.zoningDistrict)
      ? lookupMunicipalZoningOrdinance({
          pnu: str(params.pnu) || undefined,
          address: str(params.address) || undefined,
          zoningDistrict: str(params.zoningDistrict),
        })
      : null;
  const ordFar = pos(params.ordinanceFarPct) ?? pos(ordRef?.farPct);
  const residualFarLabel =
    curFar != null && ordFar != null
      ? ordFar > curFar
        ? `현황 ${curFar.toFixed(1)}% vs 조례 ${ordFar}% (잔여 약 ${(ordFar - curFar).toFixed(1)}%p, 인허가 확인 필요)`
        : `현황 ${curFar.toFixed(1)}% vs 조례 ${ordFar}% (기건축 초과분 적법성 확인 필요)`
      : curFar != null
        ? `현황 용적률 ${curFar.toFixed(1)}% · 적용 조례 상한 확인 필요`
        : '현황 용적률·조례 상한 대조 확인';

  const builtYrNum = pos(params.builtYear);
  const seismicLabel =
    params.seismicConfirmed === true
      ? '내진설계 적용 여부 (건축물대장 기재 · 구조안전확인서 원문 대조 예정)'
      : builtYrNum != null && builtYrNum < 1988
        ? `${Math.round(builtYrNum)}년 준공 · 내진설계 의무화 이전 — 구조보강 검토 필요`
        : '대수선·증축 전 내진설계 적용 여부 확인 필요';

  const vacSqmVal = pos(params.vacantAreaSqm);
  const valueAddRows: Array<{ label: string; value: string }> = [
    { label: '잔여 용적률 여지', value: residualFarLabel },
    { label: '명도 가능 시점', value: str(params.evictionNote) || '임대차 만기 및 명도 협의 조건 실사 확인' },
    { label: '내진·구조 안전', value: seismicLabel },
    vacSqmVal != null
      ? {
          label: '공실 임대 전환 · 주차',
          value: `미임대 ${Math.round(vacSqmVal).toLocaleString('ko-KR')}㎡(${formatPyeong(vacSqmVal, 1)}평) 신규 임차 유치·용도변경 주차 기준 확인`,
        }
      : { label: '용도변경 주차 기준', value: '근생↔업무·의료 등 용도변경 시 부설주차장 추가 확보 여부 확인' },
  ];

  // 목표 임대료 입력 시에만 현행 vs 목표 비교 노출
  const expMonthlyMan = pos(params.expectedMonthlyRentManwon);
  const targetPerPyMan = pos(params.targetRentPerPyManwon);
  const gfaPy = pos(params.grossFloorAreaSqm) ? sqmToPyeong(params.grossFloorAreaSqm as number) : 0;
  const computedTargetMan =
    expMonthlyMan ?? (targetPerPyMan != null && gfaPy > 0 ? Math.round(targetPerPyMan * gfaPy) : null);

  const rentComparison =
    computedTargetMan != null
      ? {
          currentMonthlyMan: pos(params.currentMonthlyRentManwon),
          targetMonthlyMan: Math.round(computedTargetMan),
          basisNote:
            expMonthlyMan != null
              ? '입력 기대 임대차 기준 (미보장)'
              : `목표 평당 ${targetPerPyMan}만 원 × 연면적 ${gfaPy.toFixed(1)}평 (추정 · 미보장)`,
        }
      : null;

  const mode: 'numeric' | 'verification' = totalComps > 0 || rentComparison != null ? 'numeric' : 'verification';

  const actualSalesHeading = hasVerifiedActual
    ? '인근 실거래 사례 (등기·신고 확인)'
    : '인근 거래 사례 (중개인 제공 · 미검증)';

  const avgActualMan =
    actualUnitValues.length >= 2
      ? Math.round(actualUnitValues.reduce((sum, v) => sum + v, 0) / actualUnitValues.length)
      : null;
  const actualSalesAvgLabel =
    actualSales.length >= 2 && avgActualMan != null
      ? `거래 ${actualSales.length}건 평균 ${fmtPricePerPy(avgActualMan)}`
      : null;
  const askingListingsHeading = '인근 매각 호가 (제시 기준 · 미거래 · 평균 산정 제외)';

  return {
    mode,
    actualSalesHeading,
    askingListingsHeading,
    actualSalesAvgLabel,
    actualSales: actualSales.slice(0, 3),
    askingListings: askingListings.slice(0, 3),
    singleCompBadge,
    subjectUnitPriceLabel,
    valueAddRows,
    rentComparison,
    legalNotice: POSTURE_LEGAL_ONE_LINERS.trading[mode],
  };
}
