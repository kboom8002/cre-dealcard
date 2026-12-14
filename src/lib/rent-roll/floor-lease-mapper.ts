import type { RentRollRowItem, RentRollStatus } from "@/lib/rent-roll/tsv-parser";
import { normalizeFloorName } from "@/lib/rent-roll/tsv-parser";
import { parseLeaseExpiryDate } from "@/lib/rent-roll/date-parser";

export function mapTextParsedFloorLeasesToRentRollRows(
  floorLeases: ReadonlyArray<Record<string, unknown>>,
  idPrefix = "ai",
): RentRollRowItem[] {
  return floorLeases.map((fl, idx) => {
    const floorLabel = normalizeFloorName(String(fl.floor || `${idx + 1}F`));
    const isVac =
      Boolean(fl.is_vacant) || fl.lease_state === "공실" || fl.tenant_type === "공실";
    const isOwner = !isVac && (fl.lease_state === "자가사용" || fl.lease_state === "자가");
    const isFree = !isVac && (fl.lease_state === "무상임대" || fl.lease_state === "무상");
    const isMerged =
      !isVac &&
      (fl.lease_state === "통합계약" || fl.lease_state === "다른 호실 통합계약");
    const isUnconfirmed =
      !isVac &&
      (fl.lease_state === "미확인" || fl.lease_state === "임대 여부 미확인");
    const status: RentRollStatus = isVac
      ? "vacant"
      : isOwner
      ? "owner"
      : isFree
      ? "free"
      : isMerged
      ? "merged_contract"
      : isUnconfirmed
      ? "unconfirmed"
      : Number(fl.deposit_manwon) > 0 ||
        Number(fl.rent_manwon) > 0 ||
        Boolean(fl.tenant_name) ||
        fl.lease_state === "임대중"
      ? "occupied"
      : "unconfirmed";

    const rawExpiry = String(fl.lease_end || fl.lease_expiry || "").trim();
    const parsedExp = parseLeaseExpiryDate(rawExpiry);
    const exclSqm = Number(fl.exclusive_area_sqm ?? fl.exclusiveAreaSqm);
    const noteStr = fl.note != null ? String(fl.note).trim() : "";
    const contractGroupStr =
      fl.contract_group != null ? String(fl.contract_group).trim() : "";
    const legalBasisStr = fl.legal_basis != null ? String(fl.legal_basis).trim() : "";
    const firstContractStr =
      fl.first_contract_date != null ? String(fl.first_contract_date).trim() : "";
    const isProxyArea = Boolean(fl.area_sqm_is_proxy ?? fl.areaSqmIsProxy);

    return {
      id: `rr-${idPrefix}-${Date.now()}-${idx}`,
      floor: floorLabel,
      unit: String(fl.unit_label || fl.unit || "").trim(),
      tenantName: isVac ? undefined : fl.tenant_name ? String(fl.tenant_name) : undefined,
      use: isVac ? "공실" : String(fl.tenant_type || fl.use || "근린생활시설"),
      ...(Number(fl.area_sqm) > 0 ? { areaSqm: Number(fl.area_sqm) } : {}),
      ...(Number.isFinite(exclSqm) && exclSqm > 0 ? { exclusiveAreaSqm: exclSqm } : {}),
      ...(isProxyArea ? { areaSqmIsProxy: true } : {}),
      ...(contractGroupStr ? { contractGroup: contractGroupStr } : {}),
      ...(legalBasisStr ? { legalBasis: legalBasisStr } : {}),
      ...(firstContractStr ? { firstContractDate: firstContractStr } : {}),
      depositManwon: Number(fl.deposit_manwon) || 0,
      monthlyRentManwon: isVac ? 0 : Number(fl.rent_manwon) || 0,
      maintenanceManwon: isVac ? 0 : Number(fl.mgmt_fee_manwon) || 0,
      leaseExpiry: rawExpiry,
      normalizedExpiry: parsedExp.normalized,
      isExpired: parsedExp.isExpired,
      status,
      ...(noteStr ? { note: noteStr } : {}),
    };
  });
}
