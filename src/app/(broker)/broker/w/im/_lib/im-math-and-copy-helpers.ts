import type { RentRollRowItem } from "@/lib/rent-roll/tsv-parser";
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

export interface StaleHighlightCheckResult {
  hasStale: boolean;
  staleTokens: string[];
  signature: string;
}

export interface LiveImNumericFacts {
  askingPriceManwon: number;
  totalDepositManwon: number;
  totalRentManwon: number;
  calculatedYield: number;
  capRatePct?: number;
  expectedYieldPct?: number;
}

/**
 * IM-09: 장점 카드 문장 안에 적힌 수익률(%)·월세(만원)·매매가(억) 수치가
 * 현재 계산된 임대차표·희망가 수치와 불일치(정정 전 수치)인지 탐지한다.
 */
export function detectStaleHighlightNumbers(
  highlight: Pick<ImAxiosHighlight, "headline" | "brief">,
  facts: LiveImNumericFacts,
): StaleHighlightCheckResult {
  const text = `${highlight.headline || ""} ${highlight.brief || ""}`.trim();
  if (!text) return { hasStale: false, staleTokens: [], staleTokensRaw: [], signature: "" } as StaleHighlightCheckResult;

  const staleTokens: string[] = [];

  // 1) Percentage checks (ignore %p delta, 100%, or area/far ratios preceded by 용적률/건폐율/지분/임대율/공실률/인상률)
  const pctRegex = /(\d+(?:\.\d+)?)\s*%/g;
  let m: RegExpExecArray | null;
  while ((m = pctRegex.exec(text)) !== null) {
    const token = m[0].replace(/\s+/g, "");
    const val = Number(m[1]);
    const idx = m.index;
    const prefix = text.slice(Math.max(0, idx - 18), idx);
    const suffix = text.slice(idx + m[0].length, idx + m[0].length + 4);
    if (/^p\b/i.test(suffix)) continue;
    if (/건폐율|용적률|공실|임대율|인상|상승|감소|증가|운영비|지분|할인|보유세/.test(prefix)) continue;
    if (!Number.isFinite(val) || val <= 0 || val >= 20) continue;

    const validYields = [facts.calculatedYield, facts.capRatePct ?? 0, facts.expectedYieldPct ?? 0].filter(
      (y) => Number.isFinite(y) && y > 0,
    );
    if (validYields.length > 0) {
      const matchesAny = validYields.some((y) => Math.abs(y - val) <= 0.03);
      if (!matchesAny && !staleTokens.includes(token)) {
        staleTokens.push(token);
      }
    }
  }

  // 2) Monthly rent mentions in 만원 (when clearly referring to 월세/임대료/수익)
  if (facts.totalRentManwon > 0) {
    const rentRegex = /(?:월\s*임대료|월\s*임대수익|월세|월\s*수익)\s*(?:약\s*)?([\d,]+(?:\.\d+)?)\s*만/g;
    while ((m = rentRegex.exec(text)) !== null) {
      const numVal = Number(m[1].replace(/,/g, ""));
      const token = `${m[1]}만`;
      if (Number.isFinite(numVal) && numVal > 0 && Math.abs(numVal - facts.totalRentManwon) >= 1) {
        if (!staleTokens.includes(token)) staleTokens.push(token);
      }
    }
  }

  // 3) Asking price mentions in 억 (when clearly referring to 매매가/매각가/희망가)
  if (facts.askingPriceManwon > 0) {
    const liveEok = facts.askingPriceManwon / 10000;
    const priceRegex = /(?:매매가|매각가|희망가|매매\s*희망가|매각\s*희망가)\s*(?:약\s*)?(\d+(?:\.\d+)?)\s*억/g;
    while ((m = priceRegex.exec(text)) !== null) {
      const numVal = Number(m[1]);
      const token = `${m[1]}억`;
      if (Number.isFinite(numVal) && numVal > 0 && Math.abs(numVal - liveEok) >= 0.05) {
        if (!staleTokens.includes(token)) staleTokens.push(token);
      }
    }
  }

  return {
    hasStale: staleTokens.length > 0,
    staleTokens,
    signature: staleTokens.join("|"),
  };
}

/**
 * IM-09: 단일 카드 안의 정정 전 수치를 현재 실시간 계산 값으로 안전하게 교체한다.
 */
export function refineHighlightTextWithLiveFacts(
  highlight: ImAxiosHighlight,
  facts: LiveImNumericFacts,
): ImAxiosHighlight {
  const replaceInText = (raw: string): string => {
    let out = raw;
    if (facts.calculatedYield > 0) {
      out = out.replace(/(\d+(?:\.\d+)?)\s*%/g, (full, numStr, offset) => {
        const val = Number(numStr);
        const prefix = out.slice(Math.max(0, offset - 18), offset);
        const suffix = out.slice(offset + full.length, offset + full.length + 4);
        if (/^p\b/i.test(suffix)) return full;
        if (/건폐율|용적률|공실|임대율|인상|상승|감소|증가|운영비|지분|할인|보유세/.test(prefix)) {
          return full;
        }
        if (!Number.isFinite(val) || val <= 0 || val >= 20) return full;
        if (Math.abs(val - facts.calculatedYield) <= 0.03) return full;
        if (facts.capRatePct && Math.abs(val - facts.capRatePct) <= 0.03) return full;
        return `${facts.calculatedYield.toFixed(2)}%`;
      });
    }
    if (facts.totalRentManwon > 0) {
      out = out.replace(
        /((?:월\s*임대료|월\s*임대수익|월세|월\s*수익)\s*(?:약\s*)?)([\d,]+(?:\.\d+)?)\s*만/g,
        (_, prefix) => `${prefix}${Math.round(facts.totalRentManwon).toLocaleString()}만`,
      );
    }
    if (facts.askingPriceManwon > 0) {
      const eokStr = Number((facts.askingPriceManwon / 10000).toFixed(2)).toString();
      out = out.replace(
        /((?:매매가|매각가|희망가|매매\s*희망가|매각\s*희망가)\s*(?:약\s*)?)(\d+(?:\.\d+)?)\s*억/g,
        (_, prefix) => `${prefix}${eokStr}억`,
      );
    }
    return out;
  };

  return {
    ...highlight,
    headline: replaceInText(highlight.headline || ""),
    brief: replaceInText(highlight.brief || ""),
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
  const rowDep = (r: RentRollRowItem) =>
    r.status === "vacant" || r.status === "owner" ? 0 : Number(r.depositManwon ?? 0) || 0;
  const rowRent = (r: RentRollRowItem) =>
    r.status === "vacant" || r.status === "owner" ? 0 : Number(r.monthlyRentManwon ?? 0) || 0;

  const actualDepositManwon = Math.round(actualRows.reduce((s, r) => s + rowDep(r), 0) * 10) / 10;
  const expectedDepositManwon = Math.round(expectedRows.reduce((s, r) => s + rowDep(r), 0) * 10) / 10;
  const actualRentManwon = Math.round(actualRows.reduce((s, r) => s + rowRent(r), 0) * 10) / 10;
  const expectedRentManwon = Math.round(expectedRows.reduce((s, r) => s + rowRent(r), 0) * 10) / 10;

  const overallGrowthPct =
    actualRentManwon > 0 && expectedRentManwon !== actualRentManwon
      ? ((expectedRentManwon - actualRentManwon) / actualRentManwon) * 100
      : null;

  let adjustedRowCount = 0;
  let adjustedActualRentManwon = 0;
  let adjustedExpectedRentManwon = 0;

  expectedRows.forEach((expRow, idx) => {
    const baseMatch =
      (expRow.id ? actualRows.find((a) => a.id === expRow.id) : undefined) ||
      actualRows.find(
        (a) =>
          String(a.floor || "").trim() === String(expRow.floor || "").trim() &&
          String(a.unit || "").trim() === String(expRow.unit || "").trim(),
      ) ||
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
