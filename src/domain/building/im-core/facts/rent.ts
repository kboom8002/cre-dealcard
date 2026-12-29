/**
 * @file src/domain/building/im-core/facts/rent.ts
 * @description Pure domain facts extraction for Rent Roll, Tenancy, and Income.
 * ZERO imports of sharp, pptxgenjs, or fs.
 */

import { m2ToPyeong, pyeongToM2 } from './area';

export interface PureRentUnit {
  floor: string;
  tenantName?: string;
  use?: string;
  contractScope?: string;
  rentKrw: number;
  depositKrw: number;
  maintenanceFeeKrw?: number;
  areaSqm?: number;
  areaPyeong?: number;
  status: 'occupied' | 'vacant' | 'owner' | 'jeonse' | 'unconfirmed';
  expiryDate?: string;
  rentFreeMonths?: number;
  note?: string;
}

export interface PureRentFacts {
  depositTotalKrw: number;
  depositTotalManwon: number;
  monthlyRentTotalKrw: number;
  monthlyRentTotalManwon: number;
  maintenanceFeeMonthlyKrw: number;
  otherIncomeMonthlyKrw?: number;
  otherIncomeMonthlyManwon?: number;
  annualRentKrw: number;
  unitCount: number;
  occupiedCount: number;
  ownerOccupiedCount?: number;
  unconfirmedCount?: number;
  vacantCount: number;
  occupancyRatePct: number;
  rentFreeSummary?: string;
  units: PureRentUnit[];
}

/**
 * 비정형 한국어 금액 문자열("5,000만원", "8억", "1억 5,000만", "350만 (부가세 별도)") 또는 숫자를 만원 단위로 파싱합니다.
 */
export function parseFlexibleManwon(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (val == null) return 0;
  const raw = String(val)
    .replace(/\([^)]*\)/g, '') // 괄호 안 부가세/관리비 메모 제거
    .trim();
  if (!raw) return 0;

  // '억' 단위 포함 시 (예: "8억", "1.5억", "1억 5,000만", "1억5000")
  if (raw.includes('억')) {
    const eokMatch = raw.match(/(\d[\d,]*(?:\.\d+)?)\s*억/);
    const afterEok = raw.split('억')[1] || '';
    const manMatch = afterEok.match(/(\d[\d,]*(?:\.\d+)?)/);
    const eokVal = eokMatch ? parseFloat(eokMatch[1].replace(/,/g, '')) * 10000 : 0;
    const manVal = manMatch ? parseFloat(manMatch[1].replace(/,/g, '')) : 0;
    const total = (Number.isFinite(eokVal) ? eokVal : 0) + (Number.isFinite(manVal) ? manVal : 0);
    return Math.round(total);
  }

  const numMatch = raw.match(/[-+]?\d[\d,]*(?:\.\d+)?/);
  if (!numMatch) return 0;
  const parsed = parseFloat(numMatch[0].replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * 비정형 면적 문자열("약 45.2평", "149.42㎡ (전용)") 또는 숫자를 파싱합니다.
 */
export function parseFlexibleAreaNumber(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (val == null) return 0;
  const raw = String(val).replace(/\([^)]*\)/g, '').trim();
  const numMatch = raw.match(/[-+]?\d[\d,]*(?:\.\d+)?/);
  if (!numMatch) return 0;
  const parsed = parseFloat(numMatch[0].replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

const NON_LEASABLE_UNIT_RE =
  /^(기계실|전기실|발전기실|보일러실|주차장|주차|계단실|관리실|경비실|방재실|물탱크실|공용|공용부|화장실)$/;

function cleanRentStr(val: unknown): string {
  return val == null ? '' : String(val).trim();
}

function cleanContractToken(val: unknown): string {
  const s = cleanRentStr(val);
  return s && s !== '-' ? s : '';
}

/**
 * Rule 76 (lease-vacancy.ts isNonLeasableLeaseRow 동기화):
 * 명칭이 공용·설비 공간과 완전 일치하고 보증금·임대료·계약일이 없으며 명시 '공실'이 아닌 행은
 * 표에는 유지하되 임대 대상 호실 분모(unitCount / occupiedCount / vacantCount)에서 제외한다.
 */
function isNonLeasableUnitRow(u: Record<string, any>, rentKrw: number, depositKrw: number): boolean {
  if (cleanRentStr(u.lease_state ?? u.leaseState) === '공실' || u.status === 'vacant') return false;
  const names = [u.tenant_name, u.tenantName, u.tenant_type, u.tenantType, u.use, u.usage]
    .map((v) => cleanRentStr(v).replace(/[()（）\s]/g, ''))
    .filter(Boolean);
  if (names.length === 0 || !names.some((n) => NON_LEASABLE_UNIT_RE.test(n))) return false;
  if (rentKrw > 0 || depositKrw > 0) return false;
  if (
    cleanContractToken(u.lease_start ?? u.first_contract_date ?? u.firstContractDate) ||
    cleanContractToken(u.lease_end ?? u.contract_end ?? u.lease_expiry ?? u.expiry_date ?? u.leaseExpiry ?? u.expiryDate)
  ) {
    return false;
  }
  return true;
}

export function extractRentFacts(raw: Record<string, any>): PureRentFacts {
  const rawBody = raw?.body || raw || {};
  const ssot = raw?.ssot_summary || rawBody?.ssot_summary || raw?.layers?.lease_summary || raw || {};
  const candidateUnits =
    raw?.rent_roll ||
    rawBody?.rent_roll ||
    raw?.rentRoll ||
    rawBody?.rentRoll ||
    raw?.floor_leases ||
    rawBody?.floor_leases ||
    raw?.units ||
    rawBody?.units ||
    raw?.layers?.lease_units ||
    ssot?.rent_roll ||
    ssot?.rentRoll ||
    ssot?.floor_leases ||
    [];
  const rawUnits: any[] = Array.isArray(candidateUnits) ? candidateUnits : [];

  let calcDepositKrw = 0;
  let calcMonthlyRentKrw = 0;
  let calcMaintKrw = 0;
  let leasableUnitCount = 0;
  let occupiedCount = 0;
  let ownerOccupiedCount = 0;
  let unconfirmedCount = 0;
  let vacantCount = 0;
  let maxRentFreeMonths = 0;

  const units: PureRentUnit[] = rawUnits.map((u, idx) => {
    const rawRent = u.rent_krw ?? u.rent_manwon ?? u.monthlyRentManwon ?? u.monthlyRentKrw ?? u.monthlyRent ?? u.rent ?? 0;
    const rentKrw = Number(
      u.rent_krw != null || u.monthlyRentKrw != null
        ? parseFlexibleAreaNumber(u.rent_krw ?? u.monthlyRentKrw)
        : parseFlexibleManwon(rawRent) * 10000
    );

    const rawDeposit = u.deposit_krw ?? u.deposit_manwon ?? u.depositManwon ?? u.depositKrw ?? u.deposit ?? 0;
    const depositKrw = Number(
      u.deposit_krw != null || u.depositKrw != null
        ? parseFlexibleAreaNumber(u.deposit_krw ?? u.depositKrw)
        : parseFlexibleManwon(rawDeposit) * 10000
    );

    const rawMaint =
      u.maintenance_fee_krw ??
      u.maintenance_fee_manwon ??
      u.maintenance_manwon ??
      u.maintenanceManwon ??
      u.mgmt_fee_manwon ??
      u.maintenanceFeeKrw ??
      0;
    const maintKrw = Number(
      u.maintenance_fee_krw != null || u.maintenanceFeeKrw != null
        ? parseFlexibleAreaNumber(u.maintenance_fee_krw ?? u.maintenanceFeeKrw)
        : parseFlexibleManwon(rawMaint) * 10000
    );

    const isNonLeasable = isNonLeasableUnitRow(u, rentKrw, depositKrw);
    const leaseState = cleanRentStr(u.lease_state ?? u.leaseState);
    const tenantNameClean = cleanRentStr(u.tenant_name ?? u.tenantName);
    const explicitVacantText =
      u.tenant_type === '공실' ||
      u.tenantType === '공실' ||
      u.tenant_name === '공실' ||
      u.tenantName === '공실' ||
      u.use === '공실';
    const hasContractTrace = Boolean(
      (tenantNameClean && tenantNameClean !== '공실' && tenantNameClean !== '-') ||
        cleanContractToken(u.contract_group ?? u.contractGroup) ||
        cleanContractToken(u.lease_start ?? u.first_contract_date ?? u.firstContractDate) ||
        cleanContractToken(u.lease_end ?? u.contract_end ?? u.lease_expiry ?? u.expiry_date ?? u.leaseExpiry ?? u.expiryDate)
    );
    const isFlaggedVacant = u.is_vacant === true || u.isVacant === true;

    const isVacantRaw =
      !isNonLeasable &&
      leaseState !== '임대중' &&
      leaseState !== '자가사용' &&
      leaseState !== '자가' &&
      (u.status === 'vacant' ||
        leaseState === '공실' ||
        explicitVacantText ||
        (isFlaggedVacant && (Boolean(leaseState) || !hasContractTrace)));
    const isOwnerRaw =
      !isVacantRaw &&
      (u.status === 'owner' ||
        u.is_owner === true ||
        u.occupancy_status === 'owner_occupied' ||
        leaseState === '자가사용' ||
        leaseState === '자가' ||
        u.tenant_type === '자가' ||
        u.tenant_type === '자가사용' ||
        u.tenant_name === '자가' ||
        u.tenant_name === '자가사용' ||
        u.use === '자가사용');

    const isJeonseRaw =
      !isVacantRaw &&
      !isOwnerRaw &&
      (u.status === 'jeonse' ||
        leaseState === '전세' ||
        /^전세/.test(
          cleanRentStr(u.use ?? u.usage ?? u.tenant_type ?? u.tenantType ?? u.tenant_name ?? u.tenantName),
        ) ||
        (depositKrw > 0 && rentKrw === 0 && /전세/.test(cleanRentStr(u.note))));

    const rawNoteClean = cleanRentStr(u.note);
    const rfMonthsRaw = Number(u.rentFreeMonths ?? u.rent_free_months ?? 0);
    const rfMatch = rawNoteClean.match(/렌트\s*프리\s*(\d+(?:\.\d+)?)\s*개월|(\d+(?:\.\d+)?)\s*개월\s*렌트\s*프리/);
    const rentFreeMonths =
      Number.isFinite(rfMonthsRaw) && rfMonthsRaw > 0
        ? rfMonthsRaw
        : rfMatch
          ? parseFloat(rfMatch[1] || rfMatch[2] || '0')
          : 0;
    if (rentFreeMonths > maxRentFreeMonths) {
      maxRentFreeMonths = rentFreeMonths;
    }

    const rowUseText = cleanRentStr(
      u.tenant_name ?? u.tenantName ?? u.tenant ?? u.use ?? u.usage ?? u.tenant_type ?? u.tenantType,
    );
    const isUnconfirmedRaw =
      !isNonLeasable &&
      !isVacantRaw &&
      !isOwnerRaw &&
      !isJeonseRaw &&
      (u.status === 'unconfirmed' ||
        leaseState === '미확인' ||
        (depositKrw === 0 &&
          rentKrw === 0 &&
          !hasContractTrace &&
          (u.depositInputState === 'missing' ||
            u.monthlyRentInputState === 'missing' ||
            /미확인|확인\s*중|대장\s*면적\s*기반/.test(`${rawNoteClean} ${rowUseText}`) ||
            (!rowUseText && u.deposit_manwon == null && u.rent_manwon == null))));

    const status: PureRentUnit['status'] = isVacantRaw
      ? 'vacant'
      : isOwnerRaw
      ? 'owner'
      : isJeonseRaw
      ? 'jeonse'
      : isUnconfirmedRaw
      ? 'unconfirmed'
      : 'occupied';
    const isVacant = status === 'vacant';

    if (!isNonLeasable) {
      if (status === 'unconfirmed') {
        // 미확인 호실은 임대율 분모/분자에서 제외해 '임대율 100%' 왜곡 방지
        unconfirmedCount++;
      } else {
        leasableUnitCount++;
        if (status === 'occupied') {
          occupiedCount++;
          calcDepositKrw += depositKrw;
          calcMonthlyRentKrw += rentKrw;
          calcMaintKrw += maintKrw;
        } else if (status === 'jeonse') {
          occupiedCount++;
          calcDepositKrw += depositKrw;
          calcMaintKrw += maintKrw;
        } else if (status === 'owner') {
          // Rule 75/76: 자가사용은 공실(vacant)이 아닌 실점유(occupied)에 포함하되 임대료 합산에서는 0원 처리
          occupiedCount++;
          ownerOccupiedCount++;
        } else {
          vacantCount++;
        }
      }
    }

    const explicitSqm = parseFlexibleAreaNumber(u.area_sqm ?? u.area_m2 ?? u.areaSqm ?? 0);
    const explicitPy = parseFlexibleAreaNumber(u.area_pyeong ?? u.areaPyeong ?? 0);
    const areaSqm =
      explicitSqm > 0
        ? explicitSqm
        : explicitPy > 0
        ? Math.round(pyeongToM2(explicitPy) * 100) / 100
        : 0;
    const areaPyeong =
      explicitPy > 0
        ? explicitPy
        : areaSqm > 0
        ? Math.round(m2ToPyeong(areaSqm) * 10) / 10
        : 0;

    return {
      floor: String(u.floor || `${idx + 1}F`),
      tenantName: String(
        status === 'unconfirmed'
          ? '확인 중'
          : status === 'jeonse'
          ? u.tenant_name || u.tenantName || u.tenant || u.businessType || u.use || '전세'
          : u.tenant_name ||
              u.tenantName ||
              u.tenant ||
              u.businessType ||
              u.use ||
              u.tenant_type ||
              u.tenantOrUse ||
              (isVacant ? '공실' : status === 'owner' ? '자가사용' : '임차인 미상')
      ),
      rentKrw: status === 'jeonse' ? 0 : rentKrw,
      depositKrw,
      maintenanceFeeKrw: maintKrw,
      areaSqm: areaSqm > 0 ? areaSqm : undefined,
      areaPyeong: areaPyeong > 0 ? areaPyeong : undefined,
      status,
      expiryDate: u.expiry_date || u.lease_expiry || u.lease_end || u.leaseExpiry || u.expiryDate || undefined,
      ...(cleanRentStr(u.use ?? u.tenant_type ?? u.business_type ?? u.businessType)
        ? { use: cleanRentStr(u.use ?? u.tenant_type ?? u.business_type ?? u.businessType) }
        : {}),
      ...(cleanRentStr(u.contract_scope ?? u.contractScope ?? u.contract_group ?? u.contractGroup)
        ? { contractScope: cleanRentStr(u.contract_scope ?? u.contractScope ?? u.contract_group ?? u.contractGroup) }
        : {}),
      ...(rentFreeMonths > 0 ? { rentFreeMonths } : {}),
      ...(rawNoteClean ? { note: rawNoteClean } : {}),
    };
  });

  // If rawUnits were provided, prioritize their sum; otherwise check summary totals
  const rawDeposit =
    raw?.deposit_total_krw ??
    (raw?.deposit_total_manwon ? Number(raw.deposit_total_manwon) * 10000 : null) ??
    (raw?.total_deposit_manwon ? Number(raw.total_deposit_manwon) * 10000 : null);
  const ssotDeposit =
    ssot?.total_deposit_krw ??
    ssot?.deposit_total_krw ??
    (ssot?.total_deposit_manwon
      ? Number(ssot.total_deposit_manwon) * 10000
      : ssot?.deposit_total_manwon
      ? Number(ssot.deposit_total_manwon) * 10000
      : 0);
  const depositTotalKrw = units.length > 0 ? calcDepositKrw : Number(rawDeposit ?? ssotDeposit);

  const rawRent =
    raw?.monthly_rent_total_krw ??
    (raw?.monthly_rent_total_manwon ? Number(raw.monthly_rent_total_manwon) * 10000 : null);
  const ssotRent =
    ssot?.monthly_rent_total_krw ??
    ssot?.noi_monthly_krw ??
    (ssot?.monthly_rent_total_manwon ? Number(ssot.monthly_rent_total_manwon) * 10000 : 0);
  const monthlyRentTotalKrw = units.length > 0 ? calcMonthlyRentKrw : Number(rawRent ?? ssotRent);

  const maintenanceFeeMonthlyKrw = units.length > 0
    ? calcMaintKrw
    : Number(
        raw?.maintenance_fee_monthly_krw ??
        ssot?.maintenance_fee_monthly_krw ??
        0
      );

  const annualRentKrw = monthlyRentTotalKrw * 12;
  const unitCount = units.length > 0 ? leasableUnitCount : Number(ssot?.unit_count ?? 1);
  const finalOccupiedCount = units.length > 0 ? occupiedCount : Number(ssot?.occupied_units ?? (monthlyRentTotalKrw > 0 ? 1 : 0));
  const finalVacantCount = units.length > 0 ? vacantCount : Math.max(0, unitCount - finalOccupiedCount);
  const occupancyRatePct = unitCount > 0
    ? Math.round((finalOccupiedCount / unitCount) * 1000) / 10
    : 0;

  const otherIncomeManwon = Number(
    raw?.other_income_monthly_manwon ??
      raw?.otherIncomeMonthlyManwon ??
      rawBody?.other_income_monthly_manwon ??
      rawBody?.otherIncomeMonthlyManwon ??
      ssot?.other_income_monthly_manwon ??
      ssot?.otherIncomeMonthlyManwon ??
      0
  );
  const otherIncomeMonthlyKrw =
    Number(
      raw?.other_income_monthly_krw ??
        rawBody?.rent_roll_meta?.other_income_krw ??
        ssot?.other_income_monthly_krw ??
        0
    ) || Math.round(otherIncomeManwon * 10000);

  return {
    depositTotalKrw,
    depositTotalManwon: Math.round(depositTotalKrw / 10000),
    monthlyRentTotalKrw,
    monthlyRentTotalManwon: Math.round(monthlyRentTotalKrw / 10000),
    maintenanceFeeMonthlyKrw,
    ...(otherIncomeMonthlyKrw > 0
      ? {
          otherIncomeMonthlyKrw,
          otherIncomeMonthlyManwon: Math.round(otherIncomeMonthlyKrw / 10000),
        }
      : {}),
    annualRentKrw,
    unitCount,
    occupiedCount: finalOccupiedCount,
    ...(ownerOccupiedCount > 0 ? { ownerOccupiedCount } : {}),
    ...(unconfirmedCount > 0 ? { unconfirmedCount } : {}),
    vacantCount: finalVacantCount,
    occupancyRatePct,
    ...(maxRentFreeMonths > 0 ? { rentFreeSummary: `연 ${maxRentFreeMonths}개월 렌트프리 메모 반영` } : {}),
    units,
  };
}
