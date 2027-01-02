import {
  formatKoreanCurrencyReadout,
  type RentAmountInputState,
  type RentRollRowItem,
  type RentRollStatus,
} from './tsv-parser';

export type CanonicalRentAmountState =
  | 'missing'
  | 'invalid'
  | 'explicitZero'
  | 'value'
  | 'inactive';

export interface RentRollContractRowLike {
  id?: string;
  floor?: string;
  unit?: string;
  unit_label?: string;
  use?: string;
  tenantName?: string;
  tenant_name?: string;
  tenant_type?: string;
  contractGroup?: string;
  contract_group?: string;
  parentContractId?: string;
  parent_contract_id?: string;
  depositManwon?: number | null;
  deposit_manwon?: number | null;
  deposit?: number | null;
  monthlyRentManwon?: number | null;
  monthly_rent_manwon?: number | null;
  rent_manwon?: number | null;
  monthlyRent?: number | null;
  rent?: number | null;
  depositInputState?: RentAmountInputState | string;
  deposit_input_state?: RentAmountInputState | string;
  monthlyRentInputState?: RentAmountInputState | string;
  monthly_rent_input_state?: RentAmountInputState | string;
  maintenanceInputState?: RentAmountInputState | string;
  isProvisionalDuplicate?: boolean;
  maintenanceManwon?: number;
  mgmt_fee_manwon?: number;
  maintenance?: number;
  leaseExpiry?: string;
  lease_end?: string;
  lease_state?: string;
  is_vacant?: boolean;
  status?: RentRollStatus | string;
  note?: string;
}

export interface RentRollContractSummary {
  totalUnitCount: number;
  confirmedUnitCount: number;
  unconfirmedUnitCount: number;
  occupiedUnitCount: number;
  jeonseUnitCount: number;
  jeonseDepositManwon: number;
  vacantUnitCount: number;
  ownerUnitCount: number;
  freeUnitCount: number;
  mergedContractUnitCount: number;
  confirmedContractCount: number;
  unenteredOccupiedCount: number;
  groupedContractCount: number;
  confirmedRentRollAmountUnits: number;
  activeLeaseContractCount: number;
  confirmedDepositContractCount: number;
  confirmedRentContractCount: number;
  missingDepositContractCount: number;
  missingRentContractCount: number;
  hasAnyMissingDeposit: boolean;
  hasAnyMissingRent: boolean;
  hasInvalidAmount: boolean;
  invalidAmountRowCount: number;
  missingDepositRowIds: string[];
  missingRentRowIds: string[];
  isYieldComputable: boolean;
  totalDepositManwon: number;
  totalMonthlyRentManwon: number;
  totalMaintenanceManwon: number;
  annualRentManwon: number;
  isFullOccupancyEligible: boolean;
  firstUnenteredOccupiedRowIndex: number | null;
  firstUnenteredOccupiedRowId: string | null;
  firstMissingFieldTarget: {
    rowIndex: number;
    rowId: string | null;
    field: 'depositManwon' | 'monthlyRentManwon';
  } | null;
}

export function resolveRentRollRowAmountState(
  row: RentRollContractRowLike,
  field: 'deposit' | 'monthlyRent' | 'maintenance',
): RentAmountInputState {
  const explicit =
    field === 'deposit'
      ? row.depositInputState ?? row.deposit_input_state
      : field === 'monthlyRent'
        ? row.monthlyRentInputState ?? row.monthly_rent_input_state
        : row.maintenanceInputState;
  if (explicit === 'missing' || explicit === 'entered' || explicit === 'invalid') {
    return explicit;
  }
  const raw =
    field === 'deposit'
      ? row.depositManwon ?? row.deposit_manwon ?? row.deposit
      : field === 'monthlyRent'
        ? row.monthlyRentManwon ?? row.monthly_rent_manwon ?? row.rent_manwon ?? row.monthlyRent ?? row.rent
        : row.maintenanceManwon ?? row.mgmt_fee_manwon ?? row.maintenance;
  if (raw === null || raw === undefined) return 'missing';
  if (String(raw).trim() === '') return 'missing';
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return 'invalid';
  if (num > 0) return 'entered';
  // Literal 0 without explicit inputState cannot distinguish scaffolded defaults from entered 0
  return 'missing';
}

export function resolveCanonicalRentRollAmountState(
  row: RentRollContractRowLike,
  field: 'deposit' | 'monthlyRent' | 'maintenance',
): CanonicalRentAmountState {
  const status = resolveEffectiveRentRollStatus(row);
  if (status === 'vacant' || status === 'unconfirmed' || status === 'merged_contract') {
    return 'inactive';
  }
  if ((status === 'free' || status === 'owner') && (field === 'deposit' || field === 'monthlyRent')) {
    return 'inactive';
  }
  if (status === 'jeonse' && field === 'monthlyRent') {
    return 'inactive';
  }

  const inputState = resolveRentRollRowAmountState(row, field);
  if (inputState === 'invalid') return 'invalid';
  if (inputState === 'missing') return 'missing';

  const raw =
    field === 'deposit'
      ? row.depositManwon ?? row.deposit_manwon ?? row.deposit
      : field === 'monthlyRent'
        ? row.monthlyRentManwon ?? row.monthly_rent_manwon ?? row.rent_manwon ?? row.monthlyRent ?? row.rent
        : row.maintenanceManwon ?? row.mgmt_fee_manwon ?? row.maintenance;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) return 'invalid';
  if (num === 0) return 'explicitZero';
  return 'value';
}

function getInactiveStatusReadoutLabel(status: RentRollStatus): string {
  switch (status) {
    case 'jeonse':
      return '전세 (월세 없음)';
    case 'vacant':
      return '공실';
    case 'owner':
      return '자가사용';
    case 'free':
      return '무상 임대';
    case 'merged_contract':
      return '통합계약';
    default:
      return '미확인';
  }
}

export function formatCanonicalRentRollAmountReadout(
  row: RentRollContractRowLike,
  field: 'deposit' | 'monthlyRent' | 'maintenance',
): { state: CanonicalRentAmountState; text: string } {
  const state = resolveCanonicalRentRollAmountState(row, field);
  if (state === 'missing') {
    return { state, text: '아직 입력하지 않음' };
  }
  if (state === 'explicitZero') {
    return { state, text: '0원' };
  }
  if (state === 'invalid') {
    return { state, text: '입력 확인 필요' };
  }
  if (state === 'inactive') {
    return { state, text: getInactiveStatusReadoutLabel(resolveEffectiveRentRollStatus(row)) };
  }
  const num =
    field === 'deposit'
      ? getRentRollRowDepositManwon(row)
      : field === 'monthlyRent'
        ? getRentRollRowMonthlyRentManwon(row)
        : getRentRollRowMaintenanceManwon(row);
  return { state, text: formatKoreanCurrencyReadout(num) };
}

export interface DependentMergedContractRowMatch<
  TRow extends RentRollContractRowLike = RentRollContractRowLike,
> {
  row: TRow;
  index: number;
}

const VALID_EXPLICIT_STATUSES = new Set<RentRollStatus>([
  'occupied',
  'jeonse',
  'vacant',
  'owner',
  'unconfirmed',
  'free',
  'merged_contract',
]);

const PLACEHOLDER_TENANT_RE = /^(?:-|없음|해당없음|미확인|공실|자가|자가사용)$/;
const INTEGRATED_NOTE_RE = /(?:통합\s*포함|금액\s*합산|합산\s*반영됨|통합\s*계약)/;

export function getRentRollRowDepositManwon(row: RentRollContractRowLike): number {
  const raw = Number(row.depositManwon ?? row.deposit_manwon ?? row.deposit ?? 0);
  return Number.isFinite(raw) && raw > 0 ? raw : 0;
}

export function getRentRollRowMonthlyRentManwon(row: RentRollContractRowLike): number {
  const raw = Number(
    row.monthlyRentManwon ?? row.monthly_rent_manwon ?? row.rent_manwon ?? row.monthlyRent ?? row.rent ?? 0,
  );
  return Number.isFinite(raw) && raw > 0 ? raw : 0;
}

export function getRentRollRowMaintenanceManwon(row: RentRollContractRowLike): number {
  const raw = Number(
    row.maintenanceManwon ?? row.mgmt_fee_manwon ?? row.maintenance ?? 0,
  );
  return Number.isFinite(raw) && raw > 0 ? raw : 0;
}

export function getRentRollRowContractGroupKey(
  row: RentRollContractRowLike,
  referencedParentIds?: ReadonlySet<string>,
): string {
  const grp = String(row.contractGroup ?? row.contract_group ?? '').trim();
  if (grp) return `grp:${grp}`;
  const parentId = String(row.parentContractId ?? row.parent_contract_id ?? '').trim();
  if (parentId) return `parent:${parentId}`;
  const rowId = String(row.id ?? '').trim();
  if (rowId && referencedParentIds?.has(rowId)) {
    return `parent:${rowId}`;
  }
  return '';
}

/**
 * Resolves the effective RentRollStatus for both new UI rows and legacy/golden snapshots.
 * CRITICAL INVARIANT: Legacy/golden rows where `status` is omitted but real tenant_name or
 * positive rent/deposit exists MUST still evaluate as `'occupied'`.
 */
export function resolveEffectiveRentRollStatus(
  row: RentRollContractRowLike | null | undefined,
): RentRollStatus {
  if (!row) return 'unconfirmed';

  const rawStatus = typeof row.status === 'string' ? row.status.trim() : '';
  const rawLeaseState = typeof row.lease_state === 'string' ? row.lease_state.trim() : '';
  const rawUse = typeof row.use === 'string' ? row.use.trim() : '';
  const rawTenant = String(
    row.tenantName ?? row.tenant_name ?? (row as { tenant?: string }).tenant ?? '',
  ).trim();
  const rawNote = typeof row.note === 'string' ? row.note.trim() : '';

  // ChatGPT T2-04: Explicit saved `unconfirmed` status ALWAYS takes precedence over stale
  // legacy fields like `is_vacant: true` or `use: '공실'`.
  if (rawStatus === 'unconfirmed') {
    return 'unconfirmed';
  }
  if (rawStatus === 'owner_use' || rawStatus === 'owner_occupied' || rawStatus === '자가사용') {
    return 'owner';
  }
  // Exact-replay invariant: integrated child rows (e.g. B2 with 0/0 + '통합 포함') MUST
  // evaluate as 'merged_contract' even if serialized with `status: 'occupied'`.
  if (
    rawStatus === 'merged_contract' ||
    rawLeaseState === '통합계약' ||
    rawLeaseState === '다른 호실 통합계약' ||
    (getRentRollRowDepositManwon(row) === 0 &&
      getRentRollRowMonthlyRentManwon(row) === 0 &&
      /(?:통합\s*포함|금액\s*합산|합산\s*반영됨)/.test(`${rawTenant} ${rawNote}`))
  ) {
    return 'merged_contract';
  }
  if (rawStatus && VALID_EXPLICIT_STATUSES.has(rawStatus as RentRollStatus)) {
    return rawStatus as RentRollStatus;
  }

  if (row.is_vacant === true || rawLeaseState === '공실' || rawUse === '공실') {
    return 'vacant';
  }
  if (
    rawLeaseState === '자가사용' ||
    rawLeaseState === '자가' ||
    rawUse === '자가사용' ||
    rawUse === '자가'
  ) {
    return 'owner';
  }
  if (rawLeaseState === '무상임대' || rawLeaseState === '무상') {
    return 'free';
  }
  if (
    rawLeaseState === '미확인' ||
    rawLeaseState === '임대 여부 미확인'
  ) {
    return 'unconfirmed';
  }
  if (rawLeaseState === '전세') {
    return 'jeonse';
  }
  if (rawLeaseState === '임대중' || rawLeaseState === '임차중') {
    return 'occupied';
  }

  // Omitted status: legacy/golden compatibility check
  if (
    String(row.id ?? '').startsWith('rr-vacant-synth-') ||
    rawUse === '미확인' ||
    /현황\s*미확인|점유\s*미확인|임대\s*여부\s*미확인/.test(rawNote)
  ) {
    return 'unconfirmed';
  }

  const dep = getRentRollRowDepositManwon(row);
  const rent = getRentRollRowMonthlyRentManwon(row);
  const maint = getRentRollRowMaintenanceManwon(row);
  const hasRealTenant = Boolean(rawTenant && !PLACEHOLDER_TENANT_RE.test(rawTenant));
  const hasRealUse = Boolean(
    rawUse &&
      !PLACEHOLDER_TENANT_RE.test(rawUse) &&
      rawUse !== '근린생활시설' &&
      rawUse !== '업무시설',
  );
  const rawExpiry = String(row.leaseExpiry ?? row.lease_end ?? '').trim();
  const hasExpiry = Boolean(rawExpiry && rawExpiry !== '-');

  if (dep > 0 || rent > 0 || maint > 0 || hasRealTenant || hasRealUse || hasExpiry) {
    if (dep === 0 && rent === 0 && INTEGRATED_NOTE_RE.test(`${rawTenant} ${rawNote}`)) {
      return 'merged_contract';
    }
    return 'occupied';
  }

  return 'unconfirmed';
}

export function isRentRollRowRevenueExcluded(status: RentRollStatus): boolean {
  return (
    status === 'vacant' ||
    status === 'owner' ||
    status === 'unconfirmed' ||
    status === 'free'
  );
}

/**
 * Finds subsidiary / dependent integrated-contract rows that would lose their anchor
 * if `rowsInput[targetRowIndex]` were deleted.
 */
export function findDependentMergedContractRows<
  TRow extends RentRollContractRowLike,
>(
  rowsInput: readonly TRow[] | null | undefined,
  targetRowIndex: number,
): DependentMergedContractRowMatch<TRow>[] {
  const rows = Array.isArray(rowsInput) ? rowsInput : [];
  if (targetRowIndex < 0 || targetRowIndex >= rows.length) return [];
  const target = rows[targetRowIndex];
  if (!target) return [];

  const targetStatus = resolveEffectiveRentRollStatus(target);
  if (
    targetStatus === 'merged_contract' ||
    targetStatus === 'vacant' ||
    targetStatus === 'unconfirmed'
  ) {
    return [];
  }

  const targetId = String(target.id ?? '').trim();
  const targetGrp = String(target.contractGroup ?? target.contract_group ?? '').trim();
  const matchedByIndex = new Map<number, DependentMergedContractRowMatch<TRow>>();

  // 1) Explicit parentContractId dependents pointing to target.id
  if (targetId) {
    for (let idx = 0; idx < rows.length; idx += 1) {
      if (idx === targetRowIndex) continue;
      const r = rows[idx];
      if (!r) continue;
      const pid = String(r.parentContractId ?? r.parent_contract_id ?? '').trim();
      if (pid && pid === targetId) {
        matchedByIndex.set(idx, { row: r, index: idx });
      }
    }
  }

  // 2) Shared contractGroup dependents when target is the sole remaining anchor for that group
  if (targetGrp) {
    const groupSiblings: DependentMergedContractRowMatch<TRow>[] = [];
    let otherValidAnchors = 0;
    for (let idx = 0; idx < rows.length; idx += 1) {
      if (idx === targetRowIndex) continue;
      const r = rows[idx];
      if (!r) continue;
      const rGrp = String(r.contractGroup ?? r.contract_group ?? '').trim();
      if (rGrp !== targetGrp) continue;
      groupSiblings.push({ row: r, index: idx });

      const rSt = resolveEffectiveRentRollStatus(r);
      const rDep = getRentRollRowDepositManwon(r);
      const rRent = getRentRollRowMonthlyRentManwon(r);
      const rPid = String(r.parentContractId ?? r.parent_contract_id ?? '').trim();
      const pointsToTarget = Boolean(targetId && rPid === targetId);
      if (
        !pointsToTarget &&
        rSt !== 'merged_contract' &&
        rSt !== 'vacant' &&
        rSt !== 'unconfirmed' &&
        (rDep > 0 || rRent > 0 || rSt === 'owner' || rSt === 'free')
      ) {
        otherValidAnchors += 1;
      }
    }

    if (groupSiblings.length > 0 && otherValidAnchors === 0) {
      for (const sib of groupSiblings) {
        matchedByIndex.set(sib.index, sib);
      }
    }
  }

  // 3) Unlinked manual merged_contract rows when target is the sole non-merged active contract row
  if (matchedByIndex.size === 0) {
    let otherActiveAnchors = 0;
    const unlinkedMerged: DependentMergedContractRowMatch<TRow>[] = [];
    for (let idx = 0; idx < rows.length; idx += 1) {
      if (idx === targetRowIndex) continue;
      const r = rows[idx];
      if (!r) continue;
      const rSt = resolveEffectiveRentRollStatus(r);
      const rGrp = String(r.contractGroup ?? r.contract_group ?? '').trim();
      const rPid = String(r.parentContractId ?? r.parent_contract_id ?? '').trim();
      if (rSt === 'merged_contract' && !rGrp && !rPid) {
        unlinkedMerged.push({ row: r, index: idx });
      } else if (
        rSt === 'occupied' ||
        rSt === 'jeonse' ||
        rSt === 'owner' ||
        rSt === 'free'
      ) {
        otherActiveAnchors += 1;
      }
    }
    if (unlinkedMerged.length > 0 && otherActiveAnchors === 0) {
      for (const um of unlinkedMerged) {
        matchedByIndex.set(um.index, um);
      }
    }
  }

  return Array.from(matchedByIndex.values()).sort((a, b) => a.index - b.index);
}

/**
 * Shared pure aggregator for RentRoll contracts & amounts:
 * - Excludes 'vacant', 'owner', 'unconfirmed', 'free' from rent/deposit/maint totals.
 * - Deduplicates amounts across integrated contracts sharing `contractGroup` or `parentContractId`
 *   and skips secondary 'merged_contract' rows so B1+B2 integrated contracts sum once.
 * - Separates confirmed units vs unconfirmed units and blocks '만실' when unconfirmedUnitCount > 0.
 */
export function summarizeRentRollContracts(
  rowsInput: readonly RentRollContractRowLike[] | null | undefined,
): RentRollContractSummary {
  const rawList = Array.isArray(rowsInput) ? rowsInput : [];
  const indexedRows: Array<{ row: RentRollContractRowLike; inputIndex: number }> = [];
  for (let i = 0; i < rawList.length; i += 1) {
    const item = rawList[i];
    if (item) {
      indexedRows.push({ row: item, inputIndex: i });
    }
  }
  const rows = indexedRows.map((entry) => entry.row);
  if (rows.length === 0) {
    return {
      totalUnitCount: 0,
      confirmedUnitCount: 0,
      unconfirmedUnitCount: 0,
      occupiedUnitCount: 0,
      jeonseUnitCount: 0,
      jeonseDepositManwon: 0,
      vacantUnitCount: 0,
      ownerUnitCount: 0,
      freeUnitCount: 0,
      mergedContractUnitCount: 0,
      confirmedContractCount: 0,
      unenteredOccupiedCount: 0,
      groupedContractCount: 0,
      confirmedRentRollAmountUnits: 0,
      activeLeaseContractCount: 0,
      confirmedDepositContractCount: 0,
      confirmedRentContractCount: 0,
      missingDepositContractCount: 0,
      missingRentContractCount: 0,
      hasAnyMissingDeposit: false,
      hasAnyMissingRent: false,
      hasInvalidAmount: false,
      invalidAmountRowCount: 0,
      missingDepositRowIds: [],
      missingRentRowIds: [],
      isYieldComputable: false,
      totalDepositManwon: 0,
      totalMonthlyRentManwon: 0,
      totalMaintenanceManwon: 0,
      annualRentManwon: 0,
      isFullOccupancyEligible: false,
      firstUnenteredOccupiedRowIndex: null,
      firstUnenteredOccupiedRowId: null,
      firstMissingFieldTarget: null,
    };
  }

  const referencedParentIds = new Set<string>();
  for (const r of rows) {
    const pid = String(r.parentContractId ?? r.parent_contract_id ?? '').trim();
    if (pid) referencedParentIds.add(pid);
  }

  // Track which contract groups have entered amounts so secondary zero/copied rows merge cleanly
  const groupsWithPositiveAmounts = new Set<string>();
  const groupsWithDepositEntered = new Set<string>();
  const groupsWithRentEntered = new Set<string>();
  const allGroups = new Set<string>();
  for (const r of rows) {
    if (r.isProvisionalDuplicate === true) continue;
    const st = resolveEffectiveRentRollStatus(r);
    const grpKey = getRentRollRowContractGroupKey(r, referencedParentIds);
    if (grpKey) allGroups.add(grpKey);
    if ((st === 'occupied' || st === 'jeonse') && grpKey) {
      const depState = resolveRentRollRowAmountState(r, 'deposit');
      const rentState = st === 'jeonse' ? 'entered' : resolveRentRollRowAmountState(r, 'monthlyRent');
      if (depState === 'entered') groupsWithDepositEntered.add(grpKey);
      if (rentState === 'entered') groupsWithRentEntered.add(grpKey);
      if (depState === 'entered' || rentState === 'entered') {
        groupsWithPositiveAmounts.add(grpKey);
      }
    }
  }

  let totalDeposit = 0;
  let totalRent = 0;
  let totalMaint = 0;
  let jeonseDeposit = 0;
  let unconfirmedUnitCount = 0;
  let occupiedUnitCount = 0;
  let jeonseUnitCount = 0;
  let vacantUnitCount = 0;
  let ownerUnitCount = 0;
  let freeUnitCount = 0;
  let mergedContractUnitCount = 0;
  let confirmedUnitCount = 0;
  let confirmedContractCount = 0;
  let unenteredOccupiedCount = 0;
  let confirmedRentRollAmountUnits = 0;
  let firstUnenteredOccupiedRowIndex: number | null = null;
  let firstUnenteredOccupiedRowId: string | null = null;
  let firstMissingFieldTarget: {
    rowIndex: number;
    rowId: string | null;
    field: 'depositManwon' | 'monthlyRentManwon';
  } | null = null;
  let invalidAmountRowCount = 0;
  const missingDepositRowIds: string[] = [];
  const missingRentRowIds: string[] = [];

  const summedDepositGroups = new Set<string>();
  const summedRentGroups = new Set<string>();
  const summedMaintGroups = new Set<string>();
  const countedContractGroups = new Set<string>();
  const activeLeaseContracts = new Set<string>();
  const confirmedDepositContracts = new Set<string>();
  const confirmedRentContracts = new Set<string>();
  let singletonIdx = 0;

  for (const { row: r, inputIndex } of indexedRows) {
    if (r.isProvisionalDuplicate === true) {
      continue;
    }
    const st = resolveEffectiveRentRollStatus(r);
    const dep = getRentRollRowDepositManwon(r);
    const rent = getRentRollRowMonthlyRentManwon(r);
    const maint = getRentRollRowMaintenanceManwon(r);
    const grpKey = getRentRollRowContractGroupKey(r, referencedParentIds);
    const depState = resolveRentRollRowAmountState(r, 'deposit');
    const rentState = resolveRentRollRowAmountState(r, 'monthlyRent');
    const maintState = resolveRentRollRowAmountState(r, 'maintenance');
    const rowIdForTracking = String(r.id ?? '').trim() || `row-${inputIndex}`;

    if (st === 'unconfirmed') {
      unconfirmedUnitCount += 1;
      continue;
    }

    confirmedUnitCount += 1;

    if (st === 'vacant') {
      vacantUnitCount += 1;
      continue;
    }

    if (st === 'owner') {
      ownerUnitCount += 1;
      if (rentState === 'invalid' || maintState === 'invalid') {
        invalidAmountRowCount += 1;
      }
      if (grpKey) {
        if (!countedContractGroups.has(grpKey)) {
          countedContractGroups.add(grpKey);
          confirmedContractCount += 1;
        }
      } else {
        confirmedContractCount += 1;
      }
      continue;
    }

    if (st === 'free') {
      freeUnitCount += 1;
      if (maintState === 'invalid') {
        invalidAmountRowCount += 1;
      }
      if (grpKey) {
        if (!countedContractGroups.has(grpKey)) {
          countedContractGroups.add(grpKey);
          confirmedContractCount += 1;
        }
      } else {
        confirmedContractCount += 1;
      }
      continue;
    }

    if (st === 'merged_contract') {
      mergedContractUnitCount += 1;
      if (grpKey) {
        if (!countedContractGroups.has(grpKey)) {
          countedContractGroups.add(grpKey);
          confirmedContractCount += 1;
        }
      }
      // Secondary merged_contract row NEVER contributes amounts again
      continue;
    }

    if (st === 'jeonse') {
      jeonseUnitCount += 1;
      const contractIdentity = grpKey || `row:${String(r.id ?? '').trim() || `idx-${++singletonIdx}`}`;
      activeLeaseContracts.add(contractIdentity);
      confirmedRentContracts.add(contractIdentity);
      if (depState === 'invalid' || maintState === 'invalid') {
        invalidAmountRowCount += 1;
      }
      const rowHasDeposit =
        depState === 'entered' || Boolean(grpKey && groupsWithDepositEntered.has(grpKey));
      if (rowHasDeposit) {
        confirmedDepositContracts.add(contractIdentity);
        confirmedRentRollAmountUnits += 1;
        if (grpKey) {
          if (!countedContractGroups.has(grpKey)) {
            countedContractGroups.add(grpKey);
            confirmedContractCount += 1;
          }
        } else {
          confirmedContractCount += 1;
        }
      } else if (depState === 'missing') {
        missingDepositRowIds.push(rowIdForTracking);
        unenteredOccupiedCount += 1;
        if (firstUnenteredOccupiedRowIndex === null) {
          firstUnenteredOccupiedRowIndex = inputIndex;
          firstUnenteredOccupiedRowId = String(r.id ?? '').trim() || null;
        }
        if (firstMissingFieldTarget === null) {
          firstMissingFieldTarget = {
            rowIndex: inputIndex,
            rowId: String(r.id ?? '').trim() || null,
            field: 'depositManwon',
          };
        }
      }
      if (grpKey) {
        if (depState === 'entered' && !summedDepositGroups.has(grpKey)) {
          summedDepositGroups.add(grpKey);
          totalDeposit += dep;
          jeonseDeposit += dep;
        }
        if (maintState === 'entered' && !summedMaintGroups.has(grpKey)) {
          summedMaintGroups.add(grpKey);
          totalMaint += maint;
        }
      } else {
        if (depState === 'entered') {
          totalDeposit += dep;
          jeonseDeposit += dep;
        }
        if (maintState === 'entered') totalMaint += maint;
      }
      continue;
    }

    // st === 'occupied'
    occupiedUnitCount += 1;
    const contractIdentity = grpKey || `row:${String(r.id ?? '').trim() || `idx-${++singletonIdx}`}`;
    activeLeaseContracts.add(contractIdentity);
    if (depState === 'invalid' || rentState === 'invalid' || maintState === 'invalid') {
      invalidAmountRowCount += 1;
    }

    const rowHasDeposit = depState === 'entered' || Boolean(grpKey && groupsWithDepositEntered.has(grpKey));
    const rowHasRent = rentState === 'entered' || Boolean(grpKey && groupsWithRentEntered.has(grpKey));
    if (rowHasDeposit) confirmedDepositContracts.add(contractIdentity);
    else if (depState === 'missing') missingDepositRowIds.push(rowIdForTracking);
    if (rowHasRent) confirmedRentContracts.add(contractIdentity);
    else if (rentState === 'missing') missingRentRowIds.push(rowIdForTracking);

    if (!rowHasDeposit && firstMissingFieldTarget === null) {
      firstMissingFieldTarget = {
        rowIndex: inputIndex,
        rowId: String(r.id ?? '').trim() || null,
        field: 'depositManwon',
      };
    } else if (!rowHasRent && firstMissingFieldTarget === null) {
      firstMissingFieldTarget = {
        rowIndex: inputIndex,
        rowId: String(r.id ?? '').trim() || null,
        field: 'monthlyRentManwon',
      };
    }

    const hasEnteredAmount = depState === 'entered' || rentState === 'entered';
    const groupHasAmounts = Boolean(grpKey && groupsWithPositiveAmounts.has(grpKey));

    if (hasEnteredAmount || groupHasAmounts) {
      confirmedRentRollAmountUnits += 1;
      if (grpKey) {
        if (!countedContractGroups.has(grpKey)) {
          countedContractGroups.add(grpKey);
          confirmedContractCount += 1;
        }
      } else {
        confirmedContractCount += 1;
      }
    } else if (depState !== 'invalid' && rentState !== 'invalid') {
      unenteredOccupiedCount += 1;
      if (firstUnenteredOccupiedRowIndex === null) {
        firstUnenteredOccupiedRowIndex = inputIndex;
        firstUnenteredOccupiedRowId = String(r.id ?? '').trim() || null;
      }
    }

    if (grpKey) {
      if (depState === 'entered' && !summedDepositGroups.has(grpKey)) {
        summedDepositGroups.add(grpKey);
        totalDeposit += dep;
      }
      if (rentState === 'entered' && !summedRentGroups.has(grpKey)) {
        summedRentGroups.add(grpKey);
        totalRent += rent;
      }
      if (maintState === 'entered' && !summedMaintGroups.has(grpKey)) {
        summedMaintGroups.add(grpKey);
        totalMaint += maint;
      }
    } else {
      if (depState === 'entered') totalDeposit += dep;
      if (rentState === 'entered') totalRent += rent;
      if (maintState === 'entered') totalMaint += maint;
    }
  }

  const hasInvalidAmount = invalidAmountRowCount > 0;

  const totalDepositManwon = Math.round(totalDeposit * 10) / 10;
  const totalMonthlyRentManwon = Math.round(totalRent * 10) / 10;
  const totalMaintenanceManwon = Math.round(totalMaint * 10) / 10;
  const annualRentManwon = Math.round(totalMonthlyRentManwon * 12 * 10) / 10;
  const activeLeaseContractCount = activeLeaseContracts.size;
  const confirmedDepositContractCount = confirmedDepositContracts.size;
  const confirmedRentContractCount = confirmedRentContracts.size;
  const missingDepositContractCount = Math.max(
    0,
    activeLeaseContractCount - confirmedDepositContractCount,
  );
  const missingRentContractCount = Math.max(
    0,
    activeLeaseContractCount - confirmedRentContractCount,
  );
  const isYieldComputable =
    !hasInvalidAmount &&
    missingDepositContractCount === 0 &&
    missingRentContractCount === 0 &&
    (activeLeaseContractCount > 0 || ownerUnitCount > 0 || freeUnitCount > 0 || vacantUnitCount > 0) &&
    activeLeaseContractCount > 0;

  return {
    totalUnitCount: rows.length,
    confirmedUnitCount,
    unconfirmedUnitCount,
    occupiedUnitCount,
    jeonseUnitCount,
    jeonseDepositManwon: Math.round(jeonseDeposit * 10) / 10,
    vacantUnitCount,
    ownerUnitCount,
    freeUnitCount,
    mergedContractUnitCount,
    confirmedContractCount,
    unenteredOccupiedCount,
    groupedContractCount: allGroups.size,
    confirmedRentRollAmountUnits,
    activeLeaseContractCount,
    confirmedDepositContractCount,
    confirmedRentContractCount,
    missingDepositContractCount,
    missingRentContractCount,
    hasAnyMissingDeposit: missingDepositContractCount > 0,
    hasAnyMissingRent: missingRentContractCount > 0,
    hasInvalidAmount,
    invalidAmountRowCount,
    missingDepositRowIds,
    missingRentRowIds,
    isYieldComputable,
    totalDepositManwon,
    totalMonthlyRentManwon,
    totalMaintenanceManwon,
    annualRentManwon,
    isFullOccupancyEligible:
      rows.length > 0 &&
      !hasInvalidAmount &&
      unconfirmedUnitCount === 0 &&
      vacantUnitCount === 0 &&
      occupiedUnitCount + jeonseUnitCount > 0 &&
      missingDepositContractCount === 0 &&
      missingRentContractCount === 0,
    firstUnenteredOccupiedRowIndex,
    firstUnenteredOccupiedRowId,
    firstMissingFieldTarget,
  };
}

const NON_INCOME_RENTROLL_YIELD_POSTURES = new Set([
  'owner_occupied',
  'owner_occupier',
  'development',
  'operating',
  'trading',
]);

/**
 * 확정 임대료 기반 수익률 계산(보증금·월세 완결성 검사)이 필수인 포스처인지 판정한다.
 * 사옥형·개발형·운영형·트레이딩형은 현행 임대차 금액이 비어 있어도 IM 발행을 허용한다.
 */
export function shouldEnforceRentRollYieldCompleteness(posture?: string | null): boolean {
  const normalized = String(posture ?? '')
    .trim()
    .toLowerCase();
  if (!normalized) return true;
  return !NON_INCOME_RENTROLL_YIELD_POSTURES.has(normalized);
}

export interface RentFreeEffectiveYieldSummary {
  hasRentFree: boolean;
  maxRentFreeMonths: number;
  nominalAnnualRentManwon: number;
  effectiveAnnualRentManwon: number;
  nominalYieldPct: number | null;
  effectiveYieldPct: number | null;
  steadyStateAnnualRentManwon: number;
  steadyStateYieldPct: number | null;
  hasMixedRecurrence: boolean;
  firstYearDeductionManwon: number;
  steadyStateAnnualDeductionManwon: number;
  recurrence: 'annual' | 'first_year' | 'one_time' | 'unspecified';
  isOneTimeOrFirstYear: boolean;
  endDateLabel?: string;
  yieldRowLabel: string;
}

import {
  extractApplicableNoteRentFreeMonths,
  extractRentFreeEndDateLabel,
  RF_CUE_RE,
} from './rent-free-guard';

const RENT_FREE_MONTHS_NOTE_RE =
  /(?:(?:최초|첫해|입주\s*첫해|매년|연|1회|일회성)\s*)?(\d+(?:\.\d+)?)\s*개월\s*(?:렌트\s*프리|무상\s*(?:임대|기간)|임대료\s*면제|rent[\s-]*free|\bR\/?F\b)|(?:렌트\s*프리|무상\s*(?:임대|기간)|임대료\s*면제|rent[\s-]*free|\bR\/?F\b)\s*(?:(?:최초|첫해|입주\s*첫해|매년|연|1회|일회성)\s*)?(\d+(?:\.\d+)?)\s*개월/i;

function extractRowRentFreeMonthsPerYear(
  row: RentRollContractRowLike & {
    rentFreeMonthsPerYear?: number | null;
    rentFreeMonths?: number | null;
    rent_free_months?: number | null;
    memo?: string | null;
  },
): number {
  const explicit = Number(
    row.rentFreeMonthsPerYear ??
      row.rentFreeMonths ??
      row.rent_free_months ??
      NaN,
  );
  if (Number.isFinite(explicit) && explicit > 0) {
    return Math.min(12, explicit);
  }
  const text = `${String(row.note ?? '')} ${String(row.memo ?? '')}`;
  const m = text.match(RENT_FREE_MONTHS_NOTE_RE);
  if (m) {
    const parsed = Number(m[1] || m[2]);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.min(12, parsed);
    }
  }
  return extractApplicableNoteRentFreeMonths(text, String((row as { floor?: unknown }).floor ?? ''));
}

/**
 * Computes nominal vs rent-free adjusted effective yield (deposit-excluded equity basis).
 * Matches Web IM cover, Section 07, workspace preview, and PPTX slides 1:1.
 */
export function computeRentFreeEffectiveYieldSummary(
  rows:
    | ReadonlyArray<
        RentRollContractRowLike & {
          rentFreeMonthsPerYear?: number | null;
          rentFreeMonths?: number | null;
          rent_free_months?: number | null;
          memo?: string | null;
        }
      >
    | null
    | undefined,
  askingPriceManwon: number,
  totalDepositManwon: number,
): RentFreeEffectiveYieldSummary {
  const list = Array.isArray(rows) ? rows : [];
  let nominalAnnualRentManwon = 0;
  let effectiveAnnualRentManwon = 0;
  let steadyStateAnnualRentManwon = 0;
  let maxRentFreeMonths = 0;
  let hasRentFree = false;
  let sawAnnual = false;
  let sawFirstYear = false;
  let sawOneTime = false;
  let endDateLabel: string | undefined;

  for (const row of list) {
    const st = resolveEffectiveRentRollStatus(row);
    const rfMonths = extractRowRentFreeMonthsPerYear(row);
    const textHint = `${String(row.note ?? '')} ${String(row.memo ?? '')}`;
    const explicitRec = String(
      (row as { rentFreeRecurrence?: string; rent_free_recurrence?: string }).rentFreeRecurrence ??
        (row as { rent_free_recurrence?: string }).rent_free_recurrence ??
        '',
    ).trim();
    let rowIsOneTime = false;
    let rowIsAnnual = false;
    if (rfMonths > 0 || RF_CUE_RE.test(textHint)) {
      hasRentFree = true;
      if (rfMonths > maxRentFreeMonths) maxRentFreeMonths = rfMonths;
      const parsedEndDate = extractRentFreeEndDateLabel(textHint);
      if (parsedEndDate && !endDateLabel) {
        endDateLabel = parsedEndDate;
      }
      if (explicitRec === 'first_year' || /최초|첫해|입주\s*첫해|초기\s*무상/.test(textHint)) {
        sawFirstYear = true;
        rowIsOneTime = true;
      } else if (explicitRec === 'one_time' || /일회성|1회성|1회|이번\s*한\s*번|한\s*번만/.test(textHint) || Boolean(parsedEndDate)) {
        sawOneTime = true;
        rowIsOneTime = true;
      } else if (explicitRec === 'annual' || /매년|(?:^|[\s(·,/])연\s*\d/.test(textHint)) {
        sawAnnual = true;
        rowIsAnnual = true;
      }
    }
    if (st === 'vacant' || st === 'unconfirmed' || st === 'merged_contract' || st === 'owner' || st === 'free' || st === 'jeonse') {
      continue;
    }
    const monthly =
      Number(
        row.monthlyRentManwon ??
          row.monthly_rent_manwon ??
          row.rent_manwon ??
          row.monthlyRent ??
          row.rent ??
          0,
      ) || 0;
    if (!Number.isFinite(monthly) || monthly <= 0) continue;
    nominalAnnualRentManwon += monthly * 12;
    effectiveAnnualRentManwon += monthly * Math.max(0, 12 - rfMonths);
    steadyStateAnnualRentManwon +=
      rowIsOneTime && !rowIsAnnual
        ? monthly * 12
        : monthly * Math.max(0, 12 - rfMonths);
  }

  const denom = askingPriceManwon - totalDepositManwon;
  const canCompute = denom > 0 && nominalAnnualRentManwon > 0;
  const nominalYieldPct = canCompute
    ? Math.round(((nominalAnnualRentManwon / denom) * 100) * 100) / 100
    : null;
  const effectiveYieldPct = canCompute
    ? Math.round(((effectiveAnnualRentManwon / denom) * 100) * 100) / 100
    : null;
  const hasMixedRecurrence = (sawFirstYear || sawOneTime) && sawAnnual;
  const steadyStateYieldPct =
    canCompute && hasMixedRecurrence
      ? Math.round(((steadyStateAnnualRentManwon / denom) * 100) * 100) / 100
      : null;
  const recurrence: RentFreeEffectiveYieldSummary['recurrence'] =
    sawFirstYear
      ? 'first_year'
      : sawOneTime
        ? 'one_time'
        : sawAnnual
          ? 'annual'
          : 'unspecified';
  // ChatGPT T2-01/02 & Claude T2-02 (R7): Whenever ANY row is one-time/first-year (even mixed with annual),
  // Year 1 yield MUST carry '첫해 렌트프리 반영 시', with Year 2+ steadyStateYieldPct reported separately.
  const isOneTimeOrFirstYear = sawFirstYear || sawOneTime;
  const yieldRowLabel = isOneTimeOrFirstYear
    ? '첫해 렌트프리 반영 시'
    : '렌트프리 반영 시';
  const firstYearDeductionManwon = Math.max(0, Math.round((nominalAnnualRentManwon - effectiveAnnualRentManwon) * 100) / 100);
  const steadyStateAnnualDeductionManwon = Math.max(0, Math.round((nominalAnnualRentManwon - steadyStateAnnualRentManwon) * 100) / 100);

  return {
    hasRentFree,
    maxRentFreeMonths,
    nominalAnnualRentManwon: Math.round(nominalAnnualRentManwon * 100) / 100,
    effectiveAnnualRentManwon: Math.round(effectiveAnnualRentManwon * 100) / 100,
    nominalYieldPct,
    effectiveYieldPct,
    steadyStateAnnualRentManwon: Math.round(steadyStateAnnualRentManwon * 100) / 100,
    steadyStateYieldPct,
    hasMixedRecurrence,
    firstYearDeductionManwon,
    steadyStateAnnualDeductionManwon,
    recurrence,
    isOneTimeOrFirstYear,
    ...(endDateLabel ? { endDateLabel } : {}),
    yieldRowLabel,
  };
}
