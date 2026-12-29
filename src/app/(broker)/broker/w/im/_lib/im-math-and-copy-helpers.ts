import type { RentRollRowItem } from "@/lib/rent-roll/tsv-parser";
import type { ImDisclosurePolicy } from "@/domain/building/mobile-im/disclosure-policy";
import { normalizeFloorName } from "@/lib/rent-roll/tsv-parser";
import {
  getRentRollRowContractGroupKey,
  getRentRollRowMonthlyRentManwon,
  isRentRollRowRevenueExcluded,
  resolveEffectiveRentRollStatus,
  summarizeRentRollContracts,
} from "@/lib/rent-roll/summarize-contracts";
import type { ImAxiosHighlight } from "../_components/im-workspace-types";

export interface ImFieldSourceInfo {
  kind: "ledger" | "manual" | "sample";
  fetchedAt?: string;
}

export type ImFieldSourceKey =
  | "address"
  | "askingPriceManwon"
  | "gfaSqm"
  | "landAreaSqm"
  | "zoning"
  | "completionDate";

export type ImFieldSourceMap = Partial<Record<ImFieldSourceKey, ImFieldSourceInfo>>;

export interface ImPublishedBaseline {
  title?: string;
  address?: string;
  askingPriceManwon?: number;
  grossYieldPct?: number;
  totalRentManwon?: number;
  totalDepositManwon?: number;
  rentRollCount?: number;
  photoCount?: number;
  disclosurePolicy?: ImDisclosurePolicy;
  publishedAt?: string;
}

export interface ImResumeState {
  editorTab: "specs" | "rentroll" | "axios_brief" | "media_publish";
  rentRollSubTab: "actual" | "expected";
  activeRowId?: string | null;
  updatedAt: string;
}

export const IM_RESUME_STORAGE_PREFIX = "credeal-im-resume-v1:";

export function readImResumeState(imId?: string | null): ImResumeState | null {
  if (!imId || typeof window === "undefined" || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(`${IM_RESUME_STORAGE_PREFIX}${imId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ImResumeState>;
    const validTabs = new Set(["specs", "rentroll", "axios_brief", "media_publish"]);
    if (!parsed || !parsed.editorTab || !validTabs.has(parsed.editorTab)) return null;
    return {
      editorTab: parsed.editorTab,
      rentRollSubTab: parsed.rentRollSubTab === "expected" ? "expected" : "actual",
      activeRowId: typeof parsed.activeRowId === "string" ? parsed.activeRowId : null,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
    };
  } catch {
    return null;
  }
}

export function writeImResumeState(imId: string | null | undefined, state: ImResumeState): void {
  if (!imId || typeof window === "undefined" || !window.localStorage) return;
  try {
    window.localStorage.setItem(`${IM_RESUME_STORAGE_PREFIX}${imId}`, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export function clearImResumeState(imId?: string | null): void {
  if (!imId || typeof window === "undefined" || !window.localStorage) return;
  try {
    window.localStorage.removeItem(`${IM_RESUME_STORAGE_PREFIX}${imId}`);
  } catch {
    // ignore
  }
}

/**
 * IM-11: 소수점(2.92%, 1.8억, 2,310.5㎡)을 문장 종결 마침표로 오인해 자르지 않고
 * 첫 핵심 절을 단어 경계에서 깔끔하게 요약한다.
 */
export function extractBriefHeadlineClip(rawBrief: string, maxLen = 28): string {
  const trimmed = String(rawBrief || "").trim();
  if (!trimmed) return "";
  // Protect decimal points between digits before splitting on sentence delimiters
  const DOT_PLACEHOLDER = "\uE000";
  const protectedStr = trimmed.replace(/(\d)\.(\d)/g, `$1${DOT_PLACEHOLDER}$2`);
  const firstRawSeg =
    protectedStr
      .split(/[.。\n·—]|,\s+/)[0]
      ?.replace(new RegExp(DOT_PLACEHOLDER, "g"), ".")
      .replace(/^[•·\-*]\s*/, "")
      .trim() || "";
  if (!firstRawSeg) return "";
  if (firstRawSeg.length <= maxLen) return firstRawSeg;

  // Clip at word boundary without splitting a decimal or numeric token
  const candidate = firstRawSeg.slice(0, maxLen);
  const nextChar = firstRawSeg[maxLen] || "";
  if (!nextChar || /\s/.test(nextChar)) {
    return candidate.trim();
  }
  const lastSpace = candidate.lastIndexOf(" ");
  if (lastSpace >= Math.floor(maxLen * 0.45)) {
    return candidate.slice(0, lastSpace).trim();
  }
  // Avoid cutting inside a numeric/unit token at the end
  return candidate.replace(/[0-9.,]+$/, "").trim() || candidate.trim();
}

export type StaleHighlightItemKind =
  | "current_yield"
  | "rent_free_yield"
  | "gross_yield"
  | "cap_rate"
  | "expected_yield"
  | "unit_rent"
  | "expected_rent"
  | "total_rent"
  | "asking_price"
  | "gfa_area"
  | "unconfirmed_occupancy";

export interface StaleHighlightMatchItem {
  id: string;
  field: "headline" | "brief";
  kind: StaleHighlightItemKind;
  token: string;
  targetLabel: string;
  expectedDisplay: string;
  replacementText: string;
  start: number;
  end: number;
}

export interface StaleHighlightCheckResult {
  hasStale: boolean;
  isAcknowledged: boolean;
  unresolvedStale: boolean;
  staleTokens: string[];
  signature: string;
  items: StaleHighlightMatchItem[];
}

export interface LiveImUnitFact {
  floor: string;
  unit: string;
  monthlyRentManwon: number;
  depositManwon: number;
}

export interface LiveImNumericFacts {
  factRevision?: string;
  askingPriceManwon: number;
  totalDepositManwon: number;
  totalRentManwon: number;
  calculatedYield: number;
  gfaSqm?: number;
  landAreaSqm?: number;
  rentFreeAnnualDeductionManwon?: number;
  rentFreeAdjustedYieldPct?: number;
  capRatePct?: number;
  expectedYieldPct?: number;
  expectedRentManwon?: number;
  expectedDepositManwon?: number;
  unitFacts?: LiveImUnitFact[];
  unconfirmedUnitCount?: number;
}

export function computeRentFreeAnnualDeductionFromRentRoll(
  rentRoll: ReadonlyArray<Record<string, unknown>> | null | undefined,
): number {
  if (!Array.isArray(rentRoll) || rentRoll.length === 0) return 0;
  let sum = 0;
  for (const r of rentRoll) {
    if (!r || typeof r !== "object") continue;
    const note = String((r as any).note ?? "").trim();
    const explicitMonths = Number(
      (r as any).rentFreeMonthsPerYear ??
        (r as any).rentFreeMonths ??
        (r as any).rent_free_months ??
        0,
    );
    let rfMonths = Number.isFinite(explicitMonths) && explicitMonths > 0 ? explicitMonths : 0;
    if (rfMonths <= 0 && /렌트프리|무상\s*임대|임대료\s*면제/i.test(note)) {
      const mm =
        note.match(/(?:렌트프리|무상\s*임대|임대료\s*면제)\s*(?:연\s*)?(\d{1,2})\s*개월/) ??
        note.match(/(?:연\s*)?(\d{1,2})\s*개월\s*(?:렌트프리|무상\s*임대|임대료\s*면제)/);
      rfMonths = mm ? Number(mm[1]) : 1;
    }
    if (rfMonths > 0 && rfMonths < 12) {
      const rowRent = getRentRollRowMonthlyRentManwon(r as any);
      if (rowRent > 0) sum += rowRent * rfMonths;
    }
  }
  return Math.round(sum * 10) / 10;
}

export function computeRentFreeAdjustedYieldPct(params: {
  askingPriceManwon: number;
  totalDepositManwon: number;
  totalRentManwon: number;
  rentFreeAnnualDeductionManwon?: number;
}): number {
  const deduction = Number(params.rentFreeAnnualDeductionManwon ?? 0);
  const netInv = Number(params.askingPriceManwon || 0) - Number(params.totalDepositManwon || 0);
  const annualRent = Number(params.totalRentManwon || 0) * 12;
  if (!(deduction > 0 && netInv > 0 && annualRent > deduction)) return 0;
  const pct = ((annualRent - deduction) / netInv) * 100;
  return pct > 0 && pct <= 25 ? pct : 0;
}

export function computeImLiveFactRevision(
  facts: Omit<LiveImNumericFacts, "factRevision">,
): string {
  const unitKey = (facts.unitFacts || [])
    .map(
      (u) =>
        `${normalizeFloorName(u.floor || "")}:${String(u.unit || "").trim()}:${Math.round(
          u.monthlyRentManwon || 0,
        )}:${Math.round(u.depositManwon || 0)}`,
    )
    .join(",");
  const rfPct =
    facts.rentFreeAdjustedYieldPct ?? computeRentFreeAdjustedYieldPct(facts);
  const baseParts: Array<string | number> = [
    Math.round(facts.askingPriceManwon || 0),
    Math.round(facts.totalDepositManwon || 0),
    Math.round(facts.totalRentManwon || 0),
    Number((facts.calculatedYield || 0).toFixed(2)),
    Number((facts.capRatePct || 0).toFixed(2)),
    Number((facts.expectedYieldPct || 0).toFixed(2)),
    Math.round(facts.expectedRentManwon || 0),
    Math.round(facts.expectedDepositManwon || 0),
    facts.unconfirmedUnitCount ?? 0,
    unitKey,
  ];
  if (rfPct > 0) {
    baseParts.push(`rf:${Number(rfPct.toFixed(2))}`);
  }
  if (facts.gfaSqm && facts.gfaSqm > 0) {
    baseParts.push(`gfa:${Number(facts.gfaSqm.toFixed(2))}`);
  }
  return baseParts.join("|");
}

const HISTORICAL_CLAUSE_RE =
  /(?:\d{4}\s*[./년-]\s*\d{1,2}\s*(?:월\s*)?기준|이전\s*공개본|종전\s*공개본|과거\s*(?:기준|실적|수치)|정정\s*전|당시\s*기준)/;
const NON_YIELD_RATIO_PREFIX_RE =
  /건폐율|용적률|공실|임대율|인상|상승|감소|증가|운영비\s*비율|지분|할인|보유세|수수료|취득세|대출|ltv/i;
const RENEWAL_CONTEXT_RE =
  /갱신|정상화|기대\s*수익률|예상\s*수익률|인상\s*후|조정\s*후|만실\s*가정/;
const RENT_FREE_YIELD_SHORT_PREFIX_RE =
  /렌트\s*프리\s*(?:반영|차감|적용)|무상\s*임대\s*(?:반영|차감|적용)|임대료\s*면제\s*(?:반영|차감|적용)|무상\s*기간\s*반영/;
const RENT_FREE_NOUN_RE = /렌트\s*프리|무상\s*임대|임대료\s*면제|무상\s*기간/;
const RENT_FREE_NEGATION_RE =
  /(?:렌트\s*프리|무상\s*임대|임대료\s*면제|무상\s*기간)\s*(?:미반영|제외\s*전|차감\s*전|반영\s*전)|계약\s*(?:월세|임대료)\s*기준\s*실투자\s*수익률/;
const RENT_FREE_APPLY_CLAUSE_RE =
  /(?:렌트\s*프리|무상\s*임대|임대료\s*면제|무상\s*기간)[^.\n]{0,56}?(?:반영|차감|적용|감안|고려|제외|산출|환산|기준|조건|수익률|실수입|실질)|(?:반영|차감|적용|감안)\s*(?:시|후|하면|한|할\s*때|기준)?[^.\n]{0,24}?(?:수익률|연\s*실수입)?/;
const RENT_FREE_ANAPHORA_APPLY_RE =
  /(?:이를|이\s*조건을?|해당\s*(?:조건|기간)을?|면제분?을?)\s*(?:반영|차감|적용|감안|고려)|(?:차감|반영)\s*(?:시|후|하면|한)\s*(?:연간?\s*실수입|실질\s*수익률|수익률)|연간?\s*실수입[^.\n]{0,24}?수익률/;
const GROSS_TOTAL_PRICE_SHORT_PREFIX_RE =
  /(?<!실투자\s*)총\s*수익률|(?:총\s*)?매매(?:희망)?가\s*(?:대비|기준)\s*(?:총\s*)?수익률|운영비\s*차감\s*전/;
const GROSS_TOTAL_PRICE_CLAUSE_RE =
  /(?<!실투자\s*)총\s*수익률|(?:총\s*)?매매(?:희망)?가[^,·|\n]{0,36}?(?:대비|기준)\s*(?:총\s*)?수익률|운영비\s*차감\s*전/;
const NOI_CAP_CONTEXT_RE =
  /순수익률|자본환원|cap\s*rate|noi|운영비\s*(?:5%|차감)|매매가\s*기준/i;
const UNIT_OR_FLOOR_REF_RE =
  /(B\d+\s*호?|\d{1,4}\s*호|지하\s*\d+\s*층|\d+\s*층|\d+\s*F)/i;

function extractYieldContextWindow(
  text: string,
  idx: number,
  endIdx: number,
): {
  sentencePrefix: string;
  immediateSubClausePrefix: string;
  immediateParenSuffix: string;
} {
  const before = text.slice(0, idx);
  let sentenceStart = Math.max(0, idx - 96);

  // Stop at the most recent previous yield-scale percentage (<20%, excluding `%p` and `운영비 5%`)
  const prevPctRe = /(\d+(?:\.\d+)?)\s*%/g;
  let pm: RegExpExecArray | null;
  while ((pm = prevPctRe.exec(before)) !== null) {
    const pVal = Number(pm[1]);
    const pEnd = pm.index + pm[0].length;
    const pSuffix = text.slice(pEnd, pEnd + 4);
    if (/^\s*p\b/i.test(pSuffix)) continue;
    const pPre = before.slice(Math.max(0, pm.index - 10), pm.index);
    if (/운영비\s*$/.test(pPre)) continue;
    if (Number.isFinite(pVal) && pVal > 0 && pVal < 20) {
      sentenceStart = Math.max(sentenceStart, pEnd);
    }
  }

  // Also stop at newline, semicolon, or non-decimal sentence period
  for (let i = before.length - 1; i >= sentenceStart; i--) {
    const ch = before[i];
    if (ch === "\n" || ch === ";") {
      sentenceStart = i + 1;
      break;
    }
    if (ch === "." && !(i > 0 && /\d/.test(before[i - 1]) && /\d/.test(before[i + 1] || ""))) {
      sentenceStart = i + 1;
      break;
    }
  }

  const sentencePrefix = before.slice(sentenceStart);

  // Build immediateSubClausePrefix while skipping balanced (...) pairs
  let parenDepth = 0;
  let subStart = 0;
  for (let i = sentencePrefix.length - 1; i >= 0; i--) {
    const ch = sentencePrefix[i];
    if (ch === ")") {
      parenDepth++;
      continue;
    }
    if (ch === "(") {
      if (parenDepth > 0) {
        parenDepth--;
        continue;
      }
      // Unclosed '(' enclosing `idx` (e.g. `1.33%(렌트프리 반영 시 1.27%)` or `연 실수입 1억 1,400만 원(수익률 1.27%)`)
      const inner = sentencePrefix.slice(i + 1);
      if (/(?:렌트\s*프리|무상\s*임대|임대료\s*면제|총\s*수익률|순수익률|실투자)/.test(inner)) {
        subStart = i + 1;
        break;
      }
      continue;
    }
    if (parenDepth === 0 && (ch === "," || ch === "·" || ch === "|")) {
      subStart = i + 1;
      break;
    }
  }

  const immediateSubClausePrefix = sentencePrefix.slice(subStart);
  const parenAfterMatch = text.slice(endIdx, endIdx + 42).match(/^\s*\(([^)%\n]{1,36})\)/);
  const immediateParenSuffix = parenAfterMatch ? parenAfterMatch[1] : "";

  return {
    sentencePrefix,
    immediateSubClausePrefix,
    immediateParenSuffix,
  };
}

function extractLocalClause(text: string, idx: number, endIdx: number): {
  clausePrefix: string;
  clauseSuffix: string;
  fullClause: string;
} {
  const before = text.slice(0, idx);
  let lastSep = -1;
  for (let i = before.length - 1; i >= Math.max(0, before.length - 50); i--) {
    const ch = before[i];
    if (ch === "\n" || ch === "·" || ch === "," || ch === "|" || ch === "(") {
      lastSep = i;
      break;
    }
    if (ch === "." && !(i > 0 && /\d/.test(before[i - 1]) && /\d/.test(before[i + 1] || ""))) {
      lastSep = i;
      break;
    }
  }
  const clausePrefix = before.slice(lastSep + 1);
  const after = text.slice(endIdx, endIdx + 36);
  const afterSepIdx = after.search(/[\n·,|)]|\.(?!\d)/);
  const clauseSuffix = afterSepIdx >= 0 ? after.slice(0, afterSepIdx) : after;
  return {
    clausePrefix,
    clauseSuffix,
    fullClause: `${clausePrefix} ${clauseSuffix}`,
  };
}

function findMatchingUnitRentFact(
  clausePrefix: string,
  unitFacts: LiveImUnitFact[] | undefined,
): { label: string; rentManwon: number } | null {
  if (!Array.isArray(unitFacts) || unitFacts.length === 0) return null;

  const unitMatch = clausePrefix.match(/(B?\d{2,4})\s*호/i);
  if (unitMatch) {
    const rawUnit = unitMatch[1].toUpperCase();
    const matchedUnits = unitFacts.filter((u) => {
      const normU = String(u.unit || "")
        .replace(/\s+/g, "")
        .replace(/호$/, "")
        .toUpperCase();
      return normU === rawUnit;
    });
    if (matchedUnits.length > 0) {
      const sumRent =
        Math.round(matchedUnits.reduce((s, u) => s + (u.monthlyRentManwon || 0), 0) * 10) / 10;
      return { label: `${unitMatch[1]}호 월세`, rentManwon: sumRent };
    }
  }

  const floorMatch = clausePrefix.match(/(지하\s*\d+\s*층|\d+\s*층|B\d+|\d+F)/i);
  if (floorMatch) {
    const normFloor = normalizeFloorName(floorMatch[1]);
    const matchedFloors = unitFacts.filter(
      (u) => normalizeFloorName(u.floor || "") === normFloor,
    );
    if (matchedFloors.length > 0) {
      const sumRent =
        Math.round(matchedFloors.reduce((s, u) => s + (u.monthlyRentManwon || 0), 0) * 10) / 10;
      return { label: `${normFloor} 월세`, rentManwon: sumRent };
    }
  }

  return null;
}

function scanFieldStaleItems(
  rawText: string,
  field: "headline" | "brief",
  facts: LiveImNumericFacts,
): StaleHighlightMatchItem[] {
  const text = rawText || "";
  if (!text.trim()) return [];
  const items: StaleHighlightMatchItem[] = [];

  // 1) Percentage checks (strict separation: current_yield vs cap_rate vs expected_yield)
  const pctRegex = /(\d+(?:\.\d+)?)\s*%/g;
  let m: RegExpExecArray | null;
  while ((m = pctRegex.exec(text)) !== null) {
    const token = m[0].replace(/\s+/g, "");
    const val = Number(m[1]);
    const idx = m.index;
    const endIdx = idx + m[0].length;
    const rawSuffix = text.slice(endIdx, endIdx + 10);
    if (/^\s*p\b/i.test(rawSuffix)) continue;

    const { clausePrefix, clauseSuffix, fullClause } = extractLocalClause(text, idx, endIdx);
    const shortPrefix = text.slice(Math.max(0, idx - 24), idx);
    if (
      NON_YIELD_RATIO_PREFIX_RE.test(clausePrefix) ||
      NON_YIELD_RATIO_PREFIX_RE.test(shortPrefix) ||
      /^\s*(?:인상|상승|감소|증가)/.test(clauseSuffix)
    ) {
      continue;
    }
    if (HISTORICAL_CLAUSE_RE.test(fullClause)) continue;
    if (!Number.isFinite(val) || val <= 0 || val >= 20) continue;

    if (RENEWAL_CONTEXT_RE.test(fullClause)) {
      const expYield = facts.expectedYieldPct ?? 0;
      if (expYield > 0 && Math.abs(expYield - val) > 0.03) {
        const expectedDisplay = `${expYield.toFixed(2)}%`;
        items.push({
          id: `${field}:pct:${idx}:${token}`,
          field,
          kind: "expected_yield",
          token,
          targetLabel: "갱신·기대수익률",
          expectedDisplay,
          replacementText: expectedDisplay,
          start: idx,
          end: endIdx,
        });
      }
      continue;
    }

    const {
      sentencePrefix,
      immediateSubClausePrefix,
      immediateParenSuffix,
    } = extractYieldContextWindow(text, idx, endIdx);
    const immediateRfContext = `${immediateSubClausePrefix} ${immediateParenSuffix}`;
    const hasNegatedRf = RENT_FREE_NEGATION_RE.test(immediateRfContext);
    const isImmediateRentFreeYield =
      !hasNegatedRf &&
      (RENT_FREE_YIELD_SHORT_PREFIX_RE.test(shortPrefix) ||
        (RENT_FREE_NOUN_RE.test(immediateRfContext) &&
          RENT_FREE_APPLY_CLAUSE_RE.test(immediateRfContext)));

    if (isImmediateRentFreeYield) {
      const rfYield =
        facts.rentFreeAdjustedYieldPct && facts.rentFreeAdjustedYieldPct > 0
          ? facts.rentFreeAdjustedYieldPct
          : computeRentFreeAdjustedYieldPct(facts);
      if (rfYield > 0 && Math.abs(rfYield - val) > 0.04) {
        const expectedDisplay = `${rfYield.toFixed(2)}%`;
        items.push({
          id: `${field}:pct:${idx}:${token}`,
          field,
          kind: "rent_free_yield",
          token,
          targetLabel: "렌트프리 반영 수익률",
          expectedDisplay,
          replacementText: expectedDisplay,
          start: idx,
          end: endIdx,
        });
      }
      continue;
    }

    const isSentenceOrAnaphoricRentFreeYield =
      !hasNegatedRf &&
      ((RENT_FREE_NOUN_RE.test(sentencePrefix) &&
        RENT_FREE_APPLY_CLAUSE_RE.test(sentencePrefix)) ||
        (RENT_FREE_NOUN_RE.test(text.slice(0, idx)) &&
          RENT_FREE_ANAPHORA_APPLY_RE.test(sentencePrefix)));

    if (isSentenceOrAnaphoricRentFreeYield) {
      const rfYield =
        facts.rentFreeAdjustedYieldPct && facts.rentFreeAdjustedYieldPct > 0
          ? facts.rentFreeAdjustedYieldPct
          : computeRentFreeAdjustedYieldPct(facts);
      if (rfYield > 0) {
        if (Math.abs(rfYield - val) <= 0.04) {
          continue;
        }
        const matchesNominalCurrent =
          Number.isFinite(facts.calculatedYield) &&
          facts.calculatedYield > 0 &&
          Math.abs(facts.calculatedYield - val) <= 0.03;
        if (!matchesNominalCurrent) {
          const expectedDisplay = `${rfYield.toFixed(2)}%`;
          items.push({
            id: `${field}:pct:${idx}:${token}`,
            field,
            kind: "rent_free_yield",
            token,
            targetLabel: "렌트프리 반영 수익률",
            expectedDisplay,
            replacementText: expectedDisplay,
            start: idx,
            end: endIdx,
          });
          continue;
        }
      }
    }

    if (
      (GROSS_TOTAL_PRICE_SHORT_PREFIX_RE.test(shortPrefix) ||
        GROSS_TOTAL_PRICE_CLAUSE_RE.test(immediateSubClausePrefix)) &&
      !/(?:순수익률|noi|운영비\s*5%|cap\s*rate)/i.test(immediateSubClausePrefix)
    ) {
      const grossAskingYield =
        facts.askingPriceManwon > 0 && facts.totalRentManwon > 0
          ? ((facts.totalRentManwon * 12) / facts.askingPriceManwon) * 100
          : 0;
      if (grossAskingYield > 0 && Math.abs(grossAskingYield - val) > 0.05) {
        const expectedDisplay = `${grossAskingYield.toFixed(2)}%`;
        items.push({
          id: `${field}:pct:${idx}:${token}`,
          field,
          kind: "gross_yield",
          token,
          targetLabel: "총수익률",
          expectedDisplay,
          replacementText: expectedDisplay,
          start: idx,
          end: endIdx,
        });
      }
      continue;
    }

    if (NOI_CAP_CONTEXT_RE.test(fullClause)) {
      const grossAskingYield =
        facts.askingPriceManwon > 0 && facts.totalRentManwon > 0
          ? ((facts.totalRentManwon * 12) / facts.askingPriceManwon) * 100
          : 0;
      const isGrossTotalPriceLabel =
        /(?:총\s*매매가\s*(?:대비|기준)|운영비\s*차감\s*전)/.test(clausePrefix) &&
        !/(?:순수익률|noi|운영비\s*5%|cap\s*rate)/i.test(clausePrefix);
      if (
        isGrossTotalPriceLabel &&
        grossAskingYield > 0 &&
        Math.abs(grossAskingYield - val) <= 0.05
      ) {
        continue;
      }
      const capRate = facts.capRatePct ?? 0;
      if (capRate > 0 && Math.abs(capRate - val) > 0.03) {
        const expectedDisplay = `${capRate.toFixed(2)}%`;
        items.push({
          id: `${field}:pct:${idx}:${token}`,
          field,
          kind: "cap_rate",
          token,
          targetLabel: "순수익률(NOI)",
          expectedDisplay,
          replacementText: expectedDisplay,
          start: idx,
          end: endIdx,
        });
      }
      continue;
    }

    // Default: current yield (NEVER allow expectedYieldPct to excuse stale current yield)
    if (Number.isFinite(facts.calculatedYield) && facts.calculatedYield > 0) {
      if (Math.abs(facts.calculatedYield - val) > 0.03) {
        const expectedDisplay = `${facts.calculatedYield.toFixed(2)}%`;
        items.push({
          id: `${field}:pct:${idx}:${token}`,
          field,
          kind: "current_yield",
          token,
          targetLabel: "실투자 수익률",
          expectedDisplay,
          replacementText: expectedDisplay,
          start: idx,
          end: endIdx,
        });
      }
    }
  }

  // 2) Monthly rent mentions in 만원 (unit/floor vs renewal vs building total)
  const rentRegex =
    /((?:월\s*임대료|월\s*임대\s*수익|월\s*임대\s*수입|월세|월\s*수익|월\s*수입|월\s*합계)\s*(?:합계\s*)?(?:약\s*)?)([\d,]+(?:\.\d+)?)\s*만/g;
  while ((m = rentRegex.exec(text)) !== null) {
    const prefixStr = m[1];
    const numStr = m[2];
    const numVal = Number(numStr.replace(/,/g, ""));
    const numStart = m.index + prefixStr.length;
    const numEnd = numStart + numStr.length + 1; // includes '만'
    const token = `${numStr}만`;
    if (!Number.isFinite(numVal) || numVal <= 0) continue;

    const { clausePrefix, fullClause } = extractLocalClause(text, m.index, m.index + m[0].length);
    if (HISTORICAL_CLAUSE_RE.test(fullClause)) continue;
    const rentWindow = text.slice(Math.max(0, m.index - 24), Math.min(text.length, numEnd + 18));
    if (
      /렌트프리|무상\s*임대|임대료\s*면제|차감/.test(rentWindow) &&
      ((facts.rentFreeAnnualDeductionManwon &&
        Math.abs(numVal - facts.rentFreeAnnualDeductionManwon) < 1) ||
        (facts.unitFacts ?? []).some((u) => Math.abs((u.monthlyRentManwon || 0) - numVal) < 1))
    ) {
      continue;
    }

    if (RENEWAL_CONTEXT_RE.test(fullClause)) {
      const expRent = facts.expectedRentManwon ?? 0;
      if (expRent > 0 && Math.abs(numVal - expRent) >= 1) {
        const expectedDisplay = `${Math.round(expRent).toLocaleString()}만`;
        items.push({
          id: `${field}:rent:${numStart}:${token}`,
          field,
          kind: "expected_rent",
          token,
          targetLabel: "갱신 후 월합계",
          expectedDisplay,
          replacementText: expectedDisplay,
          start: numStart,
          end: numEnd,
        });
      }
      continue;
    }

    if (UNIT_OR_FLOOR_REF_RE.test(clausePrefix)) {
      const unitFact = findMatchingUnitRentFact(clausePrefix, facts.unitFacts);
      if (unitFact && unitFact.rentManwon > 0 && Math.abs(numVal - unitFact.rentManwon) >= 1) {
        const expectedDisplay = `${Math.round(unitFact.rentManwon).toLocaleString()}만`;
        items.push({
          id: `${field}:rent:${numStart}:${token}`,
          field,
          kind: "unit_rent",
          token,
          targetLabel: unitFact.label,
          expectedDisplay,
          replacementText: expectedDisplay,
          start: numStart,
          end: numEnd,
        });
      }
      // Never compare or replace a unit/floor rent with building total
      continue;
    }

    if (facts.totalRentManwon > 0 && Math.abs(numVal - facts.totalRentManwon) >= 1) {
      const expectedDisplay = `${Math.round(facts.totalRentManwon).toLocaleString()}만`;
      items.push({
        id: `${field}:rent:${numStart}:${token}`,
        field,
        kind: "total_rent",
        token,
        targetLabel: "확인분 월합계",
        expectedDisplay,
        replacementText: expectedDisplay,
        start: numStart,
        end: numEnd,
      });
    }
  }

  // 3) Asking price mentions in 억 (including compound `242억 2,680만원`)
  if (facts.askingPriceManwon > 0) {
    const liveEok = facts.askingPriceManwon / 10000;
    const priceRegex =
      /((?:매매가|매각가|희망가|매매\s*희망가|매각\s*희망가)\s*(?:약\s*)?)(\d+(?:\.\d+)?)\s*억(?:\s*([\d,]+(?:\.\d+)?)\s*만(?:\s*원)?)?/g;
    while ((m = priceRegex.exec(text)) !== null) {
      const prefixStr = m[1];
      const eokPart = Number(m[2]);
      const manPart = m[3] ? Number(m[3].replace(/,/g, "")) : 0;
      const numVal = eokPart + (Number.isFinite(manPart) ? manPart / 10000 : 0);
      const numStart = m.index + prefixStr.length;
      const numEnd = m.index + m[0].length;
      const token = text.slice(numStart, numEnd).trim();
      const { fullClause } = extractLocalClause(text, m.index, numEnd);
      if (HISTORICAL_CLAUSE_RE.test(fullClause)) continue;
      if (Number.isFinite(numVal) && numVal > 0 && Math.abs(numVal - liveEok) >= 0.05) {
        const eokStr = Number(liveEok.toFixed(2)).toString();
        const expectedDisplay = `${eokStr}억`;
        items.push({
          id: `${field}:price:${numStart}:${token}`,
          field,
          kind: "asking_price",
          token,
          targetLabel: "희망 매매가",
          expectedDisplay,
          replacementText: expectedDisplay,
          start: numStart,
          end: numEnd,
        });
      }
    }
  }

  // 4) Full-occupancy ('만실') claim check when unconfirmed units exist
  if ((facts.unconfirmedUnitCount ?? 0) > 0) {
    const fullOccRegex = /(만실|전\s*층\s*(?:임대|입점|임차))/g;
    while ((m = fullOccRegex.exec(text)) !== null) {
      const { fullClause } = extractLocalClause(text, m.index, m.index + m[0].length);
      if (HISTORICAL_CLAUSE_RE.test(fullClause) || /만실\s*가정/.test(fullClause)) continue;
      items.push({
        id: `${field}:occ:${m.index}:${m[0]}`,
        field,
        kind: "unconfirmed_occupancy",
        token: m[0],
        targetLabel: "미확인 호실 포함",
        expectedDisplay: "확인된 호실 기준",
        replacementText: "확인된 호실 임대",
        start: m.index,
        end: m.index + m[0].length,
      });
    }
  }

  // 5) F-03: Banded DealCard shorthand ('보 5억 미만', '월 800만원대') inside IM highlights where exact rent-roll numbers exist
  const bandedDepositRe = /(?:보증금|(?<![가-힣])보)\s*(\d+(?:\.\d+)?)\s*억\s*(미만|대)/g;
  while ((m = bandedDepositRe.exec(text)) !== null) {
    const boundEok = Number(m[1]);
    const suffix = m[2];
    const token = m[0].trim();
    const { clausePrefix } = extractLocalClause(text, m.index, m.index + m[0].length);
    const floorMatch = clausePrefix.match(/(\d+(?:~\d+)?)\s*(?:층|F)/i);
    let actualDepMan = facts.totalDepositManwon;
    let targetLabel = "임대보증금";
    if (floorMatch && Array.isArray(facts.unitFacts) && facts.unitFacts.length > 0) {
      const normF = normalizeFloorName(`${floorMatch[1]}F`);
      const matched = facts.unitFacts.filter(
        (u) =>
          normalizeFloorName(u.floor || "") === normF ||
          String(u.floor || "").includes(floorMatch[1]),
      );
      if (matched.length > 0) {
        actualDepMan = matched.reduce((s, u) => s + (u.depositManwon || 0), 0);
        targetLabel = `${floorMatch[1]}층 보증금`;
      }
    }
    if (actualDepMan > 0) {
      const actualEok = actualDepMan / 10000;
      const isDistorted =
        suffix === "미만"
          ? boundEok >= actualEok * 1.5 || actualEok >= boundEok
          : Math.floor(actualEok) !== Math.floor(boundEok);
      if (isDistorted || suffix === "미만") {
        const eokPart = Math.floor(actualDepMan / 10000);
        const remMan = Math.round(actualDepMan % 10000);
        const exactDepStr =
          eokPart > 0
            ? remMan > 0
              ? `보증금 ${eokPart.toLocaleString()}억 ${remMan.toLocaleString()}만 원`
              : `보증금 ${eokPart.toLocaleString()}억 원`
            : `보증금 ${Math.round(actualDepMan).toLocaleString()}만 원`;
        items.push({
          id: `${field}:band_dep:${m.index}:${token}`,
          field,
          kind: "unit_rent",
          token,
          targetLabel,
          expectedDisplay: exactDepStr,
          replacementText: exactDepStr,
          start: m.index,
          end: m.index + m[0].length,
        });
      }
    }
  }

  // 6) I1: 정본 연면적(gfaSqm)이 확정되었을 때 메모 역산 오차 면적(예: 129평 → 426.4㎡ vs 정본 426.11㎡) 탐지
  if (facts.gfaSqm && Number.isFinite(facts.gfaSqm) && facts.gfaSqm > 0) {
    const liveGfa = Number(facts.gfaSqm);
    const liveGfaPy = Math.round((liveGfa * 0.3025) * 10) / 10;
    const gfaPairRe = /연면적\s*(?:약\s*)?([\d,]+(?:\.\d+)?)\s*평\s*\(\s*([\d,]+(?:\.\d+)?)\s*(?:㎡|m²|m2)\s*\)/gi;
    while ((m = gfaPairRe.exec(text)) !== null) {
      const statedSqm = Number(m[2].replace(/,/g, ""));
      if (Number.isFinite(statedSqm) && statedSqm > 0 && Math.abs(statedSqm - liveGfa) >= 0.15) {
        const expectedDisplay = `연면적 ${liveGfaPy.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}평(${liveGfa.toLocaleString("ko-KR", { minimumFractionDigits: liveGfa % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 })}㎡)`;
        items.push({
          id: `${field}:gfa:${m.index}:${m[0]}`,
          field,
          kind: "gfa_area",
          token: `${m[2]}㎡`,
          targetLabel: "연면적 정본",
          expectedDisplay,
          replacementText: expectedDisplay,
          start: m.index,
          end: m.index + m[0].length,
        });
      }
    }
    const gfaSqmOnlyRe = /연면적\s*(?:약\s*)?([\d,]+(?:\.\d+)?)\s*(?:㎡|m²|m2)/gi;
    while ((m = gfaSqmOnlyRe.exec(text)) !== null) {
      const statedSqm = Number(m[1].replace(/,/g, ""));
      if (
        Number.isFinite(statedSqm) &&
        statedSqm > 0 &&
        Math.abs(statedSqm - liveGfa) >= 0.15 &&
        !items.some((it) => it.kind === "gfa_area" && m!.index >= it.start && m!.index < it.end)
      ) {
        const sqmFmt = liveGfa.toLocaleString("ko-KR", {
          minimumFractionDigits: liveGfa % 1 === 0 ? 0 : 2,
          maximumFractionDigits: 2,
        });
        const expectedDisplay = `연면적 ${sqmFmt}㎡`;
        items.push({
          id: `${field}:gfa_sqm:${m.index}:${m[0]}`,
          field,
          kind: "gfa_area",
          token: `${m[1]}㎡`,
          targetLabel: "연면적 정본",
          expectedDisplay,
          replacementText: expectedDisplay,
          start: m.index,
          end: m.index + m[0].length,
        });
      }
    }
  }

  return items;
}

/**
 * IM-09 & W11: 장점 카드 문장 안에 적힌 수익률(%)·월세(만원)·매매가(억)·만실 표현이
 * 현재 계산된 임대차표·희망가 수치 및 호실 확인 상태와 불일치인지 문맥 기반으로 탐지한다.
 */
export function detectStaleHighlightNumbers(
  highlight: Pick<ImAxiosHighlight, "headline" | "brief" | "staleAcknowledgement">,
  facts: LiveImNumericFacts,
): StaleHighlightCheckResult {
  const headlineItems = scanFieldStaleItems(highlight.headline || "", "headline", facts);
  const briefItems = scanFieldStaleItems(highlight.brief || "", "brief", facts);
  const items = [...headlineItems, ...briefItems];
  const staleTokens: string[] = [];
  for (const it of items) {
    if (!staleTokens.includes(it.token)) {
      staleTokens.push(it.token);
    }
  }
  const hasStale = staleTokens.length > 0;
  const signature = staleTokens.join("|");
  const ack = highlight.staleAcknowledgement;
  const hasBasis = Boolean(ack?.basisLabel && ack.basisLabel.trim().length > 0);
  const revisionMatches = facts.factRevision
    ? ack?.factRevision === facts.factRevision
    : Boolean(ack?.signature && ack.signature === signature);
  const isAcknowledged = Boolean(hasStale && hasBasis && revisionMatches);

  return {
    hasStale,
    isAcknowledged,
    unresolvedStale: hasStale && !isAcknowledged,
    staleTokens,
    signature,
    items,
  };
}

/**
 * W11: 단일 스태일 수치 항목만 안전하게 교체한다 (나머지 문구·타 호실 수치 보존).
 */
export function applySingleStaleHighlightItem(
  highlight: ImAxiosHighlight,
  item: StaleHighlightMatchItem,
): ImAxiosHighlight {
  const targetStr = item.field === "headline" ? highlight.headline || "" : highlight.brief || "";
  if (
    item.start < 0 ||
    item.end > targetStr.length ||
    item.start >= item.end
  ) {
    return highlight;
  }
  const nextStr = `${targetStr.slice(0, item.start)}${item.replacementText}${targetStr.slice(
    item.end,
  )}`;
  return {
    ...highlight,
    staleAcknowledgement: undefined,
    ...(item.field === "headline" ? { headline: nextStr } : { brief: nextStr }),
  };
}

/**
 * IM-09 & W11: 단일 카드 안의 정정 전 수치를 현재 실시간 계산 값으로 문맥에 맞게 안전하게 교체한다.
 */
export function refineHighlightTextWithLiveFacts(
  highlight: ImAxiosHighlight,
  facts: LiveImNumericFacts,
): ImAxiosHighlight {
  const applyFieldItems = (
    raw: string,
    field: "headline" | "brief",
  ): string => {
    const fieldItems = scanFieldStaleItems(raw, field, facts).sort(
      (a, b) => b.start - a.start,
    );
    let out = raw;
    for (const item of fieldItems) {
      out = `${out.slice(0, item.start)}${item.replacementText}${out.slice(item.end)}`;
    }
    return out;
  };

  return {
    ...highlight,
    staleAcknowledgement: undefined,
    headline: applyFieldItems(highlight.headline || "", "headline"),
    brief: applyFieldItems(highlight.brief || "", "brief"),
  };
}

export interface ExpectedRentComparisonStats {
  actualDepositManwon: number;
  expectedDepositManwon: number;
  depositChanged: boolean;
  actualRentManwon: number;
  expectedRentManwon: number;
  overallGrowthPct: number | null;
  adjustedRowCount: number;
  adjustedActualRentManwon: number;
  adjustedExpectedRentManwon: number;
  adjustedGrowthPct: number | null;
}

/**
 * IM-10 & D06: 현행 임대차 대비 갱신·정상화 가정의
 * (1) 전체 월세 인상률, (2) 조정 대상 호실 합계 인상률, (3) 보증금 변경 여부를 정밀 산출한다.
 */
export function computeExpectedRentComparison(
  actualRows: RentRollRowItem[],
  expectedRows: RentRollRowItem[],
): ExpectedRentComparisonStats {
  const actualSummary = summarizeRentRollContracts(actualRows);
  const expectedSummary = summarizeRentRollContracts(expectedRows);

  const actualDepositManwon = actualSummary.totalDepositManwon;
  const expectedDepositManwon = expectedSummary.totalDepositManwon;
  const actualRentManwon = actualSummary.totalMonthlyRentManwon;
  const expectedRentManwon = expectedSummary.totalMonthlyRentManwon;

  const rowRent = (r: RentRollRowItem) => {
    const st = resolveEffectiveRentRollStatus(r);
    if (isRentRollRowRevenueExcluded(st) || st === "merged_contract") return 0;
    return getRentRollRowMonthlyRentManwon(r);
  };

  const overallGrowthPct =
    actualRentManwon > 0 && expectedRentManwon !== actualRentManwon
      ? ((expectedRentManwon - actualRentManwon) / actualRentManwon) * 100
      : null;

  let adjustedRowCount = 0;
  let adjustedActualRentManwon = 0;
  let adjustedExpectedRentManwon = 0;

  const actualParentIds = new Set<string>(
    actualRows.map((r) => String(r.parentContractId ?? "").trim()).filter(Boolean),
  );
  const expectedParentIds = new Set<string>(
    expectedRows.map((r) => String(r.parentContractId ?? "").trim()).filter(Boolean),
  );
  const seenAdjustedGroupKeys = new Set<string>();

  expectedRows.forEach((expRow, idx) => {
    const expGroupKey = getRentRollRowContractGroupKey(expRow, expectedParentIds);
    if (expGroupKey) {
      if (seenAdjustedGroupKeys.has(expGroupKey)) return;
      seenAdjustedGroupKeys.add(expGroupKey);
    }
    const baseMatch =
      (expRow.id ? actualRows.find((a) => a.id === expRow.id) : undefined) ||
      actualRows.find(
        (a) =>
          String(a.floor || "").trim() === String(expRow.floor || "").trim() &&
          String(a.unit || "").trim() === String(expRow.unit || "").trim(),
      ) ||
      (expGroupKey
        ? actualRows.find(
            (a) => getRentRollRowContractGroupKey(a, actualParentIds) === expGroupKey,
          )
        : undefined) ||
      (actualRows.length === expectedRows.length ? actualRows[idx] : undefined);
    const baseRent = baseMatch ? rowRent(baseMatch) : 0;
    const nextRent = rowRent(expRow);
    if (Math.abs(nextRent - baseRent) > 0.01) {
      adjustedRowCount += 1;
      adjustedActualRentManwon += baseRent;
      adjustedExpectedRentManwon += nextRent;
    }
  });

  adjustedActualRentManwon = Math.round(adjustedActualRentManwon * 10) / 10;
  adjustedExpectedRentManwon = Math.round(adjustedExpectedRentManwon * 10) / 10;

  const adjustedGrowthPct =
    adjustedRowCount > 0 && adjustedActualRentManwon > 0
      ? ((adjustedExpectedRentManwon - adjustedActualRentManwon) / adjustedActualRentManwon) * 100
      : null;

  return {
    actualDepositManwon,
    expectedDepositManwon,
    depositChanged: Math.abs(expectedDepositManwon - actualDepositManwon) > 0.01,
    actualRentManwon,
    expectedRentManwon,
    overallGrowthPct,
    adjustedRowCount,
    adjustedActualRentManwon,
    adjustedExpectedRentManwon,
    adjustedGrowthPct,
  };
}
