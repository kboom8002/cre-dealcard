import type { RentRollRowItem } from "./tsv-parser";
import {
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
