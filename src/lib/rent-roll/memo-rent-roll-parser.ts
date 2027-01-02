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
import { stripTrailingKoreanParticle } from '@/lib/deal-card/memo-redaction-chips';

export function parseKoreanAmountToManwon(raw: string, allowBareManwon = false): number {
  const s = String(raw || '').replace(/,/g, '').replace(/\s+/g, '').trim();
  if (!s || /^-\d/.test(s)) return 0;

  // Reject pure sub-manwon won tokens like "3천원", "500원" (never inflate 3,000원 -> 3,000만원!)
  if (/^\d+(?:\.\d+)?(?:천|백|십)?원$/.test(s) && !/[억만]/.test(s)) {
    if (/^(?:(\d+(?:\.\d+)?)천|(\d+(?:\.\d+)?)백|(\d+(?:\.\d+)?)십)원$/.test(s)) {
      return 0;
    }
    const pureWon = parseFloat(s.replace(/원$/, ''));
    return Number.isFinite(pureWon) && pureWon >= 10_000 ? Math.round(pureWon / 10_000) : 0;
  }

  let total = 0;
  let matched = false;

  const eokM = s.match(/^(\d+(?:\.\d+)?)억/);
  if (eokM) {
    total += parseFloat(eokM[1]) * 10_000;
    matched = true;
  }

  let rest = eokM ? s.slice(eokM[0].length) : s;
  const cheonM = rest.match(/^(\d+(?:\.\d+)?)천(?:만)?/);
  if (cheonM) {
    total += parseFloat(cheonM[1]) * 1_000;
    rest = rest.slice(cheonM[0].length);
    matched = true;
  }

  const baekM = rest.match(/^(\d+(?:\.\d+)?)백(?:만)?/);
  if (baekM) {
    total += parseFloat(baekM[1]) * 100;
    rest = rest.slice(baekM[0].length);
    matched = true;
  }

  const sipM = rest.match(/^(\d+(?:\.\d+)?)십(?:만)?/);
  if (sipM) {
    total += parseFloat(sipM[1]) * 10;
    rest = rest.slice(sipM[0].length);
    matched = true;
  }

  const manM = rest.match(/^(\d+(?:\.\d+)?)만/);
  if (manM) {
    total += parseFloat(manM[1]);
    rest = rest.slice(manM[0].length);
    matched = true;
  } else if ((cheonM || baekM || sipM) && /^(\d+(?:\.\d+)?)(?:원)?$/.test(rest)) {
    // e.g. "3천500" or "2천500원"(colloquial manwon tail after 천)
    total += parseFloat(rest);
  } else if (!cheonM && !baekM && !sipM && eokM) {
    // Handle "3억5" (= 3억 5,000만) and "3억 5000" (= 3억 5,000만)
    const singleCheon = rest.match(/^([1-9])(?:원)?$/);
    const bareRem = rest.match(/^(\d{2,4})(?!\d)/);
    if (singleCheon) {
      total += parseInt(singleCheon[1], 10) * 1_000;
    } else if (bareRem) {
      total += parseFloat(bareRem[1]);
    }
  }

  if (!matched && allowBareManwon) {
    const bare = s.match(/^(\d+(?:\.\d+)?)$/);
    if (bare) {
      const val = parseFloat(bare[1]);
      return Number.isFinite(val) && val > 0 && val < 100_000 ? Math.round(val) : 0;
    }
  }

  return matched && Number.isFinite(total) && total > 0 ? Math.round((total + Number.EPSILON) * 10) / 10 : 0;
}

export function normalizeMemoFloorLabel(raw: string): string {
  const s = String(raw || '').replace(/\s+/g, '').trim();
  if (/^지하(?:층)?(?:은|는|에)?$/i.test(s)) return 'B1';
  const parseEnd = (tok: string, inheritBasement = false): string | null => {
    const m = tok.match(/^(지하|지상|B)?(\d+)(?:층|F)?$/i);
    if (!m) return null;
    const prefix = (m[1] || '').toUpperCase();
    const isBasement = prefix === 'B' || prefix === '지하' || (!prefix && inheritBasement && !/(?:F)$/i.test(tok));
    return isBasement ? `B${m[2]}` : `${m[2]}F`;
  };
  const rangeParts = s.split(/[~–-]/);
  if (rangeParts.length === 2) {
    const left = parseEnd(rangeParts[0]);
    const leftIsB = Boolean(left?.startsWith('B'));
    const rightHasExplicitAbove = /^(?:지상|\d+F$)/i.test(rangeParts[1]);
    const right = parseEnd(rangeParts[1], leftIsB && !rightHasExplicitAbove && Number(rangeParts[1].replace(/\D/g, '')) < Number(rangeParts[0].replace(/\D/g, '')));
    if (left && right) {
      return `${left}~${right}`;
    }
  }
  const singleB = s.match(/^(?:B|지하)(\d+)(?:층|F)?$/i);
  if (singleB) return `B${singleB[1]}`;
  const singleF = s.match(/^(\d+)(?:층|F)$/i);
  if (singleF) return `${singleF[1]}F`;
  return s;
}

export type RentFreeRecurrence = 'annual' | 'first_year' | 'one_time' | 'unspecified';
export type RentFreeStage = 'contracted' | 'proposed';

function estimateRemainingMonthsUntilEndDate(
  endDateLabel: string,
  referenceDate: Date = new Date(),
): number | undefined {
  const s = String(endDateLabel || '').trim();
  if (!s) return undefined;
  const isoM = s.match(/((?:20)?\d{2})\s*[-./년]\s*(\d{1,2})\s*(?:[-./월]\s*(\d{1,2})|월\s*(말|초|중순))?/);
  let targetYear = referenceDate.getFullYear();
  let targetMonth = 0;
  let targetDay = 28;
  if (isoM) {
    const rawYr = parseInt(isoM[1], 10);
    targetYear = rawYr < 100 ? 2000 + rawYr : rawYr;
    targetMonth = parseInt(isoM[2], 10);
    if (isoM[3]) {
      targetDay = parseInt(isoM[3], 10);
    } else if (isoM[4] === '초') {
      targetDay = 10;
    } else if (isoM[4] === '중순') {
      targetDay = 15;
    } else {
      targetDay = new Date(targetYear, targetMonth, 0).getDate();
    }
  } else {
    const mdM = s.match(/(\d{1,2})\s*월\s*(?:(\d{1,2})\s*일|(말|초|중순))?/);
    if (!mdM) return undefined;
    targetMonth = parseInt(mdM[1], 10);
    if (targetMonth < referenceDate.getMonth() + 1) {
      targetYear += 1;
    }
    targetDay = mdM[2]
      ? parseInt(mdM[2], 10)
      : mdM[3] === '초'
        ? 10
        : mdM[3] === '중순'
          ? 15
          : new Date(targetYear, targetMonth, 0).getDate();
  }
  if (!Number.isFinite(targetMonth) || targetMonth < 1 || targetMonth > 12) return undefined;
  const endMs = Date.UTC(targetYear, targetMonth - 1, Math.min(31, Math.max(1, targetDay)));
  const refMs = Date.UTC(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  const diffDays = Math.ceil((endMs - refMs) / 86_400_000);
  if (diffDays <= 0) return 1;
  const months = Math.max(1, Math.min(12, Math.round(diffDays / 30)));
  return months;
}

export function extractRentFreeDetail(clause: string, memoHasRentFree = false): {
  months?: number;
  endDateLabel?: string;
  isOneTime?: boolean;
  recurrence?: RentFreeRecurrence;
  stage?: RentFreeStage;
  isInferredFromEndDate?: boolean;
} {
  if (/(?:렌트\s*프리|무상\s*임대)\s*(?:없|제외|아님|불가|미적용)/.test(clause)) {
    return {};
  }
  const isProposed =
    /(?:신규\s*임차|입점\s*시|임차인\s*모집|공실[^.\n]{0,20}협의|조건\s*협의\s*중|제시\s*중)/.test(clause);
  const stage: RentFreeStage = isProposed ? 'proposed' : 'contracted';
  const endDateM =
    clause.match(
      /(?:\(\s*)?(?:올해\s*)?((?:(?:20)?\d{2}\s*[년.]\s*)?\d{1,2}월\s*(?:말|초|중순|\d{1,2}일)?\s*까지)(?:\s*\))?/,
    ) ||
    clause.match(
      /(?:\(\s*)?((?:20)?\d{2}[-.]\d{1,2}[-.]\d{1,2})\s*(?:까지|종료)(?:\s*\))?/,
    );

  let m = clause.match(
    /(?:렌트\s*프리|무상\s*임대|임대료\s*면제|rent[\s-]*free|\bR\/?F\b)\s*(?:최초|첫해|입주\s*첫해|일회성|1회성|매년|연)?\s*(\d+(?:\.\d+)?)\s*개월|(?:(?:최초|첫해|입주\s*첫해|일회성|1회성|매년|연)\s*)?(\d+(?:\.\d+)?)\s*개월\s*(?:렌트\s*프리|무상\s*임대|임대료\s*면제|면제|rent[\s-]*free|\bR\/?F\b)/i,
  );
  if (!m && memoHasRentFree) {
    m = clause.match(/(?:최초|첫해|입주\s*첫해|일회성|1회성|매년|연)\s*(\d+(?:\.\d+)?)\s*개월/);
  }
  const hasRfKeyword = /(?:렌트\s*프리|무상\s*임대|임대료\s*면제|면제|rent[\s-]*free|\bR\/?F\b)/i.test(clause);
  const normalizedEndDate = endDateM?.[1]
    ? endDateM[1].replace(/\s+/g, ' ').trim().replace(/(?<!까지)$/, (s) => (/\d{1,2}$/.test(endDateM[1]) ? '까지' : s))
    : undefined;
  if (!m) {
    if (hasRfKeyword && normalizedEndDate) {
      const inferredMonths = estimateRemainingMonthsUntilEndDate(normalizedEndDate);
      return {
        ...(inferredMonths ? { months: inferredMonths } : {}),
        endDateLabel: normalizedEndDate,
        isOneTime: true,
        recurrence: 'one_time',
        stage,
        isInferredFromEndDate: true,
      };
    }
    return {};
  }
  const val = parseFloat(m[1] || m[2] || '0');
  if (!Number.isFinite(val) || val <= 0 || val > 36) return {};
  const isFirstYear = /최초|첫해|입주\s*첫해|입주\s*초기|초기\s*무상/.test(clause);
  const isExplicitOneTime = /일회성|1회성|1회/.test(clause) || Boolean(normalizedEndDate);
  const isAnnual = !isFirstYear && !isExplicitOneTime && /매년|(?:^|[\s(·,/])연\s*\d/.test(clause);
  const recurrence: RentFreeRecurrence = isAnnual
    ? 'annual'
    : isFirstYear
      ? 'first_year'
      : isExplicitOneTime
        ? 'one_time'
        : 'unspecified';
  const hasOneTimeHint = recurrence === 'first_year' || recurrence === 'one_time';
  return {
    months: val,
    ...(normalizedEndDate ? { endDateLabel: normalizedEndDate } : {}),
    ...(hasOneTimeHint ? { isOneTime: true } : {}),
    recurrence,
    stage,
  };
}

function formatRentFreeNote(
  months: number | undefined,
  endDateLabel?: string,
  isOneTime?: boolean,
  recurrence?: RentFreeRecurrence,
  stage?: RentFreeStage,
  isInferredFromEndDate?: boolean,
): string {
  if (stage === 'proposed') {
    return months ? `신규 임차 시 렌트프리 ${months}개월 협의 중` : '신규 임차 시 렌트프리 협의 중';
  }
  if (isInferredFromEndDate && endDateLabel) {
    return months
      ? `렌트프리 ${endDateLabel}(1회 · 약 ${months}개월)`
      : `렌트프리 ${endDateLabel}(1회)`;
  }
  if (!months && endDateLabel) {
    return `렌트프리(${endDateLabel} · 1회)`;
  }
  if (!months) return '렌트프리 조건 확인';
  if (endDateLabel) {
    return `렌트프리 ${months}개월(${endDateLabel} · 첫해 일회성)`;
  }
  if (recurrence === 'annual') {
    return `매년 ${months}개월 렌트프리`;
  }
  if (recurrence === 'first_year' || isOneTime) {
    return `첫해 ${months}개월 렌트프리`;
  }
  return `렌트프리 ${months}개월`;
}

function extractRentFreeMonths(clause: string): number | undefined {
  return extractRentFreeDetail(clause).months;
}

function extractLeadingOrInlineArea(rawText: string): {
  cleaned: string;
  areaPyeong?: number;
  areaSqm?: number;
} {
  let cleaned = String(rawText || '');
  let areaPyeong: number | undefined;
  let areaSqm: number | undefined;
  const areaM = cleaned.match(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*(평|㎡|m2|m²)/i);
  if (areaM) {
    const val = parseFloat(areaM[1].replace(/,/g, ''));
    if (Number.isFinite(val) && val > 0 && val < 50_000) {
      if (areaM[2] === '평') {
        areaPyeong = Math.round(val * 100) / 100;
        areaSqm = Math.round(val * 3.305785 * 100) / 100;
      } else {
        areaSqm = Math.round(val * 100) / 100;
        areaPyeong = Math.round((val / 3.305785) * 100) / 100;
      }
    }
    cleaned = cleaned.replace(areaM[0], ' ');
  }
  return {
    cleaned: cleaned.replace(/\s+/g, ' ').trim(),
    ...(areaPyeong !== undefined ? { areaPyeong } : {}),
    ...(areaSqm !== undefined ? { areaSqm } : {}),
  };
}

function inferMemoTenantAndUse(rawMiddle?: string | null): {
  tenantName?: string;
  use: string;
  areaPyeong?: number;
  areaSqm?: number;
} {
  const withoutParens = String(rawMiddle || '')
    .replace(/\([^)]*(?:평|㎡|m2|m²)[^)]*\)/gi, (full) => {
      // Capture parenthesized area too before stripping
      return ` ${full.slice(1, -1)} `;
    })
    .replace(/[,/·:;\s]+$/, '')
    .replace(/^[,/·:;\s]+/, '')
    .trim();
  const { cleaned: withoutArea, areaPyeong, areaSqm } = extractLeadingOrInlineArea(withoutParens);
  const cleaned = stripTrailingKoreanParticle(
    withoutArea
      .replace(/[,/·:;\s]+$/, '')
      .replace(/^[,/·:;\s]+/, '')
      .trim(),
  );
  const areaFields = {
    ...(areaPyeong !== undefined ? { areaPyeong } : {}),
    ...(areaSqm !== undefined ? { areaSqm } : {}),
  };
  if (!cleaned) return { use: '임대 중', ...areaFields };
  if (/^(?:전세|월세|보증금|무상\s*임대|렌트\s*프리|임대|임대중|입주|공실|자가사용|미확인)$/.test(cleaned.replace(/\s+/g, ''))) {
    return { use: /전세/.test(cleaned) ? '전세' : '임대 중', ...areaFields };
  }
  // Claude T2-02: Never allow sentence-leaking building specs or asking prices inside tenantName
  if (/(?:준공|매매가|매각가|주차\s*\d|지상\s*\d+\s*층|지하\s*\d+\s*층|\d+\s*억\s*\d*천?)/.test(cleaned)) {
    const tailBrand = cleaned.split(/[.\n]+/).pop()?.trim() || '';
    const strippedTail = tailBrand.replace(/^(?:지하\s*\d+층?|B\d+F?|\d+층|\d+F)\s+/i, '').trim();
    if (!strippedTail || /(?:준공|매매가|주차\s*\d|지상\s*\d+\s*층|\d+\s*억)/.test(strippedTail)) {
      return { use: '임대 중', ...areaFields };
    }
    return inferMemoTenantAndUse(strippedTail);
  }
  const tenantName = cleaned.slice(0, 40);
  if (/(?:스타벅스|투썸|이디야|메가커피|컴포즈|카페|커피|베이커리)/.test(cleaned)) {
    return { tenantName, use: '카페', ...areaFields };
  }
  if (/(?:정형외과|피부과|치과|내과|안과|한의원|의원|병원|약국)/.test(cleaned)) {
    const m = cleaned.match(/(정형외과|피부과|치과|내과|안과|한의원|의원|병원|약국)/);
    return { tenantName, use: m?.[1] || '의원', ...areaFields };
  }
  if (/(?:올리브영|편의점|CU|GS25|세븐일레븐|다이소|무신사)/.test(cleaned)) {
    return { tenantName, use: '소매', ...areaFields };
  }
  if (/(?:법무법인|변호사|법무|회계법인|세무법인|세무사|특허법인)/.test(cleaned)) {
    const lm = cleaned.match(/(법무|회계|세무|특허)/);
    return { tenantName, use: lm ? `${lm[1]}·사무실` : '사무실', ...areaFields };
  }
  if (/(?:필라테스|요가|피트니스|헬스|스포츠)/.test(cleaned)) {
    return { tenantName, use: '운동시설', ...areaFields };
  }
  if (/(?:디자인\s*스튜디오|스튜디오|사무실|오피스|법인)/.test(cleaned)) {
    return { tenantName, use: '사무실', ...areaFields };
  }
  // T2-10 / T2-03: Never copy raw proprietary brand name into generic `use` field!
  return { tenantName, use: '임대 중', ...areaFields };
}

export interface ParsedMemoLeaseSummary {
  rows: RentRollRowItem[];
  totalDepositManwon: number;
  totalMonthlyRentManwon: number;
  hasJeonse: boolean;
  hasRentFree: boolean;
  rentFreeMonths?: number;
}

const SUB_EOK_COMPOUND =
  '(?:\\d+(?:,\\d{3})*(?:\\.\\d+)?\\s*천(?:\\s*\\d+(?:,\\d{3})*(?:\\.\\d+)?\\s*백)?(?:\\s*\\d+(?:,\\d{3})*(?:\\.\\d+)?\\s*십)?(?:\\s*\\d+(?:,\\d{3})*)?\\s*만?|\\d+(?:,\\d{3})*(?:\\.\\d+)?\\s*백(?:\\s*\\d+(?:,\\d{3})*)?\\s*만|\\d+(?:,\\d{3})*(?:\\.\\d+)?\\s*만)';
const AMOUNT_TOKEN = `(?:\\d+(?:,\\d{3})*(?:\\.\\d+)?\\s*억(?:\\s*${SUB_EOK_COMPOUND}|\\s*\\d{1,4}(?!\\s*(?:층|F|호|평|㎡|%|개월|년|대)))?|${SUB_EOK_COMPOUND})(?:\\s*원)?`;
const RENT_AMOUNT_TOKEN = `(?:${AMOUNT_TOKEN}|\\d+(?:,\\d{3})*(?!\\s*(?:층|F|호|평|㎡|%|개월|년|대)))`;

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
  const hasRentFree = /렌트\s*프리|무상\s*임대|rent[\s-]*free|\bR\/?F\b/i.test(text);
  const hasGlobalSeparateMgmt =
    /관리비\s*별도|별도\s*관리비|관리비\s*실비/.test(text) &&
    !/관리비\s*(?:포함|없음|0\s*원)/.test(text);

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
      if (depth === 0 && ch === '.') {
        const prev = i > 0 ? line[i - 1] : '';
        const next = i + 1 < line.length ? line[i + 1] : '';
        const isDecimal = /\d/.test(prev) && /\d/.test(next);
        if (!isDecimal) {
          if (buf.trim()) clauses.push(buf.trim());
          buf = '';
          continue;
        }
      }
      if (depth === 0 && ch === ';') {
        if (buf.trim()) clauses.push(buf.trim());
        buf = '';
        continue;
      }
      if (depth === 0 && ch === '/') {
        const restAfterSlash = line.slice(i + 1);
        const isInlineLeasePair = /^\s*(?:월(?:세|임대료)?|관리비|관\s*\d|보(?:증금)?)\s*[\d,.]/.test(
          restAfterSlash,
        );
        if (!isInlineLeasePair) {
          if (buf.trim()) clauses.push(buf.trim());
          buf = '';
          continue;
        }
      }
      if (depth === 0 && ch === ',') {
        const prev = i > 0 ? line[i - 1] : '';
        const rest = line.slice(i + 1);
        const isThousands = /\d/.test(prev) && /^\d{3}(?:\D|$)/.test(rest);
        // Claude T2-01 (R7 P0): Never split a floor lease clause from its trailing rent-free / mgmt / expiry modifier
        // e.g. "3층 … 월 420만, 렌트프리 2027년 3월 31일까지 1회성"
        const isInlineModifierAfterComma =
          /^\s*(?:렌트\s*프리|무상\s*임대|임대료\s*면제|R\/?F|관리비|별도\s*관리비|만기|계약\s*만기|1회성|일회성|매년|첫해)/i.test(
            rest,
          ) && !/^\s*(?:B\d+|지하\s*\d+|\d+\s*층|\d+\s*F)/i.test(rest);
        if (!isThousands && !isInlineModifierAfterComma) {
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

  const FLOOR_TOKEN =
    '(?<!지상\\s*|총\\s*)(?:지하\\s*\\d+(?:\\s*~\\s*\\d+)?(?:층|F)?|지하(?:층)?(?:은|는|에)?|B\\d+(?:\\s*~\\s*B?\\d+)?(?:층|F)?|\\d+(?:\\s*~\\s*\\d+)?(?:층|F))';
  // Pattern 1: Floor-scoped monthly lease (with optional tenant/use between floor and 보증금/월세)
  // e.g. "1층 투썸플레이스 보증금 2억 월세 750만", "B1 보증금 5천/월 380"
  const floorMonthlyRe = new RegExp(
    `(${FLOOR_TOKEN})\\s+(?:([^/;,.\\:\\n]{1,28}?)\\s+)?(?:보증금|임대보증금|보)\\s*(${RENT_AMOUNT_TOKEN})\\s*(?:[,/·\\s]+)(?:월\\s*임대료|월세|월)\\s*(${RENT_AMOUNT_TOKEN})`,
    'i',
  );
  // Pattern 1b: Floor-scoped monthly rent without inline deposit (e.g. "1층 월 800만원 RF 1개월")
  const floorRentOnlyRe = new RegExp(
    `(${FLOOR_TOKEN})\\s+(?:([^/;,.\\:\\n]{1,28}?)\\s+)?(?:월\\s*임대료|월세|월)\\s*(${AMOUNT_TOKEN})`,
    'i',
  );
  // Pattern 2: Floor-scoped jeonse (with optional tenant/use)
  // e.g. "4~5층 전세 7억", "지하는 소리울합주실에서 전세 8천만원"
  const floorJeonseRe = new RegExp(
    `(${FLOOR_TOKEN})\\s+(?:([^/;,.\\:\\n]{1,28}?)\\s+)?전세(?:보증금|금)?\\s*(${AMOUNT_TOKEN})`,
    'i',
  );
  // Pattern 3: Floor-scoped explicit vacancy (e.g. "1층(38평) 공실", "5층 공실(입점 협의 중)", "B1 공실")
  const floorVacantRe =
    /((?:지하\s*|B)\d+(?:\s*~\s*\d+)?층?|\d+(?:\s*~\s*\d+)?층)(?=[\s(/,;·]|$)[^/;\n]{0,40}?공실(?:\s*\(([^)]{1,40})\))?/i;
  // Pattern 4: Floor-scoped owner-use / self-use / immediate occupancy handover
  // e.g. "1~4층 매수자 사옥 즉시 입주 가능(명도협의 완료)", "4층 건물주 직영 사무실(자가사용, 잔금 시 명도 협의)", "2~6층 잔금 시 명도 완료"
  const floorHandoverOwnerRe =
    /((?:지하\s*|B)\d+(?:\s*~\s*(?:지하\s*|B)?\d+)?층?|\d+(?:\s*~\s*\d+)?(?:층|F))(?=[\s(/,;·:]|$)[^/;\n]{0,60}?(?:자가\s*사용|건물주\s*(?:직영|사용|사옥)|직영\s*(?:사무실|매장|사옥|운영|사용)|사옥\s*(?:사용|직영|입주)|즉시\s*입주|잔금\s*시\s*(?:명도|인도)(?:\s*(?:협의|완료|가능))?|명도\s*(?:협의\s*)?(?:완료|가능|협의)|공실\s*인도)/i;

  for (const clause of clauses) {
    // Reject building-scale clauses with no floor-level lease prefix ("지상5층 2009년 준공 주차 12대")
    if (/^(?:지하\s*\d+\s*~\s*)?지상\s*\d+\s*층/.test(clause) && !/(?:보증금|월세|전세|공실|미확인)/.test(clause)) {
      continue;
    }
    const fm = clause.match(floorMonthlyRe);
    if (fm && !/(?:준공|매매가|매각가|주차\s*\d|지상\s*\d+\s*층)/.test(String(fm[2] || ''))) {
      const floor = normalizeMemoFloorLabel(fm[1]);
      const { tenantName, use, areaPyeong, areaSqm } = inferMemoTenantAndUse(fm[2]);
      const depMan = parseKoreanAmountToManwon(fm[3], true);
      const rentMan = parseKoreanAmountToManwon(fm[4], true);
      if (depMan > 0 || rentMan > 0) {
        const rfDetail = extractRentFreeDetail(clause, hasRentFree);
        const mgmtMatch = clause.match(/관리비\s*(?:월\s*)?(?:\([^)]*\))?\s*(\d[\d,.]*(?:\s*(?:억|천만?|만)\s*(?:\d[\d,]*(?:\s*만)?)?)?)/i);
        const mgmtMan = mgmtMatch ? parseKoreanAmountToManwon(mgmtMatch[1], true) : 0;
        const noteParts: string[] = [];
        if (rfDetail.months || rfDetail.endDateLabel) {
          noteParts.push(
            formatRentFreeNote(
              rfDetail.months,
              rfDetail.endDateLabel,
              rfDetail.isOneTime,
              rfDetail.recurrence,
              rfDetail.stage,
              rfDetail.isInferredFromEndDate,
            ),
          );
        }
        if (mgmtMan > 0) {
          noteParts.push(`관리비 월 ${mgmtMan.toLocaleString('ko-KR')}만원 별도`);
        } else if (
          /관리비\s*별도|별도\s*관리비|관리비\s*실비/.test(clause) ||
          (hasGlobalSeparateMgmt && !/관리비\s*(?:포함|없음|0\s*원)/.test(clause))
        ) {
          noteParts.push('관리비 별도(미확인)');
        }
        rows.push({
          id: `memo-lease-${rowSeq++}`,
          floor,
          unit: '',
          use,
          ...(tenantName ? { tenantName } : {}),
          ...(areaPyeong !== undefined ? { areaPyeong } : {}),
          ...(areaSqm !== undefined ? { areaSqm } : {}),
          depositManwon: depMan,
          monthlyRentManwon: rentMan,
          maintenanceManwon: mgmtMan > 0 ? mgmtMan : 0,
          depositInputState: depMan > 0 ? 'entered' : 'missing',
          monthlyRentInputState: rentMan > 0 ? 'entered' : 'missing',
          leaseExpiry: '',
          ...(rfDetail.months && rfDetail.stage !== 'proposed' ? { rentFreeMonths: rfDetail.months } : {}),
          status: 'occupied',
          note: noteParts.join(' · ') || '메모 입력 기준',
        });
        continue;
      }
    }

    const fj = clause.match(floorJeonseRe);
    if (fj) {
      const floor = normalizeMemoFloorLabel(fj[1]);
      const { tenantName, use, areaPyeong, areaSqm } = inferMemoTenantAndUse(fj[2]);
      const depMan = parseKoreanAmountToManwon(fj[3]);
      if (depMan > 0) {
        rows.push({
          id: `memo-jeonse-${rowSeq++}`,
          floor,
          unit: '',
          use: tenantName ? use : '전세',
          ...(tenantName ? { tenantName } : {}),
          ...(areaPyeong !== undefined ? { areaPyeong } : {}),
          ...(areaSqm !== undefined ? { areaSqm } : {}),
          depositManwon: depMan,
          monthlyRentManwon: 0,
          maintenanceManwon: 0,
          depositInputState: 'entered',
          monthlyRentInputState: 'entered',
          leaseExpiry: '',
          status: 'jeonse',
          note: '전세(월세 없음)',
        });
        continue;
      }
    }

    // ChatGPT T2-04: Explicit floor-level unconfirmed clause (e.g. "5층 임대 현황 미확인")
    const fu = clause.match(
      /((?:지하\s*|B)\d+(?:\s*~\s*\d+)?층?|\d+(?:\s*~\s*\d+)?층)(?=[\s(/,;·]|$)[^/;\n]{0,40}?(?:임대\s*(?:현황|여부)\s*미확인|공실\s*여부\s*미확인|입주\s*여부\s*미확인|현황\s*미확인)/i,
    );
    if (fu) {
      const floor = normalizeMemoFloorLabel(fu[1]);
      if (!rows.some((r) => r.floor.toUpperCase() === floor.toUpperCase())) {
        rows.push({
          id: `memo-unconfirmed-${rowSeq++}`,
          floor,
          unit: '',
          use: '',
          depositManwon: 0,
          monthlyRentManwon: 0,
          maintenanceManwon: 0,
          depositInputState: 'missing',
          monthlyRentInputState: 'missing',
          leaseExpiry: '',
          status: 'unconfirmed',
          note: '임대 현황 미확인',
        });
        continue;
      }
    }

    const fv = clause.match(floorVacantRe);
    if (fv && !/공실\s*(?:없|0|율)/.test(clause)) {
      const floor = normalizeMemoFloorLabel(fv[1]);
      // ChatGPT T2-04: "5층 임대 현황 미확인, 공실 여부 미확인" must become status: 'unconfirmed', never 'vacant'.
      if (/(?:공실\s*여부\s*미확인|임대\s*(?:현황|여부)\s*미확인|입주\s*여부\s*미확인|미확인)/.test(clause)) {
        if (!rows.some((r) => r.floor.toUpperCase() === floor.toUpperCase())) {
          rows.push({
            id: `memo-unconfirmed-${rowSeq++}`,
            floor,
            unit: '',
            use: '',
            depositManwon: 0,
            monthlyRentManwon: 0,
            maintenanceManwon: 0,
            depositInputState: 'missing',
            monthlyRentInputState: 'missing',
            leaseExpiry: '',
            status: 'unconfirmed',
            note: '임대 현황 미확인',
          });
          continue;
        }
      } else {
        const vacNote = (fv[2] || '').trim();
        const { areaPyeong: vacAreaPy, areaSqm: vacAreaSqm } = extractLeadingOrInlineArea(fv[0]);
        if (!rows.some((r) => r.floor.toUpperCase() === floor.toUpperCase())) {
          rows.push({
            id: `memo-vacant-${rowSeq++}`,
            floor,
            unit: '',
            use: '공실',
            ...(vacAreaPy !== undefined ? { areaPyeong: vacAreaPy } : {}),
            ...(vacAreaSqm !== undefined ? { areaSqm: vacAreaSqm } : {}),
            depositManwon: 0,
            monthlyRentManwon: 0,
            maintenanceManwon: 0,
            depositInputState: 'entered',
            monthlyRentInputState: 'entered',
            leaseExpiry: '',
            status: 'vacant',
            note: vacNote || '공실',
          });
          continue;
        }
      }
    }

    // ChatGPT T2-01: Floor-scoped monthly rent without inline deposit (e.g. "1층 월 800만원 RF 1개월")
    const frOnly = clause.match(floorRentOnlyRe);
    if (frOnly && !/보증금|임대보증금|\b보\s*\d/.test(clause)) {
      const floor = normalizeMemoFloorLabel(frOnly[1]);
      if (!rows.some((r) => r.floor.toUpperCase() === floor.toUpperCase())) {
        const { tenantName, use, areaPyeong, areaSqm } = inferMemoTenantAndUse(frOnly[2]);
        const rentMan = parseKoreanAmountToManwon(frOnly[3], true);
        if (rentMan > 0) {
          const rfDetail = extractRentFreeDetail(clause, hasRentFree);
          rows.push({
            id: `memo-lease-${rowSeq++}`,
            floor,
            unit: '',
            use,
            ...(tenantName ? { tenantName } : {}),
            ...(areaPyeong !== undefined ? { areaPyeong } : {}),
            ...(areaSqm !== undefined ? { areaSqm } : {}),
            depositManwon: 0,
            monthlyRentManwon: rentMan,
            maintenanceManwon: 0,
            depositInputState: 'missing',
            monthlyRentInputState: 'entered',
            leaseExpiry: '',
            ...(rfDetail.months && rfDetail.stage !== 'proposed' ? { rentFreeMonths: rfDetail.months } : {}),
            status: 'occupied',
            note:
              rfDetail.months || rfDetail.endDateLabel
                ? formatRentFreeNote(
                    rfDetail.months,
                    rfDetail.endDateLabel,
                    rfDetail.isOneTime,
                    rfDetail.recurrence,
                    rfDetail.stage,
                    rfDetail.isInferredFromEndDate,
                  )
                : '메모 입력 기준',
          });
          continue;
        }
      }
    }

    const fh = clause.match(floorHandoverOwnerRe);
    if (fh) {
      const floor = normalizeMemoFloorLabel(fh[1]);
      const isSelfUse = /자가\s*사용|건물주\s*(?:직영|사용)|직영\s*(?:사무실|매장|사옥|운영|사용)/.test(clause);
      const hasHandoverNeg = /명도\s*협의|잔금\s*시\s*명도\s*협의/.test(clause);
      const hasHandoverDone = /명도\s*(?:협의\s*)?완료/.test(clause);
      if (!rows.some((r) => r.floor.toUpperCase() === floor.toUpperCase())) {
        rows.push({
          id: `memo-owner-${rowSeq++}`,
          floor,
          unit: isSelfUse ? `${floor} 자가사용` : `${floor} 입주 가능`,
          use: isSelfUse
            ? hasHandoverNeg
              ? '자가사용 (잔금 시 명도 협의)'
              : '자가사용 (건물주 직영)'
            : hasHandoverDone
              ? '매수자 입주 가능 (명도 완료)'
              : '매수자 입주 가능 (명도 협의)',
          depositManwon: 0,
          monthlyRentManwon: 0,
          maintenanceManwon: 0,
          depositInputState: 'entered',
          monthlyRentInputState: 'entered',
          leaseExpiry: '',
          status: 'owner',
          note: isSelfUse
            ? hasHandoverNeg
              ? '자가사용 · 잔금 시 명도 협의 (공실률 제외)'
              : '건물주 자가사용 (공실률 제외)'
            : hasHandoverDone
              ? '잔금 시 명도 · 직접 입주 가능'
              : '명도 협의 · 직접 입주 가능',
        });
        continue;
      }
    }
  }

  // Second pass: attach standalone / comma-chained per-floor rent-free notes
  // e.g. "2F 렌트프리 3개월, 5F 1개월" or "1층 월 800만원 RF 1개월, 2층 월 600만원 RF 2개월"
  if (hasRentFree && rows.length > 0) {
    for (const rawLine of normalized.split(/\n+/)) {
      if (
        !/(?:렌트\s*프리|무상\s*임대|rent[\s-]*free|\bR\/?F\b)/i.test(rawLine) &&
        !(hasRentFree && /(?:첫해|매년|연)\s*\d+(?:\.\d+)?\s*개월/.test(rawLine))
      ) {
        continue;
      }
      // Split within the rent-free line preserving floor + months tokens (supports "1층 월세 1,000만원에 첫해 2개월, 3층 월세 817만원에 첫해 1개월 렌트프리")
      const rfPairRe =
        /(지하\s*\d+(?:층|F)?|B\d+(?:층|F)?|\d+(?:\s*~\s*\d+)?(?:층|F))\s*(?:(?:보\s*증\s*금?|월\s*세?|임대료)\s*[\d,.]+\s*(?:만|천|억)\s*원?(?:에|은|는|[,/\s])*)*(?:(?:첫해|매년|연)\s*)?(?:(?:렌트\s*프리|무상\s*임대|rent[\s-]*free|\bR\/?F\b)\s*(?:첫해|매년|연)?\s*)?(\d+(?:\.\d+)?)\s*개월(?:\s*(?:렌트\s*프리|무상\s*임대|rent[\s-]*free|\bR\/?F\b))?(?:\s*\(([^)]{1,28})\))?/gi;
      let rfm: RegExpExecArray | null;
      while ((rfm = rfPairRe.exec(rawLine)) !== null) {
        const targetFloor = normalizeMemoFloorLabel(rfm[1]);
        const months = parseFloat(rfm[2]);
        if (!Number.isFinite(months) || months <= 0 || months > 24) continue;
        const targetRow = rows.find(
          (r) => r.floor.toUpperCase() === targetFloor.toUpperCase(),
        );
        if (!targetRow || (targetRow.rentFreeMonths ?? 0) > 0) continue;
        targetRow.rentFreeMonths = months;
        const rawParen = (rfm[3] || '').replace(/^올해\s*/, '').trim();
        const isEndDateParen = Boolean(rawParen && /까지/.test(rawParen));
        const isOneTimeRf =
          isEndDateParen ||
          /첫해|일회성|1회성|입주\s*초기/.test(rawLine);
        const rfNote = formatRentFreeNote(
          months,
          isEndDateParen ? rawParen : undefined,
          isOneTimeRf,
        );
        const existingNote = (targetRow.note || '').trim();
        targetRow.note =
          existingNote && existingNote !== '메모 입력 기준'
            ? `${existingNote} · ${rfNote}`
            : rfNote;
      }
    }
  }

  // T2-01 Whole-summary reconciliation when floor-level rent-only clauses lack deposits or residual rent
  if (rows.length > 0 && rows.every((r) => (r.depositManwon || 0) === 0)) {
    const floorPrefixRe = new RegExp(`(?:지하\\s*\\d*|B\\d+|\\d+\\s*층|\\d+\\s*F)`, 'i');
    const sumDepRe = new RegExp(`(?:총\\s*)?(?:임대\\s*)?보증금\\s*(${AMOUNT_TOKEN})`, 'i');
    const sumRentRe = new RegExp(`(?:총\\s*)?(?:월\\s*임대료|월세)\\s*(${AMOUNT_TOKEN})`, 'i');
    let summaryDepMan = 0;
    let summaryRentMan = 0;
    for (const c of clauses) {
      if (floorPrefixRe.test(c)) continue;
      if (summaryDepMan === 0) {
        const dm = c.match(sumDepRe);
        if (dm) summaryDepMan = parseKoreanAmountToManwon(dm[1]);
      }
      if (summaryRentMan === 0) {
        const rm = c.match(sumRentRe);
        if (rm) summaryRentMan = parseKoreanAmountToManwon(rm[1]);
      }
    }
    const parsedRentSum = rows.reduce((s, r) => s + (r.monthlyRentManwon || 0), 0);
    if (summaryRentMan > parsedRentSum) {
      rows.push({
        id: 'memo-lease-residual-1',
        floor: '기타 층',
        unit: '잔여 임차',
        use: '기타 임대',
        depositManwon: summaryDepMan,
        monthlyRentManwon: summaryRentMan - parsedRentSum,
        maintenanceManwon: 0,
        depositInputState: summaryDepMan > 0 ? 'entered' : 'missing',
        monthlyRentInputState: 'entered',
        leaseExpiry: '',
        status: 'occupied',
        note: '메모 합계 기준 잔여 임대분',
      });
    } else if (summaryDepMan > 0) {
      const firstOccupied = rows.find((r) => r.status === 'occupied');
      if (firstOccupied) {
        firstOccupied.depositManwon = summaryDepMan;
        firstOccupied.depositInputState = 'entered';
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
      const isFloorScopedOrExampleRentFree =
        rfMonths != null &&
        /(?:예\s*[:：]?\s*[^\n.;]{0,30}(?:렌트\s*프리|무상\s*임대)|(?:B?\d+(?:\s*[~,-]\s*B?\d+)?\s*(?:F|층)|일부\s*(?:층|호실))[^\n.;]{0,40}(?:렌트\s*프리|무상\s*임대)|(?:렌트\s*프리|무상\s*임대)[^\n.;]{0,25}(?:B?\d+\s*(?:F|층)|일부\s*(?:층|호실)))/.test(
          text,
        ) &&
        !/전\s*층\s*(?:렌트\s*프리|무상\s*임대)/.test(text);
      const applyWholeBuildingRf = rfMonths != null && !isFloorScopedOrExampleRentFree;
      const noteParts = ['메모 합계 기준 · 층별 세분화 가능'];
      if (applyWholeBuildingRf) {
        noteParts.push(`연 ${rfMonths}개월 렌트프리`);
      } else if (isFloorScopedOrExampleRentFree) {
        noteParts.push('일부 층 렌트프리 조건 있음(층별 입력 시 반영)');
      }
      rows.push({
        id: 'memo-lease-summary-1',
        floor: '전층 합계',
        unit: '건물 전체',
        use: '임대 합계',
        depositManwon: depMan,
        monthlyRentManwon: rentMan,
        maintenanceManwon: 0,
        depositInputState: depMan > 0 ? 'entered' : 'missing',
        monthlyRentInputState: rentMan > 0 ? 'entered' : 'missing',
        leaseExpiry: '',
        ...(applyWholeBuildingRf ? { rentFreeMonths: rfMonths } : {}),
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
          use: '전세 합계',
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
