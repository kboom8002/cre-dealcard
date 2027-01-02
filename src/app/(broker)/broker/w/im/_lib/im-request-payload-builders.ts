/**
 * @file src/app/(broker)/broker/w/im/_lib/im-request-payload-builders.ts
 * @description Behavior-preserving pure helpers extracted from `im/page.tsx` (Cycle 2 T6 ②).
 * Handles building ID resolution, rent-roll request serialization, and quick-generate payload assembly.
 */

import { hasExistingRentRollData } from "@/components/workspace/RentRollGrid";
import type { ImDisclosurePolicy } from "@/domain/building/mobile-im/disclosure-policy";
import type { RentRollMeta } from "@/domain/building/mobile-im/rentroll-meta";
import type { RentRollRowItem } from "@/lib/rent-roll/tsv-parser";
import type { ImAxiosHighlight, ImListItem } from "../_components/im-workspace-types";

const IM_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function resolveProvisionBuildingIds(
  originItem: Pick<ImListItem, "buildingId"> | undefined,
  options: {
    buildingIdParam?: string | null;
    sampleSeedIds: ReadonlySet<string>;
  },
): { buildingId: string | undefined; legacyBuildingId: string | undefined } {
  const originBid = originItem?.buildingId || "";
  const buildingId = IM_UUID_REGEX.test(originBid) ? originBid : undefined;
  const { buildingIdParam, sampleSeedIds } = options;
  const legacyBuildingId =
    originBid && !IM_UUID_REGEX.test(originBid) && !sampleSeedIds.has(originBid)
      ? originBid
      : !originBid &&
          buildingIdParam &&
          !IM_UUID_REGEX.test(buildingIdParam) &&
          !sampleSeedIds.has(buildingIdParam)
        ? buildingIdParam
        : undefined;
  return { buildingId, legacyBuildingId };
}

export function serializeRentRollRowsForRequest(rows: RentRollRowItem[]) {
  return rows.map((r) => ({
    ...r,
    ...(r.contractGroup ? { contract_group: r.contractGroup } : {}),
    ...(r.parentContractId ? { parent_contract_id: r.parentContractId } : {}),
    ...(r.areaSqmIsProxy ? { area_sqm_is_proxy: r.areaSqmIsProxy } : {}),
    ...(r.legalBasis ? { legal_basis: r.legalBasis } : {}),
    ...(r.firstContractDate ? { first_contract_date: r.firstContractDate } : {}),
    ...(r.rentFreeMonths !== undefined ? { rent_free_months: r.rentFreeMonths } : {}),
  }));
}

export interface BuildImQuickGenerateRequestPayloadInput {
  address: string;
  askingPriceManwon: number;
  cleanTitle?: string;
  axiosHighlights: ImAxiosHighlight[];
  rentRoll: RentRollRowItem[];
  rentRollMeta?: RentRollMeta;
  expectedRentRoll: RentRollRowItem[];
  expectedRentRollMeta?: RentRollMeta;
  investmentPosture: string;
  gfaSqm: string;
  completionDate: string;
  landAreaSqm: string;
  zoning: string;
  handoverNote: string;
  originItem?: ImListItem;
  bcrPct?: number | null;
  farPct?: number | null;
  parkingTotal?: number | null;
  elevatorCount?: number | null;
  officialLandPricePerSqm?: number | null;
  parcels?: unknown[] | null;
  closingLine: string;
  disclosurePolicy: ImDisclosurePolicy;
  brokerName: string;
  brokerageName: string;
  brokerPhone: string;
}

export function buildImQuickGenerateRequestPayload(
  input: BuildImQuickGenerateRequestPayloadInput,
) {
  const {
    address,
    askingPriceManwon,
    cleanTitle,
    axiosHighlights,
    rentRoll,
    rentRollMeta,
    expectedRentRoll,
    expectedRentRollMeta,
    investmentPosture,
    gfaSqm,
    completionDate,
    landAreaSqm,
    zoning,
    handoverNote,
    originItem,
    bcrPct,
    farPct,
    parkingTotal,
    elevatorCount,
    officialLandPricePerSqm,
    parcels,
    closingLine,
    brokerName,
    brokerageName,
    brokerPhone,
  } = input;

  const hasExpectedData = hasExistingRentRollData(expectedRentRoll);
  return {
    address: address.trim(),
    askingPriceManwon,
    title: cleanTitle || undefined,
    investmentPoints: axiosHighlights.map((h) => h.headline).filter(Boolean),
    axiosHighlights,
    rentRoll: serializeRentRollRowsForRequest(rentRoll),
    ...(rentRollMeta ? { rent_roll_meta: rentRollMeta, rentRollMeta } : {}),
    ...(hasExpectedData
      ? { expectedRentRoll: serializeRentRollRowsForRequest(expectedRentRoll) }
      : {}),
    ...(hasExpectedData && expectedRentRollMeta
      ? {
          expected_rent_roll_meta: expectedRentRollMeta,
          expectedRentRollMeta,
        }
      : {}),
    posture: investmentPosture,
    gfaSqm: Number(String(gfaSqm || "").replace(/,/g, "")) || undefined,
    completionDate: completionDate || undefined,
    landAreaSqm: Number(String(landAreaSqm || "").replace(/,/g, "")) || undefined,
    zoning: zoning || undefined,
    handoverNote: handoverNote || undefined,
    pnu: originItem?.pnu,
    lat: originItem?.lat,
    lng: originItem?.lng,
    floorsAbove: originItem?.floorsAbove,
    floorsBelow: originItem?.floorsBelow,
    bcrPct: bcrPct ?? originItem?.bcrPct,
    farPct: farPct ?? originItem?.farPct,
    parkingSpaces: parkingTotal ?? originItem?.parkingTotal,
    elevators: elevatorCount ?? originItem?.elevatorCount,
    officialLandPricePerSqm:
      officialLandPricePerSqm ?? originItem?.officialLandPricePerSqm,
    parcels: parcels ?? originItem?.parcels,
    closingLine,
    mainPurpose: originItem?.mainPurpose,
    ...(originItem?.properBuildingName
      ? { properBuildingName: originItem.properBuildingName }
      : {}),
    ...((originItem as { internalBuildingName?: string } | undefined)?.internalBuildingName
      ? {
          internalBuildingName: (
            originItem as { internalBuildingName?: string }
          ).internalBuildingName,
        }
      : {}),
    ...((originItem as { memoDepositHint?: { manwon: number; label: string } } | undefined)
      ?.memoDepositHint
      ? {
          memoDepositHint: (
            originItem as { memoDepositHint?: { manwon: number; label: string } }
          ).memoDepositHint,
        }
      : {}),
    ...(typeof (originItem as { estimatedMonthlyMgmtFeeManwon?: number } | undefined)
      ?.estimatedMonthlyMgmtFeeManwon === "number" &&
    (originItem as { estimatedMonthlyMgmtFeeManwon?: number }).estimatedMonthlyMgmtFeeManwon! > 0
      ? {
          estimatedMonthlyMgmtFeeManwon: (
            originItem as { estimatedMonthlyMgmtFeeManwon?: number }
          ).estimatedMonthlyMgmtFeeManwon,
        }
      : {}),
    ...((originItem as { transportNote?: string } | undefined)?.transportNote
      ? { transportNote: (originItem as { transportNote?: string }).transportNote }
      : {}),
    ...((originItem as { memoRoadContactNote?: string } | undefined)?.memoRoadContactNote
      ? { memoRoadContactNote: (originItem as { memoRoadContactNote?: string }).memoRoadContactNote }
      : {}),
    ...((originItem as { publicLedgerStatus?: string } | undefined)?.publicLedgerStatus
      ? { publicLedgerStatus: (originItem as { publicLedgerStatus?: string }).publicLedgerStatus }
      : {}),
    ...((originItem as { ledgerConflictCandidate?: unknown } | undefined)?.ledgerConflictCandidate
      ? {
          ledgerConflictCandidate: (
            originItem as { ledgerConflictCandidate?: unknown }
          ).ledgerConflictCandidate,
        }
      : {}),
    // 헌법 §1 (v1.2): IM은 항상 지번 전체·상세 공개 단일 모드(소유주 직통 연락처만 비공개)
    disclosurePolicy: {
      hideAddressDetail: false,
      hideTenantNames: false,
      hideBuildingName: false,
      hideOwnerContact: true,
    } satisfies ImDisclosurePolicy,
    brokerName,
    brokerageName,
    brokerPhone,
  };
}
