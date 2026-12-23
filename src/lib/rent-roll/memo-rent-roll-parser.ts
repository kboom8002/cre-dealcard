/**
 * @file src/lib/rent-roll/memo-rent-roll-parser.ts
 * @description Dirty BYOD Korean CRE Memo -> Structured RentRollRowItem[] Parser
 *
 * Handles:
 * - Multi-floor monthly + deposit + rent-free clauses:
 *   e.g. "1~3층 보증금 3억 월세 1,950만(연 1개월 렌트프리)"
 *   e.g. "2~3층 보 1.5억 월 880만"
 *   e.g. "6층 보증금 5,000만 월세 320만"
 * - Jeonse clauses (1st-class `status: 'jeonse'`, `monthlyRentManwon: 0`):
 *   e.g. "4~5층 전세 7억"
 * - Whole-building summary fallback when no floor breakdown exists:
 *   e.g. "보3억 월2150만" or "보증금 7억 / 월임대료 4,900만"
 *
 * Never fabricates missing amounts: only creates occupied/jeonse rows with explicitly stated amounts.
 */

import type { RentRollRowItem } from '@/lib/rent-roll/tsv-parser';

function parseKoreanAmountToManwon(raw: string): number {
  const s = String(raw || '').replace(/,/g, '').replace(/\s+/g, '').trim();
  if (!s) return 0;

  let total = 0;
  let matched = false;

  const eokM = s.match(/(\d+(?:\.\d+)?)억/);
  if (eokM) {
    total += parseFloat(eokM[1]) * 10_000;
    matched = true;
  }

  const afterEok = eokM ? s.slice((eokM.index ?? 0) + eokM[0].length) : s;
  const cheonM = afterEok.match(/(\d+(?:\.\d+)?)천(?:만)?/);
  if (cheonM) {
    total += parseFloat(cheonM[1]) * 1_000;
    matched = true;
  }

  const manM = afterEok.match(/(\d+(?:\.\d+)?)만/);
  if (manM && !cheonM) {
    total += parseFloat(manM[1]);
    matched = true;
  }

  // Handle "3억 5000" (bare integer remainder after 억 means 만원)
  if (!cheonM && !manM && eokM) {
    const bareRem = afterEok.match(/^(\d{2,4})(?!\d)/);
    if (bareRem) {
      total += parseFloat(bareRem[1]);
    }
  }

  return matched && Number.isFinite(total) && total > 0 ? Math.round(total) : 0;
}

function normalizeMemoFloorLabel(raw: string): string {
  const s = String(raw || '').replace(/\s+/g, '').trim();
  const rangeM = s.match(/^([B지하]?\d+)\s*[~-]\s*(\d+)층$/i);
  if (rangeM) {
    const startRaw = rangeM[1].replace(/^지하/i, 'B');
    const start = /^B/i.test(startRaw) ? startRaw.toUpperCase() : `${startRaw}F`;
    return `${start}~${rangeM[2]}F`;
  }
  const singleB = s.match(/^(?:B|지하)(\d+)층?$/i);
  if (singleB) return `B${singleB[1]}`;
  const singleF = s.match(/^(\d+)층$/);
  if (singleF) return `${singleF[1]}F`;
  return s;
}

function extractRentFreeMonths(clause: string): number | undefined {
  const m = clause.match(/렌트프리\s*(\d+(?:\.\d+)?)\s*개월|(\d+(?:\.\d+)?)\s*개월\s*렌트프리/);
  if (!m) return undefined;
  const val = parseFloat(m[1] || m[2] || '0');
  return Number.isFinite(val) && val > 0 && val <= 24 ? val : undefined;
}

export interface ParsedMemoLeaseSummary {
  rows: RentRollRowItem[];
  totalDepositManwon: number;
  totalMonthlyRentManwon: number;
  hasJeonse: boolean;
  hasRentFree: boolean;
  rentFreeMonths?: number;
}

const AMOUNT_TOKEN = '(?:\\d+(?:,\\d{3})*(?:\\.\\d+)?\\s*억(?:\\s*[\\d,.]+\\s*(?:천\\s*만?|만))?|\\d+(?:,\\d{3})*(?:\\.\\d+)?\\s*(?:천\\s*만|만))(?:\\s*원)?';

/**
 * Parses explicit floor-level and whole-building lease terms from a broker memo.
 */
export function parseFloorLeasesFromMemo(memoText?: string | null): ParsedMemoLeaseSummary {
  const text = String(memoText || '').trim();
  if (!text) {
    return {
      rows: [],
      totalDepositManwon: 0,
      totalMonthlyRentManwon: 0,
      hasJeonse: false,
      hasRentFree: false,
    };
  }

  const hasJeonse = /전세/.test(text);
  const hasRentFree = /렌트\s*프리|rent[\s-]*free/i.test(text);

  // Split into meaningful clauses while preserving parentheses (e.g. "(연 1개월 렌트프리)")
  const normalized = text
    .replace(/\r\n/g, '\n')
    .replace(/([1-9]층(?:\s*~\s*[1-9]층)?)\s*(?=보(?:증금)?|전세|월(?:세|임대료)?)/g, '$1 ');

  const clauses: string[] = [];
  for (const line of normalized.split(/\n+/)) {
    let buf = '';
    let depth = 0;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '(') depth++;
      if (ch === ')' && depth > 0) depth--;
      if (depth === 0 && (ch === '/' || ch === ';')) {
        if (buf.trim()) clauses.push(buf.trim());
        buf = '';
        continue;
      }
      if (depth === 0 && ch === ',') {
        const prev = i > 0 ? line[i - 1] : '';
        const rest = line.slice(i + 1);
        const isThousands = /\d/.test(prev) && /^\d{3}(?:\D|$)/.test(rest);
        if (!isThousands) {
          if (buf.trim()) clauses.push(buf.trim());
          buf = '';
          continue;
        }
      }
      buf += ch;
    }
    if (buf.trim()) clauses.push(buf.trim());
  }

  const rows: RentRollRowItem[] = [];
  let rowSeq = 1;

  // Pattern 1: Floor-scoped monthly lease (e.g. "1~3층 보증금 3억 월세 1,950만(연 1개월 렌트프리)")
  const floorMonthlyRe = new RegExp(
    `((?:지하|B)?\\d+(?:\\s*~\\s*\\d+)?층)\\s+(?:보증금|임대보증금|보)\\s*(${AMOUNT_TOKEN})\\s*(?:[,/·\\s]+)(?:월\\s*임대료|월세|월)\\s*(${AMOUNT_TOKEN})`,
    'i',
  );
  // Pattern 2: Floor-scoped jeonse (e.g. "4~5층 전세 7억")
  const floorJeonseRe = new RegExp(
    `((?:지하|B)?\\d+(?:\\s*~\\s*\\d+)?층)\\s+전세(?:금)?\\s*(${AMOUNT_TOKEN})`,
    'i',
  );
  // Pattern 3: Floor-scoped explicit vacancy (e.g. "1층(38평) 공실", "1층 스타벅스 입점문의중 공실", "B1 공실")
  const floorVacantRe =
    /((?:지하\s*|B)\d+(?:\s*~\s*\d+)?층?|\d+(?:\s*~\s*\d+)?층)(?=[\s(/,;·]|$)[^/;\n]{0,40}?공실/i;
  // Pattern 4: Floor-scoped owner-use / immediate occupancy handover (e.g. "1~4층 매수자 사옥 즉시 입주 가능(명도협의 완료)")
  const floorHandoverOwnerRe =
    /((?:지하\s*|B)\d+(?:\s*~\s*\d+)?층?|\d+(?:\s*~\s*\d+)?층)(?=[\s(/,;·]|$)[^/;\n]{0,48}?(?:즉시\s*입주|사옥\s*(?:즉시\s*)?입주|명도\s*(?:협의\s*)?(?:완료|가능)|공실\s*인도)/i;

  for (const clause of clauses) {
    const fm = clause.match(floorMonthlyRe);
    if (fm) {
      const floor = normalizeMemoFloorLabel(fm[1]);
      const depMan = parseKoreanAmountToManwon(fm[2]);
      const rentMan = parseKoreanAmountToManwon(fm[3]);
      if (depMan > 0 || rentMan > 0) {
        const rfMonths = extractRentFreeMonths(clause);
        const noteParts: string[] = ['메모 입력 기준'];
        if (rfMonths) noteParts.push(`연 ${rfMonths}개월 렌트프리`);
        rows.push({
          id: `memo-lease-${rowSeq++}`,
          floor,
          unit: `${floor} 합계`,
          use: '임대(메모 반영)',
          depositManwon: depMan,
          monthlyRentManwon: rentMan,
          maintenanceManwon: 0,
          depositInputState: depMan > 0 ? 'entered' : 'missing',
          monthlyRentInputState: rentMan > 0 ? 'entered' : 'missing',
          leaseExpiry: '',
          ...(rfMonths ? { rentFreeMonths: rfMonths } : {}),
          status: 'occupied',
          note: noteParts.join(' · '),
        });
        continue;
      }
    }

    const fj = clause.match(floorJeonseRe);
    if (fj) {
      const floor = normalizeMemoFloorLabel(fj[1]);
      const depMan = parseKoreanAmountToManwon(fj[2]);
      if (depMan > 0) {
        rows.push({
          id: `memo-jeonse-${rowSeq++}`,
          floor,
          unit: `${floor} 전세`,
          use: '전세(메모 반영)',
          depositManwon: depMan,
          monthlyRentManwon: 0,
          maintenanceManwon: 0,
          depositInputState: 'entered',
          monthlyRentInputState: 'entered',
          leaseExpiry: '',
          status: 'jeonse',
          note: '전세(월세 0원) · 메모 입력 기준',
        });
        continue;
      }
    }

    const fv = clause.match(floorVacantRe);
    if (fv && !/공실\s*(?:없|0|율)/.test(clause)) {
      const floor = normalizeMemoFloorLabel(fv[1]);
      if (!rows.some((r) => r.floor.toUpperCase() === floor.toUpperCase())) {
        rows.push({
          id: `memo-vacant-${rowSeq++}`,
          floor,
          unit: `${floor} 공실`,
          use: '공실',
          depositManwon: 0,
          monthlyRentManwon: 0,
          maintenanceManwon: 0,
          depositInputState: 'entered',
          monthlyRentInputState: 'entered',
          leaseExpiry: '',
          status: 'vacant',
          note: '메모 입력 기준 · 공실',
        });
        continue;
      }
    }

    const fh = clause.match(floorHandoverOwnerRe);
    if (fh) {
      const floor = normalizeMemoFloorLabel(fh[1]);
      if (!rows.some((r) => r.floor.toUpperCase() === floor.toUpperCase())) {
        rows.push({
          id: `memo-owner-${rowSeq++}`,
          floor,
          unit: `${floor} 입주 가능`,
          use: '매수자 입주 가능(명도 협의)',
          depositManwon: 0,
          monthlyRentManwon: 0,
          maintenanceManwon: 0,
          depositInputState: 'entered',
          monthlyRentInputState: 'entered',
          leaseExpiry: '',
          status: 'owner',
          note: '명도 협의 · 직접 입주 가능',
        });
        continue;
      }
    }
  }

  // Fallback: Whole-building summary (no floor-level matches found)
  if (rows.length === 0) {
    const sumDepRe = new RegExp(`(?:보증금|임대보증금|보)\\s*(${AMOUNT_TOKEN})`, 'i');
    const sumRentRe = new RegExp(`(?:월\\s*임대료|월세|월)\\s*(${AMOUNT_TOKEN})`, 'i');
    const depM = text.match(sumDepRe);
    const rentM = text.match(sumRentRe);
    const depMan = depM ? parseKoreanAmountToManwon(depM[1]) : 0;
    const rentMan = rentM ? parseKoreanAmountToManwon(rentM[1]) : 0;

    if (depMan > 0 || rentMan > 0) {
      const rfMonths = extractRentFreeMonths(text);
      const noteParts = ['메모 합계 기준 · 층별 세분화 가능'];
      if (rfMonths) noteParts.push(`연 ${rfMonths}개월 렌트프리`);
      rows.push({
        id: 'memo-lease-summary-1',
        floor: '전층 합계',
        unit: '건물 전체',
        use: '임대 합계(메모 반영)',
        depositManwon: depMan,
        monthlyRentManwon: rentMan,
        maintenanceManwon: 0,
        depositInputState: depMan > 0 ? 'entered' : 'missing',
        monthlyRentInputState: rentMan > 0 ? 'entered' : 'missing',
        leaseExpiry: '',
        ...(rfMonths ? { rentFreeMonths: rfMonths } : {}),
        status: rentMan > 0 ? 'occupied' : 'jeonse',
        note: noteParts.join(' · '),
      });
    } else if (hasJeonse) {
      const jRe = new RegExp(`전세(?:금)?\\s*(${AMOUNT_TOKEN})`, 'i');
      const jm = text.match(jRe);
      const jMan = jm ? parseKoreanAmountToManwon(jm[1]) : 0;
      if (jMan > 0) {
        rows.push({
          id: 'memo-jeonse-summary-1',
          floor: '전층 합계',
          unit: '건물 전체',
          use: '전세 합계(메모 반영)',
          depositManwon: jMan,
          monthlyRentManwon: 0,
          maintenanceManwon: 0,
          depositInputState: 'entered',
          monthlyRentInputState: 'entered',
          leaseExpiry: '',
          status: 'jeonse',
          note: '전세(월세 0원) · 메모 합계 기준',
        });
      }
    }
  }

  const totalDepositManwon = rows.reduce((s, r) => s + (r.depositManwon || 0), 0);
  const totalMonthlyRentManwon = rows.reduce((s, r) => s + (r.monthlyRentManwon || 0), 0);
  const extractedRfMonths =
    extractRentFreeMonths(text) ??
    rows.reduce<number | undefined>(
      (acc, r) =>
        typeof r.rentFreeMonths === 'number' && r.rentFreeMonths > 0
          ? Math.max(acc ?? 0, r.rentFreeMonths)
          : acc,
      undefined,
    );

  return {
    rows,
    totalDepositManwon,
    totalMonthlyRentManwon,
    hasJeonse: hasJeonse || rows.some((r) => r.status === 'jeonse'),
    hasRentFree: hasRentFree || rows.some((r) => (r.rentFreeMonths ?? 0) > 0),
    ...(extractedRfMonths ? { rentFreeMonths: extractedRfMonths } : {}),
  };
}
