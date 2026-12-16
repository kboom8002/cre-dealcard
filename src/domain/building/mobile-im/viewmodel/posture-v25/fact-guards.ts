/**
 * @file fact-guards.ts
 * @description Basic IM v2.5 사실 무결성 가드 · 공통 4대 실사 플래그 · 법령 1줄 고지 SSOT.
 *
 * - Rule 34: 입력·공적장부에 없는 수치(가상 월세·추정 공사비·가상 보증금)를 생성하지 않는다.
 * - Rule 77: 상가임대차법·취득세 중과·부가세는 확인 플래그로만 표기하며 법적 판단을 대리하지 않는다.
 */

import { isNonLeasableLeaseRow, summarizeLeaseOccupancy } from '../../lease-vacancy';

export interface SafeYieldDenominatorsResult {
  grossYieldOnPricePct: number | null;
  grossYieldNetOfDepositPct: number | null;
  blockedReason: 'price_lte_deposit' | 'deposit_unconfirmed' | 'non_positive_price' | null;
}

/**
 * 렌트롤 기반 전층 공실 검증 판정.
 * - 빈 배열, 자가사용 포함, 무상/임대중(통합계약 포함) 행이 있으면 false.
 * - 임대 가능 구획이 1개 이상이고(A > 0), 전수 공실(V === A, leased === 0, ownerUse === 0)일 때만 true.
 */
export function hasVerifiedFullVacancy(floorLeases: unknown): boolean {
  if (!Array.isArray(floorLeases) || floorLeases.length === 0) return false;
  const summary = summarizeLeaseOccupancy(floorLeases);
  const leasableUnits = summary.total - summary.ownerUse;
  return (
    leasableUnits > 0 &&
    summary.leased === 0 &&
    summary.ownerUse === 0 &&
    summary.vacant === leasableUnits
  );
}

/**
 * 매매가(P) 기준 vs 승계보증금 차감가(P - D) 기준 수익률 분모 검증기.
 * - depositConfirmed가 false이면 P-D 기준 수익률을 산출하지 않고 숨긴다(D=0 가정 금지).
 * - P <= D이면 차단 사유를 반환한다.
 */
export function resolveSafeYieldDenominators(params: {
  askingPriceKrw: number;
  depositKrw?: number | null;
  depositConfirmed?: boolean;
  annualRentKrw: number;
}): SafeYieldDenominatorsResult {
  const { askingPriceKrw, depositKrw, depositConfirmed = false, annualRentKrw } = params;
  if (!(askingPriceKrw > 0)) {
    return {
      grossYieldOnPricePct: null,
      grossYieldNetOfDepositPct: null,
      blockedReason: 'non_positive_price',
    };
  }
  const round2 = (v: number) => Math.round(v * 100) / 100;
  const grossYieldOnPricePct =
    annualRentKrw > 0 ? round2((annualRentKrw / askingPriceKrw) * 100) : null;

  if (!depositConfirmed || depositKrw == null || !Number.isFinite(depositKrw) || depositKrw < 0) {
    return {
      grossYieldOnPricePct,
      grossYieldNetOfDepositPct: null,
      blockedReason: 'deposit_unconfirmed',
    };
  }
  if (askingPriceKrw <= depositKrw) {
    return {
      grossYieldOnPricePct,
      grossYieldNetOfDepositPct: null,
      blockedReason: 'price_lte_deposit',
    };
  }
  const grossYieldNetOfDepositPct =
    annualRentKrw > 0 ? round2((annualRentKrw / (askingPriceKrw - depositKrw)) * 100) : null;
  return {
    grossYieldOnPricePct,
    grossYieldNetOfDepositPct,
    blockedReason: null,
  };
}

export interface SiteRiskFlagItem {
  key: 'violation' | 'mixed_residential' | 'mechanical_parking';
  label: string;
  detail: string;
}

const RESIDENTIAL_USE_RE = /(공동주택|단독주택|다가구|다세대|연립주택|아파트|주택|기숙사)/;

/**
 * 공통 실사 위험 플래그 추출기 (조건부 노출 — 이상 없을 시 빈 배열 반환).
 * - 위반건축물 표기(대장)
 * - 주택 부분 포함 여부(취득세 중과·다주택 세무 확인 플래그)
 * - 기계식 주차 포함 시 차량 입고 제원 확인 플래그
 */
export function extractCommonSiteRiskFlags(params: {
  buildingRegister?: {
    hasViolation?: boolean;
    mainPurpose?: string | null;
    etcPurps?: string | null;
    mechanicalParkingCount?: number | null;
    selfParkingCount?: number | null;
  } | null;
  floorUses?: Array<string | null | undefined> | null;
  floorLeases?: unknown;
}): SiteRiskFlagItem[] {
  const flags: SiteRiskFlagItem[] = [];
  const reg = params.buildingRegister;

  if (reg?.hasViolation === true) {
    flags.push({
      key: 'violation',
      label: '위반건축물 표기 (건축물대장)',
      detail: '위반내용·이행강제금 및 원상복구·대출 제한 여부 실사 확인 필요',
    });
  }

  const usePool: string[] = [
    String(reg?.mainPurpose ?? ''),
    String(reg?.etcPurps ?? ''),
    ...(Array.isArray(params.floorUses) ? params.floorUses.map((u) => String(u ?? '')) : []),
  ];
  if (Array.isArray(params.floorLeases)) {
    for (const row of params.floorLeases) {
      if (!row || typeof row !== 'object' || isNonLeasableLeaseRow(row)) continue;
      usePool.push(String((row as Record<string, unknown>).tenant_type ?? ''));
      usePool.push(String((row as Record<string, unknown>).use ?? ''));
    }
  }
  if (usePool.some((u) => RESIDENTIAL_USE_RE.test(u))) {
    flags.push({
      key: 'mixed_residential',
      label: '주택 부분 포함',
      detail: '상가·주택 겸용 여부에 따른 취득세·부가세 세무 검토 필요',
    });
  }

  const mechCount = Number(reg?.mechanicalParkingCount ?? 0) || 0;
  if (mechCount > 0) {
    const selfCount = Number(reg?.selfParkingCount ?? 0) || 0;
    flags.push({
      key: 'mechanical_parking',
      label: selfCount > 0 ? `자주식 ${selfCount} · 기계식 ${mechCount}대` : `기계식 주차 ${mechCount}대`,
      detail: '기계식 입고 가능 제원(SUV·전기차 중량·전고) 현장 확인 필요',
    });
  }

  return flags;
}

export type LegalNoticeModePair = { numeric: string; verification: string };

/** 포스처별 수치형 / 확인형 법령 1줄 고지 SSOT (ChatGPT 검증 기준) */
export const POSTURE_LEGAL_ONE_LINERS: Record<
  'income' | 'income_full_vacancy' | 'owner_occupied' | 'development' | 'trading' | 'operating',
  LegalNoticeModePair
> = {
  income: {
    numeric: '※ 계약 만기와 인도일은 다를 수 있으며 갱신·권리금·보증금 정산 및 운영비·제세 차감 여부를 별도 확인합니다.',
    verification: '※ 임대차 자료가 확인되지 않은 구획의 임대료·보증금 및 인도일은 실사 단계에서 별도 확인합니다.',
  },
  income_full_vacancy: {
    numeric: '※ 전 층 공실 기준(승계 보증금 0원)이며 목표 월세는 미보장이고 공실만으로 사업양도·건물분 부가세를 단정할 수 없습니다.',
    verification: '※ 공실 여부·임대차 종료 및 보증금 정산·건물분 부가세·사업양도 요건은 실사 자료로 각각 확인해야 합니다.',
  },
  owner_occupied: {
    numeric: '※ 인도 조건은 별도 확인하며 법인 취득세 중과·건물분 상각·부가세는 세무 요건에, 대출한도는 금융기관 심사에 따릅니다.',
    verification: '※ 건축물대장상 용도·면적만으로 입주 가능 시기나 실제 사옥 사용 가능 공간을 확정할 수 없습니다.',
  },
  development: {
    numeric: '※ 조례 기준(참고·인허가 확인 필요)이며 접도·일조·지구단위계획·임차 명도 조건은 별도 검토 대상입니다.',
    verification: '※ 건축 가능 규모는 도로 접면·용도지역 경계·지구단위계획 및 인허가 사전 검토 후 산정합니다.',
  },
  trading: {
    numeric: '※ 실거래와 호가는 구분 표기하며 개별 특성 미조정 단가는 시세나 향후 매각 차익을 보장하지 않습니다.',
    verification: '※ 공사 범위·견적 및 임대 조건이 확인되지 않은 상태에서 예상 매각 차익을 산출하지 않습니다.',
  },
  operating: {
    numeric: '※ 운영사 제공·미검증 실적 기준이며 위탁수수료·FF&E 적립 전 영업이익(GOP)과 소유주 순수입은 구분됩니다.',
    verification: '※ 객실 운영 실적과 위탁수수료·비품 교체 적립 및 고용 승계 조건은 결산자료·운영계약서로 확인해야 합니다.',
  },
};
