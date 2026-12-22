import type { RentRollRowItem } from "./tsv-parser";
import {
  getRentRollRowDepositManwon,
  resolveEffectiveRentRollStatus,
  resolveRentRollRowAmountState,
  summarizeRentRollContracts,
  type RentRollContractSummary,
} from "./summarize-contracts";

export interface ConvertIncompleteResult {
  nextRows: RentRollRowItem[];
  convertedCount: number;
  convertedIds: string[];
  convertedFloorLabels: string[];
  nextSummary: RentRollContractSummary;
}

function normalizeBaseTenantName(name: string | undefined): string {
  return String(name ?? "")
    .replace(/\([^)]*\)/g, "")
    .replace(/\s+/g, "")
    .trim()
    .toLowerCase();
}

function collectMissingRowIds(
  summary: Pick<RentRollContractSummary, "missingDepositRowIds" | "missingRentRowIds">,
): Set<string> {
  return new Set<string>([
    ...(summary.missingDepositRowIds ?? []),
    ...(summary.missingRentRowIds ?? []),
  ]);
}

function extractFloorLabel(row: RentRollRowItem): string {
  return [row.floor?.trim(), row.unit?.trim()].filter(Boolean).join(" ").trim();
}

/**
 * Detects missing-amount occupied rows that likely belong to an integrated multi-floor lease
 * anchored on another entered row (e.g. B1 "그랑핸드(B1-B2 통합)" + B2 "그랑핸드" with 0/0).
 *
 * Prioritizes anchors explicitly marked with 통합/합산 and mentioning the missing row's floor token.
 */
export function detectLikelyIntegratedSiblingMap(
  rows: readonly RentRollRowItem[],
  summary: Pick<RentRollContractSummary, "missingDepositRowIds" | "missingRentRowIds">,
): Map<string, string> {
  const missingIds = collectMissingRowIds(summary);
  const matches = new Map<string, string>();
  if (missingIds.size === 0) return matches;

  const anchorRows = rows.filter((r) => {
    const id = String(r.id ?? "");
    if (!id || missingIds.has(id)) return false;
    const hasAmount = (r.depositManwon ?? 0) > 0 || (r.monthlyRentManwon ?? 0) > 0;
    return hasAmount && Boolean(normalizeBaseTenantName(r.tenantName));
  });

  for (const row of rows) {
    const id = String(row.id ?? "");
    if (!id || !missingIds.has(id) || row.status !== "occupied") continue;
    const baseName = normalizeBaseTenantName(row.tenantName);
    if (!baseName) continue;
    const floorToken = String(row.floor ?? "").trim().toLowerCase();

    let bestAnchorId: string | undefined;
    let bestScore = 0;

    for (const a of anchorRows) {
      const aBase = normalizeBaseTenantName(a.tenantName);
      if (!aBase) continue;
      const sameTenant = aBase === baseName || aBase.includes(baseName) || baseName.includes(aBase);
      if (!sameTenant) continue;

      const meta = `${a.tenantName ?? ""} ${a.note ?? ""}`;
      const isExplicitIntegrated = /통합|합산/.test(meta);
      const mentionsFloor = Boolean(floorToken) && meta.toLowerCase().includes(floorToken);
      const score = isExplicitIntegrated ? (mentionsFloor ? 3 : 2) : 1;

      if (score > bestScore && a.id) {
        bestScore = score;
        bestAnchorId = String(a.id);
      }
    }

    if (bestAnchorId) {
      matches.set(id, bestAnchorId);
    }
  }
  return matches;
}

/**
 * Transitions only occupied rent-roll rows with missing deposit or monthly rent
 * to honest `unconfirmed` status ("미확인").
 *
 * Integrity invariants (Rule 74 & 76):
 * - Never fabricates `0` KRW amounts for missing values.
 * - Never mutates confirmed occupied, vacant, owner-occupied, rent-free, merged, or already unconfirmed rows.
 * - Recomputes contract summary so callers can verify `isFullOccupancyEligible === false`.
 */
export function convertIncompleteRowsToUnconfirmed(
  rows: readonly RentRollRowItem[],
  precomputedSummary?: Pick<RentRollContractSummary, "missingDepositRowIds" | "missingRentRowIds">,
): ConvertIncompleteResult {
  const summary = precomputedSummary ?? summarizeRentRollContracts(rows);
  const targetIds = collectMissingRowIds(summary);
  if (targetIds.size === 0) {
    return {
      nextRows: [...rows],
      convertedCount: 0,
      convertedIds: [],
      convertedFloorLabels: [],
      nextSummary: summarizeRentRollContracts(rows),
    };
  }

  const convertedIds: string[] = [];
  const convertedFloorLabels: string[] = [];

  const nextRows: RentRollRowItem[] = rows.map((row) => {
    const id = String(row.id ?? "");
    if (id && row.status === "occupied" && targetIds.has(id)) {
      convertedIds.push(id);
      const label = extractFloorLabel(row);
      if (label) {
        convertedFloorLabels.push(label);
      }
      return {
        ...row,
        status: "unconfirmed" as const,
      };
    }
    return row;
  });

  return {
    nextRows,
    convertedCount: convertedIds.length,
    convertedIds,
    convertedFloorLabels,
    nextSummary: summarizeRentRollContracts(nextRows),
  };
}

/**
 * Pure helper for 1-click honest recovery when missing-amount occupied rows are subsidiary floors
 * of an integrated lease (e.g. B1+B2 combined rent entered on B1, B2 left blank).
 *
 * Converts missing-amount occupied rows into `status: "merged_contract"` and links `parentContractId`
 * when a matching anchor row exists, without fabricating 0 KRW amounts.
 */
export function convertIncompleteRowsToMergedContract(
  rows: readonly RentRollRowItem[],
  precomputedSummary?: Pick<RentRollContractSummary, "missingDepositRowIds" | "missingRentRowIds">,
): ConvertIncompleteResult {
  const summary = precomputedSummary ?? summarizeRentRollContracts(rows);
  const missingIds = collectMissingRowIds(summary);
  if (missingIds.size === 0) {
    return {
      nextRows: [...rows],
      convertedCount: 0,
      convertedIds: [],
      convertedFloorLabels: [],
      nextSummary: summarizeRentRollContracts(rows),
    };
  }
  const siblingMap = detectLikelyIntegratedSiblingMap(rows, summary);
  const convertedIds: string[] = [];
  const convertedFloorLabels: string[] = [];
  const nextRows = rows.map((row) => {
    const id = String(row.id ?? "");
    if (id && missingIds.has(id) && row.status === "occupied") {
      convertedIds.push(id);
      const label = extractFloorLabel(row);
      if (label) {
        convertedFloorLabels.push(label);
      }
      const anchorId = siblingMap.get(id);
      return {
        ...row,
        status: "merged_contract" as const,
        ...(anchorId ? { parentContractId: anchorId } : {}),
      };
    }
    return row;
  });

  return {
    nextRows,
    convertedCount: convertedIds.length,
    convertedIds,
    convertedFloorLabels,
    nextSummary: summarizeRentRollContracts(nextRows),
  };
}

/**
 * Detects occupied rows where deposit (> 0) is entered but monthly rent is missing —
 * the exact signature of a Korean Jeonse (전세) unit entered before switching status to 'jeonse'.
 */
export function detectLikelyJeonseRowIds(
  rows: readonly RentRollRowItem[],
  precomputedSummary?: Pick<RentRollContractSummary, "missingDepositRowIds" | "missingRentRowIds">,
): string[] {
  const summary = precomputedSummary ?? summarizeRentRollContracts(rows);
  const missingRentSet = new Set(summary.missingRentRowIds ?? []);
  const missingDepSet = new Set(summary.missingDepositRowIds ?? []);
  const out: string[] = [];
  for (const row of rows) {
    const id = String(row.id ?? "");
    if (!id) continue;
    const st = resolveEffectiveRentRollStatus(row);
    if (st !== "occupied") continue;
    const dep = getRentRollRowDepositManwon(row);
    const depState = resolveRentRollRowAmountState(row, "deposit");
    if (dep > 0 && depState === "entered" && missingRentSet.has(id) && !missingDepSet.has(id)) {
      out.push(id);
    }
  }
  return out;
}

/**
 * 1-click 422 recovery: converts deposit-only occupied rows into `status: "jeonse"` (monthlyRent = 0 confirmed).
 */
export function convertDepositOnlyRowsToJeonse(
  rows: readonly RentRollRowItem[],
  precomputedSummary?: Pick<RentRollContractSummary, "missingDepositRowIds" | "missingRentRowIds">,
): ConvertIncompleteResult {
  const candidateIds = new Set(detectLikelyJeonseRowIds(rows, precomputedSummary));
  if (candidateIds.size === 0) {
    return {
      nextRows: [...rows],
      convertedCount: 0,
      convertedIds: [],
      convertedFloorLabels: [],
      nextSummary: summarizeRentRollContracts(rows),
    };
  }
  const convertedIds: string[] = [];
  const convertedFloorLabels: string[] = [];
  const nextRows = rows.map((row) => {
    const id = String(row.id ?? "");
    if (id && candidateIds.has(id)) {
      convertedIds.push(id);
      const label = extractFloorLabel(row);
      if (label) convertedFloorLabels.push(label);
      return {
        ...row,
        status: "jeonse" as const,
        monthlyRentManwon: 0,
        monthlyRentInputState: "entered" as const,
      };
    }
    return row;
  });
  return {
    nextRows,
    convertedCount: convertedIds.length,
    convertedIds,
    convertedFloorLabels,
    nextSummary: summarizeRentRollContracts(nextRows),
  };
}

/**
 * Simulates converting 'jeonse' rows into standard commercial monthly-rent leases (`status: "occupied"`)
 * at `annualConversionRatePct` (default 5.5%/yr), leaving a 10-month security deposit (`전환보증금 = 전환월세 × 10`)
 * and converting the remaining Jeonse deposit into monthly rent.
 */
export function simulateJeonseToMonthlyConversion(
  sourceRows: readonly RentRollRowItem[],
  annualConversionRatePct = 5.5,
): {
  nextRows: RentRollRowItem[];
  convertedCount: number;
  targetRatePct: number;
  realizedRatePct: number;
  effectiveRatePct: number;
} {
  const clampedRate = Math.round(Math.max(0.5, Math.min(25, Number(annualConversionRatePct) || 5.5)) * 100) / 100;
  const r = clampedRate / 100;
  let convertedCount = 0;
  let totalAddedAnnualRent = 0;
  let totalConvertedPrincipal = 0;

  const nextRows: RentRollRowItem[] = sourceRows.map((row) => {
    const st = resolveEffectiveRentRollStatus(row);
    if (st === "jeonse") {
      const dep = getRentRollRowDepositManwon(row);
      if (dep > 0) {
        convertedCount += 1;
        // D - 10*M = M * 12 / r  =>  M = (D * r) / (12 + 10 * r)
        const tenMonthM = Math.max(1, Math.round((dep * r) / (12 + 10 * r)));
        const useFullConversion = tenMonthM * 10 >= dep;
        const nextRent = useFullConversion ? Math.max(1, Math.round((dep * r) / 12)) : tenMonthM;
        const nextDep = useFullConversion ? 0 : nextRent * 10;
        const principal = dep - nextDep;
        if (principal > 0) {
          totalAddedAnnualRent += nextRent * 12;
          totalConvertedPrincipal += principal;
        }
        const simTag = `전세 ${dep.toLocaleString()}만→연 ${clampedRate}% 월세전환 가정`;
        const prevNote = String(row.note ?? "").trim();
        const cleanedPrevNote = prevNote.replace(/전세\s*[\d,]+만→연\s*[\d.]+%\s*월세전환\s*가정/g, "").replace(/\s*·\s*$/, "").trim();
        const nextNote = cleanedPrevNote ? `${cleanedPrevNote} · ${simTag}` : simTag;
        return {
          ...row,
          status: "occupied" as const,
          depositManwon: nextDep,
          depositInputState: "entered" as const,
          monthlyRentManwon: nextRent,
          monthlyRentInputState: "entered" as const,
          note: nextNote,
        };
      }
    }
    return { ...row };
  });

  const realizedRatePct =
    totalConvertedPrincipal > 0
      ? Math.round((totalAddedAnnualRent / totalConvertedPrincipal) * 100 * 1000) / 1000
      : clampedRate;

  return {
    nextRows,
    convertedCount,
    targetRatePct: clampedRate,
    realizedRatePct,
    effectiveRatePct: realizedRatePct,
  };
}
