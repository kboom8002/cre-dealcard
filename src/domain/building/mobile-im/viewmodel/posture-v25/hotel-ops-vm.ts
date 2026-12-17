/**
 * @file hotel-ops-vm.ts
 * @description 운영형(operating / hospitality) 전용 A30 운영 실적 및 운영 구조 뷰모델 (v2.5 전용).
 *
 * 원칙:
 * - 객실 수 0·판매객실 0·매출 0 등 경계 조건에서 NaN/Infinity 를 산출하지 않는다.
 * - 운영 실적(OCC/ADR/매출)이 없으면 자동으로 확인형(요청 자료 목록)으로 전환한다.
 * - GOP는 정의(위탁수수료·FF&E 차감 전후)가 확인될 때만 표기한다.
 * - MPI·ARI·RGI 같은 미검증 경쟁군 지수는 넣지 않는다.
 */

import { POSTURE_LEGAL_ONE_LINERS } from './fact-guards';

export interface HotelKpiCard {
  label: string;
  value: string;
  sourceAndPeriod: string;
  accent?: boolean;
}

export interface HotelOpsVm {
  mode: 'numeric' | 'verification';
  kpis: HotelKpiCard[];
  verificationRequests: string[];
  facilityRows: Array<{ label: string; value: string }>;
  governanceRows: Array<{ label: string; value: string }>;
  gopNotice: string;
  legalNotice: string;
}

function pos(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function str(v: unknown): string {
  return v == null ? '' : String(v).trim();
}

export function buildHotelOpsVm(params: {
  askingPriceKrw: number;
  totalRooms?: number | null;
  soldRooms?: number | null;
  occPct?: number | null;
  adrKrw?: number | null;
  revparKrw?: number | null;
  annualRevenueKrw?: number | null;
  annualGopKrw?: number | null;
  gopMarginPct?: number | null;
  gopDefinitionConfirmed?: boolean | null;
  opsSource?: string | null;
  opsPeriod?: string | null;
  licenseType?: string | null;
  roomMixNote?: string | null;
  lastRenovationYear?: number | null;
  operatingStructure?: string | null;
  contractRemainingNote?: string | null;
  terminationTerms?: string | null;
  ffeReserveNote?: string | null;
  employmentSuccessionNote?: string | null;
  brokerExtras?: Record<string, any> | null;
}): HotelOpsVm {
  const be = params.brokerExtras ?? {};
  const rooms = pos(params.totalRooms);
  const soldZero = params.soldRooms === 0;
  const revZero = params.annualRevenueKrw === 0;

  const occ = soldZero ? null : pos(params.occPct);
  const adr = revZero ? null : pos(params.adrKrw);
  const annualRev = revZero ? null : pos(params.annualRevenueKrw);
  const revpar =
    revZero || soldZero
      ? null
      : pos(params.revparKrw) ?? (adr != null && occ != null ? Math.round((adr * occ) / 100) : null);

  const src = str(params.opsSource ?? be.hotel_ops_source) || '운영사·중개인 제공 (미검증)';
  const period = str(params.opsPeriod ?? be.hotel_ops_period) || '기준 기간 확인 필요';

  const pricePerRoomKrw = rooms != null && params.askingPriceKrw > 0 ? Math.round(params.askingPriceKrw / rooms) : null;
  const monthlyRevPerRoomKrw =
    rooms != null && annualRev != null ? Math.round(annualRev / 12 / rooms) : null;

  const hasOpsActuals = occ != null || adr != null || annualRev != null;

  const kpis: HotelKpiCard[] = [
    {
      label: '객실당 매매가',
      value:
        pricePerRoomKrw != null
          ? `${(pricePerRoomKrw / 100_000_000).toFixed(2)}억/실`
          : '객실 수 확인 필요',
      sourceAndPeriod: rooms != null ? `총 ${Math.round(rooms)}객실 · 매매 희망가 기준` : '건축물대장·인허가 객실 수 확인',
    },
    {
      label: '평균 가동률 (OCC)',
      value: occ != null ? `${occ.toFixed(1)}%` : soldZero ? '0% (판매 실적 확인)' : '결산 자료 확인 필요',
      sourceAndPeriod: occ != null ? `가동률 · ${src}` : '월별 객실 판매 내역 요청',
    },
    {
      label: '평균 객실요금 (ADR)',
      value: adr != null ? `${Math.round(adr).toLocaleString('ko-KR')}원` : '결산 자료 확인 필요',
      sourceAndPeriod: adr != null ? `조사 기간: ${period}` : 'OTA·직판 정산서 확인',
    },
    {
      label: 'RevPAR (가용객실당 매출)',
      value:
        revpar != null
          ? `${Math.round(revpar).toLocaleString('ko-KR')}원`
          : monthlyRevPerRoomKrw != null
            ? `월 ${Math.round(monthlyRevPerRoomKrw / 10_000).toLocaleString('ko-KR')}만 원`
            : '손익 자료 확인 후 산정',
      sourceAndPeriod:
        monthlyRevPerRoomKrw != null && revpar != null
          ? `ADR × OCC · 객실당 월 환산 ${Math.round(monthlyRevPerRoomKrw / 10_000).toLocaleString('ko-KR')}만 원 (실적 기준)`
          : revpar != null
            ? `ADR × OCC · 실적 기준 (${period})`
            : monthlyRevPerRoomKrw != null
              ? `실적 기준 · ${period}`
              : '세무 신고·결산서 대조 필요',
      accent: Boolean(monthlyRevPerRoomKrw != null || revpar != null),
    },
  ];

  const gopConf = params.gopDefinitionConfirmed === true || be.gop_definition_confirmed === true;
  const gopVal = pos(params.annualGopKrw);
  const gopMargin = pos(params.gopMarginPct);
  const gopNotice =
    gopConf && (gopVal != null || gopMargin != null)
      ? gopMargin != null
        ? `운영사 제시 마진 ${gopMargin.toFixed(1)}% 적용 추정 영업총이익(위탁수수료·비품교체적립금 차감 전 · 미검증): ${gopVal != null ? `연 ${(gopVal / 1e8).toFixed(2)}억 원` : ''}`
        : `운영사 제시 추정 영업총이익(위탁수수료·비품교체적립금 차감 전 · 미검증): ${gopVal != null ? `연 ${(gopVal / 1e8).toFixed(2)}억 원` : ''}`
      : '영업총이익은 위탁수수료·비품교체적립금 공제 범위 확인 전까지 소유주 순수입과 분리 검토합니다.';

  const verificationRequests = hasOpsActuals
    ? []
    : [
        '최근 3개년 재무제표 및 월별 손익계산서 (객실·부대수입 구분)',
        '월별 가동률(OCC)·객실 평균단가(ADR) 및 OTA·카드매출 정산 내역',
        '위탁운영·임대차 계약서 원본 (수수료·FF&E 적립·계약 해지 조건)',
        '숙박업 인허가증 및 종사자 인건비·고용 승계 명부',
      ];

  const renoYr = pos(params.lastRenovationYear ?? be.last_renovation_year);
  const facilityRows = [
    { label: '숙박 인허가 구분', value: str(params.licenseType ?? be.lodging_license_type) || '관광숙박·일반숙박·생숙 확인 필요' },
    { label: '객실 수·타입 구성', value: str(params.roomMixNote ?? be.room_mix_note) || (rooms ? `총 ${Math.round(rooms)}실 (타입별 내역 확인)` : '객실 구성표 확인 필요') },
    { label: '최종 리노베이션', value: renoYr ? `${Math.round(renoYr)}년 시공 (세부 범위 확인)` : '최종 개보수 이력 및 잔존 설비 점검' },
    { label: '영업 신고 명의·승계', value: '공중위생관리법 제3조의2 지위승계 신고·명의 확인' },
  ];

  const governanceRows = [
    { label: '운영 구조', value: str(params.operatingStructure ?? be.operating_structure) || '직영·위탁·임대 구분 확인 필요' },
    { label: '계약 잔여·해지 조건', value: str(params.contractRemainingNote ?? be.management_contract_remaining) || str(params.terminationTerms) || '계약 만료일·해지 통보기간 확인 필요' },
    { label: 'FF&E·고용 승계', value: str(params.ffeReserveNote ?? params.employmentSuccessionNote ?? be.ffe_employment_note) || '비품 교체 적립금 및 인력 승계 여부 확인' },
  ];

  const mode: 'numeric' | 'verification' = hasOpsActuals ? 'numeric' : 'verification';

  return {
    mode,
    kpis,
    verificationRequests,
    facilityRows,
    governanceRows,
    gopNotice,
    legalNotice: POSTURE_LEGAL_ONE_LINERS.operating[mode],
  };
}
