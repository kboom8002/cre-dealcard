import type PptxGenJS from 'pptxgenjs';
import * as L from '../imlib';
import { C, CD, KR, NUM, M, CW, light } from '../imlib';
import type { ProvenanceKind } from '../imlib';
import { calculateSetbackRatio, inferTenantCategory } from './a22-stacking-plan';
import type { StackingPlanFloor } from '../../types';
import { projectBasicRentRollColumns, isNumericRentRollHeader, RENTROLL_SUMMARY_CELL, isBasicRentRollHeaderRow, RENTROLL_NOTE_HEADER } from '../rentroll-area-columns';
import { formatAreaSqm, parseLeadingNumber, MASKED_TENANT_RE } from '../binder/rent-roll-table-builder';
import {
  areaUnitFromHeader,
  formatLeaseArea,
  formatLeaseAreaValue,
  rentRollUnitCaption,
  stackingAreaSuffix,
  stackingStripTitle,
} from '../binder/lease-area-format';
import { resolveAreaInputUnit, type AreaInputUnit } from '../../rentroll-meta';
import { splitFloorAndUnit } from '../../floor-unit-resolver';
import { normalizeMissing } from '../missing-values';
import {
  normalizeBuildingUseCategory,
  type BuildingRegisterFloor,
} from '@/lib/external/building-register-api';
import {
  buildOwnerOccupiedRentRollHeaders,
  applyBlindAreaColumnHeader,
  resolveRentRollUnitCaption,
} from '../../viewmodel';
import type { IncomeRentrollPanelVm } from '../../viewmodel/posture-v25/income-rentroll-panel-vm';
import {
  buildOccupancyCaption,
  filterRentrollFactsNote,
  findLeaseAreaColIdx,
  selectLeasableRentRollRows,
  selectVacantRentRollRows,
} from '../../viewmodel/rentroll-caption-vm';
import { classifyLeaseRowTriState } from '../../../tri-state-specs';

export interface ArchetypeInput {
  pres: PptxGenJS;
  slideNum: number;
  docno: string;
  watermarkText?: string;
  data: Record<string, any>;
  grade: 'A' | 'B' | 'C';
  provenance: Record<string, ProvenanceKind>;
  flags?: Record<string, any>;
}

export interface ArchetypeOutput {
  slide?: ReturnType<PptxGenJS['addSlide']>;
  warnings: string[];
  suppress?: boolean;
}

function isSuppressed(flags?: Record<string, any>, archetype?: string): boolean {
  if (!flags) return false;
  if (archetype && (flags[archetype] === false || flags[`suppress_${archetype}`] === true || flags[`hide_${archetype}`] === true)) {
    return true;
  }
  if (Array.isArray(flags.suppressedArchetypes) && archetype && flags.suppressedArchetypes.includes(archetype)) {
    return true;
  }
  return false;
}

export const STACKING_USE_PALETTE: Record<string, { fill: string; border: string; text: string }> = {
  '근린생활': { fill: 'D8E6F3', border: '3B6E9C', text: '1B365D' },
  '업무':     { fill: 'DCE4EC', border: '4A607A', text: '1E293B' },
  '판매':     { fill: 'F5E1DA', border: 'B85D43', text: '5C2415' },
  '교육':     { fill: 'E2ECE9', border: '3D7A68', text: '164237' },
  '의료':     { fill: 'E3F2FD', border: '2B6CB0', text: '1A365D' },
  '주거':     { fill: 'F3EBD8', border: '9C7A3B', text: '4A3712' },
  '숙박':     { fill: 'EDE2F3', border: '6B46C1', text: '321B59' },
  '산업/물류': { fill: 'E2E8F0', border: '64748B', text: '334155' },
  '공용/주차': { fill: 'EDF2F7', border: '94A3B8', text: '475569' },
  '공실':     { fill: 'FBEFE8', border: 'B05A2E', text: 'B05A2E' },
};

type FloorInfo = StackingPlanFloor & { _expiry?: string; area?: number };

function parseExpiryYear(text: string): string | undefined {
  if (!text) return undefined;
  const m4 = text.match(/20(2[4-9]|3[0-5])/);
  if (m4) return `20${m4[1]}`;
  const m2 = text.match(/['’]?\s*(2[4-9]|3[0-5])\b/);
  if (m2) return `20${m2[1]}`;
  return undefined;
}

// ════════════════════════════════════════
// 스태킹 도식 헬퍼 (단위 테스트용 export)
// ════════════════════════════════════════

/** 스태킹 도식의 임대 단위(호실) — 렌트롤 표 1행 = 1단위 */
export interface StackingUnit {
  unitLabel: string;
  tenant: string;
  /** ㎡, 0 = 미기재 */
  areaSqm: number;
  /** 표와 동일한 면적 문자열 (예: '209.6'), 미기재 '' */
  areaText: string;
  isVacant: boolean;
  expiryYear?: string;
  category?: string;
  /** 원천 용도 문자열 */
  useRaw?: string;
  /** 정규화된 건물용도 카테고리 ('근린생활' | '업무' | '교육' | '판매' | '주거' | '숙박' | '산업/물류' | '의료' | '공용/주차' | '공실') */
  useCategory?: string;
}

/** 물리 층 1개 = 스태킹 도식 1행 (분할 임대 호실은 같은 행에 좌우 세그먼트로 배치) */
export interface StackingFloorGroup {
  key: string;
  order: number;
  isSubterranean: boolean;
  totalArea: number;
  units: StackingUnit[];
}

/**
 * 호실 라벨 → 물리 층 키. '9F-A'·'9F-B'·'9층 901호'는 같은 '9F' 한 층으로 묶는다.
 * '3F~4F'·'1-2F' 같은 병합/범위 라벨은 원 라벨을 유지한다.
 */
export function physicalFloorKey(label: string): { key: string; order: number; isSubterranean: boolean } {
  const s = String(label ?? '').trim();
  if (/^(RF|PH|옥탑|옥상)/i.test(s)) return { key: s, order: 99, isSubterranean: false };
  // 병합/범위 층 라벨 ('3F~4F', '1-2F', '1~2층')은 원 라벨 그대로 유지
  const rangeFloorMatch = s.match(/^(B|지하\s*)?(\d+)\s*(?:F|층)?\s*[~～\-–]\s*B?\d+\s*(?:F|층)$/i);
  if (rangeFloorMatch) {
    const isSubRange = !!rangeFloorMatch[1];
    const nRange = parseInt(rangeFloorMatch[2], 10);
    return { key: s, order: isSubRange ? -nRange : nRange, isSubterranean: isSubRange };
  }
  const resolved = splitFloorAndUnit(s);
  if (resolved.floor && resolved.floor !== '-' && resolved.floor !== s) {
    return { key: resolved.floor, order: resolved.order, isSubterranean: resolved.isSubterranean };
  }
  const m = s.match(/^(B|지하\s*)?(\d+)\s*(F|층)?(.*)$/i);
  if (!m) return { key: s || '-', order: 1, isSubterranean: false };
  const isSub = !!m[1];
  const n = parseInt(m[2], 10);
  const rest = (m[4] || '').trim();
  const base = isSub ? `B${n}` : `${n}F`;
  const order = isSub ? -n : n;
  if (!rest) return { key: base, order, isSubterranean: isSub };
  // 범위/병합층 → 원 라벨 유지
  if (/^[~～]/.test(rest) || /^[-–]\s*B?\d+\s*(F|층)?$/i.test(rest)) return { key: s, order, isSubterranean: isSub };
  // 호실 접미사 (-A, _B, A, 901호, (A)) → 같은 물리 층
  if (/^[-–_·.\s(]*[A-Za-z0-9가-힣]{1,6}\)?\s*(호|호실)?$/.test(rest)) return { key: base, order, isSubterranean: isSub };
  return { key: s, order, isSubterranean: isSub };
}

/** 렌트롤 행을 최고층 → 1층 → 지하층(B1, B2) 순으로 정렬하고 합계/소계 행은 항상 맨 아래에 둔다 */
export function sortRentRollTopDown<T extends any[]>(
  rows: T[],
  isSummaryFn?: (row: T) => boolean,
): T[] {
  const summaryCheck = isSummaryFn ?? ((r: T) => Array.isArray(r) && r.some((c: any) => RENTROLL_SUMMARY_CELL.test(String(c || '').trim())));
  const decorated = rows.map((row, idx) => ({
    row,
    idx,
    isSummary: summaryCheck(row),
    order: physicalFloorKey(String(Array.isArray(row) ? (row[0] ?? '') : '')).order,
  }));
  decorated.sort((a, b) => {
    if (a.isSummary !== b.isSummary) return a.isSummary ? 1 : -1;
    if (a.isSummary && b.isSummary) return a.idx - b.idx;
    if (a.order !== b.order) return b.order - a.order;
    return a.idx - b.idx;
  });
  return decorated.map((d) => d.row);
}

/** 렌트롤 단위를 물리 층별로 묶어 아래(지하)→위 순으로 정렬 */
export function groupStackingFloors(units: StackingUnit[]): StackingFloorGroup[] {
  const map = new Map<string, StackingFloorGroup>();
  for (const u of units) {
    const pk = physicalFloorKey(u.unitLabel);
    let g = map.get(pk.key);
    if (!g) {
      g = { key: pk.key, order: pk.order, isSubterranean: pk.isSubterranean, totalArea: 0, units: [] };
      map.set(pk.key, g);
    }
    g.units.push(u);
    g.totalArea += u.areaSqm > 0 ? u.areaSqm : 0;
  }
  return [...map.values()].sort((a, b) => a.order - b.order);
}

const STACK_MIN_PT = 6.5;

function textWidthIn(text: string, pt: number, bold = false): number {
  let w = 0;
  for (const ch of String(text ?? '')) w += L.getCharWidthInches(ch, pt);
  return bold ? w * 1.06 : w;
}

/** 한 줄 고정 맞춤: 기준 글꼴에서 0.5pt씩 줄이고, 최소 글꼴에서도 넘치면 말줄임 */
export function fitSingleLine(
  text: string, widthIn: number, basePt: number, minPt = STACK_MIN_PT, bold = false,
): { text: string; fontSize: number; truncated: boolean } {
  const t = String(text ?? '');
  for (let pt = basePt; pt >= minPt - 1e-6; pt -= 0.5) {
    if (textWidthIn(t, pt, bold) <= widthIn) return { text: t, fontSize: pt, truncated: false };
  }
  const chars = Array.from(t);
  while (chars.length > 1 && textWidthIn(chars.join('') + '…', minPt, bold) > widthIn) chars.pop();
  return { text: chars.join('').trimEnd() + '…', fontSize: minPt, truncated: true };
}

/**
 * 스태킹 라벨 약어 사전 (D7-c) — 말줄임('…') 이전에 적용. 긴 순으로 매칭해 부분 치환 충돌을 막는다.
 * 의미를 바꾸지 않는 관행적 약어만 (표에는 항상 전체 표기가 남는다).
 */
const STACK_LABEL_ABBREVIATIONS: Array<[string, string]> = [
  ['제1종근린생활시설', '1종근생'],
  ['제2종근린생활시설', '2종근생'],
  ['근린생활시설', '근생'],
  ['휴게음식점', '휴게음식'],
  ['일반음식점', '음식점'],
  ['교육연구시설', '교육시설'],
  ['판매시설', '판매'],
  ['업무시설', '업무'],
  ['주식회사', '(주)'],
  ['사무소', '사무'],
  ['소매점', '소매'],
];

export function abbreviateTenantLabel(text: string): string {
  let out = String(text ?? '');
  for (const [from, to] of STACK_LABEL_ABBREVIATIONS) {
    if (out.includes(from)) out = out.split(from).join(to);
  }
  return out.replace(/\s{2,}/g, ' ').trim();
}

/** 스태킹 세그먼트 라벨: '임차인 209.60㎡' (평 모드: '임차인 63.40평') → (좁으면) '임차인' → (약어) → (최후) 말줄임 · 항상 한 줄 */
export function chooseStackLabel(
  tenant: string, areaText: string, widthIn: number, basePt: number, minPt = STACK_MIN_PT, bold = false,
  areaSuffix: '㎡' | '평' = '㎡',
): { text: string; fontSize: number } | null {
  if (widthIn < 0.16) return null;
  const short = abbreviateTenantLabel(tenant);
  const candidates = [
    ...(areaText ? [`${tenant} ${areaText}${areaSuffix}`] : []),
    tenant,
    ...(short !== tenant ? [...(areaText ? [`${short} ${areaText}${areaSuffix}`] : []), short] : []),
  ];
  for (const c of candidates) {
    for (let pt = basePt; pt >= minPt - 1e-6; pt -= 0.5) {
      if (textWidthIn(c, pt, bold) <= widthIn) return { text: c, fontSize: pt };
    }
  }
  // 본문 말줄임('…') 금지(골든 오라클): 최소 글꼴에서도 들어가지 않으면 단어 경계로 축약, 그래도 안 되면 라벨 생략 (표에는 전체 상호가 남는다)
  const words = short.split(/\s+/).filter(Boolean);
  for (let n = words.length - 1; n >= 1; n--) {
    const c = words.slice(0, n).join(' ');
    if (c.length >= 2 && textWidthIn(c, minPt, bold) <= widthIn) return { text: c, fontSize: minPt };
  }
  return null;
}

/** 숫자 셀 천 단위 구분 정규화 ('2490.3' → '2,490.3', '7600' → '7,600'), 숫자가 아니면 그대로 */
export function formatNumericCell(text: string): string {
  const s = String(text ?? '').trim();
  if (!/^-?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/.test(s)) return s;
  const dec = (s.split('.')[1] || '').length;
  const n = Number(s.replace(/,/g, ''));
  return Number.isFinite(n) ? n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) : s;
}

/** 내용 폭 기반 열폭 배분 (열 수 = 헤더 수 유지, Rule 68) — 합계 = totalW */
export function computeRentRollColumnWidths(
  headers: string[], rows: string[][], totalW: number, headerPt: number, bodyPt: number, pad = 0.14,
): number[] {
  const need = headers.map((h, c) => {
    const isCurrencyTotalCol = /보증금|월임대료|관리비|월합계|월세/.test(h);
    let w = textWidthIn(h, headerPt, true);
    for (const r of rows) {
      const measured = textWidthIn(r[c] ?? '', bodyPt, true);
      w = Math.max(w, isCurrencyTotalCol ? measured * 1.16 : measured);
    }
    // 한 열(긴 임차인명 등)이 표 폭을 독식하지 않도록 상한. D7: 텍스트 열(임차인·용도·업종·비고)은 0.30, 숫자 열은 0.24
    // Claude T2-07 (R9): Guarantee floor col >= 0.56in (40pt) and currency cols >= 0.86in (62pt)
    // so LibreOffice never wraps '합계' into '합/계' or '53,000' into '53,00/0'.
    const cap = (h === '임차인' || h === '용도' || h === '업종' || h === RENTROLL_NOTE_HEADER) ? 0.30 : 0.24;
    const minW =
      h === RENTROLL_NOTE_HEADER
        ? 1.18
        : isCurrencyTotalCol
          ? 0.86
          : c === 0
            ? 0.56
            : 0.46;
    const extraPad = isCurrencyTotalCol ? pad + 0.08 : c === 0 ? pad + 0.04 : pad;
    return Math.min(totalW * cap, Math.max(minW, w + extraPad));
  });
  const sum = need.reduce((a, b) => a + b, 0);
  const raw = sum <= totalW
    ? need.map(n => n + (totalW - sum) * (n / sum))
    : need.map(n => n * (totalW / sum));
  const rounded = raw.map(v => Math.round(v * 100) / 100);
  const diff = Math.round((totalW - rounded.reduce((a, b) => a + b, 0)) * 100) / 100;
  if (rounded.length > 0) rounded[rounded.length - 1] = Math.round((rounded[rounded.length - 1] + diff) * 100) / 100;
  return rounded;
}

function parseAreaNum(cell: string): number {
  // '209.6 (63.4평)' → 209.6 (㎡ 첫 숫자 토큰만; 평 병기 숫자를 이어붙이지 않는다)
  return parseLeadingNumber(cell);
}

export function buildA24RentrollStacking(input: ArchetypeInput): ArchetypeOutput {
  const warnings: string[] = [];
  
  const data = input.data || {};
  const stackingData = data.stackingPlan || input.data.rentRollFloors || [];
  
  // Rent roll table data
  let tableRows = data.tableRows || (data.tables?.[0]?.rows) || [];
  if (tableRows.length === 0 && Array.isArray(input.data.tables)) {
    const firstTable = input.data.tables[0];
    if (firstTable?.rows?.length > 0) {
      tableRows = firstTable.rows;
    }
  }
  
  if (isSuppressed(input.flags, 'A24')) {
    warnings.push('A24 렌트롤/스태킹 슬라이드 억제 (플래그 지정)');
    return { warnings, suppress: true };
  }

  const editionId = L.getEditionId();
  const edSpec = L.getEditionSpec();
  const isComfort = editionId === 'heritage_comfort';
  const isSwiss = editionId === 'swiss_minimal_modern';
  const isDark = edSpec.isDarkCanvas;
  const mx = L.getMarginX();
  const cw = L.getContentW();
  const layoutVariant = String(data.layoutVariant || '').trim();
  const isTableFocus = layoutVariant === 'table_focus' || layoutVariant === 'A24_TABLE_FOCUS';

  const slide = light(input.pres);
  L.head(slide, input.slideNum, input.data.kicker || 'Rent Roll', input.data.title || '임대차 현황');

  if (stackingData.length === 0 && tableRows.length === 0) {
    L.fallbackCard(slide, mx, 1.62, cw, 4.80, {
      badge: '임대차 확인 안내',
      badgeKind: 'brass',
      title: '임대차 계약 및 임대현황 확인 안내',
      leadText: '층별 세부 임대차 계약서와 월세 정산 내역은 매수 의향 접수 및 비밀유지약정(NDA) 체결 후 원본 대조로 확인하실 수 있습니다.',
      checklist: [
        '층별 임대차 계약서 원본 확인 (임대료, 관리비, 계약기간, 만기일 및 갱신 조건)',
        '보증금·월세 입금 내역 대조 (통장 거래내역, 세금계산서 및 연체 여부 확인)',
        '무상임대(렌트프리)·인테리어 지원 등 특약을 반영한 실질 월세 확인',
        '상가임대차보호법상 계약갱신요구권 행사 가능 여부 및 명도·재계약 조건 점검',
      ],
      icon: 'document',
    });
    if (input.watermarkText) L.watermark(slide, input.watermarkText, false);
    L.foot(slide, input.slideNum, input.docno);
    warnings.push('A24 렌트롤 데이터 없음 — 임대차 실사 대체 카드 삽입');
    return { slide, warnings };
  }

  // ─── 공통 프레임 ───
  // 표와 스태킹 도식의 상단(헤더 행)·하단(합계 행)을 정렬한다.
  // Rule 65: 스태킹 플랜 ≤ 2.2", 렌트롤 표 ≥ 9.0"
  const isOwnerOccupiedOnly = Boolean(data.isOwnerOccupiedOnly);
  const hasV25IncomePanelEarly = Boolean(data.v25IncomePanel) && !isOwnerOccupiedOnly;
  const topY = isTableFocus ? 2.22 : (hasV25IncomePanelEarly && tableRows.length >= 8 ? 1.64 : 1.80);
  // 중개인 입력 '매입 후 전략' (broker-extras-slides.applyBrokerRentRollPlan) — 있으면 하단에 박스 영역을 예약
  const brokerPlan: string[] = Array.isArray(data.brokerPostAcquisitionPlan)
    ? data.brokerPostAcquisitionPlan.map((s: any) => String(s ?? '').trim()).filter(Boolean).slice(0, 4)
    : [];
  const planBoxH = brokerPlan.length > 0 ? 0.34 + brokerPlan.length * 0.22 + 0.08 : 0;
  // v1.5 §9.1 각주: body.rentroll_checks 의 계산된 사실(V06·V07~V09)만 8pt 한 줄 — 있을 때만 하단 영역(SAFE_BOTTOM 이내)을 예약
  const isNonLeasableTableRow = (r: any[]): boolean => {
    if (isOwnerOccupiedOnly) return false;
    const labelStr = [r?.[1], r?.[2]].map((c: any) => String(c ?? '')).join(' ');
    if (!/(비임대|기계실|전기실|발전기실|주차장|공용부)/.test(labelStr)) return false;
    const depNum = parseFloat(String(r?.[5] ?? '').replace(/,/g, '').trim());
    const rentNum = parseFloat(String(r?.[6] ?? '').replace(/,/g, '').trim());
    return (!Number.isFinite(depNum) || depNum <= 0) && (!Number.isFinite(rentNum) || rentNum <= 0);
  };
  const numCell = (c: any) => {
    const m = String(c ?? '').match(/\d[\d,]*(?:\.\d+)?/);
    return m ? parseFloat(m[0].replace(/,/g, '')) : NaN;
  };
  const preSummaryRows: any[][] = Array.isArray(data.fullTableRowsForSummary) ? data.fullTableRowsForSummary : tableRows;
  const preNonLeasable = preSummaryRows.filter((r: any) => Array.isArray(r) && isNonLeasableTableRow(r));
  let breakdownNote = '';
  let prominentReconcileNote = '';
  const unitSymPre = data.areaInputUnit === 'pyeong' ? '평' : '㎡';
  const f2Pre = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (isOwnerOccupiedOnly && preSummaryRows.length > 0) {
    const isBmt = (r: any[]) => /지하|^\s*B\d/i.test(String(r?.[0] ?? ''));
    const groundA = preSummaryRows
      .filter((r: any) => Array.isArray(r) && !isBmt(r))
      .reduce((acc, r) => {
        const a = numCell(r[3]);
        return Number.isFinite(a) ? acc + a : acc;
      }, 0);
    const basementA = preSummaryRows
      .filter((r: any) => Array.isArray(r) && isBmt(r))
      .reduce((acc, r) => {
        const a = numCell(r[3]);
        return Number.isFinite(a) ? acc + a : acc;
      }, 0);
    if (groundA > 0 && basementA > 0) {
      breakdownNote = `※ 지상층 사용면적 ${f2Pre(groundA)}${unitSymPre} + 지하층(주차·회의·기계실) ${f2Pre(basementA)}${unitSymPre} = 총 연면적 ${f2Pre(groundA + basementA)}${unitSymPre}`;
    }
  } else if (preNonLeasable.length > 0 && preSummaryRows.length > preNonLeasable.length) {
    const isVacantTableRow = (r: any[]): boolean =>
      !isOwnerOccupiedOnly && !isNonLeasableTableRow(r) && r.slice(0, 3).some((c: any) => String(c ?? '').includes('공실'));
    const nonLeaseA = preNonLeasable.reduce((acc, r) => {
      const a = numCell(r[3]);
      return Number.isFinite(a) ? acc + a : acc;
    }, 0);
    const vacantA = preSummaryRows
      .filter((r: any) => Array.isArray(r) && isVacantTableRow(r))
      .reduce((acc, r) => {
        const a = numCell(r[3]);
        return Number.isFinite(a) ? acc + a : acc;
      }, 0);
    const leasedA = preSummaryRows
      .filter((r: any) => Array.isArray(r) && !isNonLeasableTableRow(r) && !isVacantTableRow(r))
      .reduce((acc, r) => {
        const a = numCell(r[3]);
        return Number.isFinite(a) ? acc + a : acc;
      }, 0);
    if (nonLeaseA > 0 && leasedA > 0) {
      if (data.isV25) {
        prominentReconcileNote = vacantA > 0
          ? `면적 대조: 계약 임대 ${f2Pre(leasedA)}${unitSymPre} + 공실 ${f2Pre(vacantA)}${unitSymPre} + 비임대 공용·설비 ${f2Pre(nonLeaseA)}${unitSymPre} = 총 연면적 ${f2Pre(leasedA + vacantA + nonLeaseA)}${unitSymPre}`
          : `면적 대조: 계약 임대 ${f2Pre(leasedA)}${unitSymPre} + 비임대 공용·설비 ${f2Pre(nonLeaseA)}${unitSymPre} = 총 연면적 ${f2Pre(leasedA + nonLeaseA)}${unitSymPre}`;
      } else {
        breakdownNote = `※ 계약 임대면적 합계 ${f2Pre(leasedA + vacantA)}${unitSymPre} + 비임대 공용·설비 ${f2Pre(nonLeaseA)}${unitSymPre} = 총 연면적 ${f2Pre(leasedA + vacantA + nonLeaseA)}${unitSymPre}`;
      }
    }
  } else if (data.isV25 && !isOwnerOccupiedOnly && !data.isBlind && String(data.summaryRowLabel || '') !== '본 면 소계' && unitSymPre === '㎡' && preSummaryRows.length > 0 && Number(data.grossFloorAreaSqm) > 0) {
    const leasedOnlyA = preSummaryRows.reduce((acc, r) => {
      const a = numCell(r?.[3]);
      return Number.isFinite(a) ? acc + a : acc;
    }, 0);
    const totalGfaPre = Number(data.grossFloorAreaSqm);
    if (leasedOnlyA > 0 && totalGfaPre > leasedOnlyA + 15) {
      const unlistedDiff = totalGfaPre - leasedOnlyA;
      prominentReconcileNote = `면적 대조: 계약 임대 ${f2Pre(leasedOnlyA)}㎡ + 미임대·공용·설비(미구분) ${f2Pre(unlistedDiff)}㎡ = 총 연면적 ${f2Pre(totalGfaPre)}㎡`;
    }
  }
  const reconcileBarH = prominentReconcileNote ? 0.30 : 0;
  const v25PanelEarly = !isOwnerOccupiedOnly
    ? (data.v25IncomePanel as IncomeRentrollPanelVm | undefined)
    : undefined;
  const rawFactsNote = typeof data.rentrollFactsNote === 'string' ? data.rentrollFactsNote.trim() : '';
  const filteredRawFactsNote = filterRentrollFactsNote(rawFactsNote, v25PanelEarly);
  const factsNote = [filteredRawFactsNote, breakdownNote].filter(Boolean).join('  |  ');
  const factsH = factsNote ? (isComfort ? 0.24 : 0.20) : 0;
  const bottomLimit = 6.62 - factsH - (!hasV25IncomePanelEarly ? reconcileBarH : 0) - (planBoxH > 0 ? planBoxH + 0.10 : 0); // SAFE_BOTTOM(6.75) 이내
  var spX = mx;
  const hideStackingPlan = Boolean(data.hideStackingPlan) || isTableFocus || isComfort;
  const spW = hideStackingPlan ? 0 : 2.20;
  const gap = hideStackingPlan ? 0 : 0.25;
  const tbX = hideStackingPlan ? mx : mx + spW + gap;
  const tbW = hideStackingPlan ? cw : cw - spW - gap; // ≈ 9.64" (전폭 모드 시 cw)
  var spX = mx;

  // binder(rent-roll-table-builder / core-binders)가 만든 R2 10열(+선택 비고 11열) 표인지 — 단위(㎡|평·만원)가 확정된 표
  // 면적 머리글은 '임대면적(㎡)'|'임대면적(평)' — stem 접두어로 비교 (완전 일치 금지)
  const isR2BinderTable = isBasicRentRollHeaderRow(data.tableHead);
  // 표시 단위: 표 머리글의 단위 꼬리표가 정본(화면에 보이는 것), 없으면 data.areaInputUnit, 없으면 ㎡
  const areaUnit: AreaInputUnit = (isR2BinderTable ? areaUnitFromHeader(data.tableHead[3]) ?? areaUnitFromHeader(data.tableHead[4]) : null)
    ?? resolveAreaInputUnit({ area_input_unit: data.areaInputUnit });
  const isSummaryRowOf = (r: any[]) => r.some((c: any) => RENTROLL_SUMMARY_CELL.test(String(c || '').trim()));

  // --- 표 모델 (그리기 전에 행 수·행 높이를 확정해 스태킹 도식과 정렬) ---
  let rawRows: any[][] = [];
  let displayRows: any[][] = [];
  let truncated = false;
  let totalCount = 0;
  // D45: Dynamic row height to fit more rows (up to 18 rows comfortably)
  const maxRowsToFit = planBoxH > 0
    ? Math.max(8, Math.min(18, Math.floor((bottomLimit - topY - 0.22) / 0.22) - 1))
    : 18;

  if (tableRows.length > 0) {
    rawRows = tableRows.map((row: any) => {
      const newRow = [...row];
      // Do not splice for 12 columns. Assuming tableRows provides exactly 12 columns.
      return newRow;
    });

    // First row might be header — D45: '층수'/'층' 단독이 아니라 헤더 키워드 2개 이상 매칭 시에만 제거
    // B1층, 1층 등 실데이터가 '층'을 포함하므로 단순 includes('층')으로는 오탐
    const firstRowStr = (rawRows[0] || []).map((c: any) => String(c || '').trim());
    const headerKeywords = ['층수', '면적', '임차인', '보증금', '월세', '계약종료', '관리비', '호실', '업종'];
    const headerMatches = firstRowStr.filter((cell: string) => headerKeywords.some(kw => cell.includes(kw)));
    if (headerMatches.length >= 2 && !firstRowStr.some((c: string) => c.includes('비공개'))) {
      rawRows.shift();
    }

    // D7 Fix: 합계 행이 없으면 자동 합산 추가
    const hasSummaryRow = rawRows.some((r: any) => isSummaryRowOf(r));
    if (!hasSummaryRow && !data.skipAutoSummaryRow && rawRows.length > 0) {
      // 숫자로 읽힌 셀이 하나라도 있으면 합계를 표기 (행이 '0'이면 합계도 '0' — 행/합계 표기 일관성)
      const sums = { area: 0, exc: 0, deposit: 0, rent: 0, mgmt: 0, month: 0 };
      const seen = { deposit: false, rent: false, mgmt: false, month: false };
      const num = (c: any) => {
        // 첫 숫자 토큰 ('209.6 (63.4평)' → 209.6). 숫자가 없으면 NaN ('-', '〃')
        const m = String(c ?? '').match(/\d[\d,]*(?:\.\d+)?/);
        return m ? parseFloat(m[0].replace(/,/g, '')) : NaN;
      };
      const summaryRowsSource = Array.isArray(data.fullTableRowsForSummary) ? data.fullTableRowsForSummary : rawRows;
      let nonLeasableArea = 0;
      for (const r of summaryRowsSource) {
        const nonLeaseRow = isNonLeasableTableRow(r);
        const a = num(r[3]);
        if (!isNaN(a)) {
          if (nonLeaseRow) nonLeasableArea += a;
          else sums.area += a;
        }
        const e = num(r[4]); if (!isNaN(e) && !nonLeaseRow) sums.exc += e;
        const d = num(r[5]); if (!isNaN(d)) { sums.deposit += d; seen.deposit = true; }
        const rt = num(r[6]); if (!isNaN(rt)) { sums.rent += rt; seen.rent = true; }
        const mt = num(r[7]); if (!isNaN(mt)) { sums.mgmt += mt; seen.mgmt = true; }
        const tot = num(r[8]); if (!isNaN(tot)) { sums.month += tot; seen.month = true; }
      }
      const totalMonthlySum = (sums.month > 0 ? sums.month : (sums.rent + sums.mgmt));
      const money = (v: number, isSeen: boolean) => {
        if (!isSeen) return '-';
        const rounded1 = Math.round(v * 10) / 10;
        if (Math.abs(rounded1 - Math.round(rounded1)) > 1e-4) {
          return rounded1.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
        }
        return Math.round(rounded1).toLocaleString('en-US');
      };
      // 합계 면적 = **행에 표기된 값(입력 단위)의 합** (평 모드에서도 같은 단위, '(N평)' 병기 없음 — §9.1)
      // 정밀도: 행 면적 셀의 소수 자리(binder 표는 2자리, 레거시 표는 1자리)를 따른다.
      const areaDec = Math.min(2, Math.max(1, ...rawRows.flatMap((r: any[]) => [r[3], r[4]]).map((c: any) => {
        const m = String(c ?? '').match(/\d[\d,]*\.(\d+)/);
        return m ? m[1].length : 0;
      })));
      const roundDec = (v: number) => Math.round(v * 10 ** areaDec) / 10 ** areaDec;
      sums.area = roundDec(sums.area);
      sums.exc = roundDec(sums.exc);
      const sliceNonLeasable = summaryRowsSource.filter(isNonLeasableTableRow).length;
      const effectiveNonLeasable =
        sliceNonLeasable > 0
          ? sliceNonLeasable
          : /(?:본\s*면\s*)?소계/.test(String(data.summaryRowLabel || ''))
            ? 0
            : (Number(data.nonLeasableRowCount) > 0 && Number(data.nonLeasableRowCount) < summaryRowsSource.length
              ? Number(data.nonLeasableRowCount)
              : 0);
      // 합계 면적 정밀도 정합(㎡ 모드 한정): 비임대 면적이 없는 경우에만 대장 연면적과 스냅 대조.
      const regTotal = Number(data.registerTotalAreaSqm);
      const areaRows = summaryRowsSource.filter((r: any[]) => !isNaN(num(r[3]))).length;
      const snapToRegister = nonLeasableArea === 0 && areaUnit === 'sqm' && Number.isFinite(regTotal) && regTotal > 0 && sums.area > 0
        && Math.abs(sums.area - regTotal) <= areaRows * 0.5 * 10 ** -areaDec + 1e-6;
      const totalArea = snapToRegister ? regTotal : sums.area;
      const fmtTotalArea = (v: number) => snapToRegister
        ? v.toLocaleString('en-US', { minimumFractionDigits: areaDec, maximumFractionDigits: 2 })
        : formatLeaseAreaValue(v, { decimals: areaDec });

      // Claude T2-06 (R9): Include 자가사용 in unit denominator to match PPTX Slide 7, PDF Slide 6, and Web IM ('확인 6/7호실')
      const unitScopeSummaryRows = summaryRowsSource.filter(
        (r: unknown[]) =>
          !isNonLeasableTableRow(r) &&
          !/비임대|기계실|설비실/.test(r.map((x: unknown) => String(x || '')).join(' ')),
      );
      const totalLeasableCnt = Math.max(0, summaryRowsSource.length - effectiveNonLeasable);
      const unconfirmedSummaryCnt = unitScopeSummaryRows.filter(
        (r: unknown[]) => classifyLeaseRowTriState(r) === 'unconfirmed',
      ).length;
      const confirmedStatusCnt = Math.max(0, unitScopeSummaryRows.length - unconfirmedSummaryCnt);
      const occupiedSummaryRows = unitScopeSummaryRows.filter(
        (r: unknown[]) =>
          classifyLeaseRowTriState(r) !== 'unconfirmed' &&
          !/공실/.test(r.map((x: unknown) => String(x || '')).join(' ')),
      );
      const confirmedSummaryRentCnt = occupiedSummaryRows.filter((r: unknown[]) => {
        if (!isNaN(num(r[6]))) return true;
        const rowJoined = r.map((x: unknown) => String(x || '')).join(' ');
        return /〃|전세|통합\s*포함|금액\s*합산|합산\s*반영|통합\s*계약|일괄\s*계약|무상\s*임대/.test(rowJoined);
      }).length;
      const computedUnitCountLabel =
        unconfirmedSummaryCnt > 0
          ? `확인 ${confirmedStatusCnt}/${unitScopeSummaryRows.length}호실 (미확인 ${unconfirmedSummaryCnt}호실 제외)`
          : occupiedSummaryRows.length > 0 && confirmedSummaryRentCnt < occupiedSummaryRows.length
            ? `${totalLeasableCnt}개 호실 (${confirmedSummaryRentCnt}/${occupiedSummaryRows.length} 확인)`
            : `${totalLeasableCnt}개 호실`;

      const hasExtraNoteCol = rawRows.some((r: any) => Array.isArray(r) && r.length >= 11);
      rawRows.push([
        data.summaryRowLabel || '합계',
        String(data.summaryUnitCountLabel || '').trim() || computedUnitCountLabel,
        '-',
        sums.area > 0 ? fmtTotalArea(totalArea) : '-',
        sums.exc > 0 ? formatLeaseAreaValue(sums.exc, { decimals: areaDec }) : '-',
        money(sums.deposit, seen.deposit),
        money(sums.rent, seen.rent),
        money(sums.mgmt, seen.mgmt),
        money(totalMonthlySum, seen.month || seen.rent || seen.mgmt),
        '-',
        ...(hasExtraNoteCol ? [''] : []),
      ]);
    }

    rawRows = sortRentRollTopDown(rawRows, isSummaryRowOf);
    displayRows = rawRows;
    totalCount = rawRows.length;
    if (rawRows.length > maxRowsToFit) {
      const summaryRow = rawRows.find((r: any) => isSummaryRowOf(r));
      displayRows = rawRows.filter((r: any) => !isSummaryRowOf(r)).slice(0, maxRowsToFit - 1);
      if (summaryRow) displayRows.push(summaryRow);
      truncated = true;
    }
  }

  const hasTable = displayRows.length > 0;
  const totalRenderRows = displayRows.length + 1; // +1 for header
  const tableBudgetH = bottomLimit - topY - (truncated ? 0.22 : 0);
  // Compact / balanced 2-page rent-roll tables (<=9 total rows incl. header+summary) expand rowH up to 0.45"
  // to stay balanced (<30% bottom blank) while keeping >=10-row decks bit-for-bit identical.
  const hasV25IncomePanel = Boolean(data.v25IncomePanel) && !isOwnerOccupiedOnly;
  const maxRowH = hasV25IncomePanel
    ? (totalRenderRows <= 4 ? 0.42 : totalRenderRows <= 6 ? 0.38 : totalRenderRows <= 8 ? 0.34 : 0.255)
    : hideStackingPlan
      ? (totalRenderRows <= 6 ? 0.54 : totalRenderRows <= 9 ? 0.46 : 0.36)
      : (totalRenderRows <= 6 ? 0.50 : totalRenderRows <= 9 ? 0.45 : 0.36);
  const rowH = hasTable ? Math.max(0.22, Math.min(maxRowH, tableBudgetH / totalRenderRows)) : 0.32;
  const bodyFontSize = isComfort
    ? (rowH >= 0.34 ? 11.4 : 10.4)
    : hideStackingPlan
      ? (rowH >= 0.44 ? 11.8 : rowH >= 0.36 ? 11.0 : rowH >= 0.28 ? 9.8 : rowH >= 0.24 ? 8.8 : 8.2)
      : (rowH >= 0.42 ? 9.8 : rowH >= 0.32 ? 8.8 : rowH >= 0.28 ? 8.2 : rowH >= 0.25 ? 7.8 : 7.5);
  const headerFontSize = isComfort
    ? 11.4
    : hideStackingPlan
      ? (rowH >= 0.44 ? 11.6 : rowH >= 0.32 ? 10.8 : bodyFontSize + 0.4)
      : (rowH >= 0.42 ? 10.2 : rowH >= 0.30 ? 9.2 : bodyFontSize + 0.4);
  const minCellPt = isComfort ? 9.8 : rowH >= 0.32 ? 8.5 : 7.5;
  const summaryInDisplay = hasTable && isSummaryRowOf(displayRows[displayRows.length - 1]);
  const bodyRowCount = displayRows.length - (summaryInDisplay ? 1 : 0);

  if (isTableFocus && hasTable) {
    // A24_TABLE_FOCUS: 전폭 상세 렌트롤 테이블 상단에 임대차 핵심 요약 배너 배치
    const summaryRowRef = displayRows.find((r: any) => isSummaryRowOf(r));
    const totalRoomsLabel = summaryRowRef?.[1] ? String(summaryRowRef[1]) : `${bodyRowCount}개 호실`;
    const depSumLabel = summaryRowRef?.[5] && summaryRowRef[5] !== '-' ? `${summaryRowRef[5]}만원` : '-';
    const rentSumLabel = summaryRowRef?.[6] && summaryRowRef[6] !== '-' ? `${summaryRowRef[6]}만원` : '-';
    const stripCells = [
      { label: '집계 호실', value: totalRoomsLabel },
      { label: '보증금 합계', value: depSumLabel },
      { label: '월 임대료 합계', value: rentSumLabel },
    ];
    const cellGap = 0.16;
    const cellW = (cw - cellGap * 2) / 3;
    stripCells.forEach((sc, idx) => {
      const cx = mx + idx * (cellW + cellGap);
      slide.addShape('rect', {
        x: cx, y: 1.44, w: cellW, h: 0.44,
        fill: { color: isDark ? edSpec.surfaceHex : C.tint },
        line: { color: C.line, width: 0.65 },
      });
      slide.addText(sc.label, {
        x: cx + 0.14, y: 1.44, w: cellW * 0.44, h: 0.44,
        fontFace: KR, fontSize: isComfort ? 10.0 : 9.2, bold: true, color: C.mute, valign: 'middle', margin: 0,
      });
      slide.addText(sc.value, {
        x: cx + cellW * 0.44, y: 1.44, w: cellW * 0.52, h: 0.44,
        fontFace: KR, fontSize: isComfort ? 11.2 : 10.5, bold: true, color: C.ink, align: 'right', valign: 'middle', margin: 0,
      });
    });
  }

  // --- Left Panel: Stacking Plan ---
  // R8: 스태킹 도식 바 내부에는 임차인 상호나 면적 수치 대신 정규화된 건물용도 카테고리(근린생활/업무/교육 등)만 표시
  const FLOOR_PATTERN = /^(B?\d+F?|지상|지하|옥탑|PH|RF|\d+층)/i;
  const stackRows = (Array.isArray(data.fullTableRowsForStacking) ? data.fullTableRowsForStacking : rawRows).filter((r: any[]) => !isSummaryRowOf(r));
  const tableIsFloorBased = stackRows.length > 0 && FLOOR_PATTERN.test(String(stackRows[0]?.[0] || '').trim());
  let units: StackingUnit[] = [];
  let unitsAreInInputUnit = false;

  const fallbackMainPurpose = String(
    data.mainPurpose ||
      data.enrichment?.buildingRegister?.mainPurpose ||
      data.ssot?.main_purpose ||
      data.building?.main_purpose ||
      '',
  ).trim();
  const buildingFloors: BuildingRegisterFloor[] = Array.isArray(data.buildingFloors)
    ? data.buildingFloors
    : Array.isArray(data.enrichment?.buildingRegister?.floors)
      ? data.enrichment.buildingRegister.floors
      : [];

  const resolveFloorUseFromRegister = (floorLabel: string): string | undefined => {
    if (buildingFloors.length === 0) return undefined;
    const pk = physicalFloorKey(floorLabel);
    const matched = buildingFloors.find((f) =>
      pk.isSubterranean
        ? f.flrGb === '지하' && f.flrNo === Math.abs(pk.order)
        : f.flrGb === '지상' && f.flrNo === pk.order,
    );
    if (!matched) return undefined;
    return matched.etcPurpose || matched.mainPurpose || undefined;
  };

  if (tableIsFloorBased && (isR2BinderTable || stackingData.length === 0)) {
    unitsAreInInputUnit = true;
    // F4 fix: 첫 행의 r[0]이 층 패턴에 맞는 경우만 스태킹 플랜으로 변환
    // ssot_summary 합성 행("월 임대료 합계" 등)이 층 이름으로 둔갑하는 시각 오염 방지
    units = stackRows.map((r: any[]) => {
      const floor = String(r[0] || '').trim();
      // R2 10열: [층, 임차인, 용도, 임대면적, 전용면적, 보증금, 월임대료, 관리비, 월합계, 만기일]
      // 레거시 12열: [층, 호실, 용도, 임차인, 면적, …, 만기(11)]
      const is12Col = r.length >= 12;
      const is7Col = !isR2BinderTable && r.length === 7;
      const tenantRaw = String(r[is12Col ? 3 : 1] || '').trim();
      const leaseCell = String(r[is12Col ? 4 : is7Col ? 2 : 3] || '').trim();
      const excCell = is12Col || is7Col ? '' : String(r[4] || '').trim();
      const expiry = String(r[is12Col ? 11 : is7Col ? 6 : 9] || '').trim();
      // 임대면적 우선, 미기재 시 전용면적 (표에 실제 기입된 값만 사용)
      const areaCell = parseAreaNum(leaseCell) > 0 ? leaseCell : excCell;
      const area = parseAreaNum(areaCell);
      const areaToken = (String(areaCell).match(/\d[\d,]*(?:\.\d+)?/) ?? [''])[0];
      const isVac = tenantRaw.includes('공실') || floor.includes('공실');
      const useRaw = String(r[is7Col ? 1 : 2] || '').trim();
      const isMaskedCell = MASKED_TENANT_RE.test(tenantRaw) || tenantRaw === '상호 비공개';
      const label = !isVac && isMaskedCell && useRaw && useRaw !== '-' ? useRaw : tenantRaw;
      const regUse = resolveFloorUseFromRegister(floor);
      const rawUseHint = regUse || (useRaw && useRaw !== '-' ? `${useRaw} ${tenantRaw}` : tenantRaw);
      const useCategory = isVac
        ? '공실'
        : normalizeBuildingUseCategory(rawUseHint, fallbackMainPurpose);
      return {
        unitLabel: floor,
        tenant: isVac ? '공실' : (label || '-'),
        areaSqm: area,
        areaText: area > 0 ? formatNumericCell(areaToken) : '',
        isVacant: isVac,
        expiryYear: parseExpiryYear(expiry) || parseExpiryYear(tenantRaw),
        useRaw: useRaw && useRaw !== '-' ? useRaw : undefined,
        useCategory,
      };
    });
  } else if (stackingData.length > 0) {
    units = (stackingData as FloorInfo[]).map((f: any) => {
      const floor = String(f.floor ?? '');
      const area = Number(f.leasableAreaM2 ?? f.floorAreaM2 ?? f.exclusiveAreaM2 ?? f.area) || 0;
      const isVac = !!f.isVacant || String(f.tenant || '').includes('공실');
      const regUse = resolveFloorUseFromRegister(floor);
      const rawUseHint = regUse || String(f.use || f.category || f.tenant || '');
      const useCategory = isVac
        ? '공실'
        : normalizeBuildingUseCategory(rawUseHint, fallbackMainPurpose);
      return {
        unitLabel: floor,
        tenant: isVac ? '공실' : String(f.tenant || f.use || '-'),
        areaSqm: area > 0 ? area : 0,
        areaText: area > 0 ? formatLeaseArea(area, areaUnit) : '',
        isVacant: isVac,
        expiryYear: f.expiryYear ? String(f.expiryYear) : parseExpiryYear(String(f.tenant || '')),
        category: f.category,
        useCategory,
      };
    });
  }
  // 층 패턴이 아니면 units를 빈 배열로 유지 → 좌측 스태킹 도식 생략, 우측 테이블만 렌더링

  // 같은 물리 층(9F-A·9F-B)은 한 행으로 묶는다 — 지하(B)부터 지상 순서로 바닥에서 위로 정렬
  let groups = hideStackingPlan ? [] : groupStackingFloors(units);
  if (groups.length > 14) {
    // 초고층: 지하층을 1행으로 압축 (임의 용도 라벨을 만들지 않고 층수만 표기)
    const subs = groups.filter(g => g.isSubterranean);
    if (subs.length > 1) {
      const subArea = subs.reduce((a, g) => a + g.totalArea, 0);
      const merged: StackingFloorGroup = {
        key: `B${subs.length}~B1`,
        order: -1,
        isSubterranean: true,
        totalArea: subArea,
        units: [{
          unitLabel: `B${subs.length}~B1`,
          tenant: `지하 ${subs.length}개층`,
          areaSqm: subArea,
          areaText: subArea > 0
            ? (unitsAreInInputUnit ? formatLeaseAreaValue(subArea, { decimals: 2 }) : formatLeaseArea(subArea, areaUnit))
            : '',
          isVacant: false,
          category: 'parking',
          useCategory: '공용/주차',
        }],
      };
      groups = [merged, ...groups.filter(g => !g.isSubterranean)];
    }
  }

  if (groups.length > 0) {
    const G = groups.length;
    const bandH = rowH; // 헤더 띠·범례 띠 = 표 헤더 행·합계 행과 같은 높이
    const bodyTop = topY + bandH;
    const maxBodyH = Math.max(0.5, bottomLimit - topY - bandH * 2);
    const targetBodyH = hasTable ? bodyRowCount * rowH : maxBodyH;
    const spPad = G <= 10 ? 0.08 : 0.03;
    const maxInnerH = Math.max(0.4, maxBodyH - spPad * 2);
    const targetInnerH = Math.max(0.4, targetBodyH - spPad * 2);
    const lo = Math.min(0.22, maxInnerH / G);
    const hi = Math.min(0.62, maxInnerH / G);
    const hPerFloor = Math.min(hi, Math.max(lo, targetInnerH / G));
    const bodyH = G * hPerFloor;
    const panelBodyH = bodyH + spPad * 2;
    const barsTop = bodyTop + spPad;

    // 헤더 띠 (표 헤더 행과 동일 높이·색) — 단위 명시
    const spHeaderBg = isDark ? edSpec.tableHeaderBg : isSwiss ? C.bg : C.ink;
    const spHeaderFg = isDark ? edSpec.tableHeaderFg : isSwiss ? C.ink : C.bg;
    slide.addShape('rect', {
      x: spX, y: topY, w: spW, h: bandH,
      fill: { color: spHeaderBg }, line: { color: isSwiss ? C.line : spHeaderBg, width: 0.6 },
    });
    const stripTitle = stackingStripTitle(areaUnit);
    const stripMaxPt = bandH < 0.26 ? Math.min(headerFontSize, 8.0) : headerFontSize;
    slide.addText(stripTitle, {
      x: spX, y: topY, w: spW, h: bandH,
      fontSize: fitSingleLine(stripTitle, spW * 0.84, stripMaxPt, rowH >= 0.30 ? 8.0 : 6.5, true).fontSize,
      bold: true, color: spHeaderFg, align: 'center', valign: 'middle', fontFace: KR, margin: 0, wrap: false,
    });

    // 스태킹 본문 패널 배경·테두리 — 상하 여백과 시각적 경계 제공
    slide.addShape('rect', {
      x: spX, y: bodyTop, w: spW, h: panelBodyH,
      fill: { color: isDark ? edSpec.surfaceHex : isSwiss ? C.bg : 'FAFBFD' }, line: { color: C.line, width: 0.55 },
    });

    // R8: 건물용도 카테고리 색상 및 범례 수집
    const usedCategories: string[] = [];
    let hasVacant = false;
    groups.forEach(g => g.units.forEach(u => {
      if (u.isVacant) {
        hasVacant = true;
        return;
      }
      const cat = u.useCategory || normalizeBuildingUseCategory(u.useRaw || u.tenant, fallbackMainPurpose);
      if (cat && cat !== '공실' && !usedCategories.includes(cat)) {
        usedCategories.push(cat);
      }
    }));

    // 셋백: 지상 기준층(중앙값) 대비 비율 — 지하 대형층이 지상층 폭을 깎아내리지 않도록
    const aboveAreas = groups.filter(g => !g.isSubterranean && g.totalArea > 0).map(g => g.totalArea).sort((a, b) => a - b);
    const allAreas = groups.filter(g => g.totalArea > 0).map(g => g.totalArea).sort((a, b) => a - b);
    const pool = aboveAreas.length > 0 ? aboveAreas : allAreas;
    const stdArea = pool.length > 0 ? pool[Math.floor((pool.length - 1) / 2)] : 0;
    const ratios = groups.map(g => (g.totalArea > 0 && stdArea > 0)
      ? calculateSetbackRatio(g.totalArea, stdArea, g.isSubterranean)
      : 1.0);
    const maxRatio = Math.max(...ratios, 1.0);

    const labelW = 0.52; // Rule 70: 층 라벨 ≥ 0.50"
    const barRegionX = spX + 0.60;
    const maxBarW = spW - 0.66;
    const unitW = maxBarW / maxRatio;

    // D45: 층수가 많을수록 폰트 축소
    const floorFontSize = hPerFloor >= 0.40 ? 10 : hPerFloor >= 0.30 ? 9 : hPerFloor >= 0.22 ? 8 : 7;
    const barGap = hPerFloor >= 0.36 ? 0.045 : 0.035;
    const barH = Math.max(0.10, hPerFloor - barGap * 2);
    const labelBasePt = Math.min(hPerFloor >= 0.40 ? 8.5 : hPerFloor >= 0.30 ? 8 : 7.5, (barH * 72) / 1.15);
    const labelMinPt = Math.min(hPerFloor >= 0.30 ? 8.0 : STACK_MIN_PT, labelBasePt);

    groups.forEach((group, idx) => {
      const rowY = barsTop + bodyH - (idx + 1) * hPerFloor;
      const floorBarW = unitW * ratios[idx];
      const floorBarX = barRegionX + (maxBarW - floorBarW) / 2;

      // Floor label
      slide.addText(String(group.key).replace(/층$/, ''), {
        x: spX + 0.02, y: rowY, w: labelW, h: hPerFloor,
        fontSize: floorFontSize, bold: true, color: C.ink, align: 'right', valign: 'middle',
        fontFace: KR, margin: 0, wrap: false,
      });

      // R8: 동일 층 내 모든 호실의 건물용도 카테고리(및 공실 여부)가 같으면 단일 바로 통합하여 시각적 파편화 방지
      const resolvedUnits = group.units.map((u) => {
        const useCat = u.isVacant
          ? '공실'
          : (u.useCategory || normalizeBuildingUseCategory(u.useRaw || u.tenant, fallbackMainPurpose));
        return { ...u, useCategory: useCat };
      });
      const allSameUse =
        resolvedUnits.length > 1 &&
        resolvedUnits.every(
          (u) => u.useCategory === resolvedUnits[0].useCategory && u.isVacant === resolvedUnits[0].isVacant,
        );
      const displaySegments = allSameUse
        ? [
            {
              ...resolvedUnits[0],
              areaSqm: group.totalArea,
            },
          ]
        : resolvedUnits;

      const n = displaySegments.length;
      const allHaveArea = displaySegments.every(u => u.areaSqm > 0);
      let widths = displaySegments.map(u => (allHaveArea && group.totalArea > 0)
        ? floorBarW * (u.areaSqm / group.totalArea)
        : floorBarW / n);
      const minSeg = 0.20;
      if (n > 1 && n * minSeg <= floorBarW && widths.some(w => w < minSeg)) {
        const small = widths.map(w => w < minSeg);
        const fixed = small.filter(Boolean).length * minSeg;
        const restSum = widths.reduce((a, w, i) => a + (small[i] ? 0 : w), 0);
        widths = widths.map((w, i) => small[i] ? minSeg : (restSum > 0 ? (w / restSum) * (floorBarW - fixed) : w));
      }

      let segX = floorBarX;
      displaySegments.forEach((unit, uIdx) => {
        const segW = widths[uIdx];
        const isVacant = unit.isVacant;
        const useKey = isVacant ? '공실' : (unit.useCategory || '근린생활');
        const palette = STACKING_USE_PALETTE[useKey] || STACKING_USE_PALETTE['근린생활'];

        // Bar segment
        slide.addShape('rect', {
          x: segX, y: rowY + barGap, w: segW, h: barH,
          fill: { color: palette.fill },
          line: isVacant
            ? { dashType: 'dash' as const, color: palette.border, width: 1.0 }
            : { color: palette.border, width: 0.75 },
        });

        // R8: 바 내부에는 건물용도 카테고리('근린생활', '업무', '공실' 등)만 표시 (상호·면적 미표시)
        if (hPerFloor >= 0.14 && segW >= 0.20) {
          const fitted = fitSingleLine(useKey, Math.max(0.10, segW - 0.08), labelBasePt, labelMinPt, true);
          if (!fitted.truncated) {
            slide.addText(fitted.text, {
              x: segX + 0.02, y: rowY + barGap, w: Math.max(0.05, segW - 0.04), h: barH,
              fontSize: fitted.fontSize, bold: true, color: palette.text,
              align: 'center', valign: 'middle', fontFace: KR, margin: 0, wrap: false,
            });
          }
        }
        segX += segW;
      });
    });

    // Ground line divider if B floors exist — 'GL' 라벨은 스태킹 바 우측 끝 여백(테이블과의 0.25" 간격 구간)에 두어 층 라벨·바 내부 텍스트와 바운딩 박스 중첩을 원천 차단
    const bCount = groups.filter(g => g.isSubterranean).length;
    if (bCount > 0 && bCount < G) {
      const groundY = barsTop + bodyH - bCount * hPerFloor;
      slide.addShape('line', {
        x: barRegionX - 0.04, y: groundY, w: maxBarW + 0.05, h: 0,
        line: { color: '94A3B8', width: 1.25, dashType: 'dash' as const },
      });
      slide.addText('GL', {
        x: spX + spW + 0.02, y: groundY - 0.09, w: 0.22, h: 0.18,
        fontSize: 8.0, color: isDark ? C.mute : '64748B', fontFace: KR, align: 'left', valign: 'middle', bold: true, margin: 0, wrap: false,
      });
    }

    // 범례 띠 (표 합계 행과 같은 높이) — 건물용도 카테고리 + (공실 존재 시) 공실
    const legendGap = bandH >= 0.30 ? 0.04 : 0.02;
    const legendY = bodyTop + panelBodyH + legendGap;
    const legendH = Math.max(0.20, bandH - legendGap);
    type LegendItem = { label: string; fill: string; border: string; text: string; vacant?: boolean };
    const legendPt = bandH < 0.26 ? 7.5 : 8.0;
    const legendItems: LegendItem[] = [
      ...usedCategories.map((cat) => {
        const pal = STACKING_USE_PALETTE[cat] || STACKING_USE_PALETTE['근린생활'];
        return { label: cat, fill: pal.fill, border: pal.border, text: isDark ? C.body : pal.text, vacant: false };
      }),
      ...(hasVacant
        ? [
            {
              label: '공실',
              fill: STACKING_USE_PALETTE['공실'].fill,
              border: STACKING_USE_PALETTE['공실'].border,
              text: isDark ? 'FCA5A5' : STACKING_USE_PALETTE['공실'].text,
              vacant: true,
            },
          ]
        : []),
    ];
    const labelBoxW = (it: LegendItem) => Math.max(0.28, textWidthIn(it.label, legendPt, true) / 0.80 + 0.06);
    const itemW = (it: LegendItem) => 0.15 + labelBoxW(it) + 0.08;
    let lx = spX + 0.04;
    for (const item of legendItems) {
      const w = itemW(item);
      if (lx + w - 0.06 > spX + spW + 0.18) break;
      slide.addShape('rect', {
        x: lx, y: legendY + (legendH - 0.11) / 2, w: 0.12, h: 0.11, fill: { color: item.fill },
        line: item.vacant ? { dashType: 'dash' as const, color: item.border, width: 0.75 } : { color: item.border, width: 0.5 },
      });
      const tx = lx + 0.15;
      slide.addText(item.label, {
        x: tx, y: legendY, w: labelBoxW(item), h: legendH,
        fontSize: legendPt, color: item.text, bold: true,
        fontFace: KR, valign: 'middle', margin: 0, wrap: false,
      });
      lx += w;
    }
  }

  // (D-RR) 기존 '※ 렌트롤 현황 기준 층별 공간 배치도' 각주는 제거 — 도식 하단과 겹치고,
  // 헤더 띠 '층별 스태킹 플랜 (㎡)'가 같은 정보를 전달하므로 중복 (Rule 4)

  // --- Right Panel: Rent Roll Table ---
  // 표 데이터는 표준 10열(층·임차인·용도·임대면적·전용면적·보증금·월임대료·관리비·월합계·만기일)로 만들고,
  // 렌더 직전에 사용자가 기입한 면적 열만 남기도록 투영한다 (HEADERS/colW 는 아래 areaProj 에서 확정).
  if (hasTable) {
    // 면적 열 투영 — 임대면적/전용면적 중 사용자가 기입한 것(둘 중 하나 또는 둘 다)만 표기.
    // 다중 슬라이드 분할(1/2, 2/2) 시에는 전체 행(fullTableRowsForColumns)을 기준으로 투영·열폭 비율을 고정해 페이지 간 열 수·열폭 흔들림을 방지한다.
    const colSourceRows =
      Array.isArray(data.fullTableRowsForColumns) && data.fullTableRowsForColumns.length > 0
        ? [...data.fullTableRowsForColumns, ...displayRows.filter((r: any) => isSummaryRowOf(r))]
        : rawRows;
    const areaProj = projectBasicRentRollColumns(colSourceRows, areaUnit);
    const blindAreaHeaderStr =
      typeof data.blindAreaColumnHeader === 'string' && data.blindAreaColumnHeader.trim()
        ? data.blindAreaColumnHeader.trim()
        : '';
    const HEADERS = isOwnerOccupiedOnly
      ? buildOwnerOccupiedRentRollHeaders(areaUnit)
      : applyBlindAreaColumnHeader(areaProj.headers, blindAreaHeaderStr);

    // 셀 문자열 확정 (숫자 열은 천 단위 구분 통일: 2490.3 → 2,490.3)
    const formatProjectedRow = (row: any[]): string[] =>
      isOwnerOccupiedOnly
        ? [
            normalizeMissing(String(row?.[0] ?? '')),
            normalizeMissing(String(row?.[2] ?? '')) || '-',
            isSummaryRowOf(row) ? '전 층 매도인 자가사용' : '매도인 자가사용',
            formatNumericCell(normalizeMissing(String(row?.[3] ?? ''))),
            isSummaryRowOf(row) ? '인도 시기 협의' : '매수자 일정 협의',
          ]
        : areaProj.keep.map((ci, k) => {
            // D7(d): '미기재/미상/확인 필요/N/A' → '-' 를 맞춤(fit) 이전에 적용하되,
            // 미확인 호실의 '미확인' 표기는 PDF·Web IM과 정합을 유지하기 위해 보존한다 (Claude T2-15).
            const rawCellText = String(row?.[ci] ?? '').replace(/\*\*/g, '').trim();
            const isUnconfirmedCell =
              !isSummaryRowOf(row) &&
              rawCellText === '미확인' &&
              (ci === 1 || ci === 2 || ci === 5 || ci === 6 || ci === 7 || ci === 8);
            let text = isUnconfirmedCell ? '미확인' : normalizeMissing(rawCellText);
            if (ci === 0 && !isSummaryRowOf(row)) {
              const fm = text.match(/^\d+F\s*\((\d+~\d+층)\)$/);
              if (fm) text = fm[1];
              text = text
                .replace(/^\d+\s*F\s+(\d+\s*[~～\-–]\s*\d+\s*층)$/i, '$1')
                .replace(/^(\d+)\s*F\s*[~～\-–]\s*(\d+)\s*(?:F|층)$/i, '$1~$2층');
            }
            if (HEADERS[k] === RENTROLL_NOTE_HEADER && (text === '-' || text === '—')) {
              return '';
            }
            if (isSummaryRowOf(row)) {
              const rawSummaryLbl = String(row?.[0] ?? '').trim();
              if (ci === 2 && text === '-' && /(?:본\s*면\s*)?소계/.test(rawSummaryLbl) && typeof data.summaryRowDisplayLabel === 'string' && data.summaryRowDisplayLabel.trim()) {
                return '다음 면 계속';
              }
              if (ci === 3 && typeof data.blindTotalAreaLabel === 'string' && data.blindTotalAreaLabel.trim()) {
                return data.blindTotalAreaLabel.trim();
              }
              if (ci === 5 && typeof data.blindTotalDepositLabel === 'string' && data.blindTotalDepositLabel.trim()) {
                return data.blindTotalDepositLabel.trim();
              }
              if (ci === 6 && typeof data.blindTotalRentLabel === 'string' && data.blindTotalRentLabel.trim()) {
                return data.blindTotalRentLabel.trim();
              }
            }
            if (!isSummaryRowOf(row) && isNonLeasableTableRow(row)) {
              if (ci === 1) return '-';
              if (ci === 2) {
                const cleanUse = text.replace(/\s*\(비임대[^)]*\)/g, '').trim();
                return `${cleanUse || '기계실·주차장'} (비임대·합계 제외)`;
              }
              if (ci === 3 || ci === 4) {
                return text && text !== '-' ? formatNumericCell(text) : '-';
              }
            }
            if (data.isBlindAreaRounded && text.startsWith('약 ')) return text;
            return isNumericRentRollHeader(HEADERS[k]) ? formatNumericCell(text) : text;
          });
    const cellTexts: string[][] = displayRows.map((row: any[]) => formatProjectedRow(row));
    const widthMeasureRows: string[][] =
      Array.isArray(data.fullTableRowsForColumns) && data.fullTableRowsForColumns.length > 0
        ? [...data.fullTableRowsForColumns.map((row: any[]) => formatProjectedRow(row)), ...cellTexts]
        : cellTexts;

    // 기대수익률 임대차 현황 비교용 baselineRows 맵 구축 (층별 순서 매칭)
    const baselineRawRows: any[][] = Array.isArray(data.baselineRows) ? data.baselineRows : [];
    const baselineByFloor = new Map<string, string[][]>();
    for (const bRow of baselineRawRows) {
      if (!Array.isArray(bRow) || isSummaryRowOf(bRow)) continue;
      const fKey = String(bRow[0] ?? '').trim().toUpperCase();
      if (!fKey) continue;
      const list = baselineByFloor.get(fKey) ?? [];
      list.push(formatProjectedRow(bRow));
      baselineByFloor.set(fKey, list);
    }
    const floorOccCounter = new Map<string, number>();
    let hasAnyDiff = false;

    // 열폭: 내용 폭 기반 배분 (셀 줄바꿈 방지) — 합계 = tbW
    const colW = isOwnerOccupiedOnly
      ? [
          Number((tbW * 0.16).toFixed(3)),
          Number((tbW * 0.22).toFixed(3)),
          Number((tbW * 0.22).toFixed(3)),
          Number((tbW * 0.18).toFixed(3)),
          Number((tbW - Number((tbW * 0.16).toFixed(3)) - Number((tbW * 0.22).toFixed(3)) * 2 - Number((tbW * 0.18).toFixed(3))).toFixed(3)),
        ]
      : computeRentRollColumnWidths(HEADERS, widthMeasureRows, tbW, headerFontSize, bodyFontSize);

    // Render table
    const tableData: any[][] = [];
    const cellMargin = L.getDynamicTableMargin(rowH);
    const hPadIn = rowH >= 0.34 ? 0.17 : 0.12;
    const usable = (w: number) => Math.max(0.1, (w - hPadIn) * (rowH < 0.26 ? 0.84 : 0.94));

    // Header
    const tblHeaderFill = isSwiss
      ? C.bg
      : editionId === 'institutional_standard'
        ? C.ink
        : edSpec.tableHeaderBg;
    const tblHeaderFg = isSwiss
      ? C.ink
      : editionId === 'institutional_standard'
        ? C.bg
        : edSpec.tableHeaderFg;
    const noSideBorder = { type: 'none' as const, pt: 0, color: C.bg };
    const noteLeftBorder = { type: 'solid' as const, color: C.line, pt: 0.65 };
    tableData.push(HEADERS.map((h, cIdx) => {
      const isNoteCol = h === RENTROLL_NOTE_HEADER;
      const fitted = fitSingleLine(h, usable(colW[cIdx] ?? 0.8), headerFontSize, minCellPt, true);
      const headerAlign = isNumericRentRollHeader(h)
        ? 'right'
        : (!isOwnerOccupiedOnly && (cIdx === 1 || isNoteCol) ? 'left' : 'center');
      const hdrMargin: [number, number, number, number] = isNoteCol
        ? [cellMargin[0], cellMargin[1], cellMargin[2], Math.max(10, cellMargin[3] + 5)]
        : isNumericRentRollHeader(h) && HEADERS[cIdx + 1] === RENTROLL_NOTE_HEADER
          ? [cellMargin[0], Math.max(9, cellMargin[1] + 4), cellMargin[2], cellMargin[3]]
          : cellMargin;
      return {
        text: fitted.text,
        options: {
          fill: tblHeaderFill,
          color: tblHeaderFg,
          fontSize: fitted.fontSize,
          bold: true,
          align: headerAlign,
          fontFace: KR,
          margin: hdrMargin,
          border: isSwiss
            ? [
                { type: 'solid' as const, color: C.ink, pt: 1.0 },
                noSideBorder,
                { type: 'solid' as const, color: C.ink, pt: 1.0 },
                isNoteCol ? noteLeftBorder : noSideBorder,
              ]
            : [
                { type: 'solid' as const, color: C.line, pt: isComfort ? 0.75 : 0.5 },
                noSideBorder,
                { type: 'solid' as const, color: C.line, pt: isComfort ? 0.75 : 0.5 },
                isNoteCol ? noteLeftBorder : noSideBorder,
              ],
        }
      };
    }));

    // Body
    displayRows.forEach((row: any, i: number) => {
      const isSummary = isSummaryRowOf(row);
      // 공실 판정은 층·임차인·용도 칸 기준 (면적 칸이 아님)
      const isVacant = !isSummary && row.slice(0, 3).some((c: any) => String(c || '').includes('공실'));
      const isSelfUse = row.some((c: any) => /자가|자가사용/.test(String(c || '')));

      const isNonLeasable = !isSummary && isNonLeasableTableRow(row);
      const isSubtotalRow = isSummary && typeof data.summaryRowDisplayLabel === 'string' && /(?:본\s*면\s*)?소계/.test(String(row?.[0] ?? '').trim());
      const fill = isDark
        ? (isSubtotalRow ? '253657' : isSummary ? '1E2D4A' : isVacant ? '2C1A1D' : isSelfUse ? '18243E' : i % 2 === 0 ? edSpec.tableOddRowBg : edSpec.tableEvenRowBg)
        : isSwiss
          ? (isSubtotalRow ? 'E2E8F0' : isSummary ? C.tint : isVacant ? 'FBEFE8' : C.bg)
          : isComfort
            ? (isSubtotalRow ? 'EDE6D6' : isSummary ? C.tint : isVacant ? 'FBEFE8' : i % 2 === 0 ? edSpec.surfaceHex : edSpec.tableEvenRowBg)
            : (isSubtotalRow ? 'E2E8F0' : isSummary ? C.tint : (isVacant ? 'FBEFE8' : (isSelfUse ? C.tint : (i % 2 === 0 ? C.bg : 'F4F7FA'))));
      const color = isDark
        ? (isVacant ? 'FCA5A5' : isSummary ? C.brass : isNonLeasable ? '94A3B8' : isSelfUse ? C.slate : C.body)
        : isComfort
          ? (isVacant ? C.red : isNonLeasable ? C.mute : C.ink)
          : (isVacant ? 'B05A2E' : (isSummary ? C.ink : (isNonLeasable ? '64748B' : (isSelfUse ? C.slate : '2B2B2B'))));
      const bold = isSummary || isVacant;

      let matchedBaseline: string[] | undefined;
      if (!isSummary && baselineByFloor.size > 0) {
        const fKey = String(row?.[0] ?? '').trim().toUpperCase();
        const occIdx = floorOccCounter.get(fKey) ?? 0;
        floorOccCounter.set(fKey, occIdx + 1);
        const candidates = baselineByFloor.get(fKey);
        if (candidates && candidates.length > 0) {
          matchedBaseline = candidates[occIdx] ?? (candidates.length === 1 ? candidates[0] : undefined);
        }
      }

      const mappedRow = cellTexts[i].map((text, cIdx) => {
        const effectiveRowFontPt = isSummary ? Math.min(bodyFontSize, 10.5) : bodyFontSize;
        let fitted = fitSingleLine(text, usable(colW[cIdx] ?? 0.8), effectiveRowFontPt, Math.min(minCellPt, effectiveRowFontPt), bold);
        // Claude T2-10 (R8) & Claude T2-07 (R9): Never ellipsis-truncate short summary labels like '합계' into '합…'
        if (isSummary && cIdx === 0 && fitted.truncated && text.length <= 4) {
          fitted = { text, fontSize: Math.max(6.5, Math.min(minCellPt, effectiveRowFontPt) - 0.5), truncated: false };
        }
        const isTextCol = ['임차인', '용도', '업종', RENTROLL_NOTE_HEADER].includes(HEADERS[cIdx]);
        if (fitted.truncated && isTextCol && rowH >= 0.30) {
          const wrapFloorPt = Math.max(minCellPt, 7);
          for (let pt = Math.min(bodyFontSize, Math.max(minCellPt, 7.5)); pt >= wrapFloorPt - 1e-6; pt -= 0.5) {
            if (L.simulateTextWrap(text, usable(colW[cIdx] ?? 0.8), pt).lines.length <= 2) {
              fitted = { text, fontSize: pt, truncated: false };
              break;
            }
          }
        }
        const areCellsEquivalent = (a: string, b: string): boolean => {
          if (a === b) return true;
          if (/^[+-]?[\d,.]+$/.test(a) && /^[+-]?[\d,.]+$/.test(b)) {
            const na = Number(a.replace(/,/g, ''));
            const nb = Number(b.replace(/,/g, ''));
            if (Number.isFinite(na) && Number.isFinite(nb) && Math.abs(na - nb) < 1e-6) return true;
          }
          return false;
        };
        const isDiff = !isSummary && cIdx > 0 && Boolean(matchedBaseline) && !areCellsEquivalent(text, matchedBaseline![cIdx]);
        if (isDiff) hasAnyDiff = true;
        const isRentFreeNoteCell =
          !isSummary &&
          HEADERS[cIdx] === RENTROLL_NOTE_HEADER &&
          /렌트\s*프리|무상\s*임대/.test(text);
        const isJeonseNoteCell =
          !isSummary &&
          HEADERS[cIdx] === RENTROLL_NOTE_HEADER &&
          !isRentFreeNoteCell &&
          /전세/.test(text);
        const isNoteCol = HEADERS[cIdx] === RENTROLL_NOTE_HEADER;
        const bodyCellMargin: [number, number, number, number] = isNoteCol
          ? [cellMargin[0], cellMargin[1], cellMargin[2], Math.max(10, cellMargin[3] + 5)]
          : isNumericRentRollHeader(HEADERS[cIdx]) && HEADERS[cIdx + 1] === RENTROLL_NOTE_HEADER
            ? [cellMargin[0], Math.max(9, cellMargin[1] + 4), cellMargin[2], cellMargin[3]]
            : cellMargin;
        return {
          text: fitted.text,
          options: {
            fill: isDiff
              ? (isDark ? '292313' : 'FDF8EC')
              : isRentFreeNoteCell
                ? (isDark ? '292313' : 'FFFBEB')
                : isJeonseNoteCell
                  ? (isDark ? '172554' : 'EFF6FF')
                  : fill,
            color: isDiff
              ? (isDark ? 'FBBF24' : '8E6A20')
              : isRentFreeNoteCell
                ? (isDark ? 'FBBF24' : '92400E')
                : isJeonseNoteCell
                  ? (isDark ? '93C5FD' : '1E3A8A')
                  : color,
            fontSize: isSummary && hideStackingPlan && rowH >= 0.42 ? Math.max(fitted.fontSize, 12.2) : fitted.fontSize,
            bold: bold || isRentFreeNoteCell || isJeonseNoteCell,
            ...(isDiff ? { italic: true } : {}),
            border: [
              { type: 'solid' as const, color: isSummary ? C.ink : C.line, pt: isSummary ? 1.25 : 0.55 },
              noSideBorder,
              { type: 'solid' as const, color: isSummary ? C.ink : C.line, pt: isSummary ? 1.0 : (isComfort ? 0.65 : 0.55) },
              isNoteCol ? noteLeftBorder : noSideBorder,
            ],
            align: isNumericRentRollHeader(HEADERS[cIdx]) ? 'right' : (!isOwnerOccupiedOnly && (cIdx === 1 || isNoteCol) ? 'left' : 'center'),
            fontFace: KR,
            margin: bodyCellMargin,
          }
        };
      });
      tableData.push(mappedRow);
    });

    slide.addTable(tableData, {
      x: tbX, y: topY, w: tbW, h: totalRenderRows * rowH, colW,
      rowH,
      valign: 'middle',
      autoPage: false,
    });

    // 단위 표기 (binder가 ㎡·만원으로 확정한 R2 표일 때만) — 좌측 공통 비고 상자(0~62% 폭)와 겹치지 않도록 우측 36% 폭에만 배치
    const captionFs = isComfort ? 10.0 : 9.4;
    const captionMinFs = isComfort ? 9.8 : 9.0;
    if (isR2BinderTable || Boolean(data.blindAreaColumnHeader)) {
      const rrCaptionText = resolveRentRollUnitCaption({ isOwnerOccupiedOnly, areaUnit });
      slide.addText(rrCaptionText, {
        x: tbX + tbW * 0.64, y: topY - 0.26, w: tbW * 0.36, h: 0.22,
        fontSize: captionFs, color: C.mute, align: 'right', valign: 'bottom', fontFace: KR, margin: 0,
      });
    }
    // v1.5 §9.1 각주 — 계산된 사실(V06·V07~V09)만. 한 줄(축소 맞춤), SAFE_BOTTOM 이내
    if (factsNote) {
      const factsW = cw;
      const fitted = fitSingleLine(factsNote, factsW, captionFs, captionMinFs, false);
      slide.addText(fitted.text, {
        x: mx, y: 6.62 - factsH + 0.01, w: factsW, h: factsH - 0.02,
        fontSize: Math.max(captionMinFs, fitted.fontSize), color: C.mute, align: 'left', valign: 'middle', fontFace: KR, margin: 0, wrap: false, shrinkText: true,
      });
    }
    // 전 호실 공통 비고(binder 가 열에서 분리) — 단위 표기 줄 왼쪽에 1회만 표기
    // 공통 비고가 없는 현행 렌트롤 표에서는 임대가능 호실 대비 공실률 요약(비수익형 포함)을 표시
    const rawCommonNoteRaw = typeof data.commonNote === 'string' ? data.commonNote.trim() : '';
    const rawCommonNote =
      isOwnerOccupiedOnly && /^(?:매도인\s*)?자가사용$/.test(rawCommonNoteRaw)
        ? ''
        : rawCommonNoteRaw;
    const slideTitleStr = String(data.title || data.kicker || '');
    const isExpectedSlide =
      hasAnyDiff || /기대수익률|안정화|예상/.test(slideTitleStr);
    let occupancyCaption = '';
    if (!rawCommonNote && !isExpectedSlide && isR2BinderTable && !/\(\d+\/\d+\)/.test(slideTitleStr)) {
      const dataRows = displayRows.filter((r: any) => !isSummaryRowOf(r));
      const leasableRows = selectLeasableRentRollRows(dataRows);
      occupancyCaption = buildOccupancyCaption({
        leasableRows,
        vacantRows: selectVacantRentRollRows(leasableRows),
        leaseAreaColIdx: findLeaseAreaColIdx(Array.isArray(data.tableHead) ? data.tableHead : [], 3),
        isV25: Boolean(data.isV25),
      });
    }
    const effectiveCommonNote = rawCommonNote || (hasAnyDiff ? '현행 대비 변경 항목은 이탤릭·음영으로 표기됩니다.' : '');
    if (effectiveCommonNote || occupancyCaption) {
      const noteText = effectiveCommonNote ? `비고(공통): ${effectiveCommonNote}` : occupancyCaption;
      const fittedNote = fitSingleLine(noteText, tbW * 0.62, captionFs, captionMinFs, false);
      slide.addText(fittedNote.text, {
        x: tbX, y: topY - 0.26, w: tbW * 0.62, h: 0.22,
        fontSize: Math.max(captionMinFs, fittedNote.fontSize), color: hasAnyDiff ? (isDark ? 'FBBF24' : '8E6A20') : C.mute,
        ...(hasAnyDiff ? { italic: true } : {}),
        align: 'left', valign: 'bottom', fontFace: KR, margin: 0, wrap: false, shrinkText: true,
      });
    }

    if (truncated) {
      slide.addText(`(전체 ${totalCount - 1}건 중 ${maxRowsToFit - 1}건 표시)`, {
        x: tbX, y: topY + totalRenderRows * rowH + 0.03, w: tbW, h: 0.18,
        fontSize: Math.max(bodyFontSize - 1, captionMinFs), color: C.mute, align: 'right', fontFace: KR, margin: 0
      });
    }
    if (prominentReconcileNote) {
      const recY = topY + totalRenderRows * rowH + 0.06;
      slide.addShape('rect', {
        x: tbX,
        y: recY,
        w: tbW,
        h: 0.25,
        fill: { color: isDark ? '18243E' : C.tint },
        line: { color: C.line, width: 0.5 },
      });
      slide.addText(prominentReconcileNote, {
        x: tbX + 0.12,
        y: recY + 0.02,
        w: tbW - 0.24,
        h: 0.21,
        fontFace: KR,
        fontSize: isComfort ? 9.6 : 8.6,
        bold: true,
        color: C.ink,
        valign: 'middle',
        shrinkText: true,
        margin: 0,
      });
    }
    if (isOwnerOccupiedOnly && topY + totalRenderRows * rowH + 0.24 <= bottomLimit - 1.25) {
      const ooY = topY + totalRenderRows * rowH + 0.24;
      const ooH = Math.min(2.15, bottomLimit - ooY - 0.06);
      slide.addShape('rect', {
        x: tbX, y: ooY, w: tbW, h: ooH,
        fill: { color: isDark ? edSpec.surfaceHex : C.tint },
        line: { color: C.line, width: 0.7 },
      });
      slide.addShape('rect', {
        x: tbX, y: ooY, w: tbW, h: 0.04,
        fill: { color: C.brass },
      });
      slide.addText('사옥 입주 실사 확인 항목 (층별 · 설비 제원)', {
        x: tbX + 0.18, y: ooY + 0.12, w: tbW - 0.36, h: 0.26,
        fontFace: KR, fontSize: isComfort ? 11.2 : 10.5, bold: true, color: C.ink, margin: 0,
      });
      const ooItems: Array<[string, string]> = [
        ['층별 전용·공용 면적', '건축물대장 층별 현황 대조 (실사 시 세부 면적표 제공)'],
        [
          '기준층 천장고 · 바닥하중',
          data?.isBlind
            ? '현장 실사 및 준공도면 열람 확인 (NDA 체결 후 제공)'
            : '현장 실사 및 준공도면 열람 확인',
        ],
        ['수전 용량 · 냉난방 방식', '설비 점검 이력 및 EHP/중앙공조 운전 현황 실사 확인'],
        ['승강기 · 주차 입출고 동선', typeof data.ownerSpecSummary === 'string' && data.ownerSpecSummary.trim() ? data.ownerSpecSummary.trim() : '실사용 동선 및 기계식·자주식 주차 제원 현장 확인'],
      ];
      const ooRowH = Math.max(0.28, (ooH - 0.50) / ooItems.length);
      ooItems.forEach(([ok, ov], oi) => {
        const ry = ooY + 0.42 + oi * ooRowH;
        slide.addText(ok, {
          x: tbX + 0.18, y: ry, w: tbW * 0.34, h: ooRowH,
          fontFace: KR, fontSize: isComfort ? 9.8 : 9.2, bold: true, color: C.slate, margin: 0, valign: 'middle',
        });
        slide.addText(ov, {
          x: tbX + 0.18 + tbW * 0.36, y: ry, w: tbW * 0.62 - 0.18, h: ooRowH,
          fontFace: KR, fontSize: isComfort ? 9.8 : 9.2, color: C.body, margin: 0, valign: 'middle', shrinkText: true,
        });
      });
    }
    const v25Panel = data.v25IncomePanel as IncomeRentrollPanelVm | undefined;
    const leaseConditionCards: Array<{ title: string; body: string }> = Array.isArray(data.leaseConditionCards)
      ? data.leaseConditionCards.filter((c: any) => c && typeof c.title === 'string' && typeof c.body === 'string')
      : [];
    if (!isOwnerOccupiedOnly && !isExpectedSlide && !v25Panel && leaseConditionCards.length > 0) {
      const lcY = topY + totalRenderRows * rowH + (prominentReconcileNote ? 0.38 : 0.24);
      const availLcH = bottomLimit - lcY;
      if (availLcH >= 0.78) {
        const cards = leaseConditionCards.slice(0, 2);
        const cardH = Math.min(1.12, availLcH - 0.06);
        const colGap = 0.24;
        const colWCard = cards.length === 2 ? Number(((tbW - colGap) / 2).toFixed(2)) : tbW;
        cards.forEach((card, ci) => {
          const cx = tbX + ci * (colWCard + colGap);
          slide.addShape('roundRect', {
            x: cx,
            y: lcY,
            w: colWCard,
            h: cardH,
            rectRadius: 0.05,
            fill: { color: isDark ? edSpec.surfaceHex : C.tint },
            line: { color: C.line, width: 0.65 },
          });
          slide.addShape('rect', {
            x: cx,
            y: lcY + 0.08,
            w: 0.045,
            h: cardH - 0.16,
            fill: { color: ci === 0 ? C.brass : C.ink },
          });
          slide.addText(card.title, {
            x: cx + 0.18,
            y: lcY + 0.10,
            w: colWCard - 0.30,
            h: 0.26,
            fontFace: KR,
            fontSize: isComfort ? 12.0 : 11.6,
            bold: true,
            color: C.ink,
            margin: 0,
            shrinkText: true,
          });
          slide.addText(L.bindKoreanDisplayTokens(card.body.replace(/\s+—\s+/, '\n')), {
            x: cx + 0.16,
            y: lcY + 0.39,
            w: colWCard - 0.24,
            h: Math.max(0.40, cardH - 0.46),
            fontFace: KR,
            fontSize: isComfort ? 10.6 : 10.0,
            color: C.body,
            margin: 0,
            valign: 'top',
            lineSpacingMultiple: 1.24,
            shrinkText: true,
          });
        });
      }
    }
    if (!isOwnerOccupiedOnly && !isExpectedSlide && v25Panel) {
      const pY = topY + totalRenderRows * rowH + (prominentReconcileNote ? 0.36 : 0.18);
      const availH = bottomLimit - pY;
      if (availH >= 1.25) {
        const isVerificationCompact = v25Panel.mode === 'verification' || v25Panel.bars.length === 0;
        const panelH = Math.min(isVerificationCompact ? (totalRenderRows <= 4 ? 1.88 : 1.68) : 2.15, availH - 0.04);
        const leftW = Number((tbW * 0.36).toFixed(2));
        const gapP = 0.22;
        const rightX = tbX + leftW + gapP;
        const rightW = Number((tbW - leftW - gapP).toFixed(2));
        const panelFill = isDark ? edSpec.surfaceHex : C.tint;

        slide.addShape('rect', {
          x: tbX,
          y: pY,
          w: leftW,
          h: panelH,
          fill: { color: panelFill },
          line: { color: C.line, width: 0.7 },
        });
        slide.addShape('rect', {
          x: tbX,
          y: pY,
          w: leftW,
          h: 0.04,
          fill: { color: C.brass },
        });
        slide.addText(v25Panel.mode === 'verification' ? '임차 안정성 요약' : '임차 안정성 요약 · 월 임대료 집중도', {
          x: tbX + 0.14,
          y: pY + 0.10,
          w: leftW - 0.28,
          h: 0.22,
          fontFace: KR,
          fontSize: 9.2,
          bold: true,
          color: C.mute,
          margin: 0,
        });
        slide.addText(v25Panel.concentrationHeadline, {
          x: tbX + 0.14,
          y: pY + 0.34,
          w: leftW - 0.28,
          h: 0.30,
          fontFace: KR,
          fontSize: 11.2,
          bold: true,
          color: C.ink,
          margin: 0,
          shrinkText: true,
        });
        slide.addText(v25Panel.concentrationDetail, {
          x: tbX + 0.14,
          y: pY + 0.66,
          w: leftW - 0.28,
          h: 0.24,
          fontFace: KR,
          fontSize: 8.6,
          color: C.body,
          margin: 0,
          shrinkText: true,
        });
        const metaLines = [v25Panel.tenureLine, v25Panel.recentActivityLine].filter(Boolean);
        if (metaLines.length > 0) {
          slide.addText(metaLines.join('\n'), {
            x: tbX + 0.14,
            y: pY + 0.94,
            w: leftW - 0.28,
            h: Math.max(0.32, panelH - 1.02),
            fontFace: KR,
            fontSize: 8.6,
            color: C.ink2,
            margin: 0,
            valign: 'top',
            shrinkText: true,
          });
        }

        slide.addShape('rect', {
          x: rightX,
          y: pY,
          w: rightW,
          h: panelH,
          fill: { color: isDark ? edSpec.surfaceHex : (edSpec.surfaceHex || C.bg || 'FFFFFF') },
          line: { color: C.line, width: 0.7 },
        });
        slide.addText(v25Panel.chartTitle, {
          x: rightX + 0.16,
          y: pY + 0.10,
          w: rightW - 0.32,
          h: 0.24,
          fontFace: KR,
          fontSize: 9.6,
          bold: true,
          color: C.ink,
          margin: 0,
        });
        if (v25Panel.mode === 'verification' || v25Panel.bars.length === 0) {
          slide.addText(v25Panel.verificationChecklist.map((c) => `• ${c}`).join('\n'), {
            x: rightX + 0.16,
            y: pY + 0.40,
            w: rightW - 0.32,
            h: panelH - 0.50,
            fontFace: KR,
            fontSize: 9.2,
            color: C.body,
            margin: 0,
            valign: 'top',
          });
        } else {
          const bars = v25Panel.bars.slice(0, 4);
          const barAreaY = pY + 0.38;
          const barRowH = Math.min(0.34, (panelH - (v25Panel.switchReasonNote ? 0.64 : 0.44)) / Math.max(1, bars.length));
          const lblW = Math.min(1.65, rightW * 0.24);
          const trackW = rightW - lblW - 1.45;
          bars.forEach((b, bi) => {
            const by = barAreaY + bi * barRowH;
            slide.addText(b.label, {
              x: rightX + 0.16,
              y: by,
              w: lblW,
              h: barRowH,
              fontFace: KR,
              fontSize: 8.8,
              bold: true,
              color: b.isUnknown ? C.mute : C.ink,
              margin: 0,
              valign: 'middle',
              shrinkText: true,
            });
            slide.addShape('rect', {
              x: rightX + 0.18 + lblW,
              y: by + barRowH * 0.28,
              w: trackW,
              h: barRowH * 0.44,
              fill: { color: isDark ? '253657' : 'E2E8F0' },
            });
            const fillW = Math.max(0.06, (trackW * Math.min(100, Math.max(0, b.pct))) / 100);
            slide.addShape('rect', {
              x: rightX + 0.18 + lblW,
              y: by + barRowH * 0.28,
              w: fillW,
              h: barRowH * 0.44,
              fill: { color: b.isUnknown ? C.mute : C.brass },
            });
            slide.addText(`${b.pct.toFixed(1)}% (${b.count}건)`, {
              x: rightX + 0.22 + lblW + trackW,
              y: by,
              w: 1.06,
              h: barRowH,
              fontFace: KR,
              fontSize: 8.6,
              bold: true,
              color: C.ink2,
              align: 'right',
              valign: 'middle',
              margin: 0,
            });
          });
          if (v25Panel.switchReasonNote) {
            slide.addText(`※ ${v25Panel.switchReasonNote}`, {
              x: rightX + 0.16,
              y: pY + panelH - 0.24,
              w: rightW - 0.32,
              h: 0.18,
              fontFace: KR,
              fontSize: 8.2,
              color: C.mute,
              margin: 0,
              shrinkText: true,
            });
          }
        }
      }
    }
  }

  if (planBoxH > 0) {
    const planTitle =
      typeof data.brokerPostAcquisitionTitle === 'string' && data.brokerPostAcquisitionTitle.trim()
        ? data.brokerPostAcquisitionTitle.trim()
        : '매입 후 전략 · 중개인입력';
    L.callout(slide, mx, bottomLimit + 0.10, cw, planBoxH, 'brass', planTitle, brokerPlan.join('\n'));
  }

  if (input.watermarkText) L.watermark(slide, input.watermarkText, false);
  L.foot(slide, input.slideNum, input.docno);

  return { slide, warnings };
}
