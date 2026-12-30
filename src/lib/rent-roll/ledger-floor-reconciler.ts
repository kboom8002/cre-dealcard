/**
 * 건축물대장 층별개요(`getBrFlrOulnInfo`) 정규화·병합기 및 6열 간편 엑셀 양식 생성기
 *
 * - 동일 층의 다중 용도 행을 물리 층 단위(`B2`, `B1`, `1F`, `2F`…)로 합산·정리
 * - 순수 공용/설비 공간(`계단실`, `기계실`, `주차장`, `물탱크실`, `전기실`, 비임대 옥탑 등) 제외
 * - 기존 사용자 입력이 있을 때 무손실 층 키 병합 (`mergeRentRollWithLedgerFloors`)
 */

import * as XLSX from "xlsx";
import { normalizeFloorName, type RentRollRowItem } from "@/lib/rent-roll/tsv-parser";

export interface RegisterFloorLike {
  flrGb?: string;
  flrGbCdNm?: string;
  flrNo?: number;
  flrNoNm?: string;
  floorName?: string;
  mainPurpose?: string;
  mainPurpsCdNm?: string;
  etcPurpose?: string;
  etcPurps?: string;
  areaSqm?: number;
  area?: number;
}

const EXCLUDED_COMMON_FLOOR_PURPOSE_RE =
  /(?:계단실|기계실|전기실|물탱크(?:실)?|펌프실|발전기실|승강기실|승강기홀|보일러실|경비실|방재실|관리실|화장실|쓰레기|공용|복도|주차장|기계식\s*주차|지하주차|옥탑|물탱크)/;

export function isExcludedCommonFloorPurpose(purpose?: string | null): boolean {
  const s = String(purpose ?? "").trim();
  if (!s) return false;
  return EXCLUDED_COMMON_FLOOR_PURPOSE_RE.test(s);
}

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

function defaultUnitForFloor(floorLabel: string): string {
  const norm = normalizeFloorName(floorLabel).toUpperCase();
  const bMatch = norm.match(/^B(\d+)/);
  if (bMatch) return `B${bMatch[1]}01호`;
  const gMatch = norm.match(/^(\d+)/);
  if (gMatch) return `${gMatch[1]}01호`;
  return "101호";
}

function resolveCanonicalRegisterFloorKey(f: RegisterFloorLike): {
  floorKey: string;
  isRooftop: boolean;
} | null {
  const gb = String(f.flrGb || f.flrGbCdNm || "").trim();
  const rawName = String(f.floorName || f.flrNoNm || "").trim();
  const no = Number(f.flrNo ?? 0);

  if (/옥탑|PH|RF/i.test(gb) || /옥탑|옥상|PH|RF/i.test(rawName)) {
    return { floorKey: no > 1 ? `옥탑${no}` : "옥탑", isRooftop: true };
  }
  if (/지하|B/i.test(gb)) {
    const n = no > 0 ? no : Number(rawName.match(/\d+/)?.[0] || 0);
    if (n > 0) return { floorKey: `B${n}`, isRooftop: false };
  }
  if (rawName) {
    const norm = normalizeFloorName(rawName);
    if (norm) return { floorKey: norm, isRooftop: /옥탑|옥상/i.test(norm) };
  }
  if (no > 0) {
    return { floorKey: `${no}F`, isRooftop: false };
  }
  return null;
}

/**
 * 건축물대장 층별개요 배열을 물리 층(1F, 2F, B1…) 단위로 합산·정리한다.
 * - 동일 층의 여러 용도(예: 1층 약국 60㎡ + 1층 소매점 40㎡)를 하나의 대표 층으로 묶고 면적을 합산
 * - 계단실·기계실·주차장·옥탑 등 순수 설비/공용 용도는 임대 가능 면적에서 제외 (층에 임대 용도가 하나도 없으면 층 자체 제외)
 */
export function consolidateRegisterFloorsForRentRoll(
  floors: ReadonlyArray<RegisterFloorLike> | undefined | null,
  floorsAbove = 0,
  floorsBelow = 0,
): RentRollRowItem[] {
  if (Array.isArray(floors) && floors.length > 0) {
    const grouped = new Map<
      string,
      {
        floor: string;
        leasableArea: number;
        totalArea: number;
        bestPurpose: string;
        bestPurposeArea: number;
        hasLeasableRow: boolean;
        onlyCommonRow: boolean;
      }
    >();

    for (const raw of floors) {
      if (!raw) continue;
      const resolvedFloor = resolveCanonicalRegisterFloorKey(raw);
      if (!resolvedFloor) continue;
      // 옥탑(기계실·계단실 등)은 원칙적으로 임대 층에서 제외
      if (resolvedFloor.isRooftop) continue;

      const floor = resolvedFloor.floorKey;
      const area = Number(raw.areaSqm ?? raw.area ?? 0);
      const safeArea = Number.isFinite(area) && area > 0 ? area : 0;
      const mainPurp = String(raw.mainPurpose ?? raw.mainPurpsCdNm ?? "").trim();
      const etcPurp = String(raw.etcPurpose ?? raw.etcPurps ?? "").trim();
      const purposeLabel = mainPurp || etcPurp;

      const isCommon =
        isExcludedCommonFloorPurpose(mainPurp) || isExcludedCommonFloorPurpose(etcPurp);

      const entry = grouped.get(floor) ?? {
        floor,
        leasableArea: 0,
        totalArea: 0,
        bestPurpose: "",
        bestPurposeArea: -1,
        hasLeasableRow: false,
        onlyCommonRow: true,
      };

      entry.totalArea += safeArea;
      if (!isCommon) {
        entry.hasLeasableRow = true;
        entry.onlyCommonRow = false;
        entry.leasableArea += safeArea;
        if (purposeLabel && safeArea >= entry.bestPurposeArea) {
          entry.bestPurpose = purposeLabel;
          entry.bestPurposeArea = safeArea;
        }
      }
      grouped.set(floor, entry);
    }

    const consolidated: RentRollRowItem[] = [];
    for (const item of grouped.values()) {
      // 순수 공용/기계실만 있는 층은 제외 (주차장 전용 지하는 제외, 근생/창고 등 임대 용도가 있으면 유지)
      if (!item.hasLeasableRow && item.onlyCommonRow) continue;
      const roundedArea =
        item.leasableArea > 0 ? Math.round(item.leasableArea * 100) / 100 : undefined;
      consolidated.push({
        id: `scaffold-${item.floor.toLowerCase()}`,
        floor: item.floor,
        unit: defaultUnitForFloor(item.floor),
        use: item.bestPurpose || (item.floor === "1F" ? "근린생활시설" : "업무시설"),
        ...(roundedArea ? { areaSqm: roundedArea } : {}),
        depositManwon: 0,
        monthlyRentManwon: 0,
        maintenanceManwon: 0,
        leaseExpiry: "",
        status: "unconfirmed",
      });
    }

    if (consolidated.length > 0) {
      // 합필 의심 등으로 층별개요 API가 지하2층(B2) 이상을 주면서 지하1층(B1)을 누락한 경우 보완
      const safeBelowCheck = Math.max(0, Math.min(10, Math.floor(floorsBelow || 0)));
      if (safeBelowCheck >= 2) {
        const presentKeys = new Set(consolidated.map((r) => r.floor.toUpperCase()));
        for (let b = 1; b <= safeBelowCheck; b++) {
          const bKey = `B${b}`;
          if (!presentKeys.has(bKey)) {
            consolidated.push({
              id: `scaffold-${bKey.toLowerCase()}`,
              floor: bKey,
              unit: defaultUnitForFloor(bKey),
              use: "업무시설",
              depositManwon: 0,
              monthlyRentManwon: 0,
              maintenanceManwon: 0,
              leaseExpiry: "",
              status: "unconfirmed",
            });
          }
        }
      }
      return consolidated.sort((a, b) => rankFloorTopDown(b.floor) - rankFloorTopDown(a.floor));
    }
  }

  // 층별개요가 없더라도 지상/지하 층수가 있으면 층 키 기반 기본 행 생성
  const fallback: RentRollRowItem[] = [];
  const safeAbove = Math.max(0, Math.min(50, Math.floor(floorsAbove || 0)));
  const safeBelow = Math.max(0, Math.min(10, Math.floor(floorsBelow || 0)));
  for (let f = safeAbove; f >= 1; f--) {
    const floor = `${f}F`;
    fallback.push({
      id: `scaffold-${floor.toLowerCase()}`,
      floor,
      unit: defaultUnitForFloor(floor),
      use: f === 1 ? "근린생활시설" : "업무시설",
      depositManwon: 0,
      monthlyRentManwon: 0,
      maintenanceManwon: 0,
      leaseExpiry: "",
      status: "unconfirmed",
    });
  }
  for (let b = 1; b <= safeBelow; b++) {
    const floor = `B${b}`;
    fallback.push({
      id: `scaffold-${floor.toLowerCase()}`,
      floor,
      unit: defaultUnitForFloor(floor),
      use: "근린생활시설",
      depositManwon: 0,
      monthlyRentManwon: 0,
      maintenanceManwon: 0,
      leaseExpiry: "",
      status: "unconfirmed",
    });
  }
  return fallback;
}

export interface LedgerFloorMergeSummary {
  addedFloors: string[];
  preservedUnits: number;
  updatedAreaFloors: string[];
  unmatchedFloors: string[];
}

export interface LedgerFloorMergeResult {
  rows: RentRollRowItem[];
  summary: LedgerFloorMergeSummary;
}

/**
 * 사용자가 이미 입력한 렌트롤 행을 100% 보존하면서 건축물대장 층 구성과 무손실 병합한다.
 * - 동일 층 키(`1F`, `B1` 등)가 일치하면 기존 행(임차인·보증금·월세·상태·만기)을 그대로 유지
 *   (기존 층이 단일 행이고 면적이 비어 있을 때만 대장 면적을 보충)
 * - 대장에 있으나 기존 표에 없는 층은 `status: "unconfirmed"` 빈 행으로 추가
 * - 대장에 없더라도 기존에 사용자가 입력한 층은 절대 삭제하지 않고 그대로 유지 (`unmatchedFloors`에 기록)
 */
export function mergeRentRollWithLedgerFloors(
  existingRows: ReadonlyArray<RentRollRowItem>,
  ledgerRows: ReadonlyArray<RentRollRowItem>,
): LedgerFloorMergeResult {
  const ledgerByFloor = new Map<string, RentRollRowItem>();
  for (const lr of ledgerRows) {
    const key = normalizeFloorName(lr.floor).toUpperCase();
    if (key && !ledgerByFloor.has(key)) {
      ledgerByFloor.set(key, lr);
    }
  }

  const existingFloorCounts = new Map<string, number>();
  for (const er of existingRows) {
    const key = normalizeFloorName(er.floor).toUpperCase();
    existingFloorCounts.set(key, (existingFloorCounts.get(key) ?? 0) + 1);
  }

  const seenExistingFloors = new Set<string>();
  const unmatchedFloorSet = new Set<string>();
  const updatedAreaFloors: string[] = [];
  let preservedUnits = 0;

  const merged: RentRollRowItem[] = existingRows.map((row) => {
    const key = normalizeFloorName(row.floor).toUpperCase();
    seenExistingFloors.add(key);
    preservedUnits += 1;
    const ledgerMatch = ledgerByFloor.get(key);
    if (!ledgerMatch) {
      if (key) unmatchedFloorSet.add(row.floor || key);
      return { ...row };
    }
    const isSingleRowOnFloor = (existingFloorCounts.get(key) ?? 0) === 1;
    const needsAreaFill =
      isSingleRowOnFloor &&
      (!row.areaSqm || row.areaSqm <= 0) &&
      typeof ledgerMatch.areaSqm === "number" &&
      ledgerMatch.areaSqm > 0;
    if (needsAreaFill) {
      updatedAreaFloors.push(row.floor || key);
      return {
        ...row,
        areaSqm: ledgerMatch.areaSqm,
      };
    }
    return { ...row };
  });

  const addedFloors: string[] = [];
  for (const lr of ledgerRows) {
    const key = normalizeFloorName(lr.floor).toUpperCase();
    if (!seenExistingFloors.has(key)) {
      seenExistingFloors.add(key);
      addedFloors.push(lr.floor);
      merged.push({ ...lr });
    }
  }

  merged.sort((a, b) => rankFloorTopDown(b.floor) - rankFloorTopDown(a.floor));

  return {
    rows: merged,
    summary: {
      addedFloors,
      preservedUnits,
      updatedAreaFloors,
      unmatchedFloors: Array.from(unmatchedFloorSet),
    },
  };
}

/**
 * 6열 간편 렌트롤 엑셀 표준 양식 워크북(`.xlsx`)을 생성한다.
 * (기존 18열 v1.5 파서 `parseRentRollWorkbook`과 100% 호환되는 헤더 사용)
 */
export function buildSimpleRentRollTemplateWorkbook(): Uint8Array {
  const headers = [
    "층",
    "호실",
    "임차인/업종",
    "보증금(만원)",
    "월세(만원)",
    "계약만기",
  ];
  const sampleRow = [
    "1F",
    "101호",
    "[예시] 스타벅스 / 카페 (이 예시 행은 업로드 시 자동 제외됩니다)",
    10000,
    800,
    "2028-12-31",
  ];
  const emptyGuideRow = ["2F", "201호", "", "", "", ""];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([headers, sampleRow, emptyGuideRow]);
  ws["!cols"] = [
    { wch: 10 },
    { wch: 12 },
    { wch: 36 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, "렌트롤");
  const arr = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer | Uint8Array;
  return arr instanceof Uint8Array ? arr : new Uint8Array(arr);
}
