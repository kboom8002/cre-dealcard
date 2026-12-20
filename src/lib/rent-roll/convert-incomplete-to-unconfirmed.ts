import type { RentRollRowItem } from "./tsv-parser";
import {
  summarizeRentRollContracts,
  type RentRollContractSummary,
} from "./summarize-contracts";

export interface ConvertIncompleteResult {
  nextRows: RentRollRowItem[];
  convertedCount: number;
  convertedFloorLabels: string[];
  nextSummary: RentRollContractSummary;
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
  precomputedSummary?: RentRollContractSummary,
): ConvertIncompleteResult {
  const summary = precomputedSummary ?? summarizeRentRollContracts(rows);
  const targetIds = new Set<string>([
    ...summary.missingDepositRowIds,
    ...summary.missingRentRowIds,
  ]);

  let convertedCount = 0;
  const convertedFloorLabels: string[] = [];

  const nextRows: RentRollRowItem[] = rows.map((row) => {
    if (row.status === "occupied" && targetIds.has(row.id)) {
      convertedCount += 1;
      const label = [row.floor?.trim(), row.unit?.trim()].filter(Boolean).join(" ").trim();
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

  const nextSummary = summarizeRentRollContracts(nextRows);

  return {
    nextRows,
    convertedCount,
    convertedFloorLabels,
    nextSummary,
  };
}
