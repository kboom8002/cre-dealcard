/**
 * @file src/lib/rent-roll/tsv-parser.ts
 * @description WP-P3-03: Multi-cell TSV clipboard paste parser, unit mistake warning,
 * and Korean currency readout for CRE R1 Rent Roll.
 */

import { parseLeaseExpiryDate } from './date-parser';
import { EXAMPLE_ROW_NOTE_RE, isExampleRentRollRow } from '@/lib/rentroll/example-row';
import { PYEONG_TO_SQM_V15 } from '@/domain/building/mobile-im/rentroll-meta';
import { summarizeRentRollContracts } from './summarize-contracts';

export type RentRollStatus =
  | 'occupied'
  | 'jeonse'
  | 'vacant'
  | 'owner'
  | 'unconfirmed'
  | 'free'
  | 'merged_contract';

export type RentAmountInputState = 'missing' | 'entered' | 'invalid';

export type ManwonParseErrorKind =
  | 'precision_confirmation_needed'
  | 'unit_confirmation_needed'
  | 'invalid_format';

export interface ParseManwonCellResult {
  manwon: number;
  inputState: RentAmountInputState;
  isSuspiciousUnitMistake: boolean;
  errorKind?: ManwonParseErrorKind;
  exactKrw?: number;
  suggestedManwon?: number;
  rawInput?: string;
}

export interface RentRollRowItem {
  id: string;
  floor: string;
  unit: string;
  use: string;
  tenantName?: string;
  areaSqm?: number;
  exclusiveAreaSqm?: number;
  areaPyeong?: number;
  areaSqmIsProxy?: boolean;
  contractGroup?: string;
  parentContractId?: string;
  legalBasis?: string;
  firstContractDate?: string;
  depositManwon: number;
  monthlyRentManwon: number;
  maintenanceManwon: number;
  depositInputState?: RentAmountInputState;
  monthlyRentInputState?: RentAmountInputState;
  maintenanceInputState?: RentAmountInputState;
  depositRawInput?: string;
  monthlyRentRawInput?: string;
  maintenanceRawInput?: string;
  depositParseError?: ManwonParseErrorKind;
  monthlyRentParseError?: ManwonParseErrorKind;
  maintenanceParseError?: ManwonParseErrorKind;
  isProvisionalDuplicate?: boolean;
  leaseExpiry: string;
  leaseTermMonths?: number;
  rentFreeMonths?: number;
  normalizedExpiry?: string;
  isExpired?: boolean;
  status: RentRollStatus;
  unitMistakeWarning?: string;
  note?: string;
}

export function computeEffectiveMonthlyRentManwon(row: {
  monthlyRentManwon?: number;
  leaseTermMonths?: number;
  rentFreeMonths?: number;
}): {
  nominalMonthlyManwon: number;
  effectiveMonthlyManwon: number;
  leaseTermMonths: number;
  rentFreeMonths: number;
  annualSavingsManwon: number;
} | null {
  const rent = Number(row.monthlyRentManwon);
  const rf = Number(row.rentFreeMonths);
  const term = Number(row.leaseTermMonths ?? 24);
  if (!Number.isFinite(rent) || rent <= 0) return null;
  if (!Number.isFinite(rf) || rf <= 0) return null;
  if (!Number.isFinite(term) || term <= 0 || rf >= term) return null;
  const effectiveMonthlyManwon = Math.round(((rent * (term - rf)) / term) * 10) / 10;
  const annualSavingsManwon = Math.round(((rent - effectiveMonthlyManwon) * 12) * 10) / 10;
  return {
    nominalMonthlyManwon: rent,
    effectiveMonthlyManwon,
    leaseTermMonths: term,
    rentFreeMonths: rf,
    annualSavingsManwon,
  };
}

const BARE_UNITLESS_CONFIRM_THRESHOLD = 100_000;

function parseKoreanCompoundManwon(compact: string): number | null {
  if (!/[억천백만]/.test(compact)) return null;
  const match = compact.match(
    /^(?:(\d+(?:\.\d+)?)억)?(?:(\d+(?:\.\d+)?)천)?(?:(\d+(?:\.\d+)?)백)?(?:(\d+(?:\.\d+)?))?(?:만원|만)?$/,
  );
  if (!match) return null;
  const [, eokStr, cheonStr, baekStr, tailStr] = match;
  if (!eokStr && !cheonStr && !baekStr && !tailStr) return null;
  let total = 0;
  if (eokStr) total += Number(eokStr) * 10000;
  if (cheonStr) total += Number(cheonStr) * 1000;
  if (baekStr) total += Number(baekStr) * 100;
  if (tailStr) total += Number(tailStr);
  if (!Number.isFinite(total) || total < 0) return null;
  return Math.round(total * 10) / 10;
}

export function parseManwonCellInput(
  input: string | number | null | undefined,
): ParseManwonCellResult {
  if (input === null || input === undefined) {
    return { manwon: 0, inputState: 'missing', isSuspiciousUnitMistake: false };
  }
  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input < 0) {
      return {
        manwon: 0,
        inputState: 'invalid',
        isSuspiciousUnitMistake: false,
        errorKind: 'invalid_format',
        rawInput: String(input),
      };
    }
    if (input === 0) {
      return { manwon: 0, inputState: 'entered', isSuspiciousUnitMistake: false };
    }
    if (input < BARE_UNITLESS_CONFIRM_THRESHOLD) {
      return {
        manwon: Math.round(input * 10) / 10,
        inputState: 'entered',
        isSuspiciousUnitMistake: false,
      };
    }
    return {
      manwon: 0,
      inputState: 'invalid',
      isSuspiciousUnitMistake: false,
      errorKind: 'unit_confirmation_needed',
      exactKrw: input,
      suggestedManwon: Math.round((input / 10000) * 10) / 10,
      rawInput: String(input),
    };
  }

  const trimmed = String(input).trim();
  if (!trimmed || trimmed === '-') {
    return { manwon: 0, inputState: 'missing', isSuspiciousUnitMistake: false };
  }

  // Reject negatives, slashes/ranges, and whitespace-separated multiple numbers (e.g. "280/300", "-30", "280 300")
  if (trimmed.startsWith('-') || /[/~]/.test(trimmed) || /\d\s+\d/.test(trimmed)) {
    return {
      manwon: 0,
      inputState: 'invalid',
      isSuspiciousUnitMistake: false,
      errorKind: 'invalid_format',
      rawInput: trimmed,
    };
  }

  const compact = trimmed.replace(/,/g, '').replace(/\s+/g, '');

  // 1) Explicit trailing "원" without 만/억/천/백 -> exact integer KRW conversion regardless of threshold
  if (!/[억천백만]/.test(compact)) {
    const wonMatch = compact.match(/^(\d+(?:\.\d+)?)원$/);
    if (wonMatch) {
      const krw = Number(wonMatch[1]);
      if (!Number.isFinite(krw) || krw < 0) {
        return {
          manwon: 0,
          inputState: 'invalid',
          isSuspiciousUnitMistake: false,
          errorKind: 'invalid_format',
          rawInput: trimmed,
        };
      }
      if (krw === 0) {
        return { manwon: 0, inputState: 'entered', isSuspiciousUnitMistake: false };
      }
      if (Number.isInteger(krw) && krw % 10000 === 0) {
        return {
          manwon: krw / 10000,
          inputState: 'entered',
          isSuspiciousUnitMistake: false,
        };
      }
      return {
        manwon: 0,
        inputState: 'invalid',
        isSuspiciousUnitMistake: false,
        errorKind: 'precision_confirmation_needed',
        exactKrw: krw,
        suggestedManwon: Math.round(krw / 10000),
        rawInput: trimmed,
      };
    }
  }

  // 2) Korean compound units (e.g. "1억2천500만원", "500만원", "500만", "1.5억")
  const compoundVal = parseKoreanCompoundManwon(compact);
  if (compoundVal !== null) {
    return {
      manwon: compoundVal,
      inputState: 'entered',
      isSuspiciousUnitMistake: false,
    };
  }

  // 3) Bare integer/decimal without unit
  if (/^\d+(?:\.\d+)?$/.test(compact)) {
    const numVal = Number(compact);
    if (!Number.isFinite(numVal) || numVal < 0) {
      return {
        manwon: 0,
        inputState: 'invalid',
        isSuspiciousUnitMistake: false,
        errorKind: 'invalid_format',
        rawInput: trimmed,
      };
    }
    if (numVal === 0) {
      return { manwon: 0, inputState: 'entered', isSuspiciousUnitMistake: false };
    }
    if (numVal < BARE_UNITLESS_CONFIRM_THRESHOLD) {
      const rounded = Math.round(numVal * 10) / 10;
      if (rounded !== numVal) {
        return {
          manwon: 0,
          inputState: 'invalid',
          isSuspiciousUnitMistake: false,
          errorKind: 'precision_confirmation_needed',
          exactKrw: Math.round(numVal * 10000),
          suggestedManwon: rounded,
          rawInput: trimmed,
        };
      }
      return {
        manwon: rounded,
        inputState: 'entered',
        isSuspiciousUnitMistake: false,
      };
    }
    return {
      manwon: 0,
      inputState: 'invalid',
      isSuspiciousUnitMistake: false,
      errorKind: 'unit_confirmation_needed',
      exactKrw: numVal,
      suggestedManwon: Math.round((numVal / 10000) * 10) / 10,
      rawInput: trimmed,
    };
  }

  return {
    manwon: 0,
    inputState: 'invalid',
    isSuspiciousUnitMistake: false,
    errorKind: 'invalid_format',
    rawInput: trimmed,
  };
}

export type ParsedTsvRentRollRow = RentRollRowItem;

export interface ParsedTsvResult {
  rows: RentRollRowItem[];
  hasUnitMistakes: boolean;
  totalDepositManwon: number;
  totalMonthlyRentManwon: number;
  totalMaintenanceManwon: number;
  summaryMessage: string;
}

/**
 * Parses raw text containing currency or number into manwon (10,000 KRW).
 * Handles:
 * - "1억" -> 10,000
 * - "1.5억" -> 15,000
 * - "5,000만" -> 5,000
 * - "5000" -> 5,000
 * - "50,000,000" (raw KRW) -> 5,000 (detected unit mistake)
 */
export function parseManwonAmount(
  input: string | number | null | undefined,
  options?: { rawKrwThreshold?: number },
): {
  manwon: number;
  isSuspiciousUnitMistake: boolean;
} {
  const rawKrwThreshold = options?.rawKrwThreshold ?? 250000;
  const cell = parseManwonCellInput(input);
  if (cell.inputState === 'entered') {
    return { manwon: cell.manwon, isSuspiciousUnitMistake: false };
  }
  if (cell.errorKind === 'unit_confirmation_needed' && cell.exactKrw !== undefined) {
    if (cell.exactKrw >= rawKrwThreshold) {
      return {
        manwon: Math.round((cell.exactKrw / 10000) * 10) / 10,
        isSuspiciousUnitMistake: true,
      };
    }
    return {
      manwon: Math.round(cell.exactKrw * 10) / 10,
      isSuspiciousUnitMistake: false,
    };
  }
  if (cell.errorKind === 'precision_confirmation_needed' && cell.exactKrw !== undefined) {
    return {
      manwon: Math.round((cell.exactKrw / 10000) * 10) / 10,
      isSuspiciousUnitMistake: false,
    };
  }
  return { manwon: 0, isSuspiciousUnitMistake: false };
}

/**
 * Formats manwon amount into readable Korean currency string with '= ' prefix.
 * e.g.
 * 0 -> "= 0원"
 * 5000 -> "= 5,000만 원"
 * 12000 -> "= 1억 2,000만 원"
 * 100000 -> "= 10억 원"
 */
export function formatKoreanCurrencyReadout(manwon: number): string {
  if (!manwon || isNaN(manwon) || manwon <= 0) {
    return '= 0원';
  }

  const eok = Math.floor(manwon / 10000);
  const remMan = manwon % 10000;

  if (eok >= 10000) {
    const jo = Math.floor(eok / 10000);
    const remEok = eok % 10000;
    const parts = [`${jo.toLocaleString("ko-KR")}조`];
    if (remEok > 0) parts.push(`${remEok.toLocaleString("ko-KR")}억`);
    if (remMan > 0) parts.push(`${remMan.toLocaleString("ko-KR")}만`);
    return `= ${parts.join(" ")} 원`;
  }
  if (eok > 0 && remMan > 0) {
    return `= ${eok.toLocaleString("ko-KR")}억 ${remMan.toLocaleString("ko-KR")}만 원`;
  }
  if (eok > 0) {
    return `= ${eok.toLocaleString("ko-KR")}억 원`;
  }
  return `= ${remMan.toLocaleString("ko-KR")}만 원`;
}

function splitClipboardRow(line: string): string[] {
  const trimmed = line.trim();
  if (trimmed.includes('\t')) {
    return trimmed.split('\t').map((c) => c.trim().replace(/\*\*/g, ''));
  }
  if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
    return trimmed
      .slice(1, -1)
      .split('|')
      .map((c) => c.trim().replace(/\*\*/g, '').replace(/`/g, ''));
  }
  if (trimmed.includes(',')) {
    return trimmed.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
  }
  return [trimmed];
}

function isMarkdownSeparatorLine(cells: string[]): boolean {
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function isSummaryRow(cells: string[]): boolean {
  const firstTwo = `${cells[0] || ''} ${cells[1] || ''}`.replace(/\s+/g, '');
  return /^(합계|소계|총계|총합계|total|subtotal|sum|만실시총계)/i.test(firstTwo);
}

/**
 * Parses multi-cell TSV / CSV / Markdown table text copied from Excel, Google Sheets, or Guide Docs.
 */
export function parseTsvRentRoll(
  tsvText: string,
  startIdIndex: number = 1,
  options?: { synthesizeVacant?: boolean; requireUnitConfirmation?: boolean }
): ParsedTsvResult {
  const rawLines = tsvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const lines = rawLines.filter((l) => {
    const cells = splitClipboardRow(l);
    return !isMarkdownSeparatorLine(cells);
  });

  if (lines.length === 0) {
    return {
      rows: [],
      hasUnitMistakes: false,
      totalDepositManwon: 0,
      totalMonthlyRentManwon: 0,
      totalMaintenanceManwon: 0,
      summaryMessage: '붙여넣을 데이터가 없습니다.',
    };
  }

  // Check if first row is header row
  let startIndex = 0;
  const firstCells = splitClipboardRow(lines[0]).map((c) => c.toLowerCase());
  const firstCell = firstCells[0] || '';
  const isDataFloor = /^(?:지하\s*\d+|\d+\s*층|-[1-9]\d*[fF]?|[bB]?\d+[fF]?|\d+호)/.test(firstCell);

  let headerMap: {
    floorIdx?: number;
    unitIdx?: number;
    useIdx?: number;
    tenantIdx?: number;
    areaSqmIdx?: number;
    exclusiveAreaSqmIdx?: number;
    exclusiveAreaPyIdx?: number;
    areaPyIdx?: number;
    depositIdx?: number;
    rentIdx?: number;
    maintIdx?: number;
    expiryIdx?: number;
    statusIdx?: number;
    noteIdx?: number;
  } | null = null;

  if (!isDataFloor) {
    const isHeaderRow = firstCells.some(
      (c) =>
        c === '층' ||
        c === '층수' ||
        c === '구분' ||
        c === 'floor' ||
        c === '호실/층' ||
        c === '호수' ||
        c === '호' ||
        c === '호실' ||
        c === 'unit' ||
        c.includes('보증금') ||
        c.includes('월세') ||
        c.includes('임대료') ||
        c === 'deposit' ||
        c === 'rent'
    );
    if (isHeaderRow) {
      startIndex = 1;
      headerMap = {};
      firstCells.forEach((col, idx) => {
        const isAreaDerived =
          col.includes('전용률') ||
          col.includes('전용율') ||
          col.includes('평당') ||
          col.includes('단가');
        const isExclusiveCol =
          !isAreaDerived &&
          (col.includes('전용') || col.includes('실면적') || col.includes('전유'));
        const isLeaseOrGenericAreaCol =
          !isAreaDerived &&
          !isExclusiveCol &&
          (col.includes('임대면적') ||
            col.includes('계약면적') ||
            col.includes('공급면적') ||
            col.includes('면적') ||
            col.includes('㎡') ||
            col.includes('m2') ||
            col.includes('제곱') ||
            col === '평' ||
            col === 'area');

        if (headerMap!.floorIdx === undefined && (col === '층' || col === '층수' || col === '구분' || col === 'floor' || col === '호실/층')) {
          headerMap!.floorIdx = idx;
        } else if (headerMap!.unitIdx === undefined && (col === '호수' || col === '호' || col === '호실' || col === 'unit')) {
          headerMap!.unitIdx = idx;
        } else if (
          headerMap!.tenantIdx === undefined &&
          (col.includes('임차인') || col.includes('상호') || col.includes('입주사') || col === 'tenant') &&
          !col.includes('업종') &&
          !col.includes('용도')
        ) {
          headerMap!.tenantIdx = idx;
        } else if (
          headerMap!.useIdx === undefined &&
          (col === '용도' || col === '업종' || col === 'use' || col.includes('업종') || col.includes('용도'))
        ) {
          headerMap!.useIdx = idx;
        } else if (isExclusiveCol) {
          if (col.includes('평')) {
            if (headerMap!.exclusiveAreaPyIdx === undefined) headerMap!.exclusiveAreaPyIdx = idx;
          } else {
            if (headerMap!.exclusiveAreaSqmIdx === undefined) headerMap!.exclusiveAreaSqmIdx = idx;
          }
        } else if (isLeaseOrGenericAreaCol) {
          if (col.includes('평')) {
            if (headerMap!.areaPyIdx === undefined) headerMap!.areaPyIdx = idx;
          } else {
            if (headerMap!.areaSqmIdx === undefined) headerMap!.areaSqmIdx = idx;
          }
        } else if (headerMap!.depositIdx === undefined && (col.includes('보증금') || col === 'deposit')) {
          headerMap!.depositIdx = idx;
        } else if (headerMap!.rentIdx === undefined && (col.includes('임대료') || col.includes('월세') || col === 'rent')) {
          headerMap!.rentIdx = idx;
        } else if (headerMap!.maintIdx === undefined && (col.includes('관리비') || col === 'maintenance' || col === 'cam')) {
          headerMap!.maintIdx = idx;
        } else if (headerMap!.expiryIdx === undefined && (col.includes('만기') || col.includes('만료') || col.includes('계약기간') || col.includes('종료') || col.includes('expiry'))) {
          headerMap!.expiryIdx = idx;
        } else if (headerMap!.statusIdx === undefined && (col.includes('상태') || col.includes('임대구분') || col === 'status')) {
          headerMap!.statusIdx = idx;
        } else if (headerMap!.noteIdx === undefined && (col.includes('비고') || col.includes('안내') || col.includes('note') || col.includes('remark') || col.includes('특이'))) {
          headerMap!.noteIdx = idx;
        }
      });
    }
  }

  const rows: RentRollRowItem[] = [];
  let hasUnitMistakes = false;

  for (let i = startIndex; i < lines.length; i++) {
    const cells = splitClipboardRow(lines[i]);
    if (cells.length === 0 || cells.every((c) => !c)) continue;
    if (isSummaryRow(cells)) continue;

    let floor = '';
    let unit = '';
    let use = '';
    let tenantName: string | undefined;
    let rawAreaSqm = '';
    let rawExclusiveAreaSqm = '';
    let rawExclusiveAreaPy = '';
    let rawAreaPy = '';
    let rawDeposit = '';
    let rawRent = '';
    let rawMaintenance = '';
    let rawExpiry = '';
    let rawStatus = '';
    let rawNote = '';

    if (headerMap && headerMap.depositIdx !== undefined && headerMap.rentIdx !== undefined) {
      floor = headerMap.floorIdx !== undefined ? cells[headerMap.floorIdx] || '' : cells[0] || '';
      unit = headerMap.unitIdx !== undefined ? cells[headerMap.unitIdx] || '' : '';
      const usePart = headerMap.useIdx !== undefined ? (cells[headerMap.useIdx] || '').trim() : '';
      const tenantPart = headerMap.tenantIdx !== undefined ? (cells[headerMap.tenantIdx] || '').trim() : '';
      if (tenantPart) {
        tenantName = tenantPart;
      }
      if (tenantPart && usePart) {
        use = usePart;
      } else {
        use = usePart || tenantPart;
      }
      rawAreaSqm = headerMap.areaSqmIdx !== undefined ? cells[headerMap.areaSqmIdx] || '' : '';
      rawExclusiveAreaSqm = headerMap.exclusiveAreaSqmIdx !== undefined ? cells[headerMap.exclusiveAreaSqmIdx] || '' : '';
      rawExclusiveAreaPy = headerMap.exclusiveAreaPyIdx !== undefined ? cells[headerMap.exclusiveAreaPyIdx] || '' : '';
      rawAreaPy = headerMap.areaPyIdx !== undefined ? cells[headerMap.areaPyIdx] || '' : '';
      rawDeposit = cells[headerMap.depositIdx] ?? '';
      rawRent = cells[headerMap.rentIdx] ?? '';
      rawMaintenance = headerMap.maintIdx !== undefined ? cells[headerMap.maintIdx] ?? '' : '';
      rawExpiry = headerMap.expiryIdx !== undefined ? cells[headerMap.expiryIdx] || '' : '';
      rawStatus = headerMap.statusIdx !== undefined ? cells[headerMap.statusIdx] || '' : '';
      rawNote = headerMap.noteIdx !== undefined ? cells[headerMap.noteIdx] || '' : '';
    } else if (cells.length >= 7) {
      floor = cells[0];
      unit = cells[1];
      use = cells[2];
      rawDeposit = cells[3] ?? '';
      rawRent = cells[4] ?? '';
      rawMaintenance = cells[5] ?? '';
      rawExpiry = cells[6];
      rawStatus = cells[7] || '';
    } else if (cells.length === 6) {
      floor = cells[0];
      use = cells[1];
      rawDeposit = cells[2] ?? '';
      rawRent = cells[3] ?? '';
      rawMaintenance = cells[4] ?? '';
      rawExpiry = cells[5];
    } else if (cells.length === 5) {
      floor = cells[0];
      rawDeposit = cells[1] ?? '';
      rawRent = cells[2] ?? '';
      rawMaintenance = cells[3] ?? '';
      rawExpiry = cells[4];
    } else {
      floor = cells[0] || `${i + 1}F`;
      rawDeposit = cells[1] ?? '';
      rawRent = cells[2] ?? '';
      rawMaintenance = cells[3] ?? '';
    }

    const exampleNoteCandidate =
      rawNote ||
      rawStatus ||
      cells.find((c) => EXAMPLE_ROW_NOTE_RE.test(String(c ?? ''))) ||
      '';
    const exampleBizCandidate =
      !headerMap && cells.length >= 15 ? cells[4] || use || tenantName : use || tenantName;
    if (
      isExampleRentRollRow({
        floor: floor || cells[0],
        biz: exampleBizCandidate,
        tenantName,
        note: exampleNoteCandidate,
      })
    ) {
      continue;
    }
    if (EXAMPLE_ROW_NOTE_RE.test(rawNote)) {
      rawNote = '';
    }

    const rawDepParsed = parseManwonCellInput(rawDeposit);
    const rawRentParsed = parseManwonCellInput(rawRent);
    const rawMaintParsed = parseManwonCellInput(rawMaintenance);

    const resolveTsvCell = (cell: ParseManwonCellResult): ParseManwonCellResult => {
      if (
        !options?.requireUnitConfirmation &&
        cell.errorKind === 'unit_confirmation_needed' &&
        (cell.exactKrw ?? 0) >= 250_000
      ) {
        return {
          manwon: Math.round(((cell.exactKrw ?? 0) / 10000) * 10) / 10,
          inputState: 'entered',
          isSuspiciousUnitMistake: true,
        };
      }
      return cell;
    };

    const parsedDep = resolveTsvCell(rawDepParsed);
    const parsedRent = resolveTsvCell(rawRentParsed);
    const parsedMaint = resolveTsvCell(rawMaintParsed);

    // Status resolution (guard against notes like "공실 아님" or "공실 체크 금지")
    let status: RentRollStatus = 'unconfirmed';
    const rawStatusTrimmed = rawStatus.trim().toLowerCase();
    const combinedStatusText = `${rawStatus} ${rawNote} ${rawExpiry} ${use}`.toLowerCase();
    const isExplicitlyNotVacant =
      combinedStatusText.includes('공실 아님') ||
      combinedStatusText.includes('공실아님') ||
      combinedStatusText.includes('공실 체크 금지') ||
      combinedStatusText.includes('임대중 유지') ||
      combinedStatusText.includes('공실해소') ||
      combinedStatusText.includes('공실 해소') ||
      combinedStatusText.includes('공실전환') ||
      combinedStatusText.includes('임대전환');

    const trimmedUse = use.trim();
    const isUsePlaceholderOrUnitToken =
      !trimmedUse ||
      /^(?:-|미확인|미입력|공란|없음|근린생활시설|업무시설|b?\d{1,4}호?)$/i.test(trimmedUse);
    const trimmedExpiry = rawExpiry.trim();
    const hasValidExpiry = Boolean(
      trimmedExpiry && trimmedExpiry !== '-' && trimmedExpiry !== '0'
    );
    const hasEvidence =
      parsedDep.manwon > 0 ||
      parsedRent.manwon > 0 ||
      parsedMaint.manwon > 0 ||
      Boolean(tenantName && tenantName !== '-' && tenantName !== '미입력' && tenantName !== '미확인') ||
      hasValidExpiry ||
      !isUsePlaceholderOrUnitToken;

    if (
      combinedStatusText.includes('자가') ||
      combinedStatusText.includes('사옥') ||
      combinedStatusText.includes('owner')
    ) {
      status = 'owner';
    } else if (
      !isExplicitlyNotVacant &&
      (combinedStatusText.includes('공실') || combinedStatusText.includes('vacant'))
    ) {
      status = 'vacant';
    } else if (
      rawStatusTrimmed.includes('무상') ||
      combinedStatusText.includes('무상임대') ||
      combinedStatusText.includes('무료임대') ||
      /\bfree\b/.test(rawStatusTrimmed)
    ) {
      status = 'free';
    } else if (
      rawStatusTrimmed.includes('통합') ||
      rawStatusTrimmed.includes('merged_contract') ||
      INTEGRATED_SECONDARY_ROW_RE.test(combinedStatusText)
    ) {
      status = 'merged_contract';
    } else if (
      !/반전세/.test(combinedStatusText) &&
      (/\bjeonse\b/i.test(rawStatusTrimmed) ||
        /^전세(?:\s|\(|$)/.test(rawStatusTrimmed) ||
        (/전세/.test(combinedStatusText) && parsedRent.manwon === 0))
    ) {
      status = 'jeonse';
    } else if (
      rawStatusTrimmed.includes('미확인') ||
      rawStatusTrimmed.includes('unconfirmed') ||
      rawStatusTrimmed.includes('확인필요')
    ) {
      status = 'unconfirmed';
    } else if (
      /임대\s*중|임차\s*중|입점|occupied/.test(rawStatusTrimmed) ||
      hasEvidence
    ) {
      status = 'occupied';
    }
    const parseAreaToken = (raw: string): number => {
      const s = String(raw || '').replace(/,/g, '').trim();
      const n = parseFloat(s);
      if (!Number.isFinite(n) || n <= 0) return NaN;
      return /평/.test(s) ? Math.round(n * PYEONG_TO_SQM_V15 * 100) / 100 : n;
    };
    let areaSqmVal = parseAreaToken(rawAreaSqm);
    let exclusiveAreaSqmVal = parseAreaToken(rawExclusiveAreaSqm);
    const exclusiveAreaPyVal = parseFloat(String(rawExclusiveAreaPy).replace(/,/g, ''));
    let areaPyVal = parseFloat(String(rawAreaPy).replace(/,/g, ''));

    if (
      (!Number.isFinite(exclusiveAreaSqmVal) || exclusiveAreaSqmVal <= 0) &&
      Number.isFinite(exclusiveAreaPyVal) &&
      exclusiveAreaPyVal > 0
    ) {
      exclusiveAreaSqmVal = Math.round(exclusiveAreaPyVal * PYEONG_TO_SQM_V15 * 100) / 100;
    }

    let areaSqmIsProxy = false;
    if (
      (!Number.isFinite(areaSqmVal) || areaSqmVal <= 0) &&
      Number.isFinite(areaPyVal) &&
      areaPyVal > 0
    ) {
      areaSqmVal = Math.round(areaPyVal * PYEONG_TO_SQM_V15 * 100) / 100;
    } else if (
      (!Number.isFinite(areaSqmVal) || areaSqmVal <= 0) &&
      Number.isFinite(exclusiveAreaSqmVal) &&
      exclusiveAreaSqmVal > 0
    ) {
      areaSqmVal = exclusiveAreaSqmVal;
      areaSqmIsProxy = true;
    }

    let unitMistakeWarning: string | undefined;
    if (parsedDep.isSuspiciousUnitMistake || parsedRent.isSuspiciousUnitMistake || parsedMaint.isSuspiciousUnitMistake) {
      hasUnitMistakes = true;
      unitMistakeWarning = '원 단위 금액이 감지되어 만 원 단위로 자동 변환되었습니다.';
    }

    const expiryResult = parseLeaseExpiryDate(rawExpiry);
    const trimmedNote = rawNote.trim();
    const baseNote =
      trimmedNote &&
      trimmedNote !== '-' &&
      !(headerMap?.statusIdx === undefined && /^(임대중|전세|공실|자가|자가사용)$/.test(trimmedNote))
        ? trimmedNote
        : '';
    const statusParenMatch = rawStatus.trim().match(/\(([^)]+)\)/);
    const statusParenText = statusParenMatch?.[1]?.trim() || '';
    const cleanStatusNote =
      statusParenText &&
      !/^(?:-|없음|해당없음|임대중|임차중|전세|공실|자가|자가사용)$/i.test(statusParenText)
        ? statusParenText
        : '';
    const cleanNote =
      [baseNote, cleanStatusNote && !baseNote.includes(cleanStatusNote) ? cleanStatusNote : '']
        .filter(Boolean)
        .join(' · ') || undefined;

    rows.push({
      id: `rr-${startIdIndex + rows.length}`,
      floor: normalizeFloorName(floor || `${rows.length + 1}F`),
      unit: unit || '',
      use:
        status === 'vacant' && (!use || use === '공실')
          ? '공실'
          : status === 'unconfirmed'
            ? use || '미확인'
            : use || '근린생활시설',
      ...(tenantName ? { tenantName } : {}),
      ...(Number.isFinite(areaSqmVal) && areaSqmVal > 0 ? { areaSqm: areaSqmVal } : {}),
      ...(areaSqmIsProxy ? { areaSqmIsProxy: true } : {}),
      ...(Number.isFinite(exclusiveAreaSqmVal) && exclusiveAreaSqmVal > 0
        ? { exclusiveAreaSqm: exclusiveAreaSqmVal }
        : {}),
      ...(Number.isFinite(areaPyVal) && areaPyVal > 0 ? { areaPyeong: areaPyVal } : {}),
      depositManwon: parsedDep.manwon,
      depositInputState: parsedDep.inputState,
      ...(parsedDep.inputState === 'invalid'
        ? { depositRawInput: parsedDep.rawInput ?? rawDeposit, depositParseError: parsedDep.errorKind }
        : {}),
      monthlyRentManwon:
        status === 'jeonse'
          ? 0
          : (status === 'vacant' || status === 'unconfirmed' || status === 'free') &&
              parsedRent.manwon === 0 &&
              parsedRent.inputState !== 'invalid'
            ? 0
            : parsedRent.manwon,
      monthlyRentInputState:
        status === 'jeonse' && parsedRent.inputState !== 'invalid'
          ? 'entered'
          : parsedRent.inputState,
      ...(parsedRent.inputState === 'invalid'
        ? { monthlyRentRawInput: parsedRent.rawInput ?? rawRent, monthlyRentParseError: parsedRent.errorKind }
        : {}),
      maintenanceManwon:
        (status === 'vacant' || status === 'unconfirmed' || status === 'free') &&
        parsedMaint.manwon === 0 &&
        parsedMaint.inputState !== 'invalid'
          ? 0
          : parsedMaint.manwon,
      maintenanceInputState: parsedMaint.inputState,
      ...(parsedMaint.inputState === 'invalid'
        ? { maintenanceRawInput: parsedMaint.rawInput ?? rawMaintenance, maintenanceParseError: parsedMaint.errorKind }
        : {}),
      leaseExpiry: rawExpiry,
      normalizedExpiry: expiryResult.normalized,
      isExpired: expiryResult.isExpired,
      status,
      ...(cleanNote ? { note: cleanNote } : {}),
      unitMistakeWarning,
    });
  }

  const finalRows =
    options?.synthesizeVacant === true
      ? synthesizeMissingVacantFloors(rows)
      : rows.map((r) => ({ ...r, floor: normalizeFloorName(r.floor) }));

  const contractSummary = summarizeRentRollContracts(finalRows);
  const totalDepositManwon = contractSummary.totalDepositManwon;
  const totalMonthlyRentManwon = contractSummary.totalMonthlyRentManwon;
  const totalMaintenanceManwon = contractSummary.totalMaintenanceManwon;

  const summaryMessage = `${finalRows.length}개 층 행이 파싱되었습니다.${
    hasUnitMistakes ? ' (원 단위 의심 금액 자동 보정됨)' : ''
  }`;

  return {
    rows: finalRows,
    hasUnitMistakes,
    totalDepositManwon,
    totalMonthlyRentManwon,
    totalMaintenanceManwon,
    summaryMessage,
  };
}

/**
 * Normalizes floor string:
 * - "-1", "-2", "-1F" -> "B1", "B2", "B1"
 * - "지하1층", "b1" -> "B1"
 * - "1", "2", "1층", "1f" -> "1F", "2F", "1F", "1F"
 */
export function normalizeFloorName(str: string): string {
  const trimmed = str.trim();
  const negMatch = trimmed.match(/^-\s*(\d+)\s*(?:f|층)?$/i);
  if (negMatch) {
    return `B${negMatch[1]}`;
  }
  const pureDigits = trimmed.match(/^([1-9]\d*)$/);
  if (pureDigits) {
    return `${pureDigits[1]}F`;
  }
  if (/^b\d+f?$/i.test(trimmed)) {
    const bNum = trimmed.match(/\d+/);
    return bNum ? `B${bNum[0]}` : trimmed.toUpperCase();
  }
  if (/^\d+f$/i.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  const basementMatch = trimmed.match(/지하\s*(\d+)/);
  if (basementMatch) {
    return `B${basementMatch[1]}`;
  }
  const floorMatch = trimmed.match(/(\d+)\s*층/);
  if (floorMatch) {
    return `${floorMatch[1]}F`;
  }
  return trimmed;
}

/**
 * Synthesizes missing intermediate ground floors (1F..maxF) as vacant rows
 * when a sparse rent-roll (e.g. B1, 1F, 2F, 5F) omits vacant intermediate floors (3F, 4F).
 */
export function synthesizeMissingVacantFloors(rows: RentRollRowItem[]): RentRollRowItem[] {
  if (!Array.isArray(rows) || rows.length < 2) return rows;

  const normalizedRows = rows.map((r) => ({
    ...r,
    floor: normalizeFloorName(r.floor),
  }));

  const presentAboveFloors = new Set<number>();
  for (const r of normalizedRows) {
    const m = r.floor.match(/^(\d+)F$/i);
    if (m) {
      const fNum = parseInt(m[1], 10);
      if (fNum >= 1 && fNum <= 20) {
        presentAboveFloors.add(fNum);
      }
    }
  }

  if (presentAboveFloors.size < 2) {
    return normalizedRows;
  }

  const maxFloor = Math.max(...Array.from(presentAboveFloors));
  const minFloor = Math.min(...Array.from(presentAboveFloors));
  if (minFloor !== 1 || maxFloor < 3 || maxFloor > 15) {
    return normalizedRows;
  }

  const missingFloors: number[] = [];
  for (let f = 1; f <= maxFloor; f++) {
    if (!presentAboveFloors.has(f)) {
      missingFloors.push(f);
    }
  }

  if (missingFloors.length === 0) {
    return normalizedRows;
  }

  const synthesized: RentRollRowItem[] = missingFloors.map((f) => ({
    id: `rr-vacant-synth-${f}f`,
    floor: `${f}F`,
    unit: '-',
    use: '미확인',
    depositManwon: 0,
    monthlyRentManwon: 0,
    maintenanceManwon: 0,
    leaseExpiry: '-',
    status: 'vacant',
    note: '층 현황 미확인',
  }));

  const combined = [...normalizedRows, ...synthesized];

  const getFloorSortWeight = (floorStr: string): number => {
    const bMatch = floorStr.match(/^B(\d+)$/i);
    if (bMatch) return -parseInt(bMatch[1], 10);
    const fMatch = floorStr.match(/^(\d+)F$/i);
    if (fMatch) return parseInt(fMatch[1], 10);
    return 1000;
  };

  return combined.sort((a, b) => getFloorSortWeight(a.floor) - getFloorSortWeight(b.floor));
}

export interface ImRentRollAuditAnalysis {
  leasableRows: RentRollRowItem[];
  auxiliaryRows: RentRollRowItem[];
  occupiedLeasableRows: RentRollRowItem[];
  vacantLeasableRows: RentRollRowItem[];
  ownerOccupiedRows: RentRollRowItem[];
  unconfirmedSynthesizedRows: RentRollRowItem[];
  expiredLeasableRows: RentRollRowItem[];
  missingExpiryOccupiedRows: RentRollRowItem[];
  leasableDepositManwon: number;
  leasableMonthlyRentManwon: number;
  auxiliaryMonthlyIncomeManwon: number;
  totalMonthlyIncomeManwon: number;
  expectedVacancyDepositManwon: number;
  expectedVacancyMonthlyRentManwon: number;
  asOfCutoffYmd: string;
}

const AUXILIARY_FACILITY_ROW_RE =
  /(?:주차\s*타워|기계식\s*\d*\s*대|부대\s*수익|옥상\s*(?:통신|중계기?|광고|태양광)|통신\s*중계기?|자판기)/i;
const INTEGRATED_SECONDARY_ROW_RE = /(?:통합\s*포함|금액\s*합산|합산\s*반영됨)/;

/**
 * R1~R7 프론티어 위원회 IM 렌트롤 정합성 분석기 (Pure SSOT):
 * 1) 부대수익 행(주차타워·통신중계기 등)을 임대 대상 호실 수(`leasableRows`)에서 자동 분리하면서 월 현금흐름에는 정확히 합산한다.
 * 2) 표지 작성 기준일(`asOfYmd`, 예: `'2026-12-09'` 또는 `'2026. 12'`)과 각 호실 `normalizedExpiry`를 대조해
 *    작성일 기준 만기 경과 호실(`expiredLeasableRows`)과 만기 미기재 임대 호실(`missingExpiryOccupiedRows`)을 오차 없이 추출한다.
 * 3) 공실 행 비고(`예상임대 보5000/월290`)에서 잠재 보증금·월세를 자동 파싱해 현행 vs 임대 완료 시 기대수익률을 분리 산출한다.
 */
export function analyzeParsedRentRollForIm(
  parsed: Pick<ParsedTsvResult, 'rows'>,
  options?: { asOfYmd?: string },
): ImRentRollAuditAnalysis {
  const rawAsOf = String(options?.asOfYmd || '2026-12-09').trim();
  const ymOnlyMatch = rawAsOf.match(/^(\d{4})\s*[./-]\s*(\d{1,2})$/);
  const asOfCutoffYmd = ymOnlyMatch
    ? `${ymOnlyMatch[1]}-${String(Number(ymOnlyMatch[2])).padStart(2, '0')}-31`
    : /^\d{4}-\d{2}-\d{2}$/.test(rawAsOf)
      ? rawAsOf
      : '2026-12-09';

  const leasableRows: RentRollRowItem[] = [];
  const auxiliaryRows: RentRollRowItem[] = [];
  const unconfirmedSynthesizedRows: RentRollRowItem[] = [];

  for (const r of parsed.rows) {
    const isSynthUnconfirmed =
      r.status === 'unconfirmed' ||
      r.id.startsWith('rr-vacant-synth-') ||
      r.use === '미확인' ||
      Boolean(r.note && /현황\s*미확인|점유\s*미확인/.test(r.note));
    if (isSynthUnconfirmed) {
      unconfirmedSynthesizedRows.push(r);
      continue;
    }
    const rowBlob = `${r.floor} ${r.unit} ${r.use} ${r.tenantName || ''}`;
    if (AUXILIARY_FACILITY_ROW_RE.test(rowBlob)) {
      auxiliaryRows.push(r);
    } else {
      leasableRows.push(r);
    }
  }

  const ownerOccupiedRows = leasableRows.filter((r) => r.status === 'owner');
  const vacantLeasableRows = leasableRows.filter((r) => r.status === 'vacant');
  const occupiedLeasableRows = leasableRows.filter((r) => r.status === 'occupied');

  const expiredLeasableRows: RentRollRowItem[] = [];
  const missingExpiryOccupiedRows: RentRollRowItem[] = [];

  for (const r of occupiedLeasableRows) {
    const noteText = `${r.tenantName || ''} ${r.note || ''}`;
    if (r.depositManwon === 0 && r.monthlyRentManwon === 0 && INTEGRATED_SECONDARY_ROW_RE.test(noteText)) {
      continue;
    }
    const rawExp = r.leaseExpiry?.trim() || '';
    if (!rawExp || rawExp === '-') {
      missingExpiryOccupiedRows.push(r);
      continue;
    }
    const parsedExp = parseLeaseExpiryDate(rawExp, new Date(`${asOfCutoffYmd}T00:00:00`));
    if (parsedExp.year === null || parsedExp.month === null) {
      missingExpiryOccupiedRows.push(r);
      continue;
    }
    const expIso = `${parsedExp.year}-${String(parsedExp.month).padStart(2, '0')}-${String(
      parsedExp.day ?? 28,
    ).padStart(2, '0')}`;
    if (expIso <= asOfCutoffYmd) {
      expiredLeasableRows.push(r);
    }
  }

  const leasableDepositManwon =
    Math.round(occupiedLeasableRows.reduce((s, r) => s + (r.depositManwon || 0), 0) * 10) / 10;
  const leasableMonthlyRentManwon =
    Math.round(occupiedLeasableRows.reduce((s, r) => s + (r.monthlyRentManwon || 0), 0) * 10) / 10;
  const auxiliaryMonthlyIncomeManwon =
    Math.round(
      auxiliaryRows.reduce(
        (s, r) => s + ((r.monthlyRentManwon || 0) > 0 ? r.monthlyRentManwon : r.maintenanceManwon || 0),
        0,
      ) * 10,
    ) / 10;

  let expectedVacancyDepositManwon = 0;
  let expectedVacancyMonthlyRentManwon = 0;
  for (const vr of vacantLeasableRows) {
    const note = vr.note || '';
    const depM = note.match(/예상[^\d]*보(?:증금)?\s*([\d,]+)/);
    const rentM = note.match(/월(?:세|임대료)?\s*([\d,]+)/);
    if (depM) expectedVacancyDepositManwon += parseFloat(depM[1].replace(/,/g, '')) || 0;
    if (rentM) expectedVacancyMonthlyRentManwon += parseFloat(rentM[1].replace(/,/g, '')) || 0;
  }

  return {
    leasableRows,
    auxiliaryRows,
    occupiedLeasableRows,
    vacantLeasableRows,
    ownerOccupiedRows,
    unconfirmedSynthesizedRows,
    expiredLeasableRows,
    missingExpiryOccupiedRows,
    leasableDepositManwon,
    leasableMonthlyRentManwon,
    auxiliaryMonthlyIncomeManwon,
    totalMonthlyIncomeManwon: Math.round((leasableMonthlyRentManwon + auxiliaryMonthlyIncomeManwon) * 10) / 10,
    expectedVacancyDepositManwon,
    expectedVacancyMonthlyRentManwon,
    asOfCutoffYmd,
  };
}
