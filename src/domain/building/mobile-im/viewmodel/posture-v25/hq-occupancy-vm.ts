/**
 * @file hq-occupancy-vm.ts
 * @description 사옥형(owner_occupied) 전용 A28 점유·인도 및 공간 활용 뷰모델 (v2.5 전용).
 *
 * 원칙:
 * - 인도 상태 4구분(vacated / written_agreement / occupied_negotiating / unverified)을 절대 혼용 합산하지 않는다.
 * - 즉시 사용 가능 면적에는 'vacated' + 'written_agreement' 행만 합산한다.
 * - 전용률·수용 인원은 전용면적과 연면적이 모두 확인될 때만 표기하며, 바닥면적만 있으면 숨긴다.
 * - 반복 문구('매도인 자가사용')는 상단 인도 상태 배너 1회로 통합한다.
 */

import { isNonLeasableLeaseRow } from '../../lease-vacancy';
import { sqmToPyeong } from '@/lib/utils/area-conversion';
import {
  extractCommonSiteRiskFlags,
  POSTURE_LEGAL_ONE_LINERS,
  type SiteRiskFlagItem,
} from './fact-guards';
import { normalizeV25FloorTableRows, type V25FloorRowLike } from './layout-spec';

export type HqHandoverBucket =
  | 'vacated'
  | 'written_agreement'
  | 'occupied_negotiating'
  | 'unverified';

export interface HqOccupancyFloorRow extends V25FloorRowLike {
  bucket: HqHandoverBucket;
  areaDisplay: string;
  handoverLabel: string;
  planLabel: string;
}

export interface HqSuitabilityChip {
  label: string;
  value: string;
  note?: string;
}

export interface HqOccupancyVm {
  mode: 'numeric' | 'verification';
  bannerHeadline: string;
  bannerSubline: string;
  immediateUsableLabel: string;
  immediateUsableSub: string;
  rows: HqOccupancyFloorRow[];
  suitabilityChips: HqSuitabilityChip[];
  taxAndRiskFlags: string[];
  legalNotice: string;
}

const VACATED_RE = /(?:인도\s*완료|명도\s*완료|공실|비어\s*있음|즉시\s*입주|vacant)/i;
const AGREEMENT_RE = /(?:서면\s*합의|명도\s*합의\s*완료|인도\s*합의|퇴거\s*합의|잔금\s*시\s*명도\s*특약)/i;
const NEGOTIATING_RE = /(?:임대중|계약|임차|자가\s*사용|점유중|명도\s*협의|잔여\s*임기)/i;

function str(v: unknown): string {
  return v == null ? '' : String(v).trim();
}

function pos(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function classifyHqHandoverBucket(row: Record<string, any>): {
  bucket: HqHandoverBucket;
  label: string;
} {
  const explicit = str(row.handover_status ?? row.handoverStatus);
  if (explicit === 'vacated') return { bucket: 'vacated', label: '인도 완료 (공실)' };
  if (explicit === 'written_agreement') return { bucket: 'written_agreement', label: '명도 합의 완료' };
  if (explicit === 'occupied_negotiating') return { bucket: 'occupied_negotiating', label: '점유 중 (인도 협의)' };
  if (explicit === 'unverified') return { bucket: 'unverified', label: '인도 조건 확인 전' };

  const combined = [row.handover_basis, row.handoverBasis, row.lease_state, row.leaseState, row.note, row.notes, row.tenant_name, row.tenantName]
    .map(str)
    .join(' ');
  const isOwnerUse = /자가\s*사용/.test(combined);
  if (AGREEMENT_RE.test(combined)) {
    return { bucket: 'written_agreement', label: '서면 합의 확인' };
  }
  if (VACATED_RE.test(combined) && !NEGOTIATING_RE.test(combined)) {
    return { bucket: 'vacated', label: '인도 완료 (공실)' };
  }
  if (row.is_vacant === true && !isOwnerUse && !str(row.tenant_name ?? row.tenantName)) {
    return { bucket: 'vacated', label: '인도 완료 (공실)' };
  }
  if (isOwnerUse) {
    return { bucket: 'occupied_negotiating', label: '매도인 사용 중 · 일정 협의' };
  }
  if (NEGOTIATING_RE.test(combined) || (Number(row.rent_manwon ?? row.monthly_rent_manwon ?? 0) > 0)) {
    return { bucket: 'occupied_negotiating', label: '임차 점유 중 (협의)' };
  }
  return { bucket: 'unverified', label: '확인 전 (실사 필요)' };
}

export function buildHqOccupancyVm(params: {
  floorLeases: unknown;
  grossFloorAreaSqm?: number | null;
  exclusiveAreaSqm?: number | null;
  buildingRegister?: {
    hasViolation?: boolean;
    mainPurpose?: string | null;
    etcPurps?: string | null;
    mechanicalParkingCount?: number | null;
    selfParkingCount?: number | null;
    parkingCount?: number | null;
    elevatorCount?: number | null;
    floors?: Array<{ floor?: string; use?: string; areaSqm?: number | null }>;
  } | null;
  brokerExtras?: Record<string, any> | null;
  isBlind?: boolean;
}): HqOccupancyVm {
  const be = params.brokerExtras ?? {};
  const reg = params.buildingRegister ?? {};
  const rawLeases = Array.isArray(params.floorLeases)
    ? params.floorLeases.filter((r): r is Record<string, any> => Boolean(r && typeof r === 'object'))
    : [];

  const sourceRows: Array<HqOccupancyFloorRow> = [];
  if (rawLeases.length > 0) {
    for (const r of rawLeases) {
      if (isNonLeasableLeaseRow(r)) continue;
      const floor = str(r.floor ?? r.floor_label) || '-';
      const use = str(r.use ?? r.tenant_type ?? r.tenant_sector) || str(reg.mainPurpose) || '업무·근생';
      const areaSqm = pos(!r.area_sqm_is_proxy ? (r.area_sqm ?? r.areaSqm ?? r.exclusive_area_sqm) : null);
      const cls = classifyHqHandoverBucket(r);
      const areaDisplay =
        params.isBlind
          ? areaSqm != null
            ? `약 ${Math.round(areaSqm / 10) * 10}㎡`
            : '-'
          : areaSqm != null
            ? `${sqmToPyeong(areaSqm).toFixed(1)}평 (${areaSqm.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}㎡)`
            : '-';
      const customPlan = str(r.hq_plan ?? r.usage_plan);
      const defaultPlan =
        cls.bucket === 'vacated' || cls.bucket === 'written_agreement'
          ? '사옥 즉시 사용 후보'
          : cls.bucket === 'occupied_negotiating'
            ? /임대|임차/.test(cls.label)
              ? '만기·명도 후 사옥 전환'
              : '잔금 일정 맞춰 명도 협의'
            : '점유 관계 확인 후 결정';

      sourceRows.push({
        floor,
        use,
        status: cls.bucket,
        bucket: cls.bucket,
        areaSqm,
        areaDisplay,
        handoverLabel: cls.label,
        planLabel: customPlan || defaultPlan,
      });
    }
  } else if (Array.isArray(reg.floors) && reg.floors.length > 0) {
    for (const f of reg.floors) {
      const floor = str(f.floor) || '-';
      const use = str(f.use) || str(reg.mainPurpose) || '건축물대장 용도';
      const areaSqm = pos(f.areaSqm);
      sourceRows.push({
        floor,
        use,
        status: 'unverified',
        bucket: 'unverified',
        areaSqm,
        areaDisplay: areaSqm != null ? `${sqmToPyeong(areaSqm).toFixed(1)}평 (${areaSqm.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}㎡)` : '-',
        handoverLabel: '점유·인도 확인 전',
        planLabel: '실사 후 활용 구분',
      });
    }
  }

  // 즉시 사용 가능 면적은 오직 vacated + written_agreement 만 합산
  let confirmedImmediateSqm = 0;
  let vacatedCount = 0;
  let agreedCount = 0;
  let negotiatingCount = 0;
  let unverifiedCount = 0;

  for (const r of sourceRows) {
    if (r.bucket === 'vacated') {
      vacatedCount += 1;
      if (r.areaSqm != null) confirmedImmediateSqm += r.areaSqm;
    } else if (r.bucket === 'written_agreement') {
      agreedCount += 1;
      if (r.areaSqm != null) confirmedImmediateSqm += r.areaSqm;
    } else if (r.bucket === 'occupied_negotiating') {
      negotiatingCount += 1;
    } else {
      unverifiedCount += 1;
    }
  }

  const normalizedRows = normalizeV25FloorTableRows(sourceRows, 6).map((r) => ({
    ...r,
    areaDisplay:
      (r.mergedCount ?? 1) > 1 && r.areaSqm != null
        ? `${sqmToPyeong(r.areaSqm).toFixed(1)}평 (${r.areaSqm.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}㎡)`
        : r.areaDisplay,
  }));

  const hasConfirmedImmediate = vacatedCount + agreedCount > 0 && confirmedImmediateSqm > 0;
  const gfaSqm = pos(params.grossFloorAreaSqm) ?? 0;
  const exclSqm = pos(params.exclusiveAreaSqm) ?? 0;
  const hasExclusiveRatio = gfaSqm > 0 && exclSqm > 0 && exclSqm <= gfaSqm;
  const exclusiveRatioPct = hasExclusiveRatio ? Math.round((exclSqm / gfaSqm) * 1000) / 10 : null;

  let bannerHeadline = '';
  if (vacatedCount + agreedCount > 0 && negotiatingCount === 0 && unverifiedCount === 0) {
    bannerHeadline =
      vacatedCount > 0 && agreedCount === 0
        ? '전 층 공실 인도 가능 · 사옥 즉시 입주 검토'
        : '서면 명도 합의 완료 · 잔금 일정 맞춰 입주 가능';
  } else if (vacatedCount + agreedCount > 0) {
    bannerHeadline = `일부 층 즉시 사용 가능 (${vacatedCount + agreedCount}개 구획) · 잔여 층 인도 협의`;
  } else if (negotiatingCount > 0) {
    bannerHeadline = '매도인 자가사용 또는 임차 점유 중 · 인도 일정 매매 특약 협의';
  } else {
    bannerHeadline = '층별 점유·명도 조건 실사 확인 전 · 건축물대장 기준';
  }

  const handoverDetailText = str(be.hq_handover_note ?? be.handover_note);
  const bannerSubline = handoverDetailText
    ? handoverDetailText
    : `공실 ${vacatedCount} · 합의 ${agreedCount} · 협의 ${negotiatingCount} · 확인전 ${unverifiedCount} (확인분만 즉시 사용 면적에 합산)`;

  const immediateUsableLabel = hasConfirmedImmediate
    ? params.isBlind
      ? `약 ${Math.round(sqmToPyeong(confirmedImmediateSqm))}평대`
      : `${sqmToPyeong(confirmedImmediateSqm).toFixed(1)}평 (${Math.round(confirmedImmediateSqm).toLocaleString('ko-KR')}㎡)`
    : '인도 조건 확정 후 산정';

  const immediateUsableSub = hasConfirmedImmediate
    ? exclusiveRatioPct != null
      ? `즉시 사용 면적 · 전용률 ${exclusiveRatioPct}% (공부 기준)`
      : '즉시 사용 면적 (인도·합의 구획 합계)'
    : exclusiveRatioPct != null
      ? `대장 전용률 ${exclusiveRatioPct}% · 전용면적 미확인 시 인원 추정 생략`
      : '전용면적 미확인 시 전용률·수용인원 비표시';

  const selfP = Number(reg.selfParkingCount ?? 0) || 0;
  const mechP = Number(reg.mechanicalParkingCount ?? 0) || 0;
  const totalP = Number(reg.parkingCount ?? selfP + mechP) || 0;
  const parkingValue =
    selfP > 0 && mechP > 0
      ? `자주식 ${selfP} · 기계식 ${mechP}대`
      : mechP > 0
        ? `기계식 ${mechP}대 (입고 제원 확인)`
        : selfP > 0
          ? `자주식 ${selfP}대`
          : totalP > 0
            ? `총 ${totalP}대 (방식 확인)`
            : '대장 확인 필요';

  const elev = Number(reg.elevatorCount ?? 0) || 0;
  const signageNote = str(be.hq_signage_note ?? be.hq_signage_allowed);

  const suitabilityChips: HqSuitabilityChip[] = [
    { label: '주차 (자주식·기계식)', value: parkingValue },
    { label: '확인된 즉시 사용 면적', value: immediateUsableLabel },
    { label: '승강기', value: elev > 0 ? `${elev}대 운행` : '설치 여부 확인' },
    { label: '건물명·간판 표기', value: signageNote || '관리규약·인허가 확인 필요' },
  ];

  const siteFlags: SiteRiskFlagItem[] = extractCommonSiteRiskFlags({
    buildingRegister: reg,
    floorUses: sourceRows.map((r) => r.use),
    floorLeases: params.floorLeases,
  });

  const taxAndRiskFlags: string[] = [
    '세무 확인: 법인 취득세 중과 제외 요건 및 건물분 부가세 별도 검토 필요',
    ...siteFlags
      .filter((f) => f.key === 'violation' || f.key === 'mixed_residential')
      .map((f) => `${f.label}: ${f.detail}`),
  ];

  const mode: 'numeric' | 'verification' = hasConfirmedImmediate ? 'numeric' : 'verification';

  return {
    mode,
    bannerHeadline,
    bannerSubline,
    immediateUsableLabel,
    immediateUsableSub,
    rows: normalizedRows,
    suitabilityChips,
    taxAndRiskFlags,
    legalNotice: POSTURE_LEGAL_ONE_LINERS.owner_occupied[mode],
  };
}
