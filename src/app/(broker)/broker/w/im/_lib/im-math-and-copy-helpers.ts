import type { RentRollRowItem } from "@/lib/rent-roll/tsv-parser";
import type { ImDisclosurePolicy } from "@/domain/building/mobile-im/disclosure-policy";
import {
  getRentRollRowContractGroupKey,
  getRentRollRowMonthlyRentManwon,
  isRentRollRowRevenueExcluded,
  resolveEffectiveRentRollStatus,
  summarizeRentRollContracts,
} from "@/lib/rent-roll/summarize-contracts";
import type { ImAxiosHighlight } from "../_components/im-workspace-types";
import {
  applySingleStaleHighlightItem as applySingleStaleHighlightItemDomain,
  computeImLiveFactRevision,
  computeRentFreeAdjustedYieldPct,
  computeRentFreeAnnualDeductionFromRentRoll,
  detectStaleHighlightNumbers as detectStaleHighlightNumbersDomain,
  refineHighlightTextWithLiveFacts as refineHighlightTextWithLiveFactsDomain,
  type LiveImNumericFacts,
  type LiveImUnitFact,
  type StaleHighlightCheckResult,
  type StaleHighlightItemKind,
  type StaleHighlightMatchItem,
} from "@/domain/building/mobile-im/highlight-number-parity";

export type {
  LiveImNumericFacts,
  LiveImUnitFact,
  StaleHighlightCheckResult,
  StaleHighlightItemKind,
  StaleHighlightMatchItem,
};

export {
  computeImLiveFactRevision,
  computeRentFreeAdjustedYieldPct,
  computeRentFreeAnnualDeductionFromRentRoll,
};

export function detectStaleHighlightNumbers(
  highlight: Pick<ImAxiosHighlight, "headline" | "brief" | "staleAcknowledgement">,
  facts: LiveImNumericFacts,
): StaleHighlightCheckResult {
  return detectStaleHighlightNumbersDomain(highlight, facts);
}

export function applySingleStaleHighlightItem(
  highlight: ImAxiosHighlight,
  item: StaleHighlightMatchItem,
): ImAxiosHighlight {
  return applySingleStaleHighlightItemDomain(highlight, item);
}

export function refineHighlightTextWithLiveFacts(
  highlight: ImAxiosHighlight,
  facts: LiveImNumericFacts,
): ImAxiosHighlight {
  return refineHighlightTextWithLiveFactsDomain(highlight, facts);
}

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
