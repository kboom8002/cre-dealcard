/**
 * @file src/domain/ledger/im-view-and-bound-copy.ts
 * @description Cycle 1 T2 Detailed Single-Mode `ImView` Projector, Korean Postposition
 *              Slot/Premise Binder (`{{slot|조사}}` + `premises`), Comps Same-Denominator Guard,
 *              and 5-Surface Byte Parity Auditor (Claude §1.6/§2.6 × ChatGPT §3/§14).
 */

import crypto from 'node:crypto';
import {
  computeCanonicalYieldTriplet,
  computeUnitPriceManwonPerPyeong,
  formatManwonCanonicalKo,
  reconcileLeaseTotals,
  reconcileParcelLandAreaSqm,
  validatePhysicalFarUpperBound,
} from './read-quote-and-reconcile';
import type { CanonicalPropertyLedger } from './schema';

export interface ImView {
  readonly mode: 'detailed';
  readonly revision: string;
  readonly slots: Readonly<Record<string, string>>;
  readonly premises: Readonly<Record<string, boolean>>;
  readonly blockers: readonly string[];
  readonly hash: string;
}

export type BoundCopyState = 'live' | 'broken' | 'needs_source';

export interface BoundCopyTemplate {
  readonly template: string;
  readonly premises: readonly string[];
  readonly brokenFallback?: string;
}

export interface RenderedBoundCopy {
  readonly state: BoundCopyState;
  readonly text: string;
  readonly failedPremises: readonly string[];
}

// Digit final consonant behavior in Korean reading:
// 0(영,ㅇ), 1(일,ㄹ), 2(이,-), 3(삼,ㅁ), 4(사,-), 5(오,-), 6(육,ㄱ), 7(칠,ㄹ), 8(팔,ㄹ), 9(구,-)
const DIGIT_BATCHIM: Readonly<Record<string, { hasBatchim: boolean; isRieul: boolean }>> = {
  '0': { hasBatchim: true, isRieul: false },
  '1': { hasBatchim: true, isRieul: true },
  '2': { hasBatchim: false, isRieul: false },
  '3': { hasBatchim: true, isRieul: false },
  '4': { hasBatchim: false, isRieul: false },
  '5': { hasBatchim: false, isRieul: false },
  '6': { hasBatchim: true, isRieul: false },
  '7': { hasBatchim: true, isRieul: true },
  '8': { hasBatchim: true, isRieul: true },
  '9': { hasBatchim: false, isRieul: false },
};

function inspectKoreanBatchim(word: string): { hasBatchim: boolean; isRieul: boolean } {
  // Strip trailing parentheses / quotes / punctuation to find the pronounced final character
  const cleaned = String(word ?? '')
    .replace(/\([^)]*\)\s*$/u, '')
    .replace(/[\s"'”’.,·%\]]+$/u, '');
  // Note: '%' is pronounced '퍼센트'(no batchim), '㎡' -> '제곱미터'(no batchim), 'F' -> '층'(ㅇ batchim) or '에프'(no batchim)
  const rawTrim = String(word ?? '').trim();
  if (rawTrim.endsWith('%') || rawTrim.endsWith('㎡')) {
    return { hasBatchim: false, isRieul: false };
  }
  if (!cleaned) return { hasBatchim: false, isRieul: false };
  const last = cleaned[cleaned.length - 1]!;
  const code = last.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) {
    const jong = (code - 0xac00) % 28;
    return { hasBatchim: jong > 0, isRieul: jong === 8 };
  }
  if (last in DIGIT_BATCHIM) {
    return DIGIT_BATCHIM[last]!;
  }
  if (/[LMNRlmnr]$/.test(last)) {
    return { hasBatchim: true, isRieul: /[Ll]$/.test(last) };
  }
  return { hasBatchim: false, isRieul: false };
}

/**
 * Selects the grammatically exact Korean postposition (`이/가`, `은/는`, `을/를`, `과/와`, `으로/로`).
 */
export function selectKoreanJosa(precedingWord: string, josaPair: string): string {
  const { hasBatchim, isRieul } = inspectKoreanBatchim(precedingWord);
  switch (josaPair.trim()) {
    case '이/가':
    case '가/이':
      return hasBatchim ? '이' : '가';
    case '은/는':
    case '는/은':
      return hasBatchim ? '은' : '는';
    case '을/를':
    case '를/을':
      return hasBatchim ? '을' : '를';
    case '과/와':
    case '와/과':
      return hasBatchim ? '과' : '와';
    case '으로/로':
    case '로/으로':
      return hasBatchim && !isRieul ? '으로' : '로';
    default: {
      const [withBat, withoutBat] = josaPair.split('/');
      if (withBat && withoutBat) return hasBatchim ? withBat : withoutBat;
      return josaPair;
    }
  }
}

function formatUnitFloorKey(floors: readonly number[]): string {
  if (floors.length === 0) return 'U';
  const fmt = (f: number) => (f < 0 ? `B${Math.abs(f)}` : `${f}F`);
  if (floors.length === 1) return fmt(floors[0]!);
  return `${fmt(floors[0]!)}-${fmt(floors[floors.length - 1]!)}`;
}

function formatUnitFloorKo(floors: readonly number[]): string {
  if (floors.length === 0) return '대상 층';
  const fmt = (f: number) => (f < 0 ? `지하 ${Math.abs(f)}층` : `${f}층`);
  if (floors.length === 1) return fmt(floors[0]!);
  if (floors[0]! > 0) return `${floors[0]}~${floors[floors.length - 1]}층`;
  return `${fmt(floors[0]!)}~${fmt(floors[floors.length - 1]!)}`;
}

function formatSqmWithPyKo(sqm: number): { full: string; pyApprox: string } {
  const py = Math.round(sqm * 0.3025 * 10) / 10;
  const pyClean = Math.abs(py - Math.round(py)) < 0.05 ? Math.round(py) : py;
  const sqmStr = Number.isInteger(sqm)
    ? sqm.toLocaleString('ko-KR')
    : sqm.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pyStr = `약 ${pyClean.toLocaleString('ko-KR')}평`;
  return {
    full: `${sqmStr}㎡(${pyStr})`,
    pyApprox: pyStr,
  };
}

/**
 * Projects a `CanonicalPropertyLedger` into ONE immutable `ImView` under Constitution v1.2
 * (`mode: 'detailed'` single mode — full lot/road/building/tenant disclosure, seller phone blocked).
 */
export function buildImViewFromLedger(ledger: CanonicalPropertyLedger): ImView {
  const blockers: string[] = [];
  const slots: Record<string, string> = {};
  const premises: Record<string, boolean> = {};

  const landFact = reconcileParcelLandAreaSqm(ledger.parcels, ledger.declaredLandAreaSqm);
  if (landFact.status === 'conflict') blockers.push('LAND_AREA_CONFLICT');
  if (ledger.gfaSqm.status === 'conflict') blockers.push('GFA_CONFLICT');
  if (ledger.askingPriceManwon.status === 'conflict') blockers.push('ASKING_PRICE_CONFLICT');

  const leaseTotals = reconcileLeaseTotals({
    units: ledger.units,
    declaredTotalDepositManwon: ledger.declaredTotalDepositManwon,
    declaredTotalRentManwon: ledger.declaredTotalRentManwon,
    floorsBelow: ledger.floorsBelow,
    floorsAbove: ledger.floorsAbove,
  });
  blockers.push(...leaseTotals.blockers);

  const yields = computeCanonicalYieldTriplet({
    posture: ledger.posture,
    askingPriceManwon: ledger.askingPriceManwon,
    leaseTotals,
  });

  const askVal = ledger.askingPriceManwon.status === 'confirmed' ? ledger.askingPriceManwon.value : null;
  const landVal = landFact.status === 'confirmed' ? landFact.value : null;
  const gfaVal = ledger.gfaSqm.status === 'confirmed' ? ledger.gfaSqm.value : null;

  const farCheck = validatePhysicalFarUpperBound({
    landAreaSqm: landVal,
    gfaSqm: gfaVal,
    bcrPct: ledger.bcrPct.status === 'confirmed' ? ledger.bcrPct.value : null,
    floorsAbove: ledger.floorsAbove.status === 'confirmed' ? ledger.floorsAbove.value : null,
    reportedCurrentFarPct: ledger.farCurrentPct.status === 'confirmed' ? ledger.farCurrentPct.value : null,
  });

  slots.gu = ledger.regionGu;
  slots.dong = ledger.regionDong ?? ledger.regionGu;
  slots.buildingName =
    ledger.buildingName.status === 'confirmed' && ledger.buildingName.value
      ? ledger.buildingName.value
      : `${slots.dong} 빌딩`;

  if (ledger.parcels.length > 0) {
    const primary = ledger.parcels[0]!;
    slots.addressJibun =
      ledger.parcels.length >= 2
        ? `${primary.jibun} 외 ${ledger.parcels.length - 1}필지`
        : primary.jibun;
    slots.parcels = `${ledger.parcels.length}필지`;
    slots.parcelAddresses = ledger.parcels.map((p) => p.jibun).join(', ');
  } else {
    slots.addressJibun = '지번 확인 중';
  }

  slots.ask = askVal !== null ? formatManwonCanonicalKo(askVal) : '확인 중';
  if (landVal !== null && landVal > 0) {
    const f = formatSqmWithPyKo(landVal);
    slots.land = f.full;
    slots.landPy = f.pyApprox;
  } else {
    slots.land = '확인 중';
    slots.landPy = '확인 중';
  }
  if (gfaVal !== null && gfaVal > 0) {
    const f = formatSqmWithPyKo(gfaVal);
    slots.gfa = f.full;
    slots.gfaPy = f.pyApprox;
  } else {
    slots.gfa = '확인 중';
    slots.gfaPy = '확인 중';
  }

  const landUnit = computeUnitPriceManwonPerPyeong(askVal, landVal);
  const gfaUnit = computeUnitPriceManwonPerPyeong(askVal, gfaVal);
  slots.landUnit = landUnit !== null ? formatManwonCanonicalKo(landUnit) : '산출 대기';
  slots.gfaUnit = gfaUnit !== null ? formatManwonCanonicalKo(gfaUnit) : '산출 대기';

  const b = ledger.floorsBelow.status === 'confirmed' ? ledger.floorsBelow.value : null;
  const a = ledger.floorsAbove.status === 'confirmed' ? ledger.floorsAbove.value : null;
  slots.floors =
    b !== null && b > 0 && a !== null && a > 0
      ? `지하 ${b}층~지상 ${a}층`
      : a !== null && a > 0
        ? `지상 ${a}층`
        : '층수 확인 중';

  slots.zoning =
    ledger.zoning.status === 'confirmed' && ledger.zoning.value
      ? ledger.zoning.value
      : '용도지역 확인 중';
  slots.farNow =
    farCheck.valid && ledger.farCurrentPct.status === 'confirmed' && ledger.farCurrentPct.value !== null
      ? `${ledger.farCurrentPct.value}%`
      : '확인 중';
  if (ledger.farOrdinanceCapPct.status === 'confirmed' && ledger.farOrdinanceCapPct.value !== null) {
    slots.farCap = `${ledger.farOrdinanceCapPct.value}%`;
    slots.farCapLabel = `${ledger.farOrdinanceJurisdiction || '지자체'} 조례 상한`;
  }

  if (ledger.approvalDate.status === 'confirmed' && ledger.approvalDate.value) {
    const d = ledger.approvalDate.value;
    slots.approvalDate = d.value;
    slots.approvalYear = `${d.value.slice(0, 4)}년`;
  } else {
    slots.approvalDate = '확인 중';
    slots.approvalYear = '확인 중';
  }

  if (ledger.parkingCount.status === 'confirmed' && ledger.parkingCount.value !== null) {
    const pPrefix =
      ledger.parkingMode === 'self'
        ? '자주식 주차'
        : ledger.parkingMode === 'mixed'
          ? '자주식·기계식 주차'
          : '주차';
    slots.parking = `${pPrefix} ${ledger.parkingCount.value}대`;
  } else {
    slots.parking = '주차 확인 중';
  }
  slots.elevators =
    ledger.elevatorCount.status === 'confirmed' && ledger.elevatorCount.value !== null
      ? ledger.elevatorCount.value > 0
        ? `승강기 ${ledger.elevatorCount.value}대`
        : '승강기 없음'
      : '승강기 확인 중';

  if (
    ledger.stationWalk.status === 'confirmed' &&
    ledger.stationWalk.value &&
    ledger.stationWalk.value.stationNames.length > 0
  ) {
    const stJoined = ledger.stationWalk.value.stationNames.join('·');
    slots.station = stJoined;
    slots.stations = stJoined;
    slots.stationWalk =
      ledger.stationWalk.value.walkConfirmed && ledger.stationWalk.value.minutes !== null
        ? `${stJoined} 도보 ${ledger.stationWalk.value.minutes}분`
        : `${stJoined} 인근`;
  }

  slots.deposit =
    leaseTotals.depositManwon.status === 'confirmed' && leaseTotals.depositManwon.value !== null
      ? formatManwonCanonicalKo(leaseTotals.depositManwon.value)
      : '확인 중';
  slots.rent =
    leaseTotals.monthlyRentManwon.status === 'confirmed' && leaseTotals.monthlyRentManwon.value !== null
      ? formatManwonCanonicalKo(leaseTotals.monthlyRentManwon.value)
      : '확인 중';
  slots.annual =
    yields.annualRentManwon !== null ? formatManwonCanonicalKo(yields.annualRentManwon) : '산출 대기';
  slots.net =
    yields.netInvestmentManwon !== null
      ? formatManwonCanonicalKo(yields.netInvestmentManwon)
      : '산출 대기';
  slots.yieldNet = yields.netYieldPct !== null ? `${yields.netYieldPct.toFixed(2)}%` : '산출 대기';
  slots.yieldGross = yields.grossYieldPct !== null ? `${yields.grossYieldPct.toFixed(2)}%` : '산출 대기';
  slots.yieldRf =
    yields.rentFreeAdjustedYieldPct !== null
      ? `${yields.rentFreeAdjustedYieldPct.toFixed(2)}%`
      : '해당 없음';

  if (leaseTotals.jeonseDepositManwon > 0) {
    slots.jeonseDeposit = formatManwonCanonicalKo(leaseTotals.jeonseDepositManwon);
  }
  if (yields.netInvestmentAfterJeonseReturnManwon !== null) {
    slots.netAfterJeonse = formatManwonCanonicalKo(yields.netInvestmentAfterJeonseReturnManwon);
  }
  if (yields.netYieldAfterJeonseReturnPct !== null) {
    slots.yieldAfterJeonse = `${yields.netYieldAfterJeonseReturnPct.toFixed(2)}%`;
  }
  if (leaseTotals.floorsWithoutLeaseData.length > 0) {
    slots.missingFloors = formatUnitFloorKo(leaseTotals.floorsWithoutLeaseData);
  }

  const totalRentVal =
    leaseTotals.monthlyRentManwon.status === 'confirmed' &&
    (leaseTotals.monthlyRentManwon.value ?? 0) > 0
      ? leaseTotals.monthlyRentManwon.value!
      : 0;

  for (const u of ledger.units) {
    const key = formatUnitFloorKey(u.floors);
    const prefix = `u.${key}`;
    slots[`${prefix}.floor`] = formatUnitFloorKo(u.floors);
    slots[`${prefix}.state`] = u.state;
    slots[`${prefix}.tenant`] =
      u.tenantName || (u.state === 'vacant' ? '공실' : u.state === 'unconfirmed' ? '미확인' : u.useCategory || '임대 중');
    slots[`${prefix}.deposit`] =
      u.depositManwon.status === 'confirmed' && u.depositManwon.value !== null
        ? formatManwonCanonicalKo(u.depositManwon.value)
        : '확인 중';
    slots[`${prefix}.rent`] =
      u.state === 'jeonse'
        ? '0원'
        : u.contractRentManwon.status === 'confirmed' && u.contractRentManwon.value !== null
          ? formatManwonCanonicalKo(u.contractRentManwon.value)
          : '확인 중';
    if (u.expiryYm.status === 'confirmed' && u.expiryYm.value) {
      const [ey, em] = u.expiryYm.value.split(/[.-]/);
      slots[`${prefix}.expiry`] = em ? `${ey}년 ${Number(em)}월` : u.expiryYm.value;
    }
    if (u.exclusivePyeong.status === 'confirmed' && u.exclusivePyeong.value !== null) {
      slots[`${prefix}.area`] = `전용 약 ${Math.round(u.exclusivePyeong.value).toLocaleString('ko-KR')}평`;
    }
    if (
      totalRentVal > 0 &&
      u.contractRentManwon.status === 'confirmed' &&
      (u.contractRentManwon.value ?? 0) > 0
    ) {
      slots[`${prefix}.share`] = `${Math.round((u.contractRentManwon.value! / totalRentVal) * 100)}%`;
    }
  }

  // Boolean premises for automatic narrative invalidation
  premises.full = leaseTotals.isFullyLeasedAllFloors;
  premises.aboveFull =
    ledger.units.filter((u) => u.floors.every((f) => f > 0)).length > 0 &&
    ledger.units
      .filter((u) => u.floors.every((f) => f > 0))
      .every((u) => u.state === 'leased' || u.state === 'jeonse') &&
    !leaseTotals.floorsWithoutLeaseData.some((f) => f > 0);
  premises.hasVacancy = leaseTotals.hasVacancy;
  premises.jeonse = leaseTotals.hasJeonse;
  premises.floorsMissing =
    leaseTotals.floorsWithoutLeaseData.length > 0 || leaseTotals.hasUnconfirmedUnits;
  premises.corner = ledger.cornerRoad;
  premises['yield.pending'] = yields.netYieldPct === null;
  premises['rentFree.active'] = leaseTotals.activeContractedRfAnnualLossManwon > 0;
  premises['rentFree.proposed'] = leaseTotals.hasProposedRfOnly;
  premises['far.overCap'] =
    farCheck.valid &&
    ledger.farCurrentPct.status === 'confirmed' &&
    ledger.farOrdinanceCapPct.status === 'confirmed' &&
    (ledger.farCurrentPct.value ?? 0) > (ledger.farOrdinanceCapPct.value ?? Infinity);

  const handovers = ledger.constraints.filter((c) => c.kind === 'handover');
  premises['handover.done'] = handovers.some((h) => h.status === 'done');
  premises['handover.closing'] = handovers.some((h) => h.status === 'at_closing');
  premises['handover.negotiable'] = handovers.some((h) => h.status === 'negotiable');
  premises['handover.unagreed'] = handovers.some((h) => h.status === 'unagreed');
  premises['handover.seller'] = handovers.some((h) => h.by === 'seller');
  premises['handover.buyer'] = handovers.some((h) => h.by === 'buyer');
  premises['use.research'] = ledger.constraints.some(
    (c) => c.kind === 'use_restriction' && c.code === 'research_ratio',
  );

  // Deterministic hash covering EVERY slot + EVERY premise + revision
  const canonicalPayload = JSON.stringify({
    mode: 'detailed',
    slots: Object.entries(slots).sort(([a], [b]) => a.localeCompare(b)),
    premises: Object.entries(premises).sort(([a], [b]) => a.localeCompare(b)),
    blockers: [...blockers].sort(),
  });
  const hash = crypto.createHash('sha256').update(canonicalPayload).digest('hex');

  return {
    mode: 'detailed',
    revision: ledger.revision,
    slots,
    premises,
    blockers,
    hash,
  };
}

/**
 * Renders a `BoundCopyTemplate` (`{{slot}}` or `{{slot|이/가}}`) against `ImView`.
 * - If any declared premise is `false` in `view.premises`, returns `state: 'broken'`
 *   with `brokenFallback` so invalidated claims ("전층 만실") NEVER leak to customers!
 * - If any referenced slot is missing, returns `state: 'broken'`.
 */
export function renderSlotBoundCopy(
  entry: BoundCopyTemplate,
  view: ImView,
): RenderedBoundCopy {
  const failedPremises = entry.premises.filter((p) => view.premises[p] !== true);
  if (failedPremises.length > 0) {
    return {
      state: 'broken',
      text:
        entry.brokenFallback ??
        `${view.slots.dong || '본건'} 매물의 최신 임대·명도 원장 기준을 반영해 문안을 갱신 중입니다.`,
      failedPremises,
    };
  }

  let missingSlot = false;
  const rendered = entry.template.replace(
    /\{\{\s*([A-Za-z0-9_.-]+)(?:\|([^}]+))?\s*\}\}/g,
    (_m, slotKey: string, josaPair?: string) => {
      const val = view.slots[slotKey];
      if (val === undefined || val === '') {
        missingSlot = true;
        return '';
      }
      if (!josaPair) return val;
      return `${val}${selectKoreanJosa(val, josaPair)}`;
    },
  );

  if (missingSlot) {
    return {
      state: 'broken',
      text:
        entry.brokenFallback ??
        `${view.slots.dong || '본건'} 매물의 상세 제원을 확인 중입니다.`,
      failedPremises: ['MISSING_SLOT'],
    };
  }

  return {
    state: 'live',
    text: rendered,
    failedPremises: [],
  };
}

/**
 * Rebinds broker-edited prose back to `ImView` slots so future ledger updates keep
 * matching numbers synchronized while flagging ungrounded `loose` numbers (`needs_source`).
 */
export function rebindEditedCopyToImView(
  editedText: string,
  view: ImView,
): {
  state: BoundCopyState;
  template: string;
  looseNumbers: string[];
} {
  let template = String(editedText ?? '');
  // Replace exact formatted slot values (longest first so "61억 9,000만 원" matches before "61억")
  const bindableSlots = Object.entries(view.slots)
    .filter(([, v]) => /\d/.test(v) && v.length >= 2)
    .sort((a, b) => b[1].length - a[1].length);

  for (const [key, val] of bindableSlots) {
    if (template.includes(val)) {
      template = template.split(val).join(`{{${key}}}`);
    }
  }

  // Strip bound placeholders and inspect remaining numeric claims
  const stripped = template.replace(/\{\{[^}]+\}\}/g, ' ');
  const remainingMoneyOrPct = Array.from(
    stripped.matchAll(/\d[\d,.]*\s*(?:억(?:\s*[\d,]+\s*만)?\s*원?|만\s*원|%|평|㎡)/g),
  ).map((m) => m[0].trim());

  const allSlotValuesJoined = Object.values(view.slots).join(' ');
  const looseNumbers = remainingMoneyOrPct.filter(
    (tok) => !allSlotValuesJoined.includes(tok),
  );

  return {
    state: looseNumbers.length > 0 ? 'needs_source' : 'live',
    template,
    looseNumbers,
  };
}

/**
 * Enforces Constitution §3 comparable sales rules:
 * 1. Subject and comparable sales MUST share the exact same area denominator (`land` vs `land` OR `gfa` vs `gfa`).
 * 2. Sample count `< 5` MUST NOT report a median (`중앙값`) — range + sample count only!
 */
export function validateCompsSameDenominator(params: {
  subjectBasis: 'land' | 'gfa';
  compsBasis: 'land' | 'gfa';
  sampleCount: number;
  narrativeText: string;
}): { ok: boolean; violations: string[] } {
  const violations: string[] = [];
  if (params.subjectBasis !== params.compsBasis) {
    violations.push(
      `COMPS_DENOMINATOR_MISMATCH:subject=${params.subjectBasis},comps=${params.compsBasis}`,
    );
  }
  const text = String(params.narrativeText ?? '');
  if (
    /연면적\s*평당가/.test(text) &&
    /대지\s*평당가\s*(?:중앙값|범위)/.test(text) &&
    !/(?:대지\s*평당가\s*[\d,억만\s]+원(?:\/평)?(?:은|는|으로|로)?[^.]{0,40}중앙값)/.test(text)
  ) {
    violations.push('COMPS_PROSE_CROSS_DENOMINATOR_COMPARISON');
  }
  if (
    params.sampleCount > 0 &&
    params.sampleCount < 5 &&
    /중앙값|중위값/.test(text) &&
    !/중앙값\s*(?:대신|없이|을\s*쓰지)/.test(text)
  ) {
    violations.push(`SMALL_SAMPLE_MEDIAN_FORBIDDEN:n=${params.sampleCount}`);
  }
  return {
    ok: violations.length === 0,
    violations,
  };
}

/**
 * Audits extracted surface text (Preview / Web IM / Studio / PPTX / PDF) against `ImView`
 * and permanent confidentiality blockers (seller direct phone, private memo, canary tokens).
 */
export function auditImSurfaceAgainstView(params: {
  surface: 'preview' | 'web_im' | 'studio' | 'pptx' | 'pdf';
  extractedText: string;
  view: ImView;
  forbiddenSecrets?: readonly string[];
}): { passed: boolean; violations: string[] } {
  const { surface, extractedText, view, forbiddenSecrets = [] } = params;
  const violations: string[] = [];
  const txt = String(extractedText ?? '');
  const compactDigits = txt.replace(/\D/g, '');

  if (view.blockers.length > 0) {
    violations.push(`${surface}:VIEW_BLOCKED(${view.blockers.join(',')})`);
  }

  for (const secret of forbiddenSecrets) {
    const clean = String(secret ?? '').trim();
    if (!clean) continue;
    const digits = clean.replace(/\D/g, '');
    if (digits.length >= 8 && compactDigits.includes(digits)) {
      violations.push(`${surface}:SELLER_CONTACT_LEAK`);
    } else if (clean.length >= 4 && txt.includes(clean)) {
      violations.push(`${surface}:PRIVATE_SECRET_LEAK`);
    }
  }

  if (/\b(?:TEST-PRIVATE-|QA-CANARY-)/i.test(txt)) {
    violations.push(`${surface}:CANARY_TOKEN_LEAK`);
  }

  // Constitution v1.2: T2 surfaces must never display retired blind mode placeholders
  if (/동\s*단위\s*비공개|동까지만\s*비공개|약\s*비공개대/.test(txt)) {
    violations.push(`${surface}:RETIRED_V12_BLIND_ARTIFACT`);
  }

  return {
    passed: violations.length === 0,
    violations,
  };
}
