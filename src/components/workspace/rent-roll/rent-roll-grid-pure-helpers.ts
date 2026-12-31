/**
 * @file src/components/workspace/rent-roll/rent-roll-grid-pure-helpers.ts
 * @description Behavior-preserving pure helpers extracted from `RentRollGrid.tsx` (Cycle 2 T6 ②).
 */

import {
  normalizeFloorName,
  type RentRollRowItem,
  type RentRollStatus,
} from "@/lib/rent-roll/tsv-parser";

export interface BuildingRegisterFloorItem {
  flrGb?: string;
  flrGbCdNm?: string;
  flrNo?: number;
  floorName?: string;
  mainPurpose?: string;
  areaSqm?: number;
}

export function buildPasteListSignature(rowsInput: readonly RentRollRowItem[]): string {
  return rowsInput
    .map(
      (r) =>
        `${String(r.id ?? "")}|${String(r.floor ?? "")}|${String(r.unit ?? "")}|${r.depositManwon}|${r.monthlyRentManwon}|${r.maintenanceManwon}|${String(r.status ?? "")}`,
    )
    .join(";;");
}

export function buildDeleteContractSignature(
  row: Pick<RentRollRowItem, "contractGroup" | "parentContractId">,
  dependents: ReadonlyArray<{ row: Pick<RentRollRowItem, "id"> }>,
): string {
  const selfGroup = `${String(row.contractGroup ?? "").trim()}|${String(
    row.parentContractId ?? ""
  ).trim()}`;
  const depIds = dependents
    .map((d) => String(d.row.id ?? "").trim())
    .filter(Boolean)
    .sort()
    .join(",");
  return `${selfGroup}::${depIds}`;
}

export function formatKoreanRowDeleteLabel(
  row: Pick<RentRollRowItem, "floor" | "unit">,
): string {
  const rawFloor = String(row.floor ?? "").trim();
  let floorLabel = rawFloor;
  const groundMatch = rawFloor.match(/^(\d+)\s*F$/i);
  const basementMatch = rawFloor.match(/^B(\d+)\s*F?$/i);
  if (groundMatch) {
    floorLabel = `${groundMatch[1]}층`;
  } else if (basementMatch) {
    floorLabel = `B${basementMatch[1]}층`;
  } else if (/^\d+$/.test(rawFloor)) {
    floorLabel = `${rawFloor}층`;
  }
  const rawUnit = String(row.unit ?? "").trim();
  const cleanUnit = rawUnit && rawUnit !== "-" ? rawUnit : "";
  if (floorLabel && cleanUnit) return `${floorLabel} ${cleanUnit}`;
  if (floorLabel) return `${floorLabel} 호실`;
  if (cleanUnit) return cleanUnit;
  return "선택 호실";
}

export function withKoreanObjectParticle(label: string): string {
  const trimmed = label.trim();
  if (!trimmed) return "선택 호실을";
  const lastCode = trimmed.charCodeAt(trimmed.length - 1);
  if (lastCode >= 0xac00 && lastCode <= 0xd7a3) {
    const hasJong = (lastCode - 0xac00) % 28 !== 0;
    return `${trimmed}${hasJong ? "을" : "를"}`;
  }
  const lastChar = trimmed[trimmed.length - 1];
  if (/[013678lmLMnNrR]/.test(lastChar)) {
    return `${trimmed}을`;
  }
  return `${trimmed}를`;
}

export function hasExistingRentRollData(rows?: RentRollRowItem[]): boolean {
  if (!Array.isArray(rows) || rows.length === 0) return false;
  return rows.some(
    (r) =>
      (r.depositManwon || 0) > 0 ||
      (r.monthlyRentManwon || 0) > 0 ||
      (r.maintenanceManwon || 0) > 0 ||
      Boolean(r.tenantName?.trim())
  );
}

/**
 * 층 정렬 랭크 (최고층 → 1F → B1 → B2 순, PPTX/IM 표와 동일).
 */
export function rankFloorTopDown(rawFloor: unknown): number {
  const s = String(rawFloor ?? "").trim().toUpperCase();
  if (!s) return -9999;
  if (/^(?:RF|PH|R|옥상|옥탑)/.test(s)) {
    const rm = s.match(/(\d+)/);
    return 900 + (rm ? Number(rm[1]) : 0);
  }
  const bMatch = s.match(/^(?:B|지하\s*)(\d+)/);
  if (bMatch) return -Number(bMatch[1]);
  const negMatch = s.match(/^-(\d+)/);
  if (negMatch) return -Number(negMatch[1]);
  const gMatch = s.match(/(\d+)\s*(?:F|층)?/);
  if (gMatch) return Number(gMatch[1]);
  return -500;
}

export function toUnitPrefixAndBase(floorLabel: string): { prefix: string; unitNo: string } {
  const norm = normalizeFloorName(floorLabel).toUpperCase();
  const bMatch = norm.match(/^B(\d+)/);
  if (bMatch) {
    return { prefix: `B${bMatch[1]}`, unitNo: `B${bMatch[1]}01호` };
  }
  const gMatch = norm.match(/^(\d+)/);
  if (gMatch) {
    return { prefix: gMatch[1], unitNo: `${gMatch[1]}01호` };
  }
  return { prefix: "", unitNo: "101호" };
}

/**
 * 건축물대장 층별 정보 또는 지상/지하 층수 기반으로 최고층→지하층 순 초기 행을 생성합니다.
 */
export function generateFloorScaffolding(
  floorsAbove: number = 4,
  floorsBelow: number = 1,
  buildingFloors?: BuildingRegisterFloorItem[]
): RentRollRowItem[] {
  if (Array.isArray(buildingFloors) && buildingFloors.length > 0) {
    const mapped = buildingFloors
      .map((f, idx) => {
        const gb = String(f.flrGb || f.flrGbCdNm || f.floorName || "");
        const no = Number(f.flrNo ?? 0);
        const area =
          typeof f.areaSqm === "number" && Number.isFinite(f.areaSqm) && f.areaSqm > 0
            ? Math.round(f.areaSqm * 100) / 100
            : undefined;
        let floor = f.floorName ? normalizeFloorName(f.floorName) : "";
        if (!floor) {
          if (/지하|B/i.test(gb) && no > 0) floor = `B${no}`;
          else if (/옥탑|PH|RF/i.test(gb)) floor = no > 1 ? `옥탑${no}` : "옥탑";
          else if (no > 0) floor = `${no}F`;
          else floor = `${idx + 1}F`;
        }
        // 면적 없는 순수 옥탑/부속행 제외
        if (/옥탑/.test(floor) && (!area || area <= 0)) return null;
        const purpose = String(f.mainPurpose || "").trim();
        const defaultUse = purpose || "";
        const { unitNo } = toUnitPrefixAndBase(floor);
        return {
          id: `scaffold-${floor.toLowerCase()}-${idx}`,
          floor,
          unit: unitNo,
          use: defaultUse,
          ...(area ? { areaSqm: area } : {}),
          depositManwon: 0,
          monthlyRentManwon: 0,
          maintenanceManwon: 0,
          depositInputState: "missing",
          monthlyRentInputState: "missing",
          leaseExpiry: "",
          status: "unconfirmed" as RentRollStatus,
        } satisfies RentRollRowItem;
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);

    if (mapped.length > 0) {
      return mapped.sort((a, b) => rankFloorTopDown(b.floor) - rankFloorTopDown(a.floor));
    }
  }

  const generated: RentRollRowItem[] = [];
  for (let f = floorsAbove; f >= 1; f--) {
    generated.push({
      id: `scaffold-${f}f`,
      floor: `${f}F`,
      unit: `${f}01호`,
      use: "",
      depositManwon: 0,
      monthlyRentManwon: 0,
      maintenanceManwon: 0,
      depositInputState: "missing",
      monthlyRentInputState: "missing",
      leaseExpiry: "",
      status: "unconfirmed",
    });
  }
  for (let b = 1; b <= floorsBelow; b++) {
    generated.push({
      id: `scaffold-b${b}`,
      floor: `B${b}`,
      unit: `B${b}01호`,
      use: "근린생활시설",
      depositManwon: 0,
      monthlyRentManwon: 0,
      maintenanceManwon: 0,
      depositInputState: "missing",
      monthlyRentInputState: "missing",
      leaseExpiry: "",
      status: "unconfirmed",
    });
  }
  return generated;
}
