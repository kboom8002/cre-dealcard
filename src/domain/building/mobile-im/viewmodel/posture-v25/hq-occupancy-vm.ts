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
import { formatPyeong, sqmToPyeong } from '@/lib/utils/area-conversion';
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
  usableCardTitle: string;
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
  if (explicit === 'vacated') return { bucket: 'vacated', label: '인도 완료' };
  if (explicit === 'written_agreement') return { bucket: 'written_agreement', label: '서면 합의' };
  if (explicit === 'occupied_negotiating') return { bucket: 'occupied_negotiating', label: '점유 협의' };
  if (explicit === 'unverified') return { bucket: 'unverified', label: '확인 전' };

  const combined = [row.handover_basis, row.handoverBasis, row.lease_state, row.leaseState, row.note, row.notes, row.tenant_name, row.tenantName]
    .map(str)
    .join(' ');
  const isOwnerUse = /자가\s*사용/.test(combined);
  if (AGREEMENT_RE.test(combined)) {
    return { bucket: 'written_agreement', label: '서면 합의' };
  }
  if (VACATED_RE.test(combined) && !NEGOTIATING_RE.test(combined)) {
    return { bucket: 'vacated', label: '인도 완료' };
  }
  if (row.is_vacant === true && !isOwnerUse && !str(row.tenant_name ?? row.tenantName)) {
    return { bucket: 'vacated', label: '인도 완료' };
  }
  if (isOwnerUse) {
    return { bucket: 'occupied_negotiating', label: '매도인 점유(협의)' };
  }
  if (NEGOTIATING_RE.test(combined) || (Number(row.rent_manwon ?? row.monthly_rent_manwon ?? 0) > 0)) {
    return { bucket: 'occupied_negotiating', label: '임차 점유(협의)' };
  }
  return { bucket: 'unverified', label: '확인 전' };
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
            ? `${formatPyeong(areaSqm, 1)}평 (${areaSqm.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}㎡)`
            : '-';
      const customPlan = str(r.hq_plan ?? r.usage_plan);
      const isBasementOrUtility = /지하|^\s*B\d/i.test(floor) || /주차|기계|창고/.test(use);
      const isRetailLobby = /1층|근린|리테일|로비|상가/.test(`${floor} ${use}`);
      const defaultPlan =
        cls.bucket === 'vacated' || cls.bucket === 'written_agreement'
          ? isRetailLobby
            ? '로비·임대 병행 가능'
            : '사옥 즉시 입주 활용'
          : cls.bucket === 'occupied_negotiating'
            ? /임대|임차/.test(cls.label)
              ? '명도 협의 후 사옥 전환'
              : isBasementOrUtility
                ? /회의/.test(use)
                  ? '부속 회의·주차 유지'
                  : '주차·기계 설비 유지'
                : isRetailLobby
                  ? '사옥 로비·대외 공간'
                  : /임원/.test(use)
                    ? '경영진·임원실 활용'
                    : '본사 업무공간 활용'
            : '실사 후 활용 구분';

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
        areaDisplay: areaSqm != null ? `${formatPyeong(areaSqm, 1)}평 (${areaSqm.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}㎡)` : '-',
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
  let ownerUseCount = 0;
  let tenantOccupiedCount = 0;
  let unverifiedCount = 0;

  let aboveGroundSqm = 0;
  let officeOnlySqm = 0;

  for (const r of sourceRows) {
    const isBasementRow = /지하|^\s*B\d/i.test(r.floor) || /주차|기계실|전기실|창고/.test(r.use);
    if (!isBasementRow && r.areaSqm != null) {
      aboveGroundSqm += r.areaSqm;
      if (!/로비|근린생활|근생|상가|리테일/.test(r.use)) {
        officeOnlySqm += r.areaSqm;
      }
    }
    if (r.bucket === 'vacated') {
      vacatedCount += 1;
      if (r.areaSqm != null) confirmedImmediateSqm += r.areaSqm;
    } else if (r.bucket === 'written_agreement') {
      agreedCount += 1;
      if (r.areaSqm != null) confirmedImmediateSqm += r.areaSqm;
    } else if (r.bucket === 'occupied_negotiating') {
      negotiatingCount += 1;
      if (/매도인/.test(r.handoverLabel)) ownerUseCount += 1;
      else tenantOccupiedCount += 1;
    } else {
      unverifiedCount += 1;
    }
  }

  const normalizedRows = normalizeV25FloorTableRows(sourceRows, 6).map((r) => ({
    ...r,
    areaDisplay:
      (r.mergedCount ?? 1) > 1 && r.areaSqm != null
        ? `${formatPyeong(r.areaSqm, 1)}평 (${r.areaSqm.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}㎡)`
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
    bannerHeadline =
      ownerUseCount > 0 && tenantOccupiedCount === 0
        ? '전 층 매도인 자가사용 중'
        : tenantOccupiedCount > 0 && ownerUseCount === 0
          ? '기존 임차인 점유 중 · 잔금 전 명도·승계 조건 협의'
          : '매도인 자가사용·임차 혼재 점유 중 · 인도 일정 매매 특약 협의';
  } else {
    bannerHeadline = '층별 점유·명도 조건 실사 확인 전 · 건축물대장 기준';
  }

  const handoverDetailText = str(be.hq_handover_note ?? be.handover_note);
  const bannerSubline = handoverDetailText
    ? handoverDetailText
    : `공실 ${vacatedCount} · 합의 ${agreedCount} · 협의 ${negotiatingCount} · 확인전 ${unverifiedCount} (확인분만 즉시 사용 면적에 합산)`;

  const usableCardTitle = hasConfirmedImmediate
    ? '확인된 즉시 사용 면적'
    : aboveGroundSqm > 0
      ? '입주 검토 면적 (지상)'
      : '입주 가능 면적';

  const immediateUsableLabel = hasConfirmedImmediate
    ? params.isBlind
      ? `약 ${Math.round(sqmToPyeong(confirmedImmediateSqm))}평대`
      : `${formatPyeong(confirmedImmediateSqm, 1)}평 (${Math.round(confirmedImmediateSqm).toLocaleString('ko-KR')}㎡)`
    : aboveGroundSqm > 0
      ? params.isBlind
        ? `약 ${Math.round(sqmToPyeong(aboveGroundSqm))}평대`
        : `${formatPyeong(aboveGroundSqm, 1)}평 (${Math.round(aboveGroundSqm).toLocaleString('ko-KR')}㎡)`
      : '전용면적·인도일 확인 중';

  const immediateUsableSub = hasConfirmedImmediate
    ? exclusiveRatioPct != null
      ? `즉시 사용 면적 · 전용률 ${exclusiveRatioPct}% (공부 기준)`
      : '즉시 사용 면적 (인도·합의 구획 합계)'
    : officeOnlySqm > 0 && officeOnlySqm < aboveGroundSqm
      ? `업무 ${Math.round(officeOnlySqm).toLocaleString('ko-KR')}㎡ · 1층 로비·근생 ${Math.round(aboveGroundSqm - officeOnlySqm).toLocaleString('ko-KR')}㎡ · 전용면적·인도일 확정 후 산정`
      : exclusiveRatioPct != null
        ? `대장 전용률 ${exclusiveRatioPct}% · 층별 전용면적·인도일 확인 중`
        : '층별 전용면적·인도일 확인 후 수용인원 산정';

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

  const parkingChip =
    selfP === 0 && mechP === 0 && totalP > 0
      ? { label: '주차 현황', value: `총 ${totalP}대 (자주식·기계식 확인)` }
      : { label: '주차 (자주식·기계식)', value: parkingValue };
  const handoverChip =
    ownerUseCount > 0 && tenantOccupiedCount === 0 && vacatedCount + agreedCount === 0
      ? { label: '원상복구·집기 협의', value: '잔존 시설·인도 범위 계약 전 확인' }
      : {
          label: ownerUseCount > 0 && tenantOccupiedCount === 0 ? '인도 특약' : '명도·인도 특약',
          value:
            vacatedCount + agreedCount > 0
              ? '확인 구획 잔금 시 인도'
              : '잔금일 기준 매매 특약 협의',
        };

  const suitabilityChips: HqSuitabilityChip[] = [
    parkingChip,
    { label: '승강기', value: elev > 0 ? `${elev}대 운행` : '설치 여부 확인' },
    { label: '건물명·간판 표기', value: signageNote || '옥외광고물 허가·명칭 변경 확인' },
    handoverChip,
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
    usableCardTitle,
    immediateUsableLabel,
    immediateUsableSub,
    rows: normalizedRows,
    suitabilityChips,
    taxAndRiskFlags,
    legalNotice: POSTURE_LEGAL_ONE_LINERS.owner_occupied[mode],
  };
}
