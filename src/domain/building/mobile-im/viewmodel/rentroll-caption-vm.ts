/**
 * @file rentroll-caption-vm.ts
 * @description W2 — 렌트롤 공실 캡션 · 만기 분포 각주 필터의 채널 공용 ViewModel.
 *
 * 배경: 같은 문구 생성 로직이 PPTX(`a24-rentroll-stacking.ts`)와 Vector HTML(`rentroll-slide.ts`)에
 * 복사돼 있었고, 한쪽만 열 인덱스가 어긋나 R16 `IM-LIVE-06` 슬라이드 6 PPTX에서만
 * `호실 기준 100.0%`가 출력됐다. 이제 두 채널은 행 선택만 각자 하고 문장 생성은 여기서 한 번만 한다.
 *
 * 순수 모듈 (다른 도메인 모듈 import 없음).
 */

type Row = ReadonlyArray<unknown>;

const NON_LEASABLE_RE = /자가사용|비임대|기계실|설비실/;
const UNCONFIRMED_ROW_RE = /미확인|임대\s*여부\s*미확인|확인\s*중|확인\s*필요/;
const GROUPED_FLOOR_RE = /\d+\s*~\s*\d+\s*층/;
const AREA_HEADER_RE = /임대면적|계약면적|면적/;

/** 임대가능 호실(자가사용·비임대 공용/설비·미확인 제외)만 남긴다. */
export function selectLeasableRentRollRows<T extends Row>(rows: readonly T[]): T[] {
  return rows.filter((r) => {
    const joined = r.map((c) => String(c || '')).join(' ');
    return !NON_LEASABLE_RE.test(joined) && !UNCONFIRMED_ROW_RE.test(r.slice(0, 3).map((c) => String(c || '')).join(' '));
  });
}

/** 앞 3열 안에 '공실'이 있고 미확인이 아닌 행만 남긴다. */
export function selectVacantRentRollRows<T extends Row>(rows: readonly T[]): T[] {
  return rows.filter((r) => {
    const head3 = r.slice(0, 3).map((c) => String(c || ''));
    return !head3.some((c) => UNCONFIRMED_ROW_RE.test(c)) && head3.some((c) => c.includes('공실'));
  });
}

/**
 * 렌트롤 **원본(투영 전)** 헤더에서 면적 열 인덱스를 찾는다.
 * 투영된 헤더로 찾으면 빈 열이 빠져 인덱스가 어긋난다(R16 IM-LIVE-06 PPTX 결함).
 * @param fallback 헤더가 없을 때 사용할 인덱스 (헤더 없는 경로의 기존 동작 보존용)
 */
export function findLeaseAreaColIdx(rawHeaders: readonly unknown[], fallback = -1): number {
  if (rawHeaders.length === 0) return fallback;
  return rawHeaders.findIndex((h) => AREA_HEADER_RE.test(String(h || '')));
}

function parseAreaNum(cell: unknown): number {
  const n = parseFloat(String(cell ?? '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export interface OccupancyCaptionInput {
  leasableRows: readonly Row[];
  vacantRows: readonly Row[];
  /** 원본 표의 면적 열 인덱스 (<0 이면 면적 미확인) */
  leaseAreaColIdx: number;
  isV25: boolean;
}

/**
 * 임대 현황 캡션. 공실이 없거나 임대가능 호실이 없으면 빈 문자열.
 * v2.5 + 그룹 공실(`5~8층`) 이면 면적 기준 표기를 우선한다(호실 수가 층 묶음 수로 왜곡되는 것을 방지).
 */
export function buildOccupancyCaption(input: OccupancyCaptionInput): string {
  const { leasableRows, vacantRows, leaseAreaColIdx, isV25 } = input;
  if (leasableRows.length === 0 || vacantRows.length === 0) return '';

  const unitVacPct = Math.round((vacantRows.length / leasableRows.length) * 1000) / 10;
  const sumArea = (rows: readonly Row[]): number =>
    leaseAreaColIdx >= 0 ? rows.reduce((s, r) => s + parseAreaNum(r?.[leaseAreaColIdx]), 0) : 0;
  const leasableAreaSum = sumArea(leasableRows);
  const vacantAreaSum = sumArea(vacantRows);
  const areaVacPct = leasableAreaSum > 0 ? Math.round((vacantAreaSum / leasableAreaSum) * 1000) / 10 : null;
  const hasGroupedVacant = vacantRows.some((r) => GROUPED_FLOOR_RE.test(String(r?.[0] ?? '')));
  const ko = (n: number) => Math.round(n).toLocaleString('ko-KR');

  if (isV25 && hasGroupedVacant) {
    if (vacantRows.length === leasableRows.length && leasableAreaSum > 0) {
      return `임대 현황: 전 층 공실 · 표상 연면적 ${ko(leasableAreaSum)}㎡ (임대단위 구획 실사 확인)`;
    }
    if (areaVacPct !== null && leasableAreaSum > 0) {
      return `임대 현황: 공실률(면적 기준) ${areaVacPct.toFixed(1)}% · 공실 ${ko(vacantAreaSum)}㎡ / 임대가능 ${ko(leasableAreaSum)}㎡ (계약 ${leasableRows.length - vacantRows.length}개 호실)`;
    }
  }

  if (areaVacPct !== null && Math.abs(areaVacPct - unitVacPct) >= 0.5) {
    return `임대 현황: 임대가능 ${leasableRows.length}개 호실 중 공실 ${vacantRows.length}건 (면적 기준 ${areaVacPct.toFixed(1)}% · 호실 기준 ${unitVacPct.toFixed(1)}%)`;
  }
  return `임대 현황: 임대가능 ${leasableRows.length}개 호실 중 공실 ${vacantRows.length}건 (호실 기준 ${unitVacPct.toFixed(1)}%)`;
}

export interface FactsNotePanelLike {
  mode?: string;
  bars?: ReadonlyArray<unknown>;
}

/**
 * 숫자형 만기 분포 막대가 이미 그려지는 경우, 하단 각주의 중복 `만기 분포:` 문구를 숨긴다.
 * (PPTX·HTML 동일 규칙)
 */
export function filterRentrollFactsNote(rawFactsNote: string, panel?: FactsNotePanelLike | null): string {
  const note = String(rawFactsNote || '').trim();
  const hasNumericBars =
    Boolean(panel) && panel!.mode === 'numeric' && Array.isArray(panel!.bars) && panel!.bars.length > 0;
  return hasNumericBars && /^만기\s*분포\s*:/.test(note) ? '' : note;
}
